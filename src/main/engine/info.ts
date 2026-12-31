import type { CollectionAnalysis, CollectionEntry, LangOption, VideoAnalysis, VideoOption } from '@shared/types'
import { cleanTitle } from '../lib/filenames'
import { isChannelUrl, isPostUrl, normalizeUrl, remoteAllowed, siteOf, onDomain, parseHttpUrl } from '../lib/urls'

export interface RawFormat {
  format_id?: string
  vcodec?: string | null
  acodec?: string | null
  width?: number | null
  height?: number | null
  fps?: number | null
  dynamic_range?: string | null
  filesize?: number | null
  filesize_approx?: number | null
  tbr?: number | null
  language?: string | null
  language_preference?: number | null
}

export interface RawInfo {
  _type?: string
  id?: string
  url?: string
  webpage_url?: string
  title?: string
  extractor?: string
  description?: string
  uploader?: string
  channel?: string
  duration?: number | null
  thumbnail?: string
  thumbnails?: { url?: string; width?: number; height?: number }[]
  live_status?: string | null
  is_live?: boolean | null
  timestamp?: number | null
  release_timestamp?: number | null
  upload_date?: string | null
  view_count?: number | null
  playlist_count?: number | null
  formats?: RawFormat[]
  subtitles?: Record<string, { name?: string }[]>
  automatic_captions?: Record<string, { name?: string }[]>
  entries?: (RawInfo | null)[]
}

export type ThumbRegistrar = (url: string, referer: string) => string

export interface ParsedInfo {
  analysis: VideoAnalysis | CollectionAnalysis
  /** Videonun kaynak görsel adresi (indirme satırı için önbelleğe alınır). */
  thumbSource?: string
  videoId?: string
  originalLang?: string
  upcoming: boolean
  /** Şu an yayında ya da yayın kaydı henüz işleniyor. */
  live?: boolean
  entryCount: number
  /** Koleksiyonda henüz sıradan video olmayan öğeler. */
  pendingIds?: Set<string>
  /** Koleksiyonda tarihi bilinen öğeler (yalnız sıralama için). */
  dates?: Map<string, number>
}

const isPending = (status: string | null | undefined) => status === 'is_upcoming' || status === 'is_live' || status === 'post_live'

function pickThumb(info: RawInfo): string | undefined {
  if (info.thumbnail) return info.thumbnail
  const list = (info.thumbnails ?? []).filter((t) => t.url)
  // Liste öğelerinde orta boy yeterli.
  return (list.find((t) => (t.width ?? 0) >= 320) ?? list.at(-1))?.url
}

const isVideo = (f: RawFormat) => f.vcodec !== 'none' && !!f.height
const isAudio = (f: RawFormat) => f.acodec !== 'none' && (f.vcodec === 'none' || !f.height)
const size = (f: RawFormat) => f.filesize ?? f.filesize_approx ?? undefined

export function codecName(codec: string | null | undefined): string {
  if (!codec || codec === 'none') return ''
  if (/^av01/.test(codec)) return 'av1'
  if (/^(vp09|vp9)/.test(codec)) return 'vp9'
  if (/^(avc|h264)/.test(codec)) return 'h264'
  if (/^(hev|hvc|h265|dvh)/.test(codec)) return 'hevc'
  return codec.split('.')[0]!
}

export function videoOptions(formats: RawFormat[], audioBytes?: number): VideoOption[] {
  const best = new Map<string, { option: VideoOption; tbr: number }>()
  for (const f of formats.filter(isVideo)) {
    const height = f.width ? Math.min(f.width, f.height!) : f.height!
    const fps = Math.round(f.fps ?? 0)
    const hdr = !!f.dynamic_range && f.dynamic_range !== 'SDR'
    const key = `${height}-${fps}-${hdr}`
    const tbr = f.tbr ?? 0
    const current = best.get(key)
    const own = size(f)
    const bytes = own ? own + (f.acodec === 'none' ? (audioBytes ?? 0) : 0) : current?.option.bytes
    if (!current || tbr > current.tbr) {
      best.set(key, { option: { height, fps, hdr, codec: codecName(f.vcodec), bytes }, tbr })
    } else current.option.bytes ??= bytes
  }
  return [...best.values()]
    .map((v) => v.option)
    .sort((a, b) => b.height - a.height || b.fps - a.fps || Number(b.hdr) - Number(a.hdr))
}

const languageNames = new Intl.DisplayNames(['tr'], { type: 'language', fallback: 'code' })
function langName(code: string, given?: string): string {
  if (given) return given
  try {
    return languageNames.of(code) ?? code
  } catch {
    return code
  }
}

function subtitleOptions(info: RawInfo): LangOption[] {
  const manual = Object.entries(info.subtitles ?? {}).filter(([code]) => code !== 'live_chat')
  const taken = new Set(manual.map(([code]) => code))
  const auto = Object.entries(info.automatic_captions ?? {}).filter(([code]) => !taken.has(code))
  return [
    ...manual.map(([code, v]) => ({ code, name: langName(code, v[0]?.name) })),
    ...auto.map(([code, v]) => ({ code, name: langName(code, v[0]?.name), auto: true }))
  ]
}

function audioLanguages(formats: RawFormat[]): { tracks: LangOption[]; original?: string } {
  const langs = new Map<string, number>()
  // Dublaj yalnız ayrı ses akışı olarak eklenebilir; birleşik akışlardaki dil seçilemez.
  const separate = formats.filter((f) => f.language && isAudio(f))
  for (const f of separate.length ? separate : formats) {
    if (!f.language || f.acodec === 'none') continue
    langs.set(f.language, Math.max(langs.get(f.language) ?? -99, f.language_preference ?? -1))
  }
  // Tercihler eşitse hangisinin özgün olduğu bilinmez: tahmin, istenen dublajı eletirdi.
  const [first, second] = [...langs].sort((a, b) => b[1] - a[1])
  const original = first && (!second || first[1] > second[1]) ? first[0] : undefined
  return { tracks: langs.size > 1 ? [...langs.keys()].map((code) => ({ code, name: langName(code) })) : [], original }
}

