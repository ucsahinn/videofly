import type { CollectionEntry, Section } from '@shared/types'

export type SortKey = 'listed' | 'newest' | 'oldest' | 'views' | 'shortest' | 'longest'
type Kind = 'playlist' | 'channel'

export const SECTION_ORDER: Section[] = ['videos', 'shorts', 'streams', 'playlists']
export const sectionOf = (entry: CollectionEntry): Section => entry.section ?? 'videos'

/** Sekmeler: motorun verdiği sıra, yoksa girdilerde görülenler. Tek sekmede boş döner. */
export function sectionsOf(entries: CollectionEntry[], sections?: Section[]): Section[] {
  if (sections?.length) return sections
  const present = new Set(entries.map(sectionOf))
  return present.size > 1 ? SECTION_ORDER.filter((s) => present.has(s)) : []
}

/** Yalnız verinin desteklediği sıralamalar. Kanalda site sırası zaten yeniden eskiyedir. */
export function availableSorts(entries: CollectionEntry[], kind: Kind): SortKey[] {
  const has = (key: 'publishedAt' | 'views' | 'duration') => entries.some((e) => e[key] !== undefined)
  const sorts: SortKey[] = kind === 'channel' ? ['newest', 'oldest'] : has('publishedAt') ? ['listed', 'newest', 'oldest'] : ['listed']
  if (has('views')) sorts.push('views')
  if (has('duration')) sorts.push('shortest', 'longest')
  return sorts
}

/** Bilinmeyen değerler sona kalır; eşitlikte liste sırası korunur. */
function byKey(entries: CollectionEntry[], key: 'publishedAt' | 'views' | 'duration', ascending: boolean): CollectionEntry[] {
  return [...entries].sort((a, b) => {
    const x = a[key]
    const y = b[key]
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1
    return ascending ? x - y : y - x
  })
}

export function sortEntries(entries: CollectionEntry[], sort: SortKey, kind: Kind): CollectionEntry[] {
  if (sort === 'views') return byKey(entries, 'views', false)
  if (sort === 'shortest') return byKey(entries, 'duration', true)
  if (sort === 'longest') return byKey(entries, 'duration', false)
  if (sort === 'listed') return entries
  if (entries.some((e) => e.publishedAt !== undefined)) return byKey(entries, 'publishedAt', sort === 'oldest')
  return sort === 'oldest' && kind === 'channel' ? [...entries].reverse() : entries
}

/** En yeni n girdi. Tarih yoksa kanalda listenin başı, oynatma listesinde sonu en yenidir. */
export function latest(entries: CollectionEntry[], n: number, kind: Kind): CollectionEntry[] {
  if (entries.some((e) => e.publishedAt !== undefined)) return byKey(entries, 'publishedAt', false).slice(0, n)
  return kind === 'channel' ? entries.slice(0, n) : entries.slice(-n)
}

/** Görünen kümede seçimi değiştirir; görünmeyenler (diğer sekmeler) olduğu gibi kalır. */
export function replaceIn(picked: ReadonlySet<string>, scope: CollectionEntry[], chosen: CollectionEntry[]): Set<string> {
  const next = new Set(picked)
  for (const entry of scope) next.delete(entry.id)
  for (const entry of chosen) next.add(entry.id)
  return next
}

export function setRange(picked: ReadonlySet<string>, order: CollectionEntry[], from: number, to: number, on: boolean): Set<string> {
  const next = new Set(picked)
  for (const entry of order.slice(Math.max(0, Math.min(from, to)), Math.max(from, to) + 1)) {
    if (on) next.add(entry.id)
    else next.delete(entry.id)
  }
  return next
}

export interface Totals {
  videos: number
  lists: number
  seconds: number
  /** Süresi bilinmeyen bir şey seçiliyse toplam "en az" diye yazılır. */
  partial: boolean
}

export function totals(chosen: CollectionEntry[]): Totals {
  const result: Totals = { videos: 0, lists: 0, seconds: 0, partial: false }
  for (const entry of chosen) {
    if (sectionOf(entry) === 'playlists') {
      result.lists++
      result.partial = true
      continue
    }
    result.videos++
    if (entry.duration === undefined) result.partial = true
    else result.seconds += entry.duration
  }
  return result
}
