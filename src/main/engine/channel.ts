import type { CollectionEntry, Section } from '@shared/types'
import { SECTIONS } from '../lib/lists'
import { siteOf } from '../lib/urls'
import { EngineError } from './errors'
import type { ParsedInfo } from './info'

/** Aynı anda sorgulanan sekme sayısı: hız için birden çok, sitenin bot denetimini kışkırtmayacak kadar az. */
const TAB_LIMIT = 2
const MISSING = /does not have a [\w-]+ tab/i

/**
 * Kanalın istenen sekmelerini sorgular; olmayan sekme atlanır, hata veren sekme bir kez daha denenir.
 * Videolar yine alınamazsa inceleme hata verir (yoksa "tümü" yalnız Shorts indirirdi); `tolerate`
 * takip denetimi içindir. Alınamayan diğer sekmeler `failedSections` ile bildirilir.
 */
export async function listChannel(
  fetch: (url: string) => Promise<ParsedInfo>, base: string, sections: Section[], url = base, tolerate = false
): Promise<ParsedInfo> {
  const wanted = SECTIONS.filter((s) => sections.includes(s))
  const results = new Map<Section, ParsedInfo>()
  const errors = new Map<Section, unknown>()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(TAB_LIMIT, wanted.length) }, async () => {
    while (next < wanted.length) {
      const section = wanted[next++]!
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          results.set(section, await fetch(`${base}/${section}`))
          errors.delete(section)
          break
        } catch (e) {
          if (e instanceof EngineError && MISSING.test(e.detail)) break
          errors.set(section, e)
          // Site zaten zorlandığını söylüyorsa hemen ikinci istek durumu kötüleştirir.
          if (e instanceof EngineError && (e.code === 'bot_check' || e.code === 'rate_limited')) break
        }
      }
    }
  }))
  if (!tolerate && errors.has('videos')) throw errors.get('videos')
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
    analysis: {
      type: 'collection', url, site: siteOf(url), title, author: name, kind: 'channel', entries, sections: present,
      failedSections: errors.size ? wanted.filter((s) => errors.has(s)) : undefined
    },
    thumbSource, videoId, upcoming: false, entryCount: entries.length, pendingIds, dates
  }
}
