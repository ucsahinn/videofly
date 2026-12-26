import type { CollectionAnalysis, CollectionChoice, CollectionEntry, Section } from '@shared/types'

/** Kanal sekmeleri, gösterim sırasıyla. */
export const SECTIONS: Section[] = ['videos', 'shorts', 'streams', 'playlists']

export const toSections = (v: unknown): Section[] => (Array.isArray(v) ? SECTIONS.filter((s) => v.includes(s)) : [])

export interface Chosen {
  entry: CollectionEntry
  /** Seçimin alındığı listedeki asıl sıra (1'den) ve listenin boyu. */
  position: number
  size: number
}

export function selectEntries(analysis: CollectionAnalysis, choice: Pick<CollectionChoice, 'entryIds' | 'sections'>): Chosen[] {
  const all = analysis.entries
  let chosen: CollectionEntry[]
  if (choice.entryIds) {
    const wanted = new Set(choice.entryIds)
    chosen = all.filter((e) => wanted.has(e.id))
  } else {
    let sections = toSections(choice.sections)
    if (!sections.length && analysis.kind === 'channel') {
      sections = SECTIONS.filter((s) => all.some((e) => e.section === s)).slice(0, 1)
    }
    chosen = sections.length ? all.filter((e) => e.section && sections.includes(e.section)) : all
  }
  // Sıra, seçilen öğelerin sekmeleri üzerinden sayılır: tek sekmede sekmedeki sıradır.
  const used = new Set(chosen.map((e) => e.section))
  const base = all.filter((e) => used.has(e.section))
  const positions = new Map(base.map((e, i) => [e.id, i + 1]))
  return chosen.map((entry) => ({ entry, position: positions.get(entry.id)!, size: base.length }))
}

export const numberPrefix = (position: number, size: number): string =>
  String(position).padStart(Math.max(2, String(size).length), '0')

export const stripTopic = (name: string): string => name.replace(/\s+/g, ' ').replace(/ - Topic$/i, '')

/** YouTube Music albüm listeleri "Album - Ad" diye adlandırılır. */
export const albumTitle = (title: string): string => title.replace(/^Album\s+-\s+/, '')

/** Tek sanatçı varsa o; karışık listede "Various Artists"; hiç bilinmiyorsa listenin sahibi. */
export function albumArtist(authors: (string | undefined)[], fallback?: string): string | undefined {
  const names = new Set(authors.filter((a): a is string => !!a).map(stripTopic))
  if (names.size > 1) return 'Various Artists'
  return [...names][0] ?? (fallback ? stripTopic(fallback) : undefined)
}
