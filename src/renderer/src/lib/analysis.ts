/** Niş, ilgi, denetim, yorum ve bölüm hesapları: DOM'suz. Veri yetmiyorsa sonuç yoktur. */
import { fold, median, medianViews } from '@shared/insights'
import type { KeywordInterest, NicheResearch, ResearchComment, ResearchVideo, TranscriptLine, VideoResearch } from '@shared/types'
import { formatDuration, type Lang } from './format'
import { terms } from './insights'
import { csvText } from './research'

export function nicheCsv(data: NicheResearch, headers: string[], lang: Lang): string {
  const rows = data.channels.map((c) => [
    c.title, c.url, c.followers === undefined ? '' : String(c.followers), String(c.videos.length),
    // Ana süreç bilinmeyen ortancayı 0 gönderir; ekran da boş bırakır
    c.medianViews > 0 ? String(Math.round(c.medianViews)) : '', c.videos[0]?.title ?? '', c.videos[0]?.url ?? ''
  ])
  return csvText(headers, rows, lang)
}

/** Kanalı en iyi ayıran başlık sözcükleri: en çok videoda geçenler. */
export function channelTopic(videos: ResearchVideo[], title: string, lang: Lang, limit = 3): string {
  const own = new Set(terms(title).map((w) => w.key))
  const found = new Map<string, { word: string; count: number }>()
  for (const video of videos) {
    const seen = new Set<string>()
    for (const { key, text } of terms(video.title)) {
      if (own.has(key) || seen.has(key) || /^\p{N}+$/u.test(key)) continue
      seen.add(key)
      const entry = found.get(key) ?? { word: text.toLocaleLowerCase(lang), count: 0 }
      entry.count++
      found.set(key, entry)
    }
  }
  return [...found.values()]
    .filter((w) => w.count >= 2)
    .sort((a, b) => b.count - a.count || b.word.length - a.word.length)
    .slice(0, limit)
    .map((w) => w.word)
    .join(' ')
}

export type Direction = 'rising' | 'falling' | 'flat'
const YEAR_MS = 365 * 86_400_000
const WEEK_MS = 7 * 86_400_000
/** Bu orandan küçük fark yön sayılmaz. */
const CLOSE = 0.15

/** Son 4 haftanın ortalaması 12 aylık ortalamayla karşılaştırılır. Nokta azsa ya da hep sıfırsa yön yoktur. */
export function interestDirection(points: KeywordInterest['points']): Direction | undefined {
  const last = points.at(-1)
  if (!last) return undefined
  const year = points.filter((p) => p.at > last.at - YEAR_MS)
  const recent = year.filter((p) => p.at > last.at - 4 * WEEK_MS)
  const mean = (list: KeywordInterest['points']) => list.reduce((sum, p) => sum + p.value, 0) / list.length
  if (year.length < 8 || !recent.length || recent.length === year.length || !mean(year)) return undefined
  const change = mean(recent) / mean(year) - 1
  return Math.abs(change) < CLOSE ? 'flat' : change > 0 ? 'rising' : 'falling'
}

/** Az noktadan çizgi çıkmaz. */
export const VIEW_POINTS_MIN = 3
export const VIEW_WINDOW = 72 * 3_600_000

export function recentViews(samples: { at: number; views: number }[], now: number): { at: number; views: number }[] | undefined {
  const list = samples.filter((s) => now - s.at <= VIEW_WINDOW).sort((a, b) => a.at - b.at)
  return list.length >= VIEW_POINTS_MIN ? list : undefined
}

export const TITLE_LIMIT = 60

/** En az 8 harfli ve hiç küçük harfi olmayan başlık. */
export const allCaps = (title: string): boolean => (title.match(/\p{L}/gu)?.length ?? 0) >= 8 && !/\p{Ll}/u.test(title)

export type ChannelFinding =
  | { id: 'longTitles' | 'capsTitles' | 'weak'; count: number; total: number }
  | { id: 'irregular'; count: number; total: number; typical: number }

