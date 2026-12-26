import { randomBytes } from 'node:crypto'
import type { AppEvent, Result, Subscription } from '@shared/types'
import { EngineError, toFailure } from './engine/errors'
import { isChannelUrl, normalizeUrl } from './lib/urls'
import type { Queue } from './queue'
import { absolutePath, toPreset } from './settings'
import { toPublicSub, type Store, type StoredSubscription } from './store'

const CHECK_LIMIT = 30
const SEEN_LIMIT = 2000

export class Subscriptions {
  private timer: NodeJS.Timeout | undefined

  constructor(
    private readonly store: Store,
    private readonly queue: Queue,
    private readonly emit: (event: AppEvent) => void,
    private readonly prefetch: (thumb: string) => void
  ) {}

  private get list() {
    return this.store.state.subscriptions
  }

  private changed(sub: StoredSubscription): void {
    this.store.save()
    this.emit({ type: 'subscription', item: toPublicSub(sub) })
  }

  /** Aralık ayarı değiştiğinde yeniden çağrılır. */
  schedule(): void {
    clearInterval(this.timer)
    this.timer = setInterval(() => void this.check(), this.store.state.settings.subscriptionIntervalMin * 60_000)
  }

  stop(): void {
    clearInterval(this.timer)
  }

  // Listelere yeni videolar çoğunlukla sona eklenir; yalnız kanallarda ilk 30 yeterli.
  private lookup(url: string) {
    return this.queue.lookup(url, isChannelUrl(url) ? CHECK_LIMIT : undefined)
  }

  async subscribe(req: { url: string; preset?: unknown; folder?: unknown; downloadLatest: unknown }): Promise<Result<Subscription>> {
    try {
      const { url: plain, listUrl } = normalizeUrl(String(req.url))
      const url = listUrl ?? plain
      const existing = this.list.find((s) => s.url === url)
      if (existing) return { ok: true, value: toPublicSub(existing) }
      const { analysis } = await this.lookup(url)
      if (analysis.type !== 'collection') throw new EngineError('unsupported', 'Takip için kanal ya da liste bağlantısı gerekir')

      const settings = this.store.state.settings
      // Kanal görseli liste cevabında güvenilir değil; en yeni videonunki kullanılır.
      const thumb = analysis.entries[0]?.thumb
      if (thumb) this.prefetch(thumb)
      const sub: StoredSubscription = {
        id: randomBytes(5).toString('hex'),
        url,
        site: analysis.site,
        title: analysis.title,
        thumb,
        preset: toPreset(req.preset ?? settings.preset, settings.preset),
        folder: absolutePath(req.folder) ? req.folder : settings.folder,
        enabled: true,
        lastCheckedAt: Date.now(),
        downloadedCount: 0,
        checking: false,
        seen: analysis.entries.map((e) => e.id)
      }
      this.list.push(sub)
      this.changed(sub)
      const latest = Math.min(100, Math.max(0, Math.round(Number(req.downloadLatest) || 0)))
      this.queue.addEntries(analysis.entries.slice(0, latest), {
        preset: sub.preset, folder: sub.folder, subscriptionId: sub.id, collectionTitle: sub.title
      })
      return { ok: true, value: toPublicSub(sub) }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  private async checkOne(sub: StoredSubscription): Promise<void> {
    if (sub.checking) return
    sub.checking = true
    this.changed(sub)
    try {
      const { analysis } = await this.lookup(sub.url)
      if (analysis.type !== 'collection') throw new EngineError('unavailable', 'Liste artık okunamıyor')
      if (!this.list.includes(sub)) return
      const seen = new Set(sub.seen)
      const fresh = analysis.entries.filter((e) => !seen.has(e.id))
      sub.seen = [...fresh.map((e) => e.id), ...sub.seen].slice(0, SEEN_LIMIT)
      // Eskiden yeniye sıraya girsin.
      this.queue.addEntries([...fresh].reverse(), {
        preset: sub.preset, folder: sub.folder, subscriptionId: sub.id, collectionTitle: sub.title
      })
      sub.error = undefined
    } catch (e) {
      sub.error = toFailure(e)
    } finally {
      sub.checking = false
      sub.lastCheckedAt = Date.now()
      if (this.list.includes(sub)) this.changed(sub)
    }
  }

  /** id verilmezse etkin takiplerin tümü, tek tek. */
  async check(id?: string): Promise<void> {
    const targets = id ? this.list.filter((s) => s.id === id) : this.list.filter((s) => s.enabled)
    for (const sub of targets) await this.checkOne(sub)
  }

  update(id: string, patch: { enabled?: unknown; preset?: unknown; folder?: unknown }): void {
    const sub = this.list.find((s) => s.id === id)
    if (!sub) return
    if (typeof patch.enabled === 'boolean') sub.enabled = patch.enabled
    if (patch.preset !== undefined) sub.preset = toPreset(patch.preset, sub.preset)
    if (absolutePath(patch.folder)) sub.folder = patch.folder
    this.changed(sub)
  }

  remove(id: string): void {
    this.store.state.subscriptions = this.list.filter((s) => s.id !== id)
    this.store.save()
    this.emit({ type: 'subscription-removed', id })
  }
}
