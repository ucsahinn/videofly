import type { CollectionEntry, Section } from '@shared/types'
import { SECTIONS } from '../lib/lists'
import { siteOf } from '../lib/urls'
import { EngineError } from './errors'
import type { ParsedInfo } from './info'

/** Aynı anda sorgulanan sekme sayısı: hız için birden çok, sitenin bot denetimini kışkırtmayacak kadar az. */
const TAB_LIMIT = 2
const MISSING = /does not have a [\w-]+ tab/i

/** Kanalın istenen sekmelerini sorgular; olmayan sekme atlanır, hata veren sekme kanalı düşürmez. */
export async function listChannel(
  fetch: (url: string) => Promise<ParsedInfo>, base: string, sections: Section[], url = base
): Promise<ParsedInfo> {
  const wanted = SECTIONS.filter((s) => sections.includes(s))
  const results = new Map<Section, ParsedInfo>()
  const errors = new Map<Section, unknown>()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(TAB_LIMIT, wanted.length) }, async () => {
    while (next < wanted.length) {
      const section = wanted[next++]!
      try {
        results.set(section, await fetch(`${base}/${section}`))
      } catch (e) {
        if (!(e instanceof EngineError && MISSING.test(e.detail))) errors.set(section, e)
      }
    }
  }))
  if (!results.size && errors.size) throw errors.values().next().value

  const entries: CollectionEntry[] = []
  const seen = new Set<string>()
  const present: Section[] = []
  const pendingIds = new Set<string>()
  const dates = new Map<string, number>()
  let name: string | undefined
  let thumbSource: string | undefined
  let videoId: string | undefined
  for (const section of wanted) {
    const parsed = results.get(section)
    if (parsed?.analysis.type !== 'collection') continue
    name ??= parsed.analysis.author ?? parsed.analysis.title.replace(/ - (Videos|Shorts|Live|Playlists)$/, '')
    thumbSource ??= parsed.thumbSource
    videoId ??= parsed.videoId
    for (const entry of parsed.analysis.entries) {
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      // Liste girdilerinde "kanal" alanı anlamsız bir etiket taşıyor.
      entries.push(section === 'playlists' ? { ...entry, section, author: undefined } : { ...entry, section })
      if (!present.includes(section)) present.push(section)
    }
    for (const id of parsed.pendingIds ?? []) pendingIds.add(id)
    for (const [id, date] of parsed.dates ?? []) dates.set(id, date)
  }
  const title = name ?? decodeURIComponent(base.split('/').at(-1) ?? base)
  return {
    analysis: { type: 'collection', url, site: siteOf(url), title, author: name, kind: 'channel', entries, sections: present },
    thumbSource, videoId, upcoming: false, entryCount: entries.length, pendingIds, dates,
    failed: [...errors.keys()]
  }
}
