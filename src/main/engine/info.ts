import type { CollectionAnalysis, CollectionEntry, LangOption, VideoAnalysis, VideoOption } from '@shared/types'
import { cleanTitle } from '../lib/filenames'
import { isChannelUrl, isPostUrl, parseHttpUrl, siteOf } from '../lib/urls'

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
  description?: string
  uploader?: string
  channel?: string
  duration?: number | null
  thumbnail?: string
  thumbnails?: { url?: string; width?: number; height?: number }[]
  live_status?: string | null
  is_live?: boolean | null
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
  entryCount: number
}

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
  for (const f of formats) {
    if (!f.language || f.acodec === 'none') continue
    langs.set(f.language, Math.max(langs.get(f.language) ?? -99, f.language_preference ?? -1))
  }
  const original = [...langs].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { tracks: langs.size > 1 ? [...langs.keys()].map((code) => ({ code, name: langName(code) })) : [], original }
}

function toEntry(raw: RawInfo, index: number, referer: string, register: ThumbRegistrar): CollectionEntry | null {
  const url = raw.webpage_url ?? raw.url
  if (!url || !parseHttpUrl(url)) return null
  const thumb = pickThumb(raw)
  return {
    id: raw.id ?? String(index + 1),
    url,
    title: cleanTitle(siteOf(url), raw),
    duration: raw.duration ?? undefined,
    thumb: thumb ? register(thumb, referer) : undefined,
    author: raw.channel ?? raw.uploader,
    alreadyDownloaded: false
  }
}

export function parseInfo(info: RawInfo, url: string, register: ThumbRegistrar): ParsedInfo {
  const site = siteOf(url)
  const isList = info._type === 'playlist' || info._type === 'multi_video'
  const entries = (info.entries ?? []).filter((e): e is RawInfo => !!e)

  if (isList && !isPostUrl(url)) {
    const list = entries.map((e, i) => toEntry(e, i, url, register)).filter((e): e is CollectionEntry => !!e)
    const thumb = pickThumb(info) ?? (entries[0] ? pickThumb(entries[0]) : undefined)
    return {
      analysis: {
        type: 'collection', url, site,
        title: cleanTitle(site, info),
        author: info.channel ?? info.uploader,
        kind: isChannelUrl(url) ? 'channel' : 'playlist',
        entries: list
      },
      thumbSource: thumb,
      videoId: info.id,
      upcoming: false,
      entryCount: list.length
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
      title: cleanTitle(site, main),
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
    entryCount: isList ? Math.max(1, entries.length) : 1
  }
}
