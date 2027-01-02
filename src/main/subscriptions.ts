import { randomBytes } from 'node:crypto'
import { fold } from '@shared/insights'
import type { AppEvent, CollectionEntry, Result, Section, Subscription, SubscriptionFilter } from '@shared/types'
import { EngineError, toFailure } from './engine/errors'
import { slugTitle, type ParsedInfo } from './engine/info'
import { SECTIONS, toSections } from './lib/lists'
import { channelRoot, isChannelUrl, isNewestFirst, normalizeUrl } from './lib/urls'
import type { Queue } from './queue'
import { absolutePath, toFilter, toPreset } from './settings'
import { toPublicSub, type Store, type StoredSubscription } from './store'

const CHECK_LIMIT = 30
const SEEN_LIMIT = 2000
/** Yeniden eskiye listelendiği kesin kanal sekmeleri. */
const DATED: Section[] = ['videos', 'shorts', 'streams']

/** Listede artık olmayan eski kimlikler sınırlanır; az önce listelenen hiçbir kimlik atılmaz. */
function remember(listed: string[], previous: string[]): string[] {
  const current = new Set(listed)
  return [...current, ...previous.filter((id) => !current.has(id)).slice(0, Math.max(0, SEEN_LIMIT - current.size))]
}

/**
 * Dolu bir sekmede görülmüş son videonun altında kalanlar yeni değildir:
 * üsttekiler silinince ya da gizlenince ilk 30'a giren eski videolardır.
 */
function slidIn(entries: CollectionEntry[], seen: Set<string>): Set<string> {
  return new Set(DATED.flatMap((section) => {
    const tab = entries.filter((e) => e.section === section)
    const last = tab.reduce((at, e, i) => (seen.has(e.id) ? i : at), -1)
    return tab.length < CHECK_LIMIT || last < 0 ? [] : tab.slice(last + 1).map((e) => e.id)
  }))
}

/** İndirilecek en yeni N video, eskiden yeniye. */
function pickLatest(entries: CollectionEntry[], count: number, url: string, dates?: Map<string, number>): CollectionEntry[] {
  if (count <= 0) return []
  if (isNewestFirst(url)) return entries.slice(0, count).reverse()
  if (dates && entries.every((e) => dates.has(e.id))) {
    return [...entries].sort((a, b) => dates.get(a.id)! - dates.get(b.id)!).slice(-count)
  }
  // Oynatma listelerine yeni video sona eklenir.
  return entries.slice(-count)
}

