/** YouTube araması için kısa yol: motoru açmadan arama sayfasını okur. Okuyamazsa motor kullanılır. */
import type { RawInfo } from './engine/info'
import { isObject } from './settings'

type Json = Record<string, unknown>
type Entry = RawInfo & { channel_url?: string; channel_id?: string }
export type SearchPage = (term: string, signal: AbortSignal) => Promise<RawInfo | undefined>

const LIMIT = 20
/** Sayfa okunamadıysa (onay sayfası, yeni biçim) her aramada yeniden denenmez. */
const REST_MS = 10 * 60_000
const OFFLINE_MS = 60_000
/** Takılan sayfa aramayı motordan uzun bekletmesin. */
const WAIT_MS = 6_000
/** yt-dlp aramasıyla aynı süzgeç: yalnız videolar. */
const ONLY_VIDEOS = 'EgIQAfABAQ=='
const VIDEO_ID = /^[\w-]{11}$/
const DAY = 86_400
const AGO: [RegExp, number][] = [
  [/^s/, 1], [/^mo/, 30 * DAY], [/^m/, 60], [/^h/, 3600], [/^d/, DAY], [/^w/, 7 * DAY], [/^y/, 365 * DAY]
]

const text = (v: unknown): string | undefined => {
  if (!isObject(v)) return undefined
  if (typeof v.simpleText === 'string') return v.simpleText
  return Array.isArray(v.runs) ? v.runs.map((r) => (isObject(r) && typeof r.text === 'string' ? r.text : '')).join('') || undefined : undefined
}
const at = (v: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>((o, key) => (isObject(o) || Array.isArray(o) ? (o as Json)[key] : undefined), v)

/** "3 weeks ago", "1y ago", "Streamed 2 days ago": yaklaşık yayın anı, saniye. */
export function parseAgo(value: string | undefined, now: number): number | undefined {
  const match = /(\d+)\s*([a-z]+)\s+ago/i.exec(value ?? '')
  const unit = match && AGO.find(([name]) => name.test(match[2]!.toLowerCase()))?.[1]
  return unit ? Math.floor(now / 1000) - Number(match[1]) * unit : undefined
}

const parseLength = (value: string | undefined): number | undefined =>
  value && /^\d+(:\d\d){1,2}$/.test(value) ? value.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : undefined

const parseViews = (value: string | undefined): number | undefined => {
  if (/^no views$/i.test(value ?? '')) return 0
  const count = /^([\d,]+) views?$/i.exec(value ?? '')?.[1]
  return count ? Number(count.replaceAll(',', '')) : undefined
}

function toEntry(v: Json, now: number): Entry | undefined {
  const id = v.videoId
  const title = text(v.title)
  if (typeof id !== 'string' || !VIDEO_ID.test(id) || !title) return undefined
  const channel = at(v.ownerText, 'runs', 0, 'navigationEndpoint', 'browseEndpoint', 'browseId')
  const link = at(v.navigationEndpoint, 'commandMetadata', 'webCommandMetadata', 'url')
  const live = JSON.stringify(v.badges ?? '').includes('BADGE_STYLE_TYPE_LIVE_NOW')
  const known = typeof channel === 'string' && /^UC[\w-]{22}$/.test(channel) ? channel : undefined
  return {
    id, title,
    url: typeof link === 'string' && link.startsWith('/shorts/') ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    channel: text(v.ownerText), uploader: text(v.ownerText),
    channel_id: known, channel_url: known && `https://www.youtube.com/channel/${known}`,
    duration: parseLength(text(v.lengthText)),
    view_count: parseViews(text(v.viewCountText)),
    timestamp: parseAgo(text(v.publishedTimeText), now),
    thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, width: 320, height: 180 }],
    live_status: live ? 'is_live' : v.upcomingEventData ? 'is_upcoming' : undefined
  }
}

/** Biçim tanınmıyorsa undefined: yarım bilgiyle sonuç gösterilmez. Sayfa düzgün ama sonuç yoksa liste boştur. */
export function parseSearchPage(html: string, term: string, now: number): RawInfo | undefined {
  const mark = 'var ytInitialData = '
  const start = html.indexOf(mark)
  const end = start < 0 ? -1 : html.indexOf(';</script>', start)
  if (end < 0) return undefined
  let data: unknown
  try {
    data = JSON.parse(html.slice(start + mark.length, end))
  } catch {
    return undefined
  }
  const sections = at(data, 'contents', 'twoColumnSearchResultsRenderer', 'primaryContents', 'sectionListRenderer', 'contents')
  if (!Array.isArray(sections)) return undefined
  const seen = new Set<string>()
  // Yalnız asıl liste: araya giren raflar ve öneriler sonuç değildir.
  const items = sections.flatMap((s) => at(s, 'itemSectionRenderer', 'contents') ?? [])
  const has = (...kinds: string[]) => items.some((i) => kinds.some((kind) => at(i, kind)))
  if (has('backgroundPromoRenderer', 'messageRenderer') && !has('videoRenderer', 'lockupViewModel')) return { _type: 'playlist', id: term, title: term, entries: [] }
  const entries = items.flatMap((item) => {
    const video = at(item, 'videoRenderer')
    const entry = isObject(video) ? toEntry(video, now) : undefined
    if (!entry || seen.has(entry.id!)) return []
    seen.add(entry.id!)
    return entry
  }).slice(0, LIMIT)
  const full = entries.filter((e) => e.live_status || (e.view_count !== undefined && e.timestamp !== undefined && e.channel_url))
  // Birkaç videoda sayı eksik olabilir; çoğunda eksikse sayfa değişmiştir.
  // Sonuçlar yeni bir öğe türüne taşındıysa kalan birkaç eski öğe bütün liste sanılmasın.
  const unknown = items.filter((i) => at(i, 'lockupViewModel')).length
  return entries.length > unknown && full.length >= entries.length / 2 ? { _type: 'playlist', id: term, title: term, entries } : undefined
}

export function createSearchPage(fetchText: (url: string, signal: AbortSignal) => Promise<string>, log: (message: string) => void, now = Date.now): SearchPage {
  let restUntil = 0
  return async (term, signal) => {
    if (now() < restUntil) return undefined
    const url = `https://www.youtube.com/results?${new URLSearchParams({ search_query: term, sp: ONLY_VIDEOS, hl: 'en' })}`
    let found: RawInfo | undefined
    let rest = REST_MS
    try {
      found = parseSearchPage(await fetchText(url, AbortSignal.any([signal, AbortSignal.timeout(WAIT_MS)])), term, now())
    } catch {
      // Ağ hatasını da motor bildirir; iletisi daha açıklayıcıdır.
      if (signal.aborted) return undefined
      rest = OFFLINE_MS
    }
    if (!found) {
      restUntil = now() + rest
      log('arama sayfası okunamadı, motor kullanılıyor')
    }
    // Boş sonucu motor da sorar: gerçekten sonuç yoksa o söyler.
    return found?.entries?.length ? found : undefined
  }
}
