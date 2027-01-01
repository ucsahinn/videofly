import type { Download, EditJob, Status } from '@shared/types'

export type StateFilter = 'all' | 'active' | 'done' | 'error'
export type KindFilter = 'all' | 'video' | 'audio'
export type Sort = 'newest' | 'oldest' | 'title' | 'size'
export interface ListView { query: string; state: StateFilter; kind: KindFilter; sort: Sort }

export const ACTIVE: Status[] = ['analyzing', 'choose', 'queued', 'downloading', 'processing', 'paused']

/** Yeniden denemenin bir şeyi değiştirebileceği hatalı indirme. */
export const canRetry = (item: Download): boolean =>
  item.status === 'error' && !['drm', 'profile', 'not_a_list'].includes(item.error?.code ?? '')

export const fold = (text: string) => text.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '')

export function matches(text: string, query: string): boolean {
  return fold(text).includes(fold(query.trim()))
}

const collator = new Intl.Collator('tr')

/** Her olayda yalnız değişen öğe yeni nesnedir; katlanmış metin öğe başına bir kez üretilir. */
const haystacks = new WeakMap<Download, string>()
function haystack(item: Download): string {
  let text = haystacks.get(item)
  if (text === undefined) haystacks.set(item, (text = fold(`${item.title} ${item.author ?? ''} ${item.site}`)))
  return text
}

/** `videos`: seçim bekleyen liste satırları sayılmaz. */
export interface Counts { total: number; videos: number; running: number; done: number }
const counted = new WeakMap<Record<string, Download>, Counts>()
/** Dosyası üzerinde iş bekleyen ya da süren satır temizlenmez: kaydı gidince işi de iptal olur. */
export function clearable(downloads: Record<string, Download>, edits: Record<string, EditJob>): string[] {
  const busy = new Set(Object.values(edits).flatMap((j) => (j.status === 'running' ? [j.downloadId] : [])))
  return Object.values(downloads).filter((d) => d.status === 'done' && !d.editPending && !busy.has(d.id)).map((d) => d.id)
}

export function counts(downloads: Record<string, Download>): Counts {
  let result = counted.get(downloads)
  if (!result) {
    result = { total: 0, videos: 0, running: 0, done: 0 }
    for (const id in downloads) {
      const { status } = downloads[id]!
      result.total++
      if (status !== 'choose') result.videos++
      if (status === 'done') result.done++
      else if (status === 'downloading' || status === 'processing') result.running++
    }
    counted.set(downloads, result)
  }
  return result
}

/** Durum düğmelerindeki sayılar; tür süzgeci onları da daraltır. */
export function stateCounts(items: Download[], kind: KindFilter): Record<StateFilter, number> {
  const result = { all: 0, active: 0, done: 0, error: 0 }
  for (const item of items) {
    if (kind !== 'all' && item.preset.kind !== kind) continue
    result.all++
    if (item.status === 'done' || item.status === 'error') result[item.status]++
    else if (ACTIVE.includes(item.status)) result.active++
  }
  return result
}

export type Layout = 'list' | 'grid'

const LAYOUT_KEY = 'videofly.layout'

/** Depolama kapalıysa liste görünümüyle sürer. */
export function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

export function saveLayout(layout: Layout): void {
  try {
    localStorage.setItem(LAYOUT_KEY, layout)
  } catch {
    // Tercih yalnız bu oturumda geçerli kalır.
  }
}

/** Aranan metin (katlanmış); boşsa her şey eşleşir. */
export function passes(item: Download, view: ListView, query = fold(view.query.trim())): boolean {
  if (view.state === 'active' && !ACTIVE.includes(item.status)) return false
  if ((view.state === 'done' || view.state === 'error') && item.status !== view.state) return false
  if (view.kind !== 'all' && item.preset.kind !== view.kind) return false
  return !query || haystack(item).includes(query)
}

export interface SortFields { createdAt: number; title: string; size: number }
export const sizeOf = (d: Download): number => d.bytesTotal ?? d.bytesDone ?? 0

export function compareBy(sort: Sort): (a: SortFields, b: SortFields) => number {
  if (sort === 'oldest') return (a, b) => a.createdAt - b.createdAt
  if (sort === 'title') return (a, b) => collator.compare(a.title, b.title)
  if (sort === 'size') return (a, b) => b.size - a.size
  return (a, b) => b.createdAt - a.createdAt
}

/** En yeni / en eski sıralamada bekleyenler yerlerini korur, o yerlere kuyruk sırasıyla dizilir. */
export const showsQueueOrder = (sort: Sort): boolean => sort === 'newest' || sort === 'oldest'

/** rank'i olanlar, sıralanmış listede kendi aralarında rank sırasına girer; diğerleri yerinde kalır. */
export function inQueueOrder<T>(sorted: T[], rank: (each: T) => number | undefined): T[] {
  const waiting = sorted.filter((each) => rank(each) !== undefined).sort((a, b) => rank(a)! - rank(b)!)
  let next = 0
  return sorted.map((each) => (rank(each) === undefined ? each : waiting[next++]!))
}

/** İndirmeler ana süreçten kuyruk sırasıyla gelir: dizideki yer sıradaki yerdir. */
export function queueRanks(items: Download[]): Map<string, number> {
  const ranks = new Map<string, number>()
  for (const item of items) if (item.status === 'queued') ranks.set(item.id, ranks.size)
  return ranks
}

export function visibleIds(items: Download[], view: ListView): string[] {
  const query = fold(view.query.trim())
  const compare = compareBy(view.sort)
  const fields = (d: Download): SortFields => ({ createdAt: d.createdAt, title: d.title, size: sizeOf(d) })
  const sorted = items.filter((item) => passes(item, view, query)).sort((a, b) => compare(fields(a), fields(b)))
  const ranks = showsQueueOrder(view.sort) ? queueRanks(items) : new Map<string, number>()
  return inQueueOrder(sorted, (item) => ranks.get(item.id)).map((item) => item.id)
}

/** Sayacın sözcüğü: hepsi ses ise "parça", karışıksa "öğe". Liste satırları sayılmaz. */
export function countKind(items: Download[]): 'video' | 'audio' | 'mixed' {
  const real = items.filter((d) => d.status !== 'choose')
  const audio = real.filter((d) => d.preset.kind === 'audio').length
  return !audio ? 'video' : audio === real.length ? 'audio' : 'mixed'
}