/** Süzgeçten geçen video. Büyük/küçük harf ve Türkçe i ayrımı yapılmaz; süresi bilinmeyen süre sınırına takılmaz. */
export function passes(entry: Pick<CollectionEntry, 'title' | 'duration' | 'url'>, filter: SubscriptionFilter | undefined): boolean {
  if (!filter) return true
  // Liste başlık vermediyse adresten türetilmiştir: orada Türkçe harf olmaz, sözcükler de öyle karşılaştırılır.
  const bare = entry.title === slugTitle(entry.url)
  const plain = (text: string) => (bare ? fold(text).normalize('NFD').replace(/\p{M}/gu, '') : fold(text))
  const title = plain(entry.title)
  const words = (list = '') => plain(list).split(',').map((w) => w.trim()).filter(Boolean)
  const include = words(filter.include)
  if (include.length && !include.some((w) => title.includes(w))) return false
  if (words(filter.exclude).some((w) => title.includes(w))) return false
  const { duration } = entry
  if (!duration) return true
  return duration >= (filter.minSeconds ?? 0) && duration <= (filter.maxSeconds ?? Infinity)
}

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
  private lookup(url: string, sections: Section[] | undefined, wanted = 0): Promise<ParsedInfo> {
    return this.queue.lookup(url, isChannelUrl(url) ? Math.max(CHECK_LIMIT, wanted) : undefined, sections, true)
  }

  /** Yeni girdiler sıraya: takibin tek grubuna; oynatma listeleri çözülmek üzere ayrı satır olur. */
  private enqueue(sub: StoredSubscription, entries: CollectionEntry[]): void {
    this.queue.addEntries(entries, {
      preset: sub.preset, folder: sub.folder, subscriptionId: sub.id, collectionTitle: sub.title,
      group: { id: `sub-${sub.id}`, title: sub.title, kind: sub.kind, url: sub.url }
    })
  }

  /** Kuyruk videoyu henüz indirilemez bulduysa sonraki denetimde yeniden görülür. */
  forget(id: string, videoId: string): void {
    const sub = this.list.find((s) => s.id === id)
    if (!sub) return
    sub.seen = sub.seen.filter((v) => v !== videoId)
    this.store.save()
  }

  async subscribe(req: { url: string; preset?: unknown; folder?: unknown; downloadLatest: unknown; sections?: unknown; filter?: unknown }): Promise<Result<Subscription>> {
    try {
      const { url: plain, listUrl } = normalizeUrl(String(req.url))
      const root = listUrl ? null : channelRoot(plain)
      const url = root?.base ?? listUrl ?? plain
      const find = () => this.list.find((s) => (root ? channelRoot(s.url)?.base === root.base : s.url === url))
      const existing = find()
      if (existing) {
        // Formda yazılan süzgeç boşa gitmez.
        const wanted = toFilter(req.filter)
        if (wanted) this.update(existing.id, { filter: wanted })
        return { ok: true, value: toPublicSub(existing) }
      }
      const latest = Math.min(100, Math.max(0, Math.round(Number(req.downloadLatest) || 0)))
      const asked = toSections(req.sections)
      let sections = !root ? undefined : asked.length ? asked : [root.tab ?? 'videos' as const]
      let parsed = await this.lookup(url, sections, latest)
      // Videolar sekmesi olmayan kanalda ilk var olan sekme izlenir.
      if (root && !asked.length && !root.tab && parsed.analysis.type === 'collection' && !parsed.analysis.entries.length) {
        const all = await this.lookup(url, SECTIONS, latest)
        const first = all.analysis.type === 'collection' ? all.analysis.sections?.[0] : undefined
        if (first) {
          sections = [first]
          parsed = await this.lookup(url, sections, latest)
        }
      }
      const { analysis, pendingIds, dates } = parsed
      if (analysis.type !== 'collection') throw new EngineError('not_a_list', 'Takip için kanal ya da liste bağlantısı gerekir')

      const settings = this.store.state.settings
      // Kanal görseli liste cevabında güvenilir değil; en yeni videonunki kullanılır.
      const thumb = analysis.entries[0]?.thumb
      if (thumb) this.prefetch(thumb)
      const ready = analysis.entries.filter((e) => !pendingIds?.has(e.id))
      const filter = toFilter(req.filter)
      // "Son N" her sekme için ayrı: Shorts videoların yerini almaz. Süzgeçten geçenlerin son N'i alınır.
      const groups = [...new Set(ready.map((e) => e.section))].map((s) => ready.filter((e) => e.section === s))
      const picked = groups.flatMap((entries) => pickLatest(entries.filter((e) => passes(e, filter)), latest, url, dates))
      // Süzgeç olmasa "son N" içinde olacak ama atlanan videolar.
      const skipped = groups.flatMap((entries) => pickLatest(entries, latest, url, dates)).filter((e) => !passes(e, filter)).length
      const sub: StoredSubscription = {
        id: randomBytes(5).toString('hex'),
        url,
        site: analysis.site,
        title: analysis.title,
        thumb,
        preset: toPreset(req.preset ?? settings.preset, settings.preset),
        folder: absolutePath(req.folder) ? req.folder : settings.folder,
        enabled: true,
        kind: analysis.kind,
        sections,
        lastCheckedAt: Date.now(),
        downloadedCount: 0,
        checking: false,
        filter,
        skippedCount: skipped || undefined,
        seen: ready.map((e) => e.id),
        unprimed: analysis.failedSections
      }
      // Sorgu sürerken aynı takip ikinci kez istenmiş olabilir.
      const meanwhile = find()
      if (meanwhile) return { ok: true, value: toPublicSub(meanwhile) }
      this.list.push(sub)
      this.changed(sub)
      this.enqueue(sub, picked)
      return { ok: true, value: toPublicSub(sub) }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  private async checkOne(sub: StoredSubscription): Promise<void> {
    if (sub.checking) return
    sub.checking = true
    this.changed(sub)
    // Denetim sürerken sekme eklenebilir: yalnız bu taramanın sekmeleri hesaba katılır.
    const scanned = sub.sections
    try {
      // Yeni sekmenin ilk taraması daha geniş: sonradan kayan eski videolar yeni sayılmasın.
      const priming = sub.unprimed
      const { analysis, pendingIds } = await this.lookup(sub.url, scanned, priming ? CHECK_LIMIT * 2 : 0)
      if (analysis.type !== 'collection') throw new EngineError('unavailable', 'Liste artık okunamıyor')
      if (!this.list.includes(sub)) return
      const seen = new Set(sub.seen)
      const ready = analysis.entries.filter((e) => !pendingIds?.has(e.id))
      const old = channelRoot(sub.url) ? slidIn(analysis.entries, seen) : new Set<string>()
      const fresh = sub.primeAll ? [] : ready.filter((e) => !seen.has(e.id) && !old.has(e.id) && !(e.section && priming?.includes(e.section)))
      sub.seen = remember(ready.map((e) => e.id), sub.seen)
      // Okunamayan sekme bir sonraki denetimde işaretlenir; yedekten gelen takibin ilk denetiminde de.
      const failed = analysis.failedSections ?? []
      const waiting = [...new Set([...(sub.primeAll ? failed : []), ...(sub.unprimed ?? [])])]
      const left = waiting.filter((s) => !scanned?.includes(s) || failed.includes(s))
      sub.primeAll = undefined
      sub.unprimed = left.length ? left : undefined
      // Eskiden yeniye sıraya girsin.
      const wanted = fresh.filter((e) => passes(e, sub.filter))
      if (wanted.length < fresh.length) sub.skippedCount = (sub.skippedCount ?? 0) + fresh.length - wanted.length
      this.enqueue(sub, isNewestFirst(sub.url) ? wanted.reverse() : wanted)
      sub.error = undefined
    } catch (e) {
      sub.error = toFailure(e)
    } finally {
      sub.checking = false
      sub.lastCheckedAt = Date.now()
      if (this.list.includes(sub)) this.changed(sub)
    }
    // Bu arada eklenen sekme saat başını beklemez: beklerken yayınlananlar görülmüş sayılırdı.
    if (sub.sections !== scanned && this.list.includes(sub) && sub.unprimed?.some((s) => !scanned?.includes(s))) await this.checkOne(sub)
  }

  /** id verilmezse etkin takiplerin tümü, tek tek. */
  async check(id?: string): Promise<void> {
    const targets = id ? this.list.filter((s) => s.id === id) : this.list.filter((s) => s.enabled)
    for (const sub of targets) {
      // Sıra beklerken bırakılan ya da duraklatılan takip denetlenmez; bırakılan arayüze geri gelirdi.
      if (this.list.includes(sub) && (id || sub.enabled)) await this.checkOne(sub)
    }
  }

  update(id: string, patch: { enabled?: unknown; preset?: unknown; folder?: unknown; sections?: unknown; filter?: unknown }): void {
    const sub = this.list.find((s) => s.id === id)
    if (!sub) return
    if (typeof patch.enabled === 'boolean') sub.enabled = patch.enabled
    if (patch.preset !== undefined) sub.preset = toPreset(patch.preset, sub.preset)
    if (absolutePath(patch.folder)) sub.folder = patch.folder
    // null süzgeci kaldırır.
    if (patch.filter !== undefined) sub.filter = toFilter(patch.filter)
    const sections = toSections(patch.sections)
    let added: Section[] = []
    if (sub.sections && sections.length) {
      added = sections.filter((s) => !sub.sections!.includes(s))
      const waiting = [...(sub.unprimed ?? []), ...added].filter((s) => sections.includes(s))
      sub.unprimed = waiting.length ? waiting : undefined
      sub.sections = sections
    }
    this.changed(sub)
    // Var olanlar hemen görülmüş sayılsın.
    if (added.length) void this.check(sub.id)
  }

  remove(id: string): void {
    this.store.state.subscriptions = this.list.filter((s) => s.id !== id)
    this.store.save()
    this.emit({ type: 'subscription-removed', id })
  }
}
