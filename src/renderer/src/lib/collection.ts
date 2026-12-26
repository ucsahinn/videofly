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

/** Sonradan gelen ayrıntıları kimlikle işler; sıra, sekme ve "indirildi" bilgisi korunur. */
export function mergeEntries(entries: CollectionEntry[], late?: Record<string, CollectionEntry>): CollectionEntry[] {
  if (!late) return entries
  return entries.map((e) => {
    const next = late[e.id]
    return next
      ? { ...e, title: next.title, author: next.author ?? e.author, duration: next.duration ?? e.duration, thumb: next.thumb ?? e.thumb }
      : e
  })
}

/** Kanal satırındaki sekmeler ve sayıları; oynatma listeleri "hepsi"ne girmez. */
export function tabCounts(entries: CollectionEntry[]): [Section, number][] {
  return SECTION_ORDER.filter((s) => s !== 'playlists')
    .map((s): [Section, number] => [s, entries.filter((e) => sectionOf(e) === s).length])
    .filter(([, n]) => n > 0)
}

/** Alınamayan sekme de gösterilir; yanında tek sekme kalsa bile. */
export function tabsOf(entries: CollectionEntry[], sections?: Section[], failed?: Section[]): Section[] {
  if (!failed?.length) return sectionsOf(entries, sections)
  const shown = new Set([...(sections ?? []), ...entries.map(sectionOf), ...failed])
  return SECTION_ORDER.filter((s) => shown.has(s))
}

/**
 * Takip formunda işaretli görünen sekmeler ve istekle gidecek olanlar. Kullanıcı kutulara
 * dokunmadıysa sekme gönderilmez: motor adresten çıkarır (/shorts, /streams, kök).
 */
export function followSections(url: string, picked: Section[] | null): { shown: Section[]; send: Section[] | undefined } {
  if (picked) return { shown: picked, send: picked }
  const tab = /\/(videos|shorts|streams|playlists)\/?(?:[?#]|$)/.exec(url.trim())?.[1] as Section | undefined
  // Oynatma listeleri sekmesi izlenemez; görünen neyse o gönderilir.
  if (tab === 'playlists') return { shown: ['videos'], send: ['videos'] }
  return { shown: [tab ?? 'videos'], send: undefined }
}

/** Yalnız verinin desteklediği sıralamalar. Kanalda site sırası zaten yeniden eskiyedir. */
export function availableSorts(entries: CollectionEntry[], kind: Kind): SortKey[] {
  const has = (key: 'publishedAt' | 'views' | 'duration') => entries.some((e) => e[key] !== undefined)
  // Tarih yoksa "en yeni" bir iddia olur: sıra sitenin verdiği sıradır.
  const sorts: SortKey[] = !has('publishedAt') ? ['listed'] : kind === 'channel' ? ['newest', 'oldest'] : ['listed', 'newest', 'oldest']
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