export function channelAudit(videos: ResearchVideo[]): ChannelFinding[] {
  const found: ChannelFinding[] = []
  const total = videos.length
  const add = (id: 'longTitles' | 'capsTitles', count: number) => count && found.push({ id, count, total })
  add('longTitles', videos.filter((v) => [...v.title].length > TITLE_LIMIT).length)
  add('capsTitles', videos.filter((v) => allCaps(v.title)).length)

  // Kaba tarihler aynı güne yığılır: düzen yalnız kesin tarihlerden ölçülür.
  const dates = videos.flatMap((v) => (v.exact && v.publishedAt !== undefined ? [v.publishedAt] : [])).sort((a, b) => b - a)
  const gaps = dates.slice(1).map((at, i) => (dates[i]! - at) / 86_400_000)
  if (gaps.length >= 5) {
    const typical = median(gaps)!
    const long = gaps.filter((gap) => gap > Math.max(2 * typical, 2)).length
    if (long / gaps.length >= 0.25) found.push({ id: 'irregular', count: long, total: gaps.length, typical })
  }

  // Ortancanın altı her listede yaklaşık yarıdır; bilgi veren eşik ortancanın yarısıdır.
  const middle = medianViews(videos)
  const viewed = videos.filter((v) => v.views !== undefined)
  if (middle !== undefined && viewed.length >= 5) {
    const count = viewed.filter((v) => v.views! < middle / 2).length
    if (count) found.push({ id: 'weak', count, total: viewed.length })
  }
  return found
}

export type VideoFinding = 'emptyIntro' | 'noChapters' | 'noTags' | 'noCaptions' | 'longTitle'

/** İlk iki satırda bağlantı, etiket ve saat damgası dışında en az 5 sözcük aranır. */
function emptyIntro(description: string): boolean {
  const intro = description.trim().split(/\r?\n/).slice(0, 2).join(' ')
  const words = intro.replace(/https?:\/\/\S+|www\.\S+|#\S+|\d{1,2}(:\d{2})+/g, ' ').match(/[\p{L}]{2,}/gu)
  return (words?.length ?? 0) < 5
}

/** captions: döküm istenmediyse undefined. Eksik gelen sayfada boş alan "yok" sayılmaz. */
export function videoAudit(data: VideoResearch, captions: boolean | undefined): VideoFinding[] {
  const known = (present: boolean) => present || !data.partial
  const found: (VideoFinding | false)[] = [
    known(!!data.description) && emptyIntro(data.description) && 'emptyIntro',
    !data.partial && (data.duration ?? 0) > 8 * 60 && !data.chapters.length && 'noChapters',
    !data.partial && !data.tags.length && 'noTags',
    captions === false && 'noCaptions',
    [...data.title].length > TITLE_LIMIT && 'longTitle'
  ]
  return found.filter((f): f is VideoFinding => !!f)
}

export interface Repeat { phrase: string; count: number }
const REPEAT_MIN = 3

/** En az 3 ayrı yorumda geçen sözcük ve ikililer. Aynı yorumlarda geçen sözcük, ikilinin yanında yinelenmez. */
export function commentRepeats(comments: ResearchComment[], lang: Lang, limit = 10): Repeat[] {
  const found = new Map<string, { phrase: string; members: Set<number>; words: number }>()
  comments.forEach((comment, i) => {
    let previous: { key: string; text: string } | undefined
    for (const part of comment.text.split(/[.,!?;:\n]+/)) {
      previous = undefined
      for (const word of terms(part)) {
        const add = (key: string, phrase: string, words: number) => {
          const entry = found.get(key) ?? { phrase: phrase.toLocaleLowerCase(lang), members: new Set<number>(), words }
          entry.members.add(i)
          found.set(key, entry)
        }
        add(word.key, word.text, 1)
        // İkili yalnız metinde gerçekten yan yana duran sözcüklerden kurulur.
        if (previous && fold(part).includes(`${previous.key} ${word.key}`)) add(`${previous.key} ${word.key}`, `${previous.text} ${word.text}`, 2)
        previous = word
      }
    }
  })
  const frequent = [...found].filter(([, e]) => e.members.size >= REPEAT_MIN)
  const covered = new Set(frequent.flatMap(([key, e]) => (e.words === 2 ? key.split(' ').filter((w) => found.get(w)!.members.size === e.members.size) : [])))
  return frequent
    .filter(([key]) => !covered.has(key))
    .sort(([, a], [, b]) => b.members.size - a.members.size || b.words - a.words)
    .slice(0, limit)
    .map(([, e]) => ({ phrase: e.phrase, count: e.members.size }))
}

export const withPhrase = (comments: ResearchComment[], phrase: string): ResearchComment[] => {
  const wanted = fold(phrase)
  return comments.filter((c) => fold(c.text).includes(wanted))
}

export interface Chapter { start: number; title: string }
const CHAPTER_GAP = 10

/**
 * Bölüm taslağı: eşit aralıklı hedeflerin yakınında en uzun duraklamadan sonraki satır seçilir.
 * YouTube en az 3 bölüm ve her biri en az 10 saniye ister; sağlanamıyorsa taslak yoktur.
 */
export function chapterDraft(lines: TranscriptLine[], duration: number | undefined, intro: string): Chapter[] | undefined {
  const total = Math.floor(duration ?? (lines.at(-1)?.start ?? 0) + CHAPTER_GAP)
  if (total < 3 * CHAPTER_GAP || lines.length < 3) return undefined
  const count = Math.min(10, Math.max(3, Math.round(total / 180)))
  const spacing = total / count
  const chapters: Chapter[] = [{ start: 0, title: intro }]
  for (let i = 1; i < count; i++) {
    const ideal = i * spacing
    const last = chapters.at(-1)!.start
    const usable = lines
      .map((line, j) => ({ line, at: Math.floor(line.start), gap: line.start - (lines[j - 1]?.start ?? 0) }))
      .filter((c) => c.at - last >= CHAPTER_GAP && total - c.at >= CHAPTER_GAP && Math.abs(c.at - ideal) <= spacing / 2)
    const near = usable.filter((c) => Math.abs(c.at - ideal) <= spacing * 0.35)
    const pick = (near.length ? near : usable).sort((a, b) => b.gap - a.gap || Math.abs(a.at - ideal) - Math.abs(b.at - ideal))[0]
    if (!pick) continue
    const title = pick.line.text.replace(/\[[^\]]*\]/g, ' ').trim().split(/\s+/).slice(0, 6).join(' ').replace(/[.,;:]+$/, '')
    chapters.push({ start: pick.at, title: title || intro })
  }
  return chapters.length >= 3 ? chapters : undefined
}

