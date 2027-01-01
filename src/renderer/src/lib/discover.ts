/** Başlangıç sayfası, fikirler, takip süzgeci ve yerel model için DOM'suz yardımcılar. */
import { medianViews, recentUploads } from '@shared/insights'
import type { Idea, NicheOutliers, ResearchVideo, SubscriptionFilter, VideoResearch, WatchedChannel } from '@shared/types'
import type { Lang } from './format'
import { csvText } from './research'

export const BREAKOUT_MULTIPLE = 3
export const BREAKOUT_DAYS = 7
const DAY = 86_400_000

/** İzlenen kanallarda son 7 günde yayınlanıp en az 3 kat izlenen videolar, yeniden eskiye. */
export function breakouts(watched: WatchedChannel[], now: number): ResearchVideo[] {
  const found = new Map<string, ResearchVideo>()
  for (const channel of watched) {
    for (const video of channel.videos) {
      const { multiple, publishedAt } = video
      if (multiple === undefined || multiple < BREAKOUT_MULTIPLE || publishedAt === undefined || now - publishedAt > BREAKOUT_DAYS * DAY) continue
      found.set(video.url, { ...video, author: video.author ?? channel.title, channelUrl: video.channelUrl ?? channel.url })
    }
  }
  return [...found.values()].sort((a, b) => b.publishedAt! - a.publishedAt!)
}

export interface Overview {
  videos: ResearchVideo[]
  week: number
  /** Birinin izlenmesi bile bilinmiyorsa toplam verilmez. */
  views?: number
  perHour?: number
  breakouts: number
}

/** İzlenen bütün kanalların son 7 günü ve son 30 videosu, bir arada. */
export function overview(watched: WatchedChannel[], now: number): Overview {
  const all = new Map(watched.flatMap((channel) => channel.videos.map((v) => [v.url, { ...v, author: v.author ?? channel.title }] as const)))
  const videos = [...all.values()]
  const week = videos.filter((v) => v.publishedAt !== undefined && now - v.publishedAt <= BREAKOUT_DAYS * DAY)
  const speeds = videos.flatMap((v) => v.perHour ?? [])
  return {
    videos,
    week: week.length,
    views: week.length && week.every((v) => v.views !== undefined) ? week.reduce((sum, v) => sum + v.views!, 0) : undefined,
    perHour: speeds.length ? Math.max(...speeds) : undefined,
    breakouts: breakouts(watched, now).length
  }
}

export interface ChannelRow {
  id: string
  title: string
  median?: number
  /** Bilinen video yoksa sayı verilmez. */
  uploads?: number
  /** Bir sekmede eldeki videoların hepsi son 30 günden: gerçek sayı daha yüksek olabilir. */
  atLeast: boolean
  perHour?: number
}

/** YouTube akışının bir sekmede verdiği en çok video sayısı. */
const FEED_SIZE = 15

export function compareChannels(watched: WatchedChannel[], now: number): ChannelRow[] {
  return watched.map((channel) => {
    const { videos } = channel
    const speeds = videos.flatMap((v) => v.perHour ?? [])
    const uploads = videos.length ? recentUploads(videos, now, 30) : undefined
    return {
      id: channel.id,
      title: channel.title,
      median: channel.medianViews ?? medianViews(videos),
      uploads,
      atLeast: [true, false].some((short) => {
        const tab = videos.filter((v) => !!v.short === short && v.publishedAt !== undefined)
        return tab.length >= FEED_SIZE && recentUploads(tab, now, 30) === tab.length
      }),
      perHour: speeds.length ? Math.max(...speeds) : undefined
    }
  })
}

export function videoIdOf(url: string): string | undefined {
  return /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/)([\w-]+)/.exec(url)?.[1]
}

export function ideaFrom(video: ResearchVideo | VideoResearch): Omit<Idea, 'savedAt' | 'note'> {
  const { url, title, thumb, author, channelUrl, views, multiple, publishedAt } = video
  return { id: videoIdOf(url) ?? ('id' in video ? video.id : url), url, title, thumb, author, channelUrl, views, multiple, publishedAt }
}

