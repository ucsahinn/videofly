/** Araştır ve Düzenle ekranlarının DOM'suz yardımcıları. Hesaplar @shared/insights'tadır. */
import type { Clip, EditRequest, ResearchComment, ResearchVideo, TranscriptLine, VideoResearch, CaptionWord, Settings } from '@shared/types'
import { fold } from '@shared/insights'
import { formatDuration, formatNumber, type Lang } from './format'
import type { Part } from './parts'

/** Yalnız en son isteğin yanıtı sayılır: next() yeni isteği başlatır, dönen işlev "hâlâ güncel mi" der. */
export function createSequencer(): () => () => boolean {
  let latest = 0
  return () => {
    const mine = ++latest
    return () => mine === latest
  }
}

export const compact = (value: number, lang: Lang): string =>
  new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

/** 10'un altında bir ondalık: "4,2"; üstünde tam sayı. */
export const multipleNumber = (value: number, lang: Lang): string => formatNumber(value, lang, value < 10 ? 1 : 0)

export const percent = (ratio: number, lang: Lang): string => {
  const value = formatNumber(ratio * 100, lang, 1)
  return lang === 'tr' ? `%${value}` : `${value}%`
}

export function formatAge(timestamp: number, lang: Lang, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { numeric: 'auto' })
  const hours = Math.max(0, (now - timestamp) / 3_600_000)
  const days = hours / 24
  if (hours < 24) return rtf.format(-Math.round(hours), 'hour')
  if (days < 45) return rtf.format(-Math.round(days), 'day')
  if (days < 365) return rtf.format(-Math.round(days / 30.4), 'month')
  return rtf.format(-Math.floor(days / 365), 'year')
}

export type SortKey = 'multiple' | 'views' | 'newest'

/** Değeri olmayanlar sona kalır; eşitlikte gelen sıra korunur. */
export function sortVideos<T extends ResearchVideo>(videos: T[], key: SortKey): T[] {
  const value = (v: T) => (key === 'newest' ? v.publishedAt : v[key]) ?? -1
  // Kanal akışı zaten yeniden eskiye gelir; tarihsiz girdiler yerinden oynamasın.
  if (key === 'newest' && videos.some((v) => v.publishedAt === undefined)) return videos
  return [...videos].sort((a, b) => value(b) - value(a))
}

export const sameChannel = (a: string, b: string): boolean => {
  const clean = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/(videos|shorts|streams|featured)?\/?$/, '').toLowerCase()
  return clean(a) === clean(b)
}