export const chapterText = (chapters: Chapter[]): string => chapters.map((c) => `${formatDuration(c.start)} ${c.title}`).join('\n')

export type ChapterProblem = 'first' | 'count' | 'gap' | 'title'

/** Elle düzenlenen taslak da YouTube kurallarına bakılır. */
export function chapterProblem(text: string, duration: number | undefined): ChapterProblem | undefined {
  const starts: number[] = []
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const match = /^((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s+(.*))?$/.exec(line)
    if (!match) continue
    if (!match[2]?.trim()) return 'title'
    starts.push(match[1]!.split(':').reduce((sum, part) => sum * 60 + Number(part), 0))
  }
  if (starts[0] !== 0) return 'first'
  if (starts.length < 3) return 'count'
  const short = starts.some((start, i) => i > 0 && start - starts[i - 1]! < CHAPTER_GAP)
  return short || (duration !== undefined && duration - starts.at(-1)! < CHAPTER_GAP) ? 'gap' : undefined
}

/** Virgül ya da satır sonuyla ayrılmış etiketler. */
export const parseTags = (text: string): string[] => text.split(/[,\n]+/).map((tag) => tag.trim()).filter(Boolean)

const YOUTUBE_TITLE_MAX = 100
const YOUTUBE_TAGS_MAX = 500

export type DraftFinding =
  | { id: 'longTitle'; length: number; head: string }
  | { id: 'overLimit'; length: number }
  | { id: 'capsWords'; words: string[] }
  | { id: 'emptyIntro' }
  | { id: 'chapters'; problem: ChapterProblem }
  | { id: 'links'; count: number }
  | { id: 'longTags'; length: number }
  | { id: 'repeatedTags'; tags: string[] }

/** YouTube sınırı ayraç virgüllerini ve boşluklu etiketin tırnaklarını da sayar. */
export const tagsLength = (tags: string[]): number => tags.reduce((sum, tag) => sum + [...tag].length + (tag.includes(' ') ? 2 : 0), Math.max(0, tags.length - 1))

