import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { CollectionAnalysis, Download, EditSteps, Section, Settings, Subscription, WatchedChannel } from '@shared/types'
import { toSteps } from './edits'
import { safeName, truncate } from './lib/filenames'
import { toSections } from './lib/lists'
import { channelRoot, isChannelUrl } from './lib/urls'
import { applySettings, isObject, toCount, toFilter } from './settings'

export const SCHEMA_VERSION = 1

/** Saat en çok bu kadar ileri verilebilir. */
export const START_MAX = 30 * 24 * 60 * 60_000

/** Kullanıcının verdiği dosya adı: denetim karakterleri atılır; ada çevrilemeyen yok sayılır. */
export function toFileTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  const title = truncate(clean, 150).trim()
  return safeName(title, 150, '') ? title : undefined
}

/** Arayüze gönderilmeyen alanlar. */
export interface Internal {
  videoId?: string
  analyzed?: boolean
  originalLang?: string
  availableAudio?: string[]
  /** Çözümlendiğinde yayındaydı: istenirse baştan kaydedilir. */
  live?: boolean
  collectionTitle?: string
  /** Albüm ve numaralı ad bilgisi. */
  naming?: Naming
  /** Seçilen oynatma listesi: çözülünce satır yerine videoları gelir. */
  expand?: Expand
  /** Kullanıcının verdiği temel klasör (site/liste alt klasörleri olmadan). */
  baseFolder?: string
  /** Bot denetiminden sonra kendiliğinden kaç kez yeniden denendi. */
  botRetried?: number
  thumbSource?: string
  /** Gönderideki bütün dosyalar ve yan dosyalar (silme için). */
  files?: string[]
  attempts?: number
  /** Ağ geri gelince yapılan tek deneme kullanıldı. */
  netRetried?: boolean
  /** İndirme bitince uygulanacak düzenleme. */
  then?: EditSteps
  /** Düzenleme sonuçlandı: bir daha çalışmaz. */
  thenDone?: boolean
}
export interface Naming {
  prefix?: string
  album?: { title: string; track: number; total: number; artist?: string }
}
export interface Expand { folder: string; numbered?: boolean; asAlbum?: boolean; subscriptionId?: string }
export type StoredDownload = Download & Internal
export type StoredSubscription = Subscription & {
  seen: string[]
  /** Yeni eklenen sekmeler: var olan içerikleri indirilmeden görülmüş sayılır. */
  unprimed?: Section[]
  /** Yedekten geldi ve görülenler listesi boş: ilk denetim var olanları indirmeden işaretler. */
  primeAll?: boolean
}
/** İzlenen kanalın durum dosyasındaki kaydı; videolar ve örnekler research.json'da. */
export type StoredWatch = Pick<WatchedChannel, 'id' | 'url' | 'title' | 'addedAt' | 'checkedAt' | 'error'>

export const WATCH_LIMIT = 25
export const CHANNEL_ID = /^UC[\w-]{22}$/
export const channelLink = (id: string) => `https://www.youtube.com/channel/${id}`

/** Diskten ya da yedekten gelen liste: kimlik doğrulanır, adres kimlikten yeniden kurulur. */
export function toWatched(list: unknown): StoredWatch[] {
  const found = new Map<string, StoredWatch>()
  for (const raw of Array.isArray(list) ? list : []) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !CHANNEL_ID.test(raw.id) || found.has(raw.id)) continue
    const error = isObject(raw.error) && typeof raw.error.code === 'string' && typeof raw.error.detail === 'string'
      ? (raw.error as unknown as StoredWatch['error'])
      : undefined
    found.set(raw.id, {
      id: raw.id,
      url: channelLink(raw.id),
      title: typeof raw.title === 'string' && raw.title ? raw.title.slice(0, 200) : raw.id,
      addedAt: typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt) ? raw.addedAt : 0,
      checkedAt: typeof raw.checkedAt === 'number' && Number.isFinite(raw.checkedAt) ? raw.checkedAt : undefined,
      error
    })
  }
  return [...found.values()].slice(0, WATCH_LIMIT)
}

/** Seçim bekleyen listenin içeriği; durum dosyasına değil kendi dosyasına bir kez yazılır. */
export interface PendingList {
  analysis: CollectionAnalysis
  /** Küçük görsellerin kaynakları (yeniden açılışta kaydedilir). */
  thumbs: [url: string, referer: string][]
}

