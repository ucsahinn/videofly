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


export type BoundField = 'multiple' | 'views' | 'minutes' | 'days'
export const BOUND_FIELDS: BoundField[] = ['multiple', 'views', 'minutes', 'days']
export interface Bound {
  min?: number
  max?: number
}

/** Yeni alanlar isteğe bağlı: raporlar yalnız ilk üçüyle başlar. */
export interface ResultFilter {
  multiple: 'all' | '2' | '3' | '5'
  age: 'any' | '30' | '90' | '365'
  length: 'any' | 'short' | 'medium' | 'long'
  bounds?: Partial<Record<BoundField, Bound>>
  /** Virgülle yazılır: biri geçsin, hiçbiri geçmesin. */
  include?: string
  exclude?: string
  /** "Gördüklerimi gizle" açıkken gizlenenlerin anahtarları (seenKey). */
  hidden?: readonly string[]
}

export type QuickFilter = 'multiple' | 'age' | 'length'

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

/** Türkçe harf ve büyüklük farkı gözetilmez: "CANLI", "canli" ve "canlı" birdir. */
export const foldText = (text: string): string =>
  text.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '')

export function filterWords(text: string | undefined): string[] {
  const found = new Map((text ?? '').split(/[,\n]/).map((w) => w.trim()).filter(Boolean).map((w) => [foldText(w), w]))
  return [...found.values()]
}

/** Aynı video farklı adres biçimleriyle gelse de bir sayılır. */
export const seenKey = (url: string): string => videoIdOf(url) ?? url

/** Gizleme ayrı bir anahtardır; hazır süzgecin seçili görünmesini bozmaz. */
export function sameFilter(a: ResultFilter, b: ResultFilter): boolean {
  const key = (f: ResultFilter) =>
    JSON.stringify([
      f.multiple, f.age, f.length,
      BOUND_FIELDS.map((field) => [f.bounds?.[field]?.min ?? null, f.bounds?.[field]?.max ?? null]),
      filterWords(f.include), filterWords(f.exclude)
    ])
  return key(a) === key(b)
}

/** Keşfet'e son bakıştan sonra yayınlananlar; ilk bakışta hiçbiri yeni sayılmaz. */
export const isNew = (video: ResearchVideo, since: number | undefined): boolean => since !== undefined && !!video.exact && video.publishedAt !== undefined && video.publishedAt > since

/** Verisi hiçbir videoda olmayan süzgeç gösterilmez. */
export function filterable(videos: ResearchVideo[]): Record<QuickFilter, boolean> {
  return {
    multiple: videos.some((v) => v.multiple !== undefined),
    age: videos.some((v) => v.publishedAt !== undefined),
    length: videos.some((v) => v.duration !== undefined)
  }
}

export function boundable(videos: ResearchVideo[]): Record<BoundField, boolean> {
  const has = filterable(videos)
  return { multiple: has.multiple, views: videos.some((v) => v.views !== undefined), minutes: has.length, days: has.age }
}

const VALUES: Record<BoundField, (v: ResearchVideo, now: number) => number | undefined> = {
  multiple: (v) => v.multiple,
  views: (v) => v.views,
  minutes: (v) => (v.duration === undefined ? undefined : v.duration / 60),
  days: (v, now) => (v.publishedAt === undefined ? undefined : (now - v.publishedAt) / DAY)
}

type Verdict = 'pass' | 'out' | 'unknown' | 'seen'

/** Bilinen bir değer tutmuyorsa 'out'; yalnız bilinmeyen yüzünden kalıyorsa 'unknown'. */
function judge(videos: ResearchVideo[], filter: ResultFilter, now: number): (v: ResearchVideo) => Verdict {
  const has = filterable(videos)
  const bound = boundable(videos)
  const hidden = new Set(filter.hidden)
  const include = filterWords(filter.include).map(foldText)
  const exclude = filterWords(filter.exclude).map(foldText)
  return (v) => {
    let unknown = false
    const fails = (value: number | undefined, ok: (n: number) => boolean) => {
      if (value === undefined) {
        unknown = true
        return false
      }
      return !ok(value)
    }
    if (has.multiple && filter.multiple !== 'all' && fails(v.multiple, (n) => n >= Number(filter.multiple))) return 'out'
    if (has.age && filter.age !== 'any' && fails(VALUES.days(v, now), (n) => n <= Number(filter.age))) return 'out'
    if (has.length && filter.length !== 'any' && fails(v.duration, (s) => (filter.length === 'short' ? s < 240 : filter.length === 'long' ? s > 1200 : s >= 240 && s <= 1200))) return 'out'
    for (const field of BOUND_FIELDS) {
      const { min, max } = filter.bounds?.[field] ?? {}
      if (!bound[field] || (min === undefined && max === undefined)) continue
      if (fails(VALUES[field](v, now), (n) => n >= (min ?? -Infinity) && n <= (max ?? Infinity))) return 'out'
    }
    const title = foldText(v.title)
    if (include.length && !include.some((w) => title.includes(w))) return 'out'
    if (exclude.some((w) => title.includes(w))) return 'out'
    if (unknown) return 'unknown'
    return hidden.has(seenKey(v.url)) ? 'seen' : 'pass'
  }
}