/** Yüklemeden önce yapıştırılan metne kurallar. Boş alan denetlenmez. */
export function draftAudit(title: string, description: string, tags: string[]): DraftFinding[] {
  const found: DraftFinding[] = []
  const letters = [...title.trim()]
  if (letters.length > YOUTUBE_TITLE_MAX) found.push({ id: 'overLimit', length: letters.length })
  else if (letters.length > TITLE_LIMIT) found.push({ id: 'longTitle', length: letters.length, head: letters.slice(0, TITLE_LIMIT).join('').trim() })
  const caps = (title.match(/\p{L}{3,}/gu) ?? []).filter((word) => !/\p{Ll}/u.test(word))
  if (caps.length) found.push({ id: 'capsWords', words: caps })
  if (description.trim()) {
    if (emptyIntro(description)) found.push({ id: 'emptyIntro' })
    const stamped = description.split(/\r?\n/).some((line) => /^\s*(\d{1,2}:)?\d{1,2}:\d{2}\b/.test(line))
    const problem = stamped ? chapterProblem(description, undefined) : undefined
    if (problem) found.push({ id: 'chapters', problem })
    const links = description.match(/(https?:\/\/|www\.)\S+/gi)?.length
    if (links) found.push({ id: 'links', count: links })
  }
  const length = tagsLength(tags)
  if (length > YOUTUBE_TAGS_MAX) found.push({ id: 'longTags', length })
  const keys = tags.map(fold)
  const repeated = tags.filter((_, i) => keys.indexOf(keys[i]!) !== i)
  if (repeated.length) found.push({ id: 'repeatedTags', tags: [...new Set(repeated)] })
  return found
}

/** Ayrıntısı aynı olan satırlar birleşir; hepsi aynıysa tek grup kalır. */
export function groupSame(rows: { label: string; detail: string }[]): { labels: string[]; detail: string }[] {
  const groups = new Map<string, string[]>()
  for (const row of rows) groups.set(row.detail, [...(groups.get(row.detail) ?? []), row.label])
  return [...groups].map(([detail, labels]) => ({ labels, detail }))
}

export const SMALL_CHANNEL = 10_000
export type NicheSort = 'views' | 'ratio'
type NicheChannel = NicheResearch['channels'][number]

export const viewsPerFollower = (c: Pick<NicheChannel, 'followers' | 'medianViews'>): number | undefined =>
  c.followers ? c.medianViews / c.followers : undefined

/** Orana göre sıralamada takipçisi bilinmeyenler sona kalır; küçük kanal süzgeci onları almaz. */
export function nicheChannels(channels: NicheChannel[], sort: NicheSort, smallOnly: boolean): NicheChannel[] {
  const score = (c: NicheChannel) => (sort === 'views' ? c.medianViews : (viewsPerFollower(c) ?? -1))
  return channels
    .filter((c) => !smallOnly || (c.followers !== undefined && c.followers < SMALL_CHANNEL))
    .sort((a, b) => score(b) - score(a))
}

export const COMPARE_MAX = 5

/** Açık sözcük ve virgülle yazılanlar; yinelenen bir kez. İlk 5'ten fazlası alınmaz. */
export function compareTerms(term: string, others: string): string[] {
  const all = [term, ...others.split(/[,\n]+/)].map((t) => t.trim()).filter((t) => t && t.length <= 100)
  return [...new Map(all.map((t) => [fold(t), t])).values()].slice(0, COMPARE_MAX)
}

/** Her sözcüğün dönem ortalaması, en yüksek ve son değeri; ortalaması yüksek olan önce. index çizgisinin sırasıdır. */
export function compareSummary(points: { values: number[] }[], terms: string[]): { term: string; index: number; mean: number; peak: number; last: number }[] {
  if (!points.length) return []
  return terms
    .map((term, index) => {
      const values = points.map((p) => p.values[index] ?? 0)
      return { term, index, mean: Math.round(values.reduce((sum, v) => sum + v, 0) / values.length), peak: Math.max(...values), last: values.at(-1)! }
    })
    .sort((a, b) => b.mean - a.mean)
}