export type IdeaStage = NonNullable<Idea['stage']>
export const IDEA_STAGES: IdeaStage[] = ['idea', 'writing', 'filmed', 'published']

export function filterIdeas(ideas: Idea[], stage: IdeaStage | '', tag: string): Idea[] {
  return ideas.filter((i) => (!stage || i.stage === stage) && (!tag || !!i.tags?.includes(tag)))
}

export const ideaTags = (ideas: Idea[]): string[] =>
  [...new Set(ideas.flatMap((i) => i.tags ?? []))].sort((a, b) => a.localeCompare(b, 'tr'))

/** Virgülle yazılan etiketler: boş ve yinelenen atılır, en çok 10. */
export const ideaTagList = (text: string): string[] =>
  [...new Set(text.split(/[,\n]/).map((t) => t.trim()).filter(Boolean))].slice(0, 10)

export function ideasCsv(ideas: Idea[], headers: string[], lang: Lang, stages: Record<IdeaStage, string>): string {
  return csvText(
    headers,
    ideas.map((i) => [
      i.title,
      i.url,
      i.author ?? '',
      i.views === undefined ? '' : String(i.views),
      i.multiple === undefined ? '' : lang === 'tr' ? i.multiple.toFixed(2).replace('.', ',') : i.multiple.toFixed(2),
      i.publishedAt === undefined ? '' : new Date(i.publishedAt).toISOString().slice(0, 10),
      i.note,
      i.stage ? stages[i.stage] : '',
      (i.tags ?? []).join(', ')
    ]),
    lang
  )
}

export interface FilterForm {
  include: string
  exclude: string
  min: string
  max: string
}

export const EMPTY_FILTER: FilterForm = { include: '', exclude: '', min: '', max: '' }

export function filterForm(filter: SubscriptionFilter | undefined): FilterForm {
  const minutes = (seconds: number | undefined) => (seconds === undefined ? '' : String(Math.round((seconds / 60) * 100) / 100))
  return { include: filter?.include ?? '', exclude: filter?.exclude ?? '', min: minutes(filter?.minSeconds), max: minutes(filter?.maxSeconds) }
}

/** null: süzgeç yok. 'invalid': sayı okunamadı ya da en kısa, en uzundan büyük. */
export function filterFrom(form: FilterForm): SubscriptionFilter | null | 'invalid' {
  const seconds = (text: string): number | undefined => {
    const value = text.trim().replace(',', '.')
    return value ? Math.round(Number(value) * 60) : undefined
  }
  const include = form.include.trim()
  const exclude = form.exclude.trim()
  const minSeconds = seconds(form.min)
  const maxSeconds = seconds(form.max)
  const bad = (n: number | undefined) => n !== undefined && !(Number.isFinite(n) && n > 0)
  if (bad(minSeconds) || bad(maxSeconds) || (minSeconds ?? 0) > (maxSeconds ?? Infinity)) return 'invalid'
  const filter: SubscriptionFilter = {
    ...(include && { include }),
    ...(exclude && { exclude }),
    ...(minSeconds !== undefined && { minSeconds }),
    ...(maxSeconds !== undefined && { maxSeconds })
  }
  return Object.keys(filter).length ? filter : null
}


export interface ResultFilter {
  multiple: 'all' | '2' | '3' | '5'
  age: 'any' | '30' | '90' | '365'
  length: 'any' | 'short' | 'medium' | 'long'
}

export const NO_RESULT_FILTER: ResultFilter = { multiple: 'all', age: 'any', length: 'any' }

/** Tek tıkla seçilen hazır süzgeçler. */
export const RESULT_PRESETS = {
  outliers: { multiple: '3', age: 'any', length: 'any' },
  month: { multiple: '2', age: '30', length: 'any' },
  brief: { multiple: '2', age: 'any', length: 'short' },
  long: { multiple: '2', age: 'any', length: 'long' }
} as const satisfies Record<string, ResultFilter>

