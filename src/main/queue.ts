import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { access, lstat, readdir, rmdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type {
  AddRequest, AddResult, Analysis, AppEvent, CollectionAnalysis, CollectionChoice, CollectionEntry, Download, EditSteps, Group, Preset, Result, Section
} from '@shared/types'
import { perJobRate } from './engine/args'
import type { Throttle } from './engine/throttle'
import { listChannel } from './engine/channel'
import { download, removeWorkDir, TEMP_DIR } from './engine/download'
import { parseSteps } from './edits'
import { EngineError, toFailure } from './engine/errors'
import type { History } from './history'
import { instagramProfile, listProfile, type ProfileSource } from './instagram'
import { details } from './engine/entries'
import { isBare, parseInfo, toEntry, type ParsedInfo, type RawInfo } from './engine/info'
import type { Engines } from './engine/paths'
import { query } from './engine/ytdlp'
import type { SearchPage } from './search-page'
import { safeName } from './lib/filenames'
import { albumArtist, albumTitle, numberPrefix, SECTIONS, selectEntries, stripTopic } from './lib/lists'
import { writeM3u8 } from './lib/m3u8'
import { SITE_IDS, channelRoot, extractUrls, isProfileUrl, knownSite, parseHttpUrl, normalizeUrl, siteFolder, siteOf } from './lib/urls'
import { absolutePath, toClip, toPreset } from './settings'
import { START_MAX, toFileTitle, toPublic, toPublicSub, type Expand, type Store, type StoredDownload } from './store'

export interface CookieLease { args: string[]; done: () => Promise<void> }

export interface QueueDeps {
  store: Store
  engines: Engines
  emit: (event: AppEvent) => void
  cookies: (url: string) => Promise<CookieLease>
  /** Aramanın kısa yolu; sonuç vermezse motor sorulur. */
  searchPage?: SearchPage
  thumbs: { register: (url: string, referer: string) => string; prefetch: (url: string) => Promise<boolean> | void }
  onFinished: (item: Download) => void
  /** İndirme sonrası düzenleme; iş sonuçlanınca çözülür (kapanışta çözülmez). */
  after?: (id: string, steps: EditSteps) => Promise<void>
  /** Kaldırılan satırların düzenlemelerini durdurur; dosyalar serbest kalınca çözülür. */
  dropEdits?: (ids: string[]) => Promise<void>
  /** İndirme kendiliğinden düzelmeyecek biçimde başarısız oldu. */
  onFailed?: (item: Download) => void
  /** Ağ var mı; ağ hatası alan işler bağlantı geri gelince bir kez yeniden denenir. */
  online?: () => boolean
  onActivity: () => void
  /** Takipten gelen video henüz yayınlanmamış ya da canlı. */
  onNotReady: (subscriptionId: string, videoId: string) => void
  throttle?: Pick<Throttle, 'route'>
  /** Verilmezse Instagram profil bağlantısı da 'profile' hatasıdır. */
  instagram?: ProfileSource
  trash: (file: string) => Promise<void>
  log: (message: string) => void
  pacing?: Partial<Pacing>
  history?: History
}

export interface Pacing {
  /** Aynı grubun YouTube işleri arasındaki rastgele bekleme. */
  batchMs: [number, number]
  /** Bot denetiminde kendiliğinden tek yeniden deneme. */
  botRetryMs: number
  /** Bot denetimi sürerken aynı sitede iki iş arası; her yeni uyarıda ikiye katlanır. */
  botDelayMs: number
  netPollMs: number
}
const PACING: Pacing = { batchMs: [500, 2_000], botRetryMs: 60_000, botDelayMs: 5_000, netPollMs: 5_000 }
/** Bekletme arayüzde açıklanabilir kalsın: en çok bir dakika. */
const BOT_DELAY_MAX = 60_000
/** Listede yeniden deneme araları (botRetryMs katı): site birkaç dakika sonra çoğunlukla yeniden açılır. Tek video bir kez denenir. */
const BOT_RETRIES = [1, 5, 15]
/** Uyarı kesilince bu süre sonra normal hıza dönülür. */
const BOT_WINDOW = 10 * 60_000

export interface EntryOptions {
  preset: Preset
  folder: string
  subscriptionId?: string
  collectionTitle?: string
  allowDuplicate?: boolean
  /** folder hedefin kendisidir; alt klasör eklenmez. */
  exact?: boolean
  /** Öğeler bu grubun üyesi olur; toplam ve sıra eklenen satırlara göre yazılır. */
  group?: Omit<Group, 'folder' | 'total'>
  numbered?: boolean
  asAlbum?: boolean
  startAt?: number
  /** Numara ve parça sırası için asıl liste konumları (verilmezse dizideki sıra). */
  chosen?: Map<string, { position: number; size: number }>
  albumArtist?: string
  then?: EditSteps
}

const ANALYSIS_LIMIT = 3
const PREVIEW_TTL = 90_000
/** Profil listesini yeniden çekmek dakikalar sürer ve hesabı zorlar: önizleme daha uzun saklanır. */
const PROFILE_TTL = 15 * 60_000
const PROFILE = 'Profil sayfasının tamamı indirilemiyor'
const REFRESH_WORKERS = 8
/** Liste ayrıntıları: grup boyu, liste başına en çok girdi, saklanan kayıt. */
const FILL_BATCH = 6
const FILL_MAX = 200
const SEEN_MAX = 2_000
type Seen = Pick<CollectionEntry, 'title' | 'author' | 'duration' | 'thumb'> & { source?: [url: string, referer: string] }
const MAX_RETRIES = 3
const RETRY_DELAYS = [3_000, 10_000, 30_000]
const EMIT_INTERVAL = 200
const MAX_ADD = 5000
/** Arayüz en az 1 dakika sonrasını sunar; istek yoldayken geçen süre onu geçersiz kılmasın. */
const START_MIN = 1_000
/** Bundan uzaktaki saat için bilgisayar uyanık tutulmaz. */
const AWAKE_FOR = 12 * 60 * 60_000
/** Bilgisayar uyuyup uyanınca ya da saat değişince en geç bu sürede fark edilir; uzun setTimeout de taşmaz. */
const CLOCK_POLL = 60_000

function toStartAt(value: unknown): number | undefined {
  if (typeof value !== 'number') return undefined
  const ahead = value - Date.now()
  return ahead >= START_MIN && ahead <= START_MAX ? value : undefined
}

const newId = () => randomBytes(5).toString('hex')
const ITEM_ID = /^[0-9a-f]{10}$/

/** Aynı bağlantı farklı bir düzenlemeyle istenirse kopya sayılmaz; düzenlemesiz istek her kopyayı sayar. */
function twin(items: StoredDownload[], then: EditSteps | undefined): StoredDownload | undefined {
  if (!then) return items[0]
  const key = JSON.stringify(then)
  return items.find((i) => i.then && JSON.stringify(i.then) === key)
}

/** Altyazı gömülecekse ve ön ayarda altyazı kapalıysa yalnız bu indirme için açılır. */
function presetFor(item: StoredDownload, language: 'tr' | 'en'): Preset {
  const { preset, then } = item
  if (!then?.burnSubtitles || then.output === 'mp3' || preset.kind !== 'video' || preset.subtitles.enabled) return preset
  const own = item.originalLang?.split('-')[0]
  return { ...preset, subtitles: { enabled: true, auto: true, embed: true, langs: [...new Set([language, ...(own ? [own] : [])])] } }
}

interface Running { controller: AbortController; done: Promise<void>; site: string }

const PLAYLIST_DELAY = 1000

export class Queue {
  private jobs = new Map<string, Running>()
  private thumbQueue: StoredDownload[] = []
  private thumbWorkers = 0
  private removing = new Set<string>()
  private playlists = new Map<string, { folder: string; title: string; groupId: string }>()
  private playlistTimer: NodeJS.Timeout | undefined
  /** Hız sınırı yokken başlayan indirmeler: sınır açılınca yeniden başlatılır. */
  private direct = new Set<string>()
  private analyses = new Map<string, Running>()
  private waiting = new Map<string, NodeJS.Timeout>()
  private emitted = new Map<string, { at: number; timer?: NodeJS.Timeout }>()
  private closing = false
  /** Kapanışta iptal edilir: sonradan ne yeni motor süreci ne çerez dosyası açılır. */
  private readonly quit = new AbortController()
  private collected = new Map<string, [string, string][]>()
  private readonly pacing: Pacing
  private refreshing?: Promise<void>
  private netTimer?: NodeJS.Timeout
  private wasOffline = false
  private filling?: { controller: AbortController; owner?: string }
  /** Adres -> çözümlemede görülen başlık ve görsel. */
  private seen = new Map<string, Seen>()
  /** Yalnız son seçenekler önizlemesi. Ham motor yanıtı veya çerez saklanmaz. */
  private preview?: { parsed: ParsedInfo; thumbs: [string, string][]; expires: number; timer: NodeJS.Timeout }
  private previewRequest = 0
  private searchController?: AbortController
  private listing?: AbortController
  /** Düzenlemesi süren indirmeler: aynı iş ikinci kez başlamaz. */
  private following = new Set<string>()
  /** Bot denetimi uyarısı veren siteler. */
  private bots = new Map<string, { strikes: number; until: number }>()
  /** Tempo anahtarı -> sıradaki işin en erken başlayacağı an. */
  private next = new Map<string, number>()
  private wake: NodeJS.Timeout | undefined
  private wakeTime = 0
  /** En yakın kullanıcı saati için tek zamanlayıcı. */
  private alarm: NodeJS.Timeout | undefined

  constructor(private readonly deps: QueueDeps) {
    this.pacing = { ...PACING, ...deps.pacing }
    for (const [url, referer] of deps.store.thumbSources()) deps.thumbs.register(url, referer)
    // Önceki oturumdan kalan ağ hataları.
    if (this.netFailed().length) this.watchNetwork()
  }

  private get settings() {
    return this.deps.store.state.settings
  }

  private get items() {
    return this.deps.store.state.downloads
  }

  private find(id: string): StoredDownload | undefined {
    return this.items.find((i) => i.id === id)
  }

  list(): Download[] {
    return this.items.map((item) => {
      const view = toPublic(item)
      if (item.status === 'done' && item.filePath) view.missing = item.missing = !existsSync(item.filePath)
      return view
    })
  }

  private setMissing(item: StoredDownload, missing: boolean): void {
    if (!!item.missing === missing) return
    item.missing = missing
    this.changed(item)
  }

  /** Açma/gösterme/sürükleme öncesi: dosya yerinde mi; değilse öğe "eksik" olur ve yayınlanır. */
  locate(id: string): { path: string; present: boolean } | undefined {
    const item = this.find(id)
    if (!item?.filePath) return undefined
    const present = existsSync(item.filePath)
    this.setMissing(item, !present)
    return { path: item.filePath, present }
  }

  /** Pencere öne gelince: diskte silinen/geri gelen dosyalar. Eşzamansız ve sınırlı; yalnız değişenler yayınlanır. */
  refreshMissing(): Promise<void> {
    this.refreshing ??= (async () => {
      const queue = this.items.filter((i) => i.status === 'done' && i.filePath)
      let next = 0
      const worker = async () => {
        while (next < queue.length && !this.closing) {
          const item = queue[next++]!
          const path = item.filePath!
          const missing = await access(path).then(() => false, (e: NodeJS.ErrnoException) => e.code === 'ENOENT' || e.code === 'ENOTDIR')
          // Bu arada kaldırılmış ya da yeniden indirmeye alınmış olabilir.
          if (item.status === 'done' && item.filePath === path && this.find(item.id) === item) this.setMissing(item, missing)
        }
      }
      await Promise.all(Array.from({ length: REFRESH_WORKERS }, worker))
    })().finally(() => (this.refreshing = undefined))
    return this.refreshing
  }

  /** awake: iş sürüyor ya da saatli indirme yakında başlayacak; uyuyan bilgisayarda saati kaçar. */
  activity(): { active: number; progress: number | null; awake: boolean } {
    const values = [...this.jobs.keys()].map((id) => this.find(id)?.progress ?? 0)
    const soon = this.items.some((i) => i.startAt && i.status === 'queued' && i.startAt - Date.now() <= AWAKE_FOR)
    return { active: values.length, awake: values.length > 0 || soon, progress: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null }
  }

  private publish(item: StoredDownload): void {
    clearTimeout(this.emitted.get(item.id)?.timer)
    this.emitted.set(item.id, { at: Date.now() })
    this.deps.emit({ type: 'download', item: toPublic(item) })
  }

  /** Durum değişikliği: yayınlanır ve diske yazılır. */
  private changed(item: StoredDownload): void {
    this.publish(item)
    this.deps.store.save()
    this.deps.onActivity()
  }

  /** İlerleme olayları öğe başına saniyede ~5 ile sınırlı; son değer mutlaka gider. */
  private progressed(item: StoredDownload): void {
    const slot = this.emitted.get(item.id) ?? { at: 0 }
    if (slot.timer) return
    const wait = slot.at + EMIT_INTERVAL - Date.now()
    // Yalnız ilerleme diske yazılmaz.
    const send = () => {
      this.publish(item)
      this.deps.onActivity()
    }
    // Saat geri alınmışsa bekleyiş aralıktan uzun görünür; ilerleme donmasın.
    if (wait <= 0 || wait > EMIT_INTERVAL) return send()
    slot.timer = setTimeout(() => {
      if (this.find(item.id)) send()
    }, wait)
    this.emitted.set(item.id, slot)
  }

  /** Görselin yerel kopyası öğe eklenirken alınır; ölü adres arayüze verilmez. */
  private keepThumb(item: StoredDownload): void {
    this.thumbQueue.push(item)
    while (this.thumbWorkers < 4 && this.thumbQueue.length) void this.fetchThumbs()
  }

  private async fetchThumbs(): Promise<void> {
    this.thumbWorkers++
    for (let item = this.thumbQueue.shift(); item && !this.closing; item = this.thumbQueue.shift()) {
      const thumb = item.thumb
      if (!thumb || (await this.deps.thumbs.prefetch(thumb)) !== false) continue
      if (item.thumb !== thumb || !this.find(item.id)) continue
      item.thumb = undefined
      this.changed(item)
    }
    this.thumbWorkers--
  }

  private targetFolder(base: string, site: string, collectionTitle?: string): string {
    let folder = base
    if (this.settings.subfolderPerSite) folder = join(folder, safeName(siteFolder(site), 30, 'site'))
    if (collectionTitle && this.settings.subfolderPerCollection) folder = join(folder, safeName(collectionTitle, 60, 'liste'))
    return folder
  }

  /** Bitmiş ama dosyası artık yerinde olmayan kayıt: kopya sayılmaz. */
  private stale(item: StoredDownload): boolean {
    return item.status === 'done' && !!item.filePath && !existsSync(item.filePath)
  }

  /** Yeniden indirilen bağlantının dosyasız eski satırı kalmaz; grup sayıları bozulmasın diye gruptakiler durur. */
  private dropStale(items: StoredDownload[]): void {
    const ids = items.filter((i) => !i.group).map((i) => i.id)
    if (ids.length) this.drop(ids)
  }

  private build(url: string, preset: Preset, folder: string, patch: Partial<StoredDownload>): StoredDownload {
    const item: StoredDownload = {
      id: newId(), url, site: siteOf(url), title: url, status: 'queued', preset, progress: null,
      folder, createdAt: Date.now(), ...patch
    }
    return item
  }

  /** Toplu eklemede etkinlik bildirimi öğe başına değil, sonundaki pump() ile yapılır. */
  private insert(item: StoredDownload): void {
    this.items.push(item)
    this.publish(item)
    this.deps.store.save()
  }

  /** Yedekten gelen kayıtlar: olduğu gibi listeye girer, kendiliğinden başlamaz. */
  restore(items: StoredDownload[]): void {
    for (const item of items) this.insert(item)
    this.pump()
  }

  private byUrl(kind: Preset['kind']): Map<string, StoredDownload[]> {
    const known = new Map<string, StoredDownload[]>()
    for (const item of this.items) {
      if (item.status === 'error' || item.preset.kind !== kind) continue
      const key = normalizeUrl(item.url).url
      const rows = known.get(key)
      if (rows) rows.push(item)
      else known.set(key, [item])
    }
    return known
  }

  /** Henüz başlamamış öğelerin saatini değiştirir; null hemen başlatır. */
  schedule(ids: string[], startAt: number | null): void {
    const at = toStartAt(startAt)
    if (startAt !== null && at === undefined) return
    for (const item of this.items.filter((i) => ids.includes(i.id))) {
      if (item.status !== 'analyzing' && item.status !== 'queued' && item.status !== 'paused') continue
      // Süren iş saate alınmaz; duraklatılanın henüz sönmemiş işi engel değil.
      if (item.status !== 'paused' && this.jobs.has(item.id)) continue
      clearTimeout(this.waiting.get(item.id))
      this.waiting.delete(item.id)
      delete item.heldUntil
      if (at === undefined) delete item.startAt
      else item.startAt = at
      // Çözülmemiş satır adını ve kapağını saati beklemeden alır (takip videosu indirme yolundan geçer).
      item.status = item.analyzed || (item.subscriptionId && !item.expand) ? 'queued' : 'analyzing'
      item.attempts = 0
      this.changed(item)
    }
    this.pump()
  }

  add(req: AddRequest): AddResult {
    const { urls, invalid } = extractUrls(String(req.text ?? ''))
    const result: AddResult = { added: [], duplicates: [], invalid }
    const preset = toPreset(req.preset ?? this.settings.preset, this.settings.preset)
    const clip = toClip(req.clip)
    const then = req.then === undefined ? undefined : parseSteps(req.then)
    const base = absolutePath(req.folder) ? req.folder : this.settings.folder
    // Sınırı aşanlar geçersiz sayısına yazılır ki sessizce kaybolmasın.
    result.invalid += Math.max(0, urls.length - MAX_ADD)
    const startAt = toStartAt(req.startAt)
    const fileTitle = urls.length === 1 ? toFileTitle(req.fileTitle) : undefined
    const byUrl = this.byUrl(preset.kind)
    const history = this.settings.keepHistory && !req.allowDuplicate ? this.deps.history : undefined
    // Hatalı satır byUrl'de yoktur ama listededir.
    const listed = new Set(history ? this.items.filter((i) => i.preset.kind === preset.kind).map((i) => normalizeUrl(i.url).url) : [])
    const seen = new Map<string, NonNullable<AddResult['seen']>[number]>()
    for (const raw of urls.slice(0, MAX_ADD)) {
      const { url, listUrl } = normalizeUrl(raw)
      // Kesit, bütününün kopyası değildir: geçmişe de takılmaz.
      const past = clip || listed.has(url) ? undefined : history?.find(url, preset.kind)
      if (past) {
        seen.set(url, { url, title: past.title, at: past.at })
        continue
      }
      // Eski kayıtlar başka yazılışta olabilir.
      // Aynı videonun kesiti, bütününün kopyası değildir.
      const same = (byUrl.get(url) ?? []).filter((i) => !i.clip)
      const stale = same.filter((i) => this.stale(i))
      const live = same.filter((i) => !stale.includes(i))
      const duplicate = twin(live, then)
      if (duplicate && !req.allowDuplicate && !clip) {
        result.duplicates.push({ url, existingId: duplicate.id })
        continue
      }
      if (!clip) this.dropStale(stale)
      const known = this.seen.get(url)
      const item = this.build(url, preset, this.targetFolder(base, siteOf(url)), {
        status: 'analyzing', listUrl, clip, baseFolder: base, then,
        ...(startAt && { startAt }), ...(fileTitle && { fileTitle }),
        ...(known && { title: known.title, author: known.author, duration: known.duration, thumb: known.thumb })
      })
      const profile = isProfileUrl(url) && !this.listable(url)
      if (profile) Object.assign(item, { status: 'error', error: { code: 'profile', detail: PROFILE } })
      else byUrl.set(url, [...live, item])
      this.insert(item)
      if (item.thumb) this.keepThumb(item)
      if (profile) this.deps.onFailed?.(toPublic(item))
      result.added.push(item.id)
    }
    if (seen.size) result.seen = [...seen.values()]
    this.pump()
    return result
  }

  clearHistory(): number {
    return this.deps.history?.clear() ?? 0
  }

  /** Yalnız henüz başlamamış işler taşınır; sıra dizinin kendisidir, durum dosyasıyla saklanır. */
  reorder(ids: string[], before: string | null): void {
    const waiting = (i: StoredDownload) => (i.status === 'queued' || i.status === 'analyzing') && !this.jobs.has(i.id) && !this.analyses.has(i.id)
    const moving = [...new Set(ids)].map((id) => this.find(id)).filter((i): i is StoredDownload => !!i && waiting(i))
    if (!moving.length) return
    const rest = this.items.filter((i) => !moving.includes(i))
    const at = before === null ? rest.length : rest.findIndex((i) => i.id === before)
    // Bilinmeyen ya da taşınanlardan biri: sıra bozulmasın.
    if (at < 0) return
    rest.splice(at, 0, ...moving)
    this.deps.store.state.downloads = rest
    this.renumber(new Set(moving.flatMap((i) => (i.group ? [i.group.id] : []))))
    this.deps.store.save()
    this.pump()
  }

  /** Arayüz grubu groupIndex ile dizer: bekleyenler kendi numaralarını yeni sırayla paylaşır, bitenler yerinde kalır. */
  private renumber(groups: Set<string>): void {
    for (const id of groups) {
      const members = this.items.filter((i) => i.group?.id === id && (i.status === 'queued' || i.status === 'analyzing') && !this.jobs.has(i.id) && i.groupIndex !== undefined)
      const numbers = members.map((i) => i.groupIndex!).sort((a, b) => a - b)
      members.forEach((item, i) => {
        if (item.groupIndex === numbers[i]) return
        item.groupIndex = numbers[i]
        this.publish(item)
      })
    }
  }

  /** İndirme, bekletilen deneme ya da indirme sonrası düzenleme sürüyor mu. Duraklatılan iş sayılmaz. */
  busy(): boolean {
    return this.jobs.size > 0 || this.analyses.size > 0 || this.following.size > 0 ||
      // Bağlantı gelince yeniden denenecekler. Bağlantı hiç kopmadıysa (site kapalı) denenmez: bilgisayarı uyutmayı bekletmesin.
      (!!this.netTimer && this.wasOffline && this.netFailed().length > 0) ||
      this.items.some((i) => i.status === 'queued' || i.status === 'analyzing' || i.status === 'downloading' || i.status === 'processing')
  }

  /** Bu satırlar arasında bilgisayarı uyanık tutan var mı; bitmiş ya da duraklatılmış satırı kaldırmak işleri etkilemez. */
  holds(ids: string[]): boolean {
    const retried = new Set(this.netFailed().map((i) => i.id))
    return ids.some((id) => {
      const status = this.find(id)?.status
      return this.jobs.has(id) || this.analyses.has(id) || this.following.has(id) || retried.has(id) ||
        status === 'queued' || status === 'analyzing' || status === 'downloading' || status === 'processing'
    })
  }

  /** Oynatma listesi girdileri (kanal sekmesi) video satırı değil, çözülünce videolarına açılan satır olur. */
  addEntries(entries: CollectionEntry[], options: EntryOptions): AddResult {
    const result: AddResult = { added: [], duplicates: [], invalid: 0 }
    // Binlerce öğede her biri için bütün listeyi taramamak için.
    const known = this.byUrl(options.preset.kind)
    const replaced: StoredDownload[] = []
    const members = options.group ? this.items.filter((i) => i.group?.id === options.group!.id) : []
    const videos: StoredDownload[] = []
    const added: StoredDownload[] = []
    entries.slice(0, MAX_ADD).forEach((entry, i) => {
      if (!parseHttpUrl(entry.url)) {
        result.invalid++
        return
      }
      const { url } = normalizeUrl(entry.url)
      const list = entry.section === 'playlists'
      const same = list ? [] : (known.get(url) ?? []).filter((i) => !i.clip)
      const stale = same.filter((i) => this.stale(i))
      const live = same.filter((i) => !stale.includes(i))
      const duplicate = twin(live, options.then)
      if (duplicate && !options.allowDuplicate) {
        result.duplicates.push({ url, existingId: duplicate.id })
        return
      }
      replaced.push(...stale)
      const site = siteOf(url)
      const folder = options.exact ? options.folder : this.targetFolder(options.folder, site, options.collectionTitle)
      const shared = {
        title: entry.title, thumb: entry.thumb, subscriptionId: options.subscriptionId,
        collectionTitle: options.collectionTitle, baseFolder: options.folder, then: options.then,
        ...(options.startAt && { startAt: options.startAt })
      }
      let item: StoredDownload
      if (list) {
        const expand = { folder, numbered: options.numbered, asAlbum: options.asAlbum, subscriptionId: options.subscriptionId }
        item = this.build(url, options.preset, folder, { ...shared, status: 'analyzing', expand })
      } else {
        const place = options.chosen?.get(entry.id) ?? { position: i + 1, size: entries.length }
        const prefix = options.numbered ? numberPrefix(place.position, place.size) : undefined
        const album = options.asAlbum && options.preset.kind === 'audio'
          ? { title: albumTitle(options.collectionTitle ?? ''), track: place.position, total: place.size, artist: options.albumArtist }
          : undefined
        item = this.build(url, options.preset, folder, {
          ...shared, author: entry.author, duration: entry.duration, naming: prefix || album ? { prefix, album } : undefined
        })
        videos.push(item)
        known.set(url, [...live, item])
      }
      added.push(item)
      result.added.push(item.id)
    })
    result.invalid += Math.max(0, entries.length - MAX_ADD)
    this.dropStale(replaced)
    if (options.group && videos.length) {
      const group: Group = { ...options.group, folder: videos[0]!.folder, total: members.length + videos.length }
      let index = Math.max(0, ...members.map((i) => i.groupIndex ?? 0))
      for (const item of videos) item.groupIndex = ++index
      for (const item of members) {
        item.group = group
        this.publish(item)
      }
      for (const item of videos) item.group = group
    }
    for (const item of added) {
      this.insert(item)
      if (item.thumb) this.keepThumb(item)
    }
    this.pump()
    return result
  }

  /** Başlığı/görseli gelmeyen girdileri arkada, sınırlı gruplarla tamamlar. Yeni bir istek öncekini bırakır. */
  private fill(listUrl: string, entries: CollectionEntry[], owner?: string): void {
    this.filling?.controller.abort()
    this.filling = undefined
    // Profil listesi kendi ayrıntısıyla gelir; yüzlerce ek istek hesabı kısıtlatır.
    const bare = this.listable(listUrl) ? [] : entries.filter(isBare).slice(0, FILL_MAX)
    if (!bare.length || this.closing) return
    const controller = new AbortController()
    this.filling = { controller, owner }
    void this.fillBatches(listUrl, bare, controller.signal, owner)
      .catch((e: unknown) => this.deps.log(`liste ayrıntıları alınamadı: ${toFailure(e).detail}`))
  }

  private async fillBatches(listUrl: string, bare: CollectionEntry[], signal: AbortSignal, owner?: string): Promise<void> {
    for (let i = 0; i < bare.length && !signal.aborted; i += FILL_BATCH) {
      const batch = bare.slice(i, i + FILL_BATCH)
      const wanted = batch.filter((e) => !this.seen.get(e.url)?.duration).map((e) => e.url)
      let blocked = false
      // Bir süreçte tek sitenin adresleri ve çerezleri olur; tanınmayan siteye çerez verilmez.
      const groups = new Map<string, string[]>()
      for (const url of wanted) groups.set(siteOf(url), [...(groups.get(siteOf(url)) ?? []), url])
      for (const urls of groups.values()) {
        const lease: CookieLease = knownSite(parseHttpUrl(urls[0]!)?.hostname ?? '')
          ? await this.lease(urls[0]!, signal)
          : { args: [], done: async () => undefined }
        try {
          const result = await details(this.deps.engines, { urls, proxy: this.settings.proxy, cookieArgs: lease.args, signal })
          blocked ||= result.blocked
          for (const [url, raw] of result.found) {
            let source: Seen['source']
            const entry = toEntry({ ...raw, webpage_url: url }, 0, listUrl, (thumb, referer) => {
              source = [thumb, referer]
              return this.deps.thumbs.register(thumb, referer)
            })
            if (entry) this.remember(url, { ...entry, source })
          }
        } finally {
          await lease.done()
        }
      }
      if (signal.aborted) return
      const known = batch.filter((e) => this.seen.has(e.url)).map((e) => this.recall(e))
      if (known.length) {
        this.applyDetails(known, owner)
        this.deps.emit({ type: 'collection-entries', url: listUrl, entries: this.markEntries(known) })
      }
      if (blocked) return
    }
  }

  private remember(url: string, value: Seen): void {
    const { title, author, duration, thumb, source } = value
    this.seen.delete(url)
    this.seen.set(url, { title, author, duration, thumb, source })
    if (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.keys().next().value!)
  }

  private recall<T extends CollectionEntry>(entry: T): T {
    const known = this.seen.get(entry.url)
    if (!known || !isBare(entry)) return entry
    return { ...entry, title: known.title, author: known.author ?? entry.author, duration: known.duration, thumb: known.thumb }
  }

  /** Bekleyen satırlar ve saklanan liste de yeni adları alır. */
  private applyDetails(entries: CollectionEntry[], owner?: string): void {
    const byUrl = new Map(entries.map((e) => [normalizeUrl(e.url).url, e]))
    for (const item of this.items) {
      const entry = byUrl.get(item.url)
      if (!entry || item.analyzed || this.jobs.has(item.id) || item.thumb) continue
      item.title = entry.title
      item.author = entry.author
      item.duration = entry.duration
      item.thumb = entry.thumb
      this.changed(item)
      if (item.thumb) this.keepThumb(item)
    }
    const stored = owner ? this.deps.store.list(owner) : undefined
    if (!stored) return
    const byId = new Map(entries.map((e) => [e.id, e]))
    const thumbs = entries.flatMap((e) => {
      const source = this.seen.get(e.url)?.source
      return source ? [source] : []
    })
    this.deps.store.setList(owner!, {
      analysis: { ...stored, entries: stored.entries.map((e) => byId.get(e.id) ?? e) },
      thumbs: [...(this.deps.store.listThumbs(owner!) ?? []), ...thumbs]
    })
  }

  private markEntries(entries: CollectionEntry[]): CollectionEntry[] {
    const done = new Set(this.items.filter((i) => i.status === 'done' && !i.missing).map((i) => normalizeUrl(i.url).url))
    return entries.map((e) => ({ ...e, alreadyDownloaded: done.has(normalizeUrl(e.url).url) }))
  }

  private markDownloaded(analysis: CollectionAnalysis): CollectionAnalysis {
    return { ...analysis, entries: this.markEntries(analysis.entries.map((e) => this.recall(e))) }
  }

  /** Çerez dosyası; kapanış ya da iptal sırasında verilmez. */
  private async lease(url: string, signal?: AbortSignal): Promise<CookieLease> {
    const check = () => {
      if (this.quit.signal.aborted || signal?.aborted) throw new EngineError('unknown', 'aborted')
    }
    check()
    const lease = await this.deps.cookies(url)
    try {
      check()
    } catch (e) {
      await lease.done()
      throw e
    }
    return lease
  }

  private async querySingle(url: string, signal?: AbortSignal, limit?: number, register = this.deps.thumbs.register): Promise<ParsedInfo> {
    const stop = signal ? AbortSignal.any([signal, this.quit.signal]) : this.quit.signal
    const lease = await this.lease(url, stop)
    try {
      const info: RawInfo = await query(this.deps.engines, { target: url, proxy: this.settings.proxy, cookieArgs: lease.args, signal: stop, limit })
      return parseInfo(info, url, register)
    } finally {
      await lease.done()
    }
  }

  /** Kanal bağlantısında sekmeler ayrı ayrı sorgulanır; her sorgu kendi çerez dosyasıyla. */
  private inspect(url: string, signal?: AbortSignal, limit?: number, register = this.deps.thumbs.register, sections?: Section[], tolerate?: boolean): Promise<ParsedInfo> {
    if (this.listable(url)) {
      return listProfile(this.deps.instagram!, url, register, signal ? AbortSignal.any([signal, this.quit.signal]) : this.quit.signal)
    }
    if (isProfileUrl(url)) return Promise.reject(new EngineError('profile', PROFILE))
    const channel = channelRoot(url)
    if (!channel) return this.querySingle(url, signal, limit, register)
    const wanted = sections ?? (channel.tab ? [channel.tab] : SECTIONS)
    return listChannel((tab) => this.querySingle(tab, signal, limit, register), channel.base, wanted, url, tolerate)
  }

  /** Tek seferlik bilgi sorgusu; sections yalnız kanallarda. */
  async lookup(rawUrl: string, limit?: number, sections?: Section[], tolerate?: boolean, register = this.deps.thumbs.register): Promise<ParsedInfo> {
    if (!parseHttpUrl(rawUrl)) throw new EngineError('unsupported', 'Geçersiz bağlantı')
    const { url } = normalizeUrl(rawUrl)
    // Takip gibi dolaylı sorgular profil listesi çekmez.
    if (isProfileUrl(url)) throw new EngineError('profile', PROFILE)
    return this.inspect(url, undefined, limit, register, sections, tolerate)
  }

  private listable(url: string): boolean {
    return !!this.deps.instagram && !!instagramProfile(url)
  }

  /** Satırın bağlantısını çözer; liste çıkarsa görsel kaynaklarını da saklar. */
  private async resolve(item: StoredDownload, signal: AbortSignal): Promise<ParsedInfo | null> {
    const preview = this.preview
    if (preview && preview.parsed.analysis.url === item.url && !item.subscriptionId && !item.expand) {
      this.invalidatePreview()
      if (signal.aborted) return null
      if (Date.now() < preview.expires) {
        if (preview.parsed.analysis.type === 'collection') this.collected.set(item.id, preview.thumbs)
        return preview.parsed
      }
    }
    const thumbs: [string, string][] = []
    const parsed = await this.inspect(item.url, signal, undefined, (source, referer) => {
      thumbs.push([source, referer])
      return this.deps.thumbs.register(source, referer)
    })
    if (signal.aborted) return null
    if (parsed.analysis.type === 'collection') this.collected.set(item.id, thumbs)
    return parsed
  }

  async analyze(rawUrl: string): Promise<Result<Analysis>> {
    this.invalidatePreview()
    const request = this.previewRequest
    try {
      const thumbs: [string, string][] = []
      const register = (source: string, referer: string) => {
        thumbs.push([source, referer])
        return this.deps.thumbs.register(source, referer)
      }
      const { url } = normalizeUrl(rawUrl)
      const profile = this.listable(url)
      // Yeni istek süren profil listelemesini bırakır.
      this.listing?.abort()
      this.listing = profile ? new AbortController() : undefined
      const parsed = profile
        ? await this.inspect(url, this.listing!.signal, undefined, register)
        : await this.lookup(rawUrl, undefined, undefined, undefined, register)
      const { analysis } = parsed
      if (request === this.previewRequest && !parsed.live && !parsed.upcoming &&
        (analysis.type === 'video' || (analysis.entries.length && !analysis.failedSections?.length))) {
        const ttl = profile ? PROFILE_TTL : PREVIEW_TTL
        const timer = setTimeout(() => this.invalidatePreview(), ttl)
        timer.unref?.()
        this.preview = { parsed, thumbs, expires: Date.now() + ttl, timer }
      }
      if (analysis.type === 'collection') {
        const value = this.markDownloaded(analysis)
        this.fill(analysis.url, value.entries)
        return { ok: true, value }
      }
      // Seçenek penceresinden eklenen satır bu başlık ve görselle görünür.
      this.remember(normalizeUrl(rawUrl).url, analysis)
      return { ok: true, value: { ...analysis, listUrl: normalizeUrl(rawUrl).listUrl } }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  async search(text: string): Promise<Result<CollectionEntry[]>> {
    this.searchController?.abort()
    const term = text.trim().slice(0, 200)
    if (!term) return { ok: true, value: [] }
    const controller = new AbortController()
    this.searchController = controller
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const page = this.deps.searchPage && await this.deps.searchPage(term, signal)
      if (signal.aborted) return { ok: true, value: [] }
      const info = page ?? await query(this.deps.engines, { target: `ytsearch20:${term}`, proxy: this.settings.proxy, cookieArgs: [], signal })
      if (signal.aborted) return { ok: true, value: [] }
      const { analysis } = parseInfo(info, 'https://www.youtube.com/results', this.deps.thumbs.register)
      if (analysis.type !== 'collection') return { ok: true, value: [] }
      return { ok: true, value: this.markDownloaded(analysis).entries }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    } finally {
      if (this.searchController === controller) this.searchController = undefined
    }
  }

  private apply(item: StoredDownload, parsed: ParsedInfo): void {
    const { analysis } = parsed
    item.title = analysis.title
    if (parsed.upcoming) throw new EngineError('not_started', 'Yayın henüz başlamadı')
    item.author = analysis.author
    item.videoId = parsed.videoId
    if (parsed.thumbSource) {
      item.thumb = this.deps.thumbs.register(parsed.thumbSource, item.url)
      this.keepThumb(item)
    }
    if (analysis.type === 'collection') {
      if (!analysis.entries.length) throw new EngineError('no_video', 'Liste boş')
      item.analyzed = true
      // Dosya adı tek videoya verilir; liste satırında anlamı yok.
      delete item.fileTitle
      if (item.expand) return this.expand(item, analysis, item.expand)
      item.status = 'choose'
      this.deps.store.setList(item.id, { analysis, thumbs: this.collected.get(item.id) ?? [] })
      // Kanaldaki oynatma listeleri video sayılmaz.
      const count = analysis.kind === 'channel' ? analysis.entries.filter((e) => e.section !== 'playlists').length : analysis.entries.length
      item.collection = { title: analysis.title, count, kind: analysis.kind, ...(analysis.audioOnly && { audioOnly: true }) }
      this.collected.delete(item.id)
    } else {
      item.analyzed = true
      item.live = analysis.isLive || undefined
      item.duration = analysis.duration
      item.originalLang = parsed.originalLang
      item.availableAudio = analysis.audioTracks.length ? analysis.audioTracks.map((t) => t.code) : undefined
      item.status = 'queued'
    }
  }

  private fail(item: StoredDownload, e: unknown): void {
    const failure = toFailure(e)
    item.speed = item.eta = undefined
    const attempts = item.attempts ?? 0
    // Instagram toplu indirmede doğrulama istemez, 429 verir: aynı bekletme düzeni.
    // Saati verilmiş prömiyer zaten beklenecek: saatinde yeniden çözülür.
    if (failure.code === 'not_started' && item.startAt && item.startAt > Date.now()) {
      item.status = 'queued'
      return
    }
    const slowed = failure.code === 'bot_check' || (failure.code === 'rate_limited' && item.site === 'instagram' && (!!item.group || this.listable(item.url)))
    if (slowed) this.strike(item.site)
    const tried = item.botRetried ?? 0
    if (slowed && tried < (item.group || item.expand ? BOT_RETRIES.length : 1)) {
      const wait = this.pacing.botRetryMs * BOT_RETRIES[tried]!
      item.botRetried = tried + 1
      this.later(item, wait)
      item.heldUntil = Date.now() + wait
    } else if (failure.code === 'network' && attempts < MAX_RETRIES) {
      item.attempts = attempts + 1
      this.later(item, RETRY_DELAYS[attempts]!)
    } else {
      item.status = 'error'
      item.error = failure
      this.deps.onFailed?.(toPublic(item))
      if (failure.code === 'network') this.watchNetwork()
    }
    this.deps.log(`${SITE_IDS.some((id) => id === item.site) ? item.site : 'başka site'} ${item.id}: ${failure.code} ${failure.detail}`)
  }

  private netFailed(): StoredDownload[] {
    return this.items.filter((i) => i.status === 'error' && i.error?.code === 'network' && !i.netRetried)
  }

  /** Yalnız ağ hatalı iş varken yoklanır; kopup geri gelen bağlantıda her biri bir kez denenir. */
  private watchNetwork(): void {
    const online = this.deps.online
    if (!online || this.netTimer || this.closing) return
    this.wasOffline ||= !online()
    this.netTimer = setInterval(() => {
      const targets = this.netFailed()
      const up = online()
      if (targets.length && (!up || !this.wasOffline)) {
        this.wasOffline ||= !up
        return
      }
      clearInterval(this.netTimer)
      this.netTimer = undefined
      this.wasOffline = false
      for (const item of targets) {
        item.status = 'queued'
        item.error = undefined
        item.attempts = 0
        item.netRetried = true
        this.changed(item)
      }
      this.pump()
    }, this.pacing.netPollMs)
  }

  private later(item: StoredDownload, delay: number): void {
    // Saatli satır saati gelmeden de yeniden çözülebilsin.
    item.status = item.startAt && !item.analyzed ? 'analyzing' : 'queued'
    this.waiting.set(item.id, setTimeout(() => {
      this.waiting.delete(item.id)
      this.pump()
    }, delay))
  }

  private strike(site: string): void {
    const strikes = (this.bots.get(site)?.strikes ?? 0) + 1
    this.bots.set(site, { strikes, until: Date.now() + BOT_WINDOW })
    this.next.set(`bot:${site}`, Date.now() + Math.min(BOT_DELAY_MAX, this.pacing.botDelayMs * 2 ** (strikes - 1)))
  }

  /** Hesap bağlandı ya da kullanıcı yeniden dedi: yavaşlatma kalkar. */
  private unthrottleNow(sites: string[]): void {
    for (const site of sites) {
      this.bots.delete(site)
      this.next.delete(`bot:${site}`)
    }
    for (const item of this.items.filter((i) => i.heldUntil && sites.includes(i.site))) {
      clearTimeout(this.waiting.get(item.id))
      this.waiting.delete(item.id)
      delete item.heldUntil
      this.changed(item)
    }
  }

  invalidatePreview(): void {
    clearTimeout(this.preview?.timer)
    this.preview = undefined
    this.previewRequest++
  }

  unthrottle(sites: string[]): void {
    this.invalidatePreview()
    // Açılışta (vekil uygulanmadan) kuyruğu yürütmesin: yalnız yavaşlatılan site varsa.
    if (!sites.some((s) => this.bots.has(s))) return
    this.unthrottleNow(sites)
    this.pump()
  }

  /**
   * Toplu işlerde tempo: bot denetimi veren sitede tek iş ve artan bekleme, YouTube ve Instagram gruplarında küçük rastgele ara.
   * Başlayabiliyorsa true; yerini ayırır.
   */
  private admit(item: StoredDownload): boolean {
    const now = Date.now()
    const bot = this.bots.get(item.site)
    if (bot && bot.until < now) this.bots.delete(item.site)
    const throttled = this.bots.has(item.site)
    if (throttled) {
      const busy = [...this.jobs.values(), ...this.analyses.values()].some((r) => r.site === item.site)
      if (busy) {
        if (!item.heldUntil || item.heldUntil <= now) this.hold(item, Math.max(this.next.get(`bot:${item.site}`) ?? 0, now + this.pacing.botDelayMs))
        return false
      }
    }
    const group = item.group?.id ?? (item.expand ? 'expand' : undefined)
    const key = throttled ? `bot:${item.site}` : (item.site === 'youtube' || item.site === 'instagram') && group ? `batch:${group}` : undefined
    if (!key) return true
    const [min, max] = this.pacing.batchMs
    let at = this.next.get(key) ?? 0
    // Saat geri alınmışsa bekleyiş konabilecek en uzun aradan büyük görünür: eski saatin sırası unutulur.
    if (at - now > (throttled ? BOT_DELAY_MAX : max)) at = 0
    if (at > now) {
      if (throttled) this.hold(item, at)
      this.wakeAt(at)
      return false
    }
    const delay = throttled
      ? Math.min(BOT_DELAY_MAX, this.pacing.botDelayMs * 2 ** (this.bots.get(item.site)!.strikes - 1))
      : min + Math.random() * (max - min)
    this.next.set(key, now + delay)
    return true
  }

  /** Bilerek bekletilen iş "sırada" görünür ve ne zamana kadar beklediğini söyler. */
  private hold(item: StoredDownload, until: number): void {
    if (item.status === 'queued' && item.heldUntil === until) return
    item.status = 'queued'
    item.heldUntil = until
    this.changed(item)
  }

  private wakeAt(at: number): void {
    if (this.wake && this.wakeTime <= at) return
    clearTimeout(this.wake)
    this.wakeTime = at
    this.wake = setTimeout(() => {
      this.wake = undefined
      this.pump()
    }, Math.max(1, at - Date.now()))
  }

  private start(map: Map<string, Running>, item: StoredDownload, work: (signal: AbortSignal) => Promise<void>): void {
    const controller = new AbortController()
    delete item.heldUntil
    const done = Promise.resolve()
      .then(() => work(controller.signal))
      .catch((e: unknown) => {
        if (!controller.signal.aborted && !this.closing) this.fail(item, e)
      })
      .finally(() => {
        map.delete(item.id)
        if (this.closing) return
        if (this.find(item.id) && !controller.signal.aborted) this.changed(item)
        else this.deps.onActivity()
        this.pump()
      })
    map.set(item.id, { controller, done, site: item.site })
  }

  pump(): void {
    if (this.closing) return
    const now = Date.now()
    for (const item of this.items) {
      if (!item.startAt || item.startAt > now) continue
      delete item.startAt
      // Saatinden önceki çözümleme ağ yüzünden düştüyse iş yine saatinde denenir.
      if (item.status === 'error' && item.error?.code === 'network') {
        item.status = 'queued'
        item.error = undefined
        item.attempts = 0
      }
      this.changed(item)
    }
    const free = (i: StoredDownload) => !this.jobs.has(i.id) && !this.analyses.has(i.id) && !this.waiting.has(i.id) && !this.removing.has(i.id)
    for (const item of this.items) {
      if (this.analyses.size >= ANALYSIS_LIMIT) break
      if (item.status !== 'analyzing' || !free(item)) continue
      // Profil listeleri tek tek: içe aktarılan uzun bir liste hesabı kısıtlatmasın.
      if (this.listable(item.url) && this.items.some((i) => this.analyses.has(i.id) && this.listable(i.url))) continue
      if (!this.admit(item)) continue
      this.start(this.analyses, item, async (signal) => {
        const parsed = await this.resolve(item, signal)
        if (parsed) this.apply(item, parsed)
      })
    }
    for (const item of this.items) {
      if (this.jobs.size >= this.settings.concurrent) break
      // Saati gelmemiş satır yuva tutmaz, arkasındakini de bekletmez.
      if (item.status !== 'queued' || item.startAt || !free(item) || !this.admit(item)) continue
      this.start(this.jobs, item, (signal) => this.job(item, signal))
    }
    this.setAlarm()
    this.deps.onActivity()
  }

  private setAlarm(): void {
    clearTimeout(this.alarm)
    this.alarm = undefined
    const next = this.items.reduce((min, i) => Math.min(min, i.startAt ?? Infinity), Infinity)
    if (next === Infinity) return
    this.alarm = setTimeout(() => this.pump(), Math.min(CLOCK_POLL, Math.max(1, next - Date.now())))
  }

  private async job(item: StoredDownload, signal: AbortSignal): Promise<void> {
    item.status = item.analyzed ? 'downloading' : 'analyzing'
    item.error = undefined
    this.changed(item)
    const lease = await this.lease(item.url, signal)
    try {
      if (!item.analyzed) {
        const parsed = await this.resolve(item, signal)
        if (!parsed) return
        if (item.subscriptionId && (parsed.upcoming || parsed.live)) {
          this.drop([item.id])
          if (parsed.videoId) this.deps.onNotReady(item.subscriptionId, parsed.videoId)
          return
        }
        this.apply(item, parsed)
        // Liste: seçim bekler ya da yerine videoları gelmiştir.
        if (parsed.analysis.type === 'collection') return
        item.status = 'downloading'
        this.changed(item)
      }
      const pending = this.items.filter((i) => (i.status === 'queued' && !i.startAt) || i.status === 'downloading').length
      const limit = this.settings.speedLimitKBps
      const via = limit > 0 ? await this.deps.throttle?.route(this.settings.proxy) : undefined
      if (limit <= 0) this.direct.add(item.id)
      const result = await download(this.deps.engines, {
        id: item.id,
        url: item.url,
        title: item.fileTitle ?? item.title,
        // Kullanıcının verdiği ada kanal ya da tarih eklenmez.
        naming: item.fileTitle ? { pattern: 'title' } : { pattern: this.settings.fileName, author: item.author && stripTopic(item.author), prefix: item.naming?.prefix },
        videoId: item.videoId,
        preset: presetFor(item, this.settings.language),
        clip: item.clip,
        duration: item.duration,
        folder: item.folder,
        context: { originalLang: item.originalLang, availableAudio: item.availableAudio, live: item.live, mp4Only: item.site === 'x', album: item.naming?.album },
        // Toplam sınırı yerel vekil uygular; kullanamadığı vekil türünde iş başına bölünür.
        rateKBps: via ? 0 : perJobRate(limit, this.settings.concurrent, pending),
        proxy: via ?? this.settings.proxy,
        cookieArgs: lease.args,
        signal,
        log: this.deps.log,
        onProgress: (state) => {
          if (signal.aborted) return
          item.status = 'downloading'
          item.progress = state.fraction === null ? item.progress : Math.max(item.progress ?? 0, state.fraction)
          item.bytesDone = state.bytesDone || item.bytesDone
          item.bytesTotal = state.bytesTotal ?? item.bytesTotal
          item.speed = state.speed
          item.eta = state.eta
          this.progressed(item)
        },
        onProcessing: () => {
          if (signal.aborted || item.status === 'processing') return
          item.status = 'processing'
          item.speed = item.eta = undefined
          this.changed(item)
        }
      })
      // İş bitip dosya taşındıysa geç gelen duraklatma sonucu geçersiz kılmaz.
      item.status = 'done'
      item.progress = 1
      item.speed = item.eta = undefined
      item.filePath = result.files[0]
      item.missing = undefined
      item.files = [...result.files, ...result.extras]
      item.media = result.media
      item.warnings = result.warnings.length ? result.warnings : undefined
      item.bytesDone = item.bytesTotal = result.bytes
      const redownload = !!item.finishedAt
      item.finishedAt = Date.now()
      // Yeni inen dosyada "indirme sonrası" düzenleme henüz yapılmadı.
      item.thenDone = undefined
      this.bots.delete(item.site)
      item.botRetried = 0
      this.writePlaylist(item)
      // Kesit, videonun tamamı inmiş sayılmaz.
      if (this.settings.keepHistory && !item.clip) {
        this.deps.history?.remember(item.url, item.title, item.preset.kind, item.finishedAt)
        // Kapanırken biten iş beklemez.
        if (this.closing) this.deps.history?.flush()
      }
      const subscription = this.deps.store.state.subscriptions.find((s) => s.id === item.subscriptionId)
      if (subscription && !redownload) {
        subscription.downloadedCount++
        this.deps.emit({ type: 'subscription', item: toPublicSub(subscription) })
      }
      if (signal.aborted) this.changed(item)
      this.deps.onFinished(toPublic(item))
      void this.runThen(item)
    } finally {
      this.direct.delete(item.id)
      await lease.done()
    }
  }

  private runThen(item: StoredDownload): Promise<void> | undefined {
    const { after } = this.deps
    if (!after || !item.then || item.thenDone || item.status !== 'done' || this.following.has(item.id)) return
    this.following.add(item.id)
    return after(item.id, item.then)
      .then(() => {
        item.thenDone = true
        // Bu arada silinen satır listeye geri gelmesin.
        if (this.items.includes(item)) this.changed(item)
      })
      .catch((e: unknown) => this.deps.log(`indirme sonrası düzenleme: ${toFailure(e).detail}`))
      .finally(() => {
        this.following.delete(item.id)
        if (!this.closing) this.deps.onActivity()
      })
  }

  /** Önceki oturumda bitmiş ama düzenlemesi sonuçlanmamış indirmeler; açılış yükü binmesin diye sırayla. */
  async resumeThen(): Promise<void> {
    for (const item of [...this.items]) {
      if (this.items.includes(item) && item.filePath && existsSync(item.filePath)) await this.runThen(item)
    }
  }

  /** Sınır sonradan açıldıysa sınırsız süren indirmeler kaldıkları yerden yeniden başlar. */
  applyLimit(): void {
    if (this.settings.speedLimitKBps <= 0) return
    for (const id of this.direct) {
      const item = this.find(id)
      if (item?.status !== 'downloading') continue
      this.direct.delete(id)
      void this.stop(id).then(() => {
        // Bu arada duraklatıldıysa ya da kaldırıldıysa dokunulmaz.
        if (this.find(id)?.status !== 'downloading') return
        item.status = 'queued'
        item.speed = item.eta = undefined
        this.changed(item)
        this.pump()
      })
    }
  }

  collection(id: string): Result<CollectionAnalysis> {
    const analysis = this.deps.store.list(id)
    if (!analysis) return { ok: false, error: { code: 'unavailable', detail: 'Liste bulunamadı' } }
    const value = this.markDownloaded(analysis)
    this.fill(analysis.url, value.entries, id)
    return { ok: true, value }
  }

  /** Yalnız alınamayan sekmeleri yeniden sorgular; gelenler saklanan listeye eklenir. */
  async retrySections(id: string): Promise<Result<CollectionAnalysis>> {
    const failed = this.deps.store.list(id)?.failedSections
    if (!failed?.length) return this.collection(id)
    const thumbs: [string, string][] = []
    try {
      const { analysis: extra } = await this.inspect(this.deps.store.list(id)!.url, undefined, undefined, (source, referer) => {
        thumbs.push([source, referer])
        return this.deps.thumbs.register(source, referer)
      }, failed, true)
      // Sorgu sürerken satır kaldırılmış ya da seçim yapılmış olabilir.
      const pending = this.deps.store.list(id)
      const item = this.find(id)
      if (!pending || item?.status !== 'choose' || extra.type !== 'collection') return this.collection(id)
      const known = new Set(pending.entries.map((e) => e.id))
      const all = [...pending.entries, ...extra.entries.filter((e) => !known.has(e.id))]
      const entries = SECTIONS.flatMap((s) => all.filter((e) => e.section === s))
      const analysis = { ...pending, entries, sections: SECTIONS.filter((s) => entries.some((e) => e.section === s)), failedSections: extra.failedSections }
      this.deps.store.setList(id, { analysis, thumbs: [...(this.deps.store.listThumbs(id) ?? []), ...thumbs] })
      item.collection = { ...item.collection!, count: entries.filter((e) => e.section !== 'playlists').length }
      this.changed(item)
      return this.collection(id)
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  chooseEntries(id: string, choice: CollectionChoice): Result<AddResult> {
    const item = this.find(id)
    const analysis = this.deps.store.list(id)
    if (!item || !analysis || item.status !== 'choose') return { ok: false, error: { code: 'unavailable', detail: 'Liste bulunamadı' } }
    const chosen = selectEntries(analysis, choice)
    // Satır yerinde kalır: seçim sessizce kaybolmasın.
    if (!chosen.length) return { ok: false, error: { code: 'unavailable', detail: 'Seçilenler listede yok' } }
    const preset = choice.preset ? toPreset(choice.preset, item.preset) : item.preset
    const folder = absolutePath(choice.folder) ? choice.folder : item.baseFolder ?? this.settings.folder
    this.drop([item.id])
    const entries = chosen.map((c) => this.recall(c.entry))
    const result = this.addEntries(entries, {
      then: item.then,
      preset,
      folder,
      collectionTitle: analysis.title,
      group: { id: newId(), title: analysis.title, kind: analysis.kind, url: analysis.url },
      numbered: choice.numbered,
      asAlbum: choice.asAlbum,
      chosen: new Map(chosen.map((c) => [c.entry.id, c])),
      startAt: item.startAt,
      albumArtist: albumArtist(chosen.map((c) => c.entry.author), analysis.author),
      // Elle seçilen öğe, daha önce inmiş olsa da indirilir; "tümü" kopyaları atlar.
      allowDuplicate: Array.isArray(choice.entryIds)
    })
    // Seçilmeyenler artık gerekmiyor; seçilen satırlar adlarını beklerken de alsın.
    this.fill(analysis.url, entries)
    return { ok: true, value: result }
  }

  /** Çözülen oynatma listesi satırının yerine videolarını koyar. */
  private expand(row: StoredDownload, analysis: CollectionAnalysis, options: Expand): void {
    this.collected.delete(row.id)
    this.drop([row.id])
    const nest = this.settings.subfolderPerCollection
    const folder = nest ? join(options.folder, safeName(analysis.title, 60, 'liste')) : options.folder
    this.addEntries(analysis.entries, {
      then: row.then,
      preset: row.preset,
      // Klasör burada tam olarak belirlendi; alt klasör yeniden eklenmez.
      folder,
      exact: true,
      collectionTitle: analysis.title,
      group: { id: newId(), title: analysis.title, kind: analysis.kind, url: analysis.url },
      numbered: options.numbered,
      asAlbum: options.asAlbum,
      albumArtist: albumArtist(analysis.entries.map((e) => e.author), analysis.author),
      subscriptionId: options.subscriptionId,
      startAt: row.startAt
    })
  }

  /** Albüm grubunun çalma listesini biten parçalarla yeniden yazar. */
  /** Grup başına tek, gecikmeli yazım: her biten parçada bütün grubu diskte aramak O(n²) olurdu. */
  private writePlaylist(item: StoredDownload): void {
    const { group, folder } = item
    const album = item.naming?.album
    if (!group || !album) return
    this.playlists.set(`${group.id}|${folder}`, { folder, title: album.title, groupId: group.id })
    // Kapanırken biten iş beklemez.
    if (this.closing) this.flushPlaylists()
    else this.playlistTimer ??= setTimeout(() => this.flushPlaylists(), PLAYLIST_DELAY)
  }

  private flushPlaylists(): void {
    clearTimeout(this.playlistTimer)
    this.playlistTimer = undefined
    for (const { folder, title, groupId } of this.playlists.values()) {
      const tracks = this.items
        .filter((i) => i.group?.id === groupId && i.folder === folder && i.status === 'done' && i.filePath && existsSync(i.filePath))
        .map((i) => ({ order: i.naming?.album?.track ?? 0, file: i.filePath!, duration: i.duration, title: i.author ? `${stripTopic(i.author)} - ${i.title}` : i.title }))
      try {
        if (existsSync(folder)) writeM3u8(folder, title, groupId, tracks)
      } catch (e) {
        this.deps.log(`çalma listesi yazılamadı ${groupId}: ${(e as NodeJS.ErrnoException).code ?? 'hata'}`)
      }
    }
    this.playlists.clear()
  }

  /** İlk `await`ten önce, eşzamanlı: bekleyen deneme ve süren iş hemen iptal edilir. */
  private abort(id: string): Running | undefined {
    clearTimeout(this.waiting.get(id))
    this.waiting.delete(id)
    const running = this.jobs.get(id) ?? this.analyses.get(id)
    running?.controller.abort()
    return running
  }

  private async stop(id: string): Promise<void> {
    await this.abort(id)?.done
  }

  /** Süren işlerin son adımları (ölçüm, taşıma) bitince çözülür. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.jobs.values(), ...this.analyses.values()].map((r) => r.done))
  }

  async pause(ids: string[]): Promise<void> {
    const targets = this.items.filter((i) => ids.includes(i.id) && ['analyzing', 'queued', 'downloading', 'processing'].includes(i.status))
    // Önce hepsini işaretle: biri dururken sıradaki başlamasın.
    for (const item of targets) item.status = 'paused'
    await Promise.all(targets.map(async (item) => {
      await this.stop(item.id)
      // stop() sürerken devam etme istenmiş olabilir; son durumu koru.
      if (this.find(item.id) !== item || item.status !== 'paused') return
      item.speed = item.eta = undefined
      this.changed(item)
    }))
    this.pump()
  }

  resume(ids: string[], from: Download['status'] = 'paused'): void {
    for (const item of this.items.filter((i) => ids.includes(i.id) && i.status === from)) {
      item.status = 'queued'
      item.error = undefined
      item.attempts = 0
      item.botRetried = 0
      item.netRetried = false
      this.changed(item)
    }
    this.pump()
  }

  retry(ids: string[]): void {
    const targets = this.items.filter((i) => ids.includes(i.id))
    this.unthrottleNow(targets.filter((i) => i.status === 'error').map((i) => i.site))
    for (const item of targets) {
      // Yeniden dene "şimdi" demektir.
      if (item.status === 'error') delete item.startAt
      const present = !!item.filePath && existsSync(item.filePath)
      if (item.status === 'error' && present) {
        // Silinemediği için kalan kayıt: dosya yerinde, yeniden indirmeye gerek yok.
        item.status = 'done'
        item.error = undefined
        this.changed(item)
      } else if (item.status === 'done' && !present) {
        item.status = 'queued'
        item.progress = null
        item.attempts = 0
        item.botRetried = 0
        item.netRetried = false
        item.filePath = item.files = item.media = item.warnings = item.bytesDone = item.bytesTotal = item.missing = undefined
        this.changed(item)
      }
    }
    this.resume(ids, 'error')
  }

  private drop(ids: string[]): void {
    this.deps.store.state.downloads = this.items.filter((i) => !ids.includes(i.id))
    if (this.filling?.owner && ids.includes(this.filling.owner)) this.filling.controller.abort()
    for (const id of ids) {
      clearTimeout(this.emitted.get(id)?.timer)
      this.emitted.delete(id)
      this.deps.store.dropList(id)
    }
    this.deps.store.save()
    this.deps.emit({ type: 'download-removed', ids })
  }

  async remove(ids: string[], deleteFiles: boolean): Promise<void> {
    const targets = this.items.filter((i) => ids.includes(i.id))
    // Hepsi birden iptal edilir: sırasını bekleyen bir liste açılımı "tümünü kaldır"dan sonra video eklemesin.
    for (const item of targets) {
      // Silme sürerken "sürdür" gelse de yeni iş başlamaz.
      this.removing.add(item.id)
      item.status = 'paused'
      this.abort(item.id)
    }
    const gone: string[] = []
    try {
      await this.deps.dropEdits?.(targets.map((i) => i.id))
      for (const item of targets) {
        await this.stop(item.id)
        await removeWorkDir(item.folder, item.id)
        const left = deleteFiles ? await this.trashFiles(item) : []
        // Aynı satır için ikinci bir kaldırma onu çoktan düşürmüş olabilir; listeye geri yayınlanmaz.
        if (!this.items.includes(item)) continue
        if (!left.length) {
          gone.push(item.id)
          continue
        }
        item.files = left
        item.status = 'error'
        item.error = { code: 'file_access', detail: `Dosya silinemedi: ${basename(left[0]!)}` }
        this.changed(item)
      }
    } finally {
      for (const item of targets) this.removing.delete(item.id)
    }
    if (gone.length) this.drop(gone)
    // Silinen parçalar çalma listesinden de çıkar.
    if (deleteFiles) for (const item of targets) this.writePlaylist(item)
    this.pump()
  }

  /** Geri Dönüşüm Kutusu'na taşır; taşınamayanları döndürür. */
  private async trashFiles(item: StoredDownload): Promise<string[]> {
    const left: string[] = []
    for (const file of item.files ?? []) {
      if (!existsSync(file)) continue
      await this.deps.trash(file).catch((e: unknown) => {
        this.deps.log(`silinemedi ${item.id}: ${(e as NodeJS.ErrnoException).code ?? 'hata'}`)
        left.push(file)
      })
    }
    return left
  }

  /**
   * Listede artık olmayan satırlardan kalan yarım indirmeleri siler. Yalnız bildiğimiz klasörlerin
   * .videofly-temp dizinine ve bizim kimlik biçimimizdeki alt dizinlere dokunur.
   */
  async sweepTemp(): Promise<void> {
    // Durum dosyası okunamadıysa hangi parçaların sahipsiz olduğu bilinemez.
    if (!this.deps.store.healthy) return
    const { state } = this.deps.store
    const folders = new Set([
      state.settings.folder,
      ...state.subscriptions.map((s) => s.folder),
      ...this.items.flatMap((i) => [i.folder, i.baseFolder, i.group?.folder, i.expand?.folder])
    ].filter((f): f is string => !!f))
    for (const folder of folders) {
      try {
        // Bağlantı (junction) ise izlenmez.
        if (!(await lstat(join(folder, TEMP_DIR))).isDirectory()) continue
        for (const entry of await readdir(join(folder, TEMP_DIR), { withFileTypes: true })) {
          if (entry.isDirectory() && ITEM_ID.test(entry.name) && !this.find(entry.name)) await removeWorkDir(folder, entry.name)
        }
        await rmdir(join(folder, TEMP_DIR)).catch(() => undefined)
      } catch {
        // Klasör yok ya da erişilemiyor.
      }
    }
  }

  /** Kapanış: durumlar olduğu gibi kalır ki açılışta sıraya dönsün. */
  shutdown(): void {
    this.closing = true
    this.invalidatePreview()
    this.quit.abort()
    clearInterval(this.netTimer)
    this.filling?.controller.abort()
    this.flushPlaylists()
    this.deps.history?.flush()
    clearTimeout(this.wake)
    clearTimeout(this.alarm)
    for (const timer of this.waiting.values()) clearTimeout(timer)
    for (const { controller } of [...this.jobs.values(), ...this.analyses.values()]) controller.abort()
  }
}