/** Gösterilmeyen süzgeç uygulanmaz; gösterilen süzgeçte verisi olmayan video elenir. */
export function filterVideos(videos: ResearchVideo[], filter: ResultFilter, now: number): ResearchVideo[] {
  const verdict = judge(videos, filter, now)
  return videos.filter((v) => verdict(v) === 'pass')
}

/** Gördüğü için gizlenen ve değeri bilinmediği için elenen video sayıları. */
export function droppedCounts(videos: ResearchVideo[], filter: ResultFilter, now: number): { seen: number; unknown: number } {
  const verdicts = videos.map(judge(videos, filter, now))
  return { seen: verdicts.filter((v) => v === 'seen').length, unknown: verdicts.filter((v) => v === 'unknown').length }
}

export type WallForm = Record<BoundField, { min: string; max: string }> & { include: string; exclude: string }

export const emptyWallForm = (): WallForm => wallForm(NO_RESULT_FILTER)

export function wallForm(filter: ResultFilter): WallForm {
  const text = (n: number | undefined) => (n === undefined ? '' : String(n))
  const pair = (field: BoundField) => ({ min: text(filter.bounds?.[field]?.min), max: text(filter.bounds?.[field]?.max) })
  return { multiple: pair('multiple'), views: pair('views'), minutes: pair('minutes'), days: pair('days'), include: filter.include ?? '', exclude: filter.exclude ?? '' }
}

/** undefined: boş alan. NaN: okunamadı. İzlenmede "10.000" binlik ayırıcıdır, ötekilerde virgül ondalıktır. */
function formNumber(text: string, field: BoundField): number | undefined {
  let value = text.trim()
  if (!value) return undefined
  if (field === 'views' && /^\d{1,3}([.,\s]\d{3})+$/.test(value)) value = value.replace(/[.,\s]/g, '')
  value = value.replace(',', '.')
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN
}

export type WallError = { kind: 'number' } | { kind: 'order'; min: number; max: number }

export function readWallForm(form: WallForm):
  | { errors: Partial<Record<BoundField, WallError>> }
  | { errors?: undefined; patch: Pick<ResultFilter, 'bounds' | 'include' | 'exclude'> } {
  const errors: Partial<Record<BoundField, WallError>> = {}
  const bounds: Partial<Record<BoundField, Bound>> = {}
  for (const field of BOUND_FIELDS) {
    const min = formNumber(form[field].min, field)
    const max = formNumber(form[field].max, field)
    if (Number.isNaN(min) || Number.isNaN(max)) errors[field] = { kind: 'number' }
    else if (min !== undefined && max !== undefined && min > max) errors[field] = { kind: 'order', min, max }
    else if (min !== undefined || max !== undefined) bounds[field] = { ...(min !== undefined && { min }), ...(max !== undefined && { max }) }
  }
  if (Object.keys(errors).length) return { errors }
  const include = filterWords(form.include).join(', ')
  const exclude = filterWords(form.exclude).join(', ')
  return { patch: { bounds: Object.keys(bounds).length ? bounds : undefined, include: include || undefined, exclude: exclude || undefined } }
}

export interface ChipTexts {
  min: Record<BoundField, (value: string) => string>
  max: Record<BoundField, (value: string) => string>
  include: (word: string) => string
  exclude: (word: string) => string
  seen: string
  /** Hızlı seçimlerin seçenek adı. */
  quick: (key: QuickFilter, value: string) => string
}

export interface FilterChip {
  id: string
  text: string
  /** Bu çip kaldırılınca kalan süzgeç. */
  next: ResultFilter
}

/** Uygulanan her süzgece bir çip; verisi olmadığı için uygulanmayanın çipi de olmaz. */
export function filterChips(videos: ResearchVideo[], filter: ResultFilter, texts: ChipTexts, lang: Lang): FilterChip[] {
  const has = filterable(videos)
  const bound = boundable(videos)
  const number = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US')
  const chips: FilterChip[] = []
  for (const key of ['multiple', 'age', 'length'] as const) {
    const off = NO_RESULT_FILTER[key]
    if (has[key] && filter[key] !== off) chips.push({ id: key, text: texts.quick(key, filter[key]), next: { ...filter, [key]: off } })
  }
  for (const field of BOUND_FIELDS) {
    for (const side of ['min', 'max'] as const) {
      const value = filter.bounds?.[field]?.[side]
      if (!bound[field] || value === undefined) continue
      const { [side]: _removed, ...rest } = filter.bounds![field]!
      const { [field]: _field, ...others } = filter.bounds!
      const bounds = Object.keys(rest).length ? { ...others, [field]: rest } : others
      chips.push({ id: `${field}-${side}`, text: texts[side][field](number.format(value)), next: { ...filter, bounds: Object.keys(bounds).length ? bounds : undefined } })
    }
  }
  for (const key of ['include', 'exclude'] as const) {
    const words = filterWords(filter[key])
    for (const word of words) {
      const rest = words.filter((w) => w !== word).join(', ')
      chips.push({ id: `${key}-${word}`, text: texts[key](word), next: { ...filter, [key]: rest || undefined } })
    }
  }
  if (filter.hidden) chips.push({ id: 'seen', text: texts.seen, next: { ...filter, hidden: undefined } })
  return chips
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