/** Tablo programı formül sanmasın: tehlikeli ilk karakterin önüne kesme işareti konur. */
const cell = (value: string): string => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`

export function csvText(headers: string[], rows: string[][], lang: Lang): string {
  // Türkçe Excel virgülü ondalık sayar; ayırıcı noktalı virgüldür.
  const separator = lang === 'tr' ? ';' : ','
  return `\uFEFF${[headers, ...rows].map((row) => row.map(cell).join(separator)).join('\r\n')}\r\n`
}

export function toCsv(videos: ResearchVideo[], headers: string[], lang: Lang): string {
  const rows = videos.map((v) => [
    v.title,
    v.url,
    v.views === undefined ? '' : String(v.views),
    v.multiple === undefined ? '' : lang === 'tr' ? v.multiple.toFixed(2).replace('.', ',') : v.multiple.toFixed(2),
    v.publishedAt === undefined ? '' : isoDay(v.publishedAt),
    v.duration === undefined ? '' : String(Math.round(v.duration)),
    // Liste cevabında izlenme yuvarlak, tarih kabadır: gün gibi görünen değer kesin sanılmasın.
    lang === 'tr' ? (v.exact ? 'kesin' : 'yaklaşık') : v.exact ? 'exact' : 'approximate'
  ])
  return csvText(headers, rows, lang)
}

export function postCsv(videos: ResearchVideo[], headers: string[], lang: Lang): string {
  const count = (value: number | undefined) => (value === undefined ? '' : String(value))
  return csvText(headers, videos.map((v) => [
    v.title, v.url, count(v.views), count(v.likes), count(v.comments), count(v.shares), count(v.saves),
    v.publishedAt === undefined ? '' : isoDay(v.publishedAt),
    v.duration === undefined ? '' : String(Math.round(v.duration)), v.sound ?? ''
  ]), lang)
}

export const fileName = (title: string, extension = 'csv'): string =>
  `${title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'videofly'}.${extension}`

/** Zamanlı düz metin: her satır "1:23 söylenen". */
export const transcriptText = (lines: TranscriptLine[]): string => lines.map((l) => `${formatDuration(l.start)} ${l.text}`).join('\r\n') + '\r\n'

export const OPENING_SECONDS = 60
export const opening = (lines: TranscriptLine[]): TranscriptLine[] => lines.filter((l) => l.start < OPENING_SECONDS)

export function searchLines(lines: TranscriptLine[], query: string): TranscriptLine[] {
  const wanted = fold(query.trim())
  return wanted ? lines.filter((l) => fold(l.text).includes(wanted)) : lines
}

/** Döküm satırından başlayan 30 saniyelik kesit; video sonunu aşmaz. */
export function clipAt(start: number, duration: number | undefined, length = 30): Clip {
  const end = duration ? Math.round(duration) : Math.floor(start) + length
  const from = Math.max(0, Math.min(Math.floor(start), end - 1))
  return { start: from, end: Math.min(end, from + length) }
}

export type CommentFilter = 'all' | 'questions' | 'likes'
/** Soru işareti ya da ayrı yazılan soru eki (mi, mısın, muyuz...). */
const QUESTION = /[?？؟]|(^|\s)m[iıuü](y[iıuü][mz]|s[iıuü]n([iıuü]z)?|d[iı]r)?(?=\s|[.!,…]|$)/iu

export function filterComments(comments: ResearchComment[], filter: CommentFilter): ResearchComment[] {
  if (filter === 'questions') return comments.filter((c) => QUESTION.test(c.text))
  if (filter === 'likes') return [...comments].sort((a, b) => b.likes - a.likes)
  return comments
}

export const TRANSCRIPT_CAP = 60_000

export interface PromptLabels {
  intro: string
  title: string
  channel: string
  numbers: string
  opening: string
  transcript: string
  noTranscript: string
  cut: string
}

/** Kullanıcının istediği yere yapıştırdığı metin. Hiçbir yere gönderilmez. */
export function promptText(video: Pick<VideoResearch, 'title' | 'author' | 'url'>, numbers: string[], lines: TranscriptLine[] | null, labels: PromptLabels): string {
  const parts = [labels.intro, '', `${labels.title}: ${video.title}`, ...(video.author ? [`${labels.channel}: ${video.author}`] : []), video.url]
  if (numbers.length) parts.push('', `${labels.numbers}:`, ...numbers.map((n) => `- ${n}`))
  if (!lines?.length) return [...parts, '', labels.noTranscript].join('\n')
  const full = lines.map((l) => `[${formatDuration(l.start)}] ${l.text}`).join('\n')
  const text = full.length > TRANSCRIPT_CAP ? `${full.slice(0, TRANSCRIPT_CAP)}\n${labels.cut}` : full
  const first = opening(lines).map((l) => l.text).join(' ')
  if (first) parts.push('', `${labels.opening}:`, first.slice(0, 4000))
  return [...parts, '', `${labels.transcript}:`, text].join('\n')
}

export const GIF_SECONDS = 15

export interface EditForm {
  clip: Clip | null
  vertical: 'off' | 'blur' | 'crop'
  position: number
  burn: boolean
  /** Yalnız altyazı konuşmadan çıkarılacaksa anlamlı. */
  captionStyle: NonNullable<EditRequest['captionStyle']>
  silence: boolean
  loudness: boolean
  output: EditRequest['output']
  shape?: Shape
  headline?: string
  captionSize?: CaptionLook['size']
  captionPlace?: CaptionLook['place']
  /** Yoksa motorun kendi değeri. */
  silenceGap?: number
  denoise?: boolean
  /** Doluysa kesit yerine bu parçalar gider. */
  parts?: Part[]
  separate?: boolean
  lossless?: boolean
}

export type Shape = NonNullable<NonNullable<EditRequest['vertical']>['shape']>
export type CaptionLook = NonNullable<EditRequest['captionLook']>
export const HEADLINE_LIMIT = 80

export interface EditSource {
  duration: number; hasAudio: boolean; hasSubtitles: boolean; audioOnly: boolean
}

/** Seçilen çıktıyla anlamsız olan seçenekler kapalıdır; isteğe de girmez. */
export function editRules(form: Pick<EditForm, 'output'>, source: EditSource) {
  const picture = !source.audioOnly && form.output !== 'mp3'
  const sound = source.hasAudio && form.output !== 'gif'
  // Dosyada altyazı yoksa konuşmadan çıkarılır.
  const transcribe = picture && !source.hasSubtitles && source.hasAudio
  return {
    transcribe,
    mp4: !source.audioOnly, mp3: source.hasAudio, gif: !source.audioOnly,
    headline: picture, vertical: picture, burn: (picture && source.hasSubtitles) || transcribe, silence: sound, loudness: sound, denoise: sound
  }
}

export function editRequest(id: string, form: EditForm, source: EditSource, words?: CaptionWord[]): EditRequest {
  const rules = editRules(form, source)
  const parts = form.parts?.length ? form.parts.map(({ start, end }) => ({ start, end })) : undefined
  const trimmed = !parts && form.clip && (form.clip.start > 0 || form.clip.end < Math.floor(source.duration)) ? form.clip : undefined
  const headline = form.headline?.trim()
  const burn = rules.burn && form.burn
  const look: CaptionLook = { size: form.captionSize ?? 'm', place: form.captionPlace ?? 'bottom' }
  const request: EditRequest = {
    id,
    output: form.output,
    ...(trimmed && { clip: trimmed }),
    ...(parts && { parts, ...(form.separate && parts.length > 1 && { separate: true }) }),
    ...(rules.vertical && form.vertical !== 'off' && {
      vertical: { mode: form.vertical, position: form.position, ...(form.shape && form.shape !== '9:16' && { shape: form.shape }) }
    }),
    ...(rules.headline && headline && { headline }),
    ...(burn && { burnSubtitles: true }),
    ...(rules.transcribe && burn && { transcribe: true, captionStyle: form.captionStyle }),
    ...(burn && (look.size !== 'm' || look.place !== 'bottom') && { captionLook: look }),
    ...(rules.transcribe && burn && words?.length && { words }),
    ...(rules.silence && form.silence && { cutSilence: true, ...(form.silenceGap !== undefined && { silenceGap: form.silenceGap }) }),
    ...(rules.loudness && form.loudness && { loudness: true }),
    ...(rules.denoise && form.denoise && { denoise: true })
  }
  return form.lossless && !losslessBlock(request) ? { ...request, lossless: true } : request
}

export type Busy = 'vertical' | 'headline' | 'burn' | 'silence' | 'drop' | 'loudness' | 'denoise'

/** Yeniden kodlamadan kesmeyi engelleyen açık işlemler (motorun kuralı, main/edits.ts). */
export function busyWith(request: EditRequest): Busy[] {
  const on: Record<Busy, unknown> = {
    vertical: request.vertical, headline: request.headline, burn: request.burnSubtitles, silence: request.cutSilence,
    drop: request.drop, loudness: request.loudness, denoise: request.denoise
  }
  return (Object.keys(on) as Busy[]).filter((key) => on[key])
}

export function losslessBlock(request: EditRequest): 'output' | 'busy' | 'noCut' | null {
  if (request.output !== 'mp4') return 'output'
  if (busyWith(request).length) return 'busy'
  return request.clip || request.parts ? null : 'noCut'
}

/** Altyazı seçeneğinin altında ne yazacağı. */
export type BurnNote = 'noPicture' | 'noSubtitles' | 'fromSpeech' | null

export function burnNote(form: Pick<EditForm, 'output'>, source: EditSource): BurnNote {
  if (source.audioOnly || form.output === 'mp3') return source.hasSubtitles || source.hasAudio ? 'noPicture' : 'noSubtitles'
  if (source.hasSubtitles) return null
  if (!source.hasAudio) return 'noSubtitles'
  return 'fromSpeech'
}

export type EditBlock = 'nothing' | 'gifLength' | null

export function editBlock(form: EditForm, source: EditSource): EditBlock {
  const request = editRequest('', form, source)
  if (form.output === 'gif') {
    const lengths = (request.parts ?? [request.clip ?? { start: 0, end: Math.floor(source.duration) }]).map((r) => r.end - r.start)
    const length = request.separate ? Math.max(...lengths) : lengths.reduce((sum, each) => sum + each, 0)
    if (length > GIF_SECONDS) return 'gifLength'
  }
  return form.output === 'mp4' && Object.keys(request).length === 2 ? 'nothing' : null
}

/** Yorum yazanlardan biri: kişi başına bir hak, kanal sahibi ve adsız yorumlar dışarıda. */
export function commentAuthors(comments: ResearchComment[]): string[] {
  const owners = new Set(comments.filter((c) => c.byOwner).map((c) => c.author))
  return [...new Set(comments.flatMap((c) => (c.author && !owners.has(c.author) ? [c.author] : [])))]
}

/** Yansız seçim: aralığa tam bölünmeyen sayılar atılır. */
export function randomIndex(length: number): number {
  const limit = Math.floor(2 ** 32 / length) * length
  const box = new Uint32Array(1)
  do crypto.getRandomValues(box)
  while (box[0]! >= limit)
  return box[0]! % length
}

export const jsonText = (rows: unknown): string => `${JSON.stringify(rows, null, 2)}\n`

/** Ayarlardaki adlandırma biçiminin örneği. */
export function nameExample(pattern: Settings['fileName'], sample: { title: string; channel: string; date: string }): string {
  const name = pattern === 'channel' || pattern === 'date-channel' ? `${sample.channel} - ${sample.title}` : sample.title
  return `${pattern.startsWith('date') ? `${sample.date} ` : ''}${name}.mp4`
}

/** Açık raporda istenip alınanlar. Rapor nesnesi "Geri" geçmişinde durdukça kalır; yeni araştırma yeni nesnedir, baştan istenir. */
const answers = new WeakMap<object, Map<string, unknown>>()
export const recall = <T>(report: object, key: string): T | undefined => answers.get(report)?.get(key) as T | undefined
export function remember(report: object, key: string, value: unknown): void {
  const held = answers.get(report) ?? new Map<string, unknown>()
  answers.set(report, held.set(key, value))
}

/** Yerel saatle YYYY-AA-GG: CSV'deki gün ekranda görünen günle aynı olsun. */
export function isoDay(at: number): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** Rapor için süren istekler: ekrandan ayrılıp dönen aynı yanıtı bekler, ikinci istek açılmaz. */
export function running(report: object, name: string): Map<string, Promise<unknown>> {
  let map = recall<Map<string, Promise<unknown>>>(report, `running:${name}`)
  if (!map) remember(report, `running:${name}`, (map = new Map()))
  return map
}

export function track<T>(report: object, name: string, key: string, request: () => Promise<T>): Promise<T> {
  const map = running(report, name)
  const pending = map.get(key) as Promise<T> | undefined
  if (pending) return pending
  // Vazgeçilip yeniden istenmişse eskisinin bitişi yenisinin kaydını silmez.
  const fresh: Promise<T> = request().finally(() => map.get(key) === fresh && map.delete(key))
  map.set(key, fresh)
  return fresh
}
