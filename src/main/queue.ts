import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import type {
  AddRequest, AddResult, Analysis, AppEvent, CollectionAnalysis, CollectionEntry, Download, Preset, Result
} from '@shared/types'
import { perJobRate } from './engine/args'
import { download, removeWorkDir } from './engine/download'
import { EngineError, toFailure } from './engine/errors'
import { parseInfo, type ParsedInfo, type RawInfo } from './engine/info'
import type { Engines } from './engine/paths'
import { query } from './engine/ytdlp'
import { safeName } from './lib/filenames'
import { extractUrls, normalizeUrl, parseHttpUrl, siteOf } from './lib/urls'
import { absolutePath, toClip, toPreset } from './settings'
import { toPublic, type Store, type StoredDownload } from './store'

export interface CookieLease { args: string[]; done: () => Promise<void> }

export interface QueueDeps {
  store: Store
  engines: Engines
  emit: (event: AppEvent) => void
  cookies: (url: string) => Promise<CookieLease>
  thumbs: { register: (url: string, referer: string) => string; prefetch: (url: string) => void }
  onFinished: (item: Download) => void
  onActivity: () => void
  /** Takipten gelen video henüz yayınlanmamış ya da canlı. */
  onNotReady: (subscriptionId: string, videoId: string) => void
  trash: (file: string) => Promise<void>
  log: (message: string) => void
}

export interface EntryOptions {
  preset: Preset
  folder: string
  subscriptionId?: string
  collectionTitle?: string
  allowDuplicate?: boolean
}

const ANALYSIS_LIMIT = 3
const MAX_RETRIES = 3
const RETRY_DELAYS = [3_000, 10_000, 30_000]
const EMIT_INTERVAL = 200
const MAX_ADD = 5000

const newId = () => randomBytes(5).toString('hex')

interface Running { controller: AbortController; done: Promise<void> }

export class Queue {
  private jobs = new Map<string, Running>()
  private analyses = new Map<string, Running>()
  private waiting = new Map<string, NodeJS.Timeout>()
  private emitted = new Map<string, { at: number; timer?: NodeJS.Timeout }>()
  private closing = false