export type ResultPreset = keyof typeof RESULT_PRESETS

/** Hazır süzgeçler ve kaçar video bulduğu. Verisi olmayan ya da boş dönecek olan gösterilmez. */
export function resultPresets(videos: ResearchVideo[], now: number): { key: ResultPreset; count: number }[] {
  const has = filterable(videos)
  return (Object.keys(RESULT_PRESETS) as ResultPreset[]).flatMap((key) => {
    const want = RESULT_PRESETS[key]
    if (!has.multiple || (want.age !== 'any' && !has.age) || (want.length !== 'any' && !has.length)) return []
    const count = filterVideos(videos, want, now).length
    return count ? [{ key, count }] : []
  })
}

export const sameFilter = (a: ResultFilter, b: ResultFilter): boolean => a.multiple === b.multiple && a.age === b.age && a.length === b.length

/** Keşfet'e son bakıştan sonra yayınlananlar; ilk bakışta hiçbiri yeni sayılmaz. */
export const isNew = (video: ResearchVideo, since: number | undefined): boolean => since !== undefined && !!video.exact && video.publishedAt !== undefined && video.publishedAt > since

/** Verisi hiçbir videoda olmayan süzgeç gösterilmez. */
export function filterable(videos: ResearchVideo[]): Record<keyof ResultFilter, boolean> {
  return {
    multiple: videos.some((v) => v.multiple !== undefined),
    age: videos.some((v) => v.publishedAt !== undefined),
    length: videos.some((v) => v.duration !== undefined)
  }
}

/** Gösterilmeyen süzgeç uygulanmaz; gösterilen süzgeçte verisi olmayan video elenir. */
export function filterVideos(videos: ResearchVideo[], filter: ResultFilter, now: number): ResearchVideo[] {
  const has = filterable(videos)
  return videos.filter((v) => {
    if (has.multiple && filter.multiple !== 'all' && !((v.multiple ?? -1) >= Number(filter.multiple))) return false
    if (has.age && filter.age !== 'any' && !(v.publishedAt !== undefined && now - v.publishedAt <= Number(filter.age) * DAY)) return false
    if (!has.length || filter.length === 'any') return true
    const seconds = v.duration
    if (seconds === undefined) return false
    return filter.length === 'short' ? seconds < 240 : filter.length === 'long' ? seconds > 1200 : seconds >= 240 && seconds <= 1200
  })
}

/** Seyrek yükleyen kanalda patlayan video. Haftalık sayısı bilinmeyen kanal, sınır seçiliyse dışarıda kalır. */
export function filterOutliers(data: NicheOutliers, min: number, maxPerWeek: number | undefined): ResearchVideo[] {
  const perWeek = new Map(data.channels.map((c) => [c.url, c.perWeek]))
  return data.videos.filter((v) => {
    if ((v.multiple ?? 0) < min) return false
    if (maxPerWeek === undefined) return true
    const rate = perWeek.get(v.channelUrl ?? '')
    return rate !== undefined && rate <= maxPerWeek
  })
}

export function outliersCsv(data: NicheOutliers, videos: ResearchVideo[], headers: string[], lang: Lang): string {
  const channels = new Map(data.channels.map((c) => [c.url, c]))
  const decimal = (value: number | undefined) => (value === undefined ? '' : lang === 'tr' ? value.toFixed(2).replace('.', ',') : value.toFixed(2))
  return csvText(headers, videos.map((v) => {
    const channel = channels.get(v.channelUrl ?? '')
    return [
      v.title, v.url, channel?.title ?? v.author ?? '', v.channelUrl ?? '',
      v.views === undefined ? '' : String(v.views), decimal(v.multiple), decimal(channel?.perWeek),
      v.publishedAt === undefined ? '' : new Date(v.publishedAt).toISOString().slice(0, 10)
    ]
  }), lang)
}