export interface State {
  version: number
  settings: Settings
  downloads: StoredDownload[]
  subscriptions: StoredSubscription[]
  engineCheckedAt: number
  watched: StoredWatch[]
}

export function toPublic(item: StoredDownload): Download {
  const { videoId: _v, analyzed: _a, originalLang: _o, availableAudio: _av, live: _l, collectionTitle: _c, naming: _nm, expand: _e, baseFolder: _b, botRetried: _br, thumbSource: _t, files: _f, attempts: _n, netRetried: _r, then, thenDone, ...rest } = item
  // Yalnız sırada beklerken anlamlı.
  if (rest.status !== 'queued') delete rest.heldUntil
  // Hata alan satır saat beklemiyor görünür; ağ denemesi için saat kayıtta kalır.
  if (rest.status === 'error') delete rest.startAt
  return then && !thenDone && !rest.missing ? { ...rest, editPending: true } : rest
}

export function toPublicSub({ seen: _seen, unprimed: _unprimed, primeAll: _primeAll, ...rest }: StoredSubscription): Subscription {
  return rest
}

function readState(file: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isObject(data) && typeof data.version === 'number' && isObject(data.settings) ? data : null
  } catch {
    return null
  }
}

/** Kapanışta yarım kalan işler yeniden sıraya girer. */
function revive(item: StoredDownload): StoredDownload {
  const status = item.status === 'downloading' || item.status === 'processing' ? 'queued'
    // Takip videosu indirme yolundan geçer: canlı ve yayınlanmamış denetimi yalnız orada.
    : item.status === 'analyzing' ? (item.analyzed || (item.subscriptionId && !item.expand) ? 'queued' : 'analyzing')
    : item.status
  // Geçmiş saat kalır: açılışta hemen başlar.
  const startAt = typeof item.startAt === 'number' && item.startAt > 0 && item.startAt <= Date.now() + START_MAX ? item.startAt : undefined
  return { ...item, status, startAt, fileTitle: toFileTitle(item.fileTitle), then: toSteps(item.then), thenDone: item.thenDone === true || undefined, speed: undefined, eta: undefined, attempts: 0, botRetried: 0, heldUntil: undefined }
}

/** Sekme bilgisi olmayan eski takipler: o gün neyi izliyorsa onu izlemeyi sürdürür. */
export function migrateSub(sub: StoredSubscription): StoredSubscription {
  const kind = sub.kind === 'channel' || sub.kind === 'playlist' ? sub.kind : isChannelUrl(sub.url) ? 'channel' : 'playlist'
  const root = kind === 'channel' ? channelRoot(sub.url) : null
  const sections = root ? toSections(sub.sections) : []
  return {
    ...sub, kind, checking: false, filter: toFilter(sub.filter), skippedCount: toCount(sub.skippedCount), seen: Array.isArray(sub.seen) ? sub.seen : [],
    sections: root ? (sections.length ? sections : [root.tab ?? 'videos']) : undefined
  }
}

/** Kimlik klasör ve dosya adı olur: ".." gibi bir değer çalışma klasörünün dışını sildirebilirdi. */
const SAFE_ID = /^[\w-]+$/

const RETRY_MS = 30_000

export class Store {
  readonly state: State
  private timer: NodeJS.Timeout | undefined
  /** Durum okunabildi mi (ya da en az bir kez yazıldı mı). */
  healthy: boolean
  private readonly lists = new Map<string, PendingList>()