  constructor(private readonly deps: QueueDeps) {}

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
      if (item.status === 'done' && item.filePath) view.missing = !existsSync(item.filePath)
      return view
    })
  }

  activity(): { active: number; progress: number | null } {
    const values = [...this.jobs.keys()].map((id) => this.find(id)?.progress ?? 0)
    return { active: values.length, progress: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null }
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
    if (wait <= 0) return send()
    slot.timer = setTimeout(() => {
      if (this.find(item.id)) send()
    }, wait)
    this.emitted.set(item.id, slot)
  }

  private targetFolder(base: string, site: string, collectionTitle?: string): string {
    let folder = base
    if (this.settings.subfolderPerSite) folder = join(folder, safeName(site, 30, 'site'))
    if (collectionTitle && this.settings.subfolderPerCollection) folder = join(folder, safeName(collectionTitle, 60, 'liste'))
    return folder
  }

  private existing(url: string, kind: Preset['kind']): StoredDownload | undefined {
    return this.items.find((i) => i.status !== 'error' && i.url === url && i.preset.kind === kind)
  }

  private create(url: string, preset: Preset, folder: string, patch: Partial<StoredDownload>): StoredDownload {
    const item: StoredDownload = {
      id: newId(), url, site: siteOf(url), title: url, status: 'queued', preset, progress: null,
      folder, createdAt: Date.now(), ...patch
    }
    this.insert(item)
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

  add(req: AddRequest): AddResult {
    const { urls, invalid } = extractUrls(String(req.text ?? ''))
    const result: AddResult = { added: [], duplicates: [], invalid }
    const preset = toPreset(req.preset ?? this.settings.preset, this.settings.preset)
    const clip = toClip(req.clip)
    const base = absolutePath(req.folder) ? req.folder : this.settings.folder
    // Sınırı aşanlar geçersiz sayısına yazılır ki sessizce kaybolmasın.
    result.invalid += Math.max(0, urls.length - MAX_ADD)
    for (const raw of urls.slice(0, MAX_ADD)) {
      const { url, listUrl } = normalizeUrl(raw)
      const duplicate = this.existing(url, preset.kind)
      if (duplicate && !req.allowDuplicate && !clip) {
        result.duplicates.push({ url, existingId: duplicate.id })
        continue
      }
      const item = this.create(url, preset, this.targetFolder(base, siteOf(url)), { status: 'analyzing', listUrl, clip })
      result.added.push(item.id)
    }
    this.pump()
    return result
  }

  addEntries(entries: CollectionEntry[], options: EntryOptions): AddResult {
    const result: AddResult = { added: [], duplicates: [], invalid: 0 }
    for (const entry of entries) {
      if (!parseHttpUrl(entry.url)) {
        result.invalid++
        continue
      }
      const { url } = normalizeUrl(entry.url)
      const duplicate = this.existing(url, options.preset.kind)
      if (duplicate && !options.allowDuplicate) {
        result.duplicates.push({ url, existingId: duplicate.id })
        continue
      }
      const item = this.create(url, options.preset, this.targetFolder(options.folder, siteOf(url), options.collectionTitle), {
        title: entry.title, author: entry.author, duration: entry.duration, thumb: entry.thumb,
        subscriptionId: options.subscriptionId, collectionTitle: options.collectionTitle
      })
      result.added.push(item.id)
    }
    this.pump()
    return result
  }

  private markDownloaded(analysis: CollectionAnalysis): CollectionAnalysis {
    const done = new Set(this.items.filter((i) => i.status === 'done').map((i) => i.url))
    return { ...analysis, entries: analysis.entries.map((e) => ({ ...e, alreadyDownloaded: done.has(normalizeUrl(e.url).url) })) }
  }

  private async inspect(url: string, cookieArgs: string[], signal?: AbortSignal, limit?: number): Promise<ParsedInfo> {
    const info: RawInfo = await query(this.deps.engines, { target: url, proxy: this.settings.proxy, cookieArgs, signal, limit })
    return parseInfo(info, url, this.deps.thumbs.register)
  }

  /** Geçici çerez dosyasıyla tek seferlik bilgi sorgusu. */
  async lookup(rawUrl: string, limit?: number): Promise<ParsedInfo> {
    const parsed = parseHttpUrl(rawUrl)
    if (!parsed) throw new EngineError('unsupported', 'Geçersiz bağlantı')
    const { url } = normalizeUrl(rawUrl)
    const lease = await this.deps.cookies(url)
    try {
      return await this.inspect(url, lease.args, undefined, limit)
    } finally {
      await lease.done()
    }
  }

  async analyze(rawUrl: string): Promise<Result<Analysis>> {
    try {
      const { analysis } = await this.lookup(rawUrl)
      if (analysis.type === 'collection') return { ok: true, value: this.markDownloaded(analysis) }
      return { ok: true, value: { ...analysis, listUrl: normalizeUrl(rawUrl).listUrl } }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  async search(text: string): Promise<Result<CollectionEntry[]>> {
    const term = text.trim().slice(0, 200)
    if (!term) return { ok: true, value: [] }
    try {
      const info = await query(this.deps.engines, { target: `ytsearch20:${term}`, proxy: this.settings.proxy, cookieArgs: [] })
      const { analysis } = parseInfo(info, 'https://www.youtube.com/results', this.deps.thumbs.register)
      if (analysis.type !== 'collection') return { ok: true, value: [] }
      return { ok: true, value: this.markDownloaded(analysis).entries }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  private apply(item: StoredDownload, parsed: ParsedInfo): void {
    const { analysis } = parsed
    if (parsed.upcoming) throw new EngineError('not_started', 'Yayın henüz başlamadı')
    item.title = analysis.title
    item.author = analysis.author
    item.videoId = parsed.videoId
    if (parsed.thumbSource) {
      item.thumb = this.deps.thumbs.register(parsed.thumbSource, item.url)
      this.deps.thumbs.prefetch(item.thumb)
    }
    if (analysis.type === 'collection') {
      if (!analysis.entries.length) throw new EngineError('no_video', 'Liste boş')
      item.analyzed = true
      item.status = 'choose'
      item.pending = analysis
      item.collection = { title: analysis.title, count: analysis.entries.length, kind: analysis.kind }
    } else {
      item.analyzed = true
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
    if (failure.code === 'network' && attempts < MAX_RETRIES) {
      item.attempts = attempts + 1
      item.status = 'queued'
      this.waiting.set(item.id, setTimeout(() => {
        this.waiting.delete(item.id)
        this.pump()
      }, RETRY_DELAYS[attempts]))
    } else {
      item.status = 'error'
      item.error = failure
    }
    this.deps.log(`${item.site} ${item.id}: ${failure.code} ${failure.detail}`)
  }

  private start(map: Map<string, Running>, item: StoredDownload, work: (signal: AbortSignal) => Promise<void>): void {
    const controller = new AbortController()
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
    map.set(item.id, { controller, done })
  }

  pump(): void {
    if (this.closing) return
    const free = (i: StoredDownload) => !this.jobs.has(i.id) && !this.analyses.has(i.id) && !this.waiting.has(i.id)
    for (const item of this.items) {
      if (this.analyses.size >= ANALYSIS_LIMIT) break
      if (item.status !== 'analyzing' || !free(item)) continue
      this.start(this.analyses, item, async (signal) => {
        const lease = await this.deps.cookies(item.url)
        try {
          const parsed = await this.inspect(item.url, lease.args, signal)
          if (!signal.aborted) this.apply(item, parsed)
        } finally {
          await lease.done()
        }
      })
    }
    for (const item of this.items) {
      if (this.jobs.size >= this.settings.concurrent) break
      if (item.status !== 'queued' || !free(item)) continue
      this.start(this.jobs, item, (signal) => this.job(item, signal))
    }
    this.deps.onActivity()
  }

  private async job(item: StoredDownload, signal: AbortSignal): Promise<void> {
    item.status = item.analyzed ? 'downloading' : 'analyzing'
    item.error = undefined
    this.changed(item)
    const lease = await this.deps.cookies(item.url)
    try {
      if (!item.analyzed) {
        const parsed = await this.inspect(item.url, lease.args, signal)
        if (signal.aborted) return
        if (item.subscriptionId && (parsed.upcoming || parsed.live)) {
          this.drop([item.id])
          if (parsed.videoId) this.deps.onNotReady(item.subscriptionId, parsed.videoId)
          return
        }
        this.apply(item, parsed)
        if (item.collection) return
        item.status = 'downloading'
        this.changed(item)
      }
      const pending = this.items.filter((i) => i.status === 'queued' || i.status === 'downloading').length
      const result = await download(this.deps.engines, {
        id: item.id,
        url: item.url,
        title: item.title,
        videoId: item.videoId,
        preset: item.preset,
        clip: item.clip,
        folder: item.folder,
        context: { originalLang: item.originalLang, availableAudio: item.availableAudio, mp4Only: item.site === 'x' },
        rateKBps: perJobRate(this.settings.speedLimitKBps, this.settings.concurrent, pending),
        proxy: this.settings.proxy,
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
      item.files = [...result.files, ...result.extras]
      item.media = result.media
      item.warnings = result.warnings.length ? result.warnings : undefined
      item.bytesDone = item.bytesTotal = result.bytes
      const redownload = !!item.finishedAt
      item.finishedAt = Date.now()
      const subscription = this.deps.store.state.subscriptions.find((s) => s.id === item.subscriptionId)
      if (subscription && !redownload) {
        subscription.downloadedCount++
        const { seen: _seen, ...view } = subscription
        this.deps.emit({ type: 'subscription', item: view })
      }
      if (signal.aborted) this.changed(item)
      this.deps.onFinished(toPublic(item))
    } finally {
      await lease.done()
    }
  }

  collection(id: string): Result<CollectionAnalysis> {
    const item = this.find(id)
    if (!item?.pending) return { ok: false, error: { code: 'unavailable', detail: 'Liste bulunamadı' } }
    return { ok: true, value: this.markDownloaded(item.pending) }
  }

  chooseEntries(id: string, entryIds: string[] | null, preset?: Preset): Result<AddResult> {
    const item = this.find(id)
    if (!item?.pending || item.status !== 'choose') return { ok: false, error: { code: 'unavailable', detail: 'Liste bulunamadı' } }
    const wanted = Array.isArray(entryIds) ? new Set(entryIds) : null
    const entries = item.pending.entries.filter((e) => !wanted || wanted.has(e.id))
    this.drop([item.id])
    const result = this.addEntries(entries, {
      preset: preset ? toPreset(preset, item.preset) : item.preset,
      folder: item.folder,
      collectionTitle: item.pending.title,
      // Elle seçilen öğe, daha önce inmiş olsa da indirilir; "tümü" kopyaları atlar.
      allowDuplicate: wanted !== null
    })
    return { ok: true, value: result }
  }

  private async stop(id: string): Promise<void> {
    clearTimeout(this.waiting.get(id))
    this.waiting.delete(id)
    const running = this.jobs.get(id) ?? this.analyses.get(id)
    running?.controller.abort()
    await running?.done
  }

  async pause(ids: string[]): Promise<void> {
    const targets = this.items.filter((i) => ids.includes(i.id) && ['analyzing', 'queued', 'downloading', 'processing'].includes(i.status))
    // Önce hepsini işaretle: biri dururken sıradaki başlamasın.
    for (const item of targets) item.status = 'paused'
    await Promise.all(targets.map(async (item) => {
      await this.stop(item.id)
      if (item.status === 'done') return
      item.status = 'paused'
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
      this.changed(item)
    }
    this.pump()
  }

  retry(ids: string[]): void {
    for (const item of this.items.filter((i) => ids.includes(i.id))) {
      const present = !!item.filePath && existsSync(item.filePath)
      if (item.status === 'error' && present) {
        // Silinemediği için kalan kayıt: dosya yerinde, yeniden indirmeye gerek yok.
        item.status = 'done'
        item.error = undefined
        this.changed(item)
      } else if (item.status === 'done' && item.filePath && !present) {
        item.status = 'queued'
        item.progress = null
        item.filePath = item.files = item.media = item.warnings = item.bytesDone = item.bytesTotal = undefined
        this.changed(item)
      }
    }
    this.resume(ids, 'error')
  }

  private drop(ids: string[]): void {
    this.deps.store.state.downloads = this.items.filter((i) => !ids.includes(i.id))
    for (const id of ids) {
      clearTimeout(this.emitted.get(id)?.timer)
      this.emitted.delete(id)
    }
    this.deps.store.save()
    this.deps.emit({ type: 'download-removed', ids })
  }

  async remove(ids: string[], deleteFiles: boolean): Promise<void> {
    const targets = this.items.filter((i) => ids.includes(i.id))
    for (const item of targets) item.status = 'paused'
    const gone: string[] = []
    for (const item of targets) {
      await this.stop(item.id)
      await removeWorkDir(item.folder, item.id)
      const left = deleteFiles ? await this.trashFiles(item) : []
      if (!left.length) {
        gone.push(item.id)
        continue
      }
      item.files = left
      item.status = 'error'
      item.error = { code: 'file_access', detail: `Dosya silinemedi: ${basename(left[0]!)}` }
      this.changed(item)
    }
    if (gone.length) this.drop(gone)
    this.pump()
  }

  /** Geri Dönüşüm Kutusu'na taşır; taşınamayanları döndürür. */
  private async trashFiles(item: StoredDownload): Promise<string[]> {
    const left: string[] = []
    for (const file of item.files ?? []) {
      if (!existsSync(file)) continue
      await this.deps.trash(file).catch((e: unknown) => {
        this.deps.log(`silinemedi ${item.id}: ${e instanceof Error ? e.message : e}`)
        left.push(file)
      })
    }
    return left
  }

  /** Kapanış: durumlar olduğu gibi kalır ki açılışta sıraya dönsün. */
  shutdown(): void {
    this.closing = true
    for (const timer of this.waiting.values()) clearTimeout(timer)
    for (const { controller } of [...this.jobs.values(), ...this.analyses.values()]) controller.abort()
  }
}