export const entryDate = (raw: RawInfo): number | undefined =>
  raw.timestamp ?? raw.release_timestamp ?? (raw.upload_date ? Date.parse(raw.upload_date.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')) / 1000 || undefined : undefined)

/**
 * Aynı sayfadaki birkaç videonun hepsi sayfanın adresini taşır; tek tek eklenemez.
 * Liste gibi davranılırsa her seçim aynı sayfayı yeniden açar.
 */
function sharesPage(info: RawInfo, entries: RawInfo[], url: string): boolean {
  const pages = new Set([url, info.webpage_url].filter((u): u is string => !!u).map((u) => normalizeUrl(u).url))
  return entries.some((e) => {
    const own = e.webpage_url ?? e.url
    return !own || pages.has(normalizeUrl(own).url)
  })
}

/** Başlıksız girdide, ayrıntısı gelene kadar adresin okunur son parçası. */
export function slugTitle(url: string): string | undefined {
  const last = parseHttpUrl(url)?.pathname.split('/').filter(Boolean).at(-1) ?? ''
  return /^[a-z0-9]+([-_][a-z0-9]+)+$/i.test(last) ? last.replace(/[-_]+/g, ' ') : undefined
}

/** Yalnız ses sunan siteler: listeleri ses olarak önerilir. */
const AUDIO_SITES = ['soundcloud.com', 'bandcamp.com', 'mixcloud.com', 'audiomack.com']

/** Ayrıntısı listeyle gelmeyen girdi. YouTube listeleri zaten doludur; fazladan istek atılmaz. */
export const isBare = (e: CollectionEntry): boolean =>
  e.duration === undefined && !e.thumb && e.section !== 'playlists' && siteOf(e.url) !== 'youtube'

export function toEntry(raw: RawInfo, index: number, referer: string, register: ThumbRegistrar): CollectionEntry | null {
  const url = raw.webpage_url ?? raw.url
  if (!url || !remoteAllowed(url, referer)) return null
  const thumb = pickThumb(raw)
  const date = entryDate(raw)
  return {
    id: raw.id ?? String(index + 1),
    url,
    title: raw.title ? cleanTitle(siteOf(url), raw) : slugTitle(url) ?? cleanTitle(siteOf(url), raw),
    duration: raw.duration ?? undefined,
    thumb: thumb ? register(thumb, referer) : undefined,
    author: raw.channel ?? raw.uploader,
    views: raw.view_count ?? undefined,
    publishedAt: date === undefined ? undefined : date * 1000,
    count: raw.playlist_count ?? undefined,
    alreadyDownloaded: false
  }
}

export function parseInfo(info: RawInfo, url: string, register: ThumbRegistrar): ParsedInfo {
  const site = siteOf(url)
  const isList = info._type === 'playlist' || info._type === 'multi_video'
  const entries = (info.entries ?? []).filter((e): e is RawInfo => !!e)

  if (isList && !isPostUrl(url) && !sharesPage(info, entries, url)) {
    const seen = new Set<string>()
    const pendingIds = new Set<string>()
    const dates = new Map<string, number>()
    const list: CollectionEntry[] = []
    entries.forEach((raw, i) => {
      const entry = toEntry(raw, i, url, register)
      if (!entry || seen.has(entry.url)) return
      seen.add(entry.url)
      list.push(entry)
      if (isPending(raw.live_status)) pendingIds.add(entry.id)
      const date = entryDate(raw)
      if (date !== undefined) dates.set(entry.id, date)
    })
    const thumb = pickThumb(info) ?? (entries[0] ? pickThumb(entries[0]) : undefined)
    return {
      analysis: {
        type: 'collection', url, site,
        title: cleanTitle(site, info),
        author: info.channel ?? info.uploader,
        kind: isChannelUrl(url) ? 'channel' : 'playlist',
        entries: list,
        ...(AUDIO_SITES.some((d) => onDomain(site, d)) && { audioOnly: true })
      },
      thumbSource: thumb,
      videoId: info.id,
      upcoming: false,
      entryCount: list.length,
      pendingIds,
      dates
    }
  }

  const main = isList ? { ...info, ...entries[0], title: info.title ?? entries[0]?.title } : info
  const formats = main.formats ?? []
  const audio = formats.filter(isAudio).map(size).filter((n): n is number => !!n)
  const audioBytes = audio.length ? Math.max(...audio) : undefined
  const { tracks, original } = audioLanguages(formats)
  const thumb = pickThumb(main) ?? pickThumb(info)
  return {
    analysis: {
      type: 'video', url, site,
      // yt-dlp sayfadaki tek videoya da "(1)" ekler.
      title: cleanTitle(site, main.extractor === 'html5' ? { ...main, title: main.title?.replace(/ \(1\)$/, '') } : main),
      author: main.channel ?? main.uploader,
      duration: main.duration ?? undefined,
      thumb: thumb ? register(thumb, url) : undefined,
      isLive: main.is_live === true || main.live_status === 'is_live',
      videoOptions: videoOptions(formats, audioBytes),
      audioBytes,
      subtitles: subtitleOptions(main),
      audioTracks: tracks
    },
    thumbSource: thumb,
    videoId: info.id ?? main.id,
    originalLang: original,
    upcoming: main.live_status === 'is_upcoming',
    live: main.is_live === true || isPending(main.live_status),
    entryCount: isList ? Math.max(1, entries.length) : 1
  }
}