  constructor(private readonly file: string, defaults: Settings, private readonly delayMs = 500) {
    const main = readState(file)
    const data = main ?? readState(`${file}.bak`)
    this.healthy = !!main
    // Bozuk dosyayı incelenebilsin diye sakla.
    if (!main && existsSync(file)) {
      try {
        copyFileSync(file, `${file}.corrupt`)
      } catch (e) {
        // Dolu disk: kopya alınamadı diye uygulama açılmaz kalmasın.
        console.error('bozuk durum saklanamadı', e instanceof Error ? e.message : e)
      }
    }
    const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter((x) => isObject(x) && typeof x.id === 'string' && SAFE_ID.test(x.id) && typeof x.url === 'string') as T[]) : [])
    this.state = {
      version: SCHEMA_VERSION,
      settings: applySettings(defaults, data?.settings),
      downloads: list<StoredDownload>(data?.downloads).map(revive),
      subscriptions: list<StoredSubscription>(data?.subscriptions).map(migrateSub),
      engineCheckedAt: typeof data?.engineCheckedAt === 'number' ? data.engineCheckedAt : 0,
      watched: toWatched(data?.watched)
    }
    this.adoptLists()
  }

  private listFile(id: string): string {
    return join(dirname(this.file), 'lists', `${id.replace(/[^\w-]/g, '')}.json`)
  }

  setList(id: string, value: PendingList): void {
    this.lists.set(id, value)
    try {
      mkdirSync(dirname(this.listFile(id)), { recursive: true })
      writeFileSync(this.listFile(id), JSON.stringify(value), 'utf8')
    } catch (e) {
      console.error('liste yazılamadı', e instanceof Error ? e.message : e)
    }
  }

  list(id: string): CollectionAnalysis | undefined {
    return this.lists.get(id)?.analysis
  }

  listThumbs(id: string): PendingList['thumbs'] | undefined {
    return this.lists.get(id)?.thumbs
  }

  thumbSources(): [url: string, referer: string][] {
    return [...this.lists.values()].flatMap((l) => l.thumbs)
  }

  dropList(id: string): void {
    if (this.lists.delete(id)) this.deleteFile(this.listFile(id))
  }

  /** Virüs tarayıcısının kilitlediği dosya satır kaldırmayı ya da açılışı yarıda kesmesin; sonraki açılışta yeniden denenir. */
  private deleteFile(path: string): void {
    try {
      rmSync(path, { force: true })
    } catch (e) {
      console.error('dosya silinemedi', e instanceof Error ? e.message : e)
    }
  }

  /** Listeleri yükler, eski durum dosyasındakileri taşır, sahipsiz dosyaları siler. */
  private adoptLists(): void {
    for (const item of this.state.downloads) {
      const legacy = (item as StoredDownload & { pending?: CollectionAnalysis }).pending
      delete (item as { pending?: unknown }).pending
      if (item.status !== 'choose') continue
      if (legacy && Array.isArray(legacy.entries)) {
        this.setList(item.id, { analysis: legacy, thumbs: [] })
        continue
      }
      try {
        const value = JSON.parse(readFileSync(this.listFile(item.id), 'utf8')) as PendingList
        if (!Array.isArray(value.analysis.entries)) throw new Error('bozuk')
        this.lists.set(item.id, value)
      } catch {
        // İçerik yoksa bağlantı yeniden çözülür.
        item.status = 'analyzing'
        item.analyzed = false
        item.collection = undefined
      }
    }
    const dir = join(dirname(this.file), 'lists')
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir)) {
      if (!this.lists.has(name.replace(/\.json$/, ''))) this.deleteFile(join(dir, name))
    }
  }

  private retrying = false

  save(): void {
    // Bekleyen yeniden deneme yeni değişikliği geciktirmesin.
    if (this.retrying) clearTimeout(this.timer)
    else if (this.timer) return
    this.retrying = false
    this.timer = setTimeout(() => this.flush(), this.delayMs)
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.retrying = false
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const temp = `${this.file}.tmp`
      writeFileSync(temp, JSON.stringify(this.state), { encoding: 'utf8', flush: true })
      // Yedek yalnız sağlam dosyadan alınır; bozuk dosya iyi yedeği ezmesin.
      if (this.healthy && existsSync(this.file)) {
        try {
          copyFileSync(this.file, `${this.file}.bak`)
        } catch (e) {
          // Yedek alınamasa da yeni durum yazılır.
          console.error('durum yedeklenemedi', e instanceof Error ? e.message : e)
        }
      }
      renameSync(temp, this.file)
      this.healthy = true
    } catch (e) {
      console.error('durum yazılamadı', e instanceof Error ? e.message : e)
      // Disk dolu ya da dosya kilitliydi: yeni değişiklik beklenmeden yeniden denenir.
      this.retrying = true
      this.timer = setTimeout(() => this.flush(), RETRY_MS)
      this.timer.unref?.()
    }
  }
}
