/** Döküm sözcüklerini cümle cümle düzeltme. */
import type { CaptionWord, Clip, EditRequest } from '@shared/types'
import { editRequest, type EditForm, type EditSource } from './research'

const PAUSE = 1
const LIMIT = 24

export function captionSentences(words: CaptionWord[]): CaptionWord[][] {
  const all: CaptionWord[][] = []
  let current: CaptionWord[] = []
  for (const word of words) {
    const last = current.at(-1)
    if (last && (word.start - last.end > PAUSE || /[.!?…]$/.test(last.text) || current.length >= LIMIT)) {
      all.push(current)
      current = []
    }
    current.push(word)
  }
  if (current.length) all.push(current)
  return all
}

export const sentenceText = (words: CaptionWord[]): string => words.map((w) => w.text).join(' ')

/** Bitmiş döküm ve üstündeki düzeltmeler. */
export interface Review {
  status: 'done'
  /** Okunan aralık; yoksa bütün video. */
  read?: Clip
  sentences: CaptionWord[][]
  texts: string[]
  /** Videodan çıkarılacak cümleler. */
  cut: number[]
  /** Dolgu sesi listesi açık. */
  listed: boolean
  fillers: CaptionWord[]
}

/** Pencere kapansa da kaybolmayan düzenleme. */
export interface KeptEdit {
  form: EditForm
  review: Review
  /** Düzeltmeleri taşıyan iş: başarıyla bitince silinirler. */
  job?: string
}

/** Verilmezse indirmenin saklanan düzenlemesi silinir. */
export function keepEdit(all: Record<string, KeptEdit>, id: string, kept?: KeptEdit): Record<string, KeptEdit> {
  const { [id]: _old, ...rest } = all
  return kept ? { ...rest, [id]: kept } : rest
}

/** Seçilen kesimler her çıktıda (GIF dahil) isteğe girer; konuşma yoksa seçilecek bir şey de yoktur. */
export function cutRequest(id: string, form: EditForm, source: EditSource, words?: CaptionWord[], drop?: Clip[]): EditRequest {
  const request = editRequest(id, form, source, words)
  if (!source.hasAudio || !drop?.length) return request
  // Cümle çıkarmak yeniden kodlama ister.
  const { lossless: _lossless, ...rest } = request
  return { ...rest, drop }
}

/** Yeni sözcükler yalnız kalan aralıklara dağıtılır; hiçbiri çıkarılan karelerle birlikte kaybolmaz. */
function spread(tokens: string[], from: number, to: number, drop: Clip[]): CaptionWord[] {
  const kept: Clip[] = []
  let at = from
  for (const d of drop) {
    if (d.end <= at || d.start >= to) continue
    if (d.start > at) kept.push({ start: at, end: d.start })
    at = d.end
  }
  if (at < to) kept.push({ start: at, end: to })
  const total = kept.reduce((sum, r) => sum + r.end - r.start, 0)
  if (!total) return []
  const slot = total / tokens.length
  let passed = 0
  let next = 0
  return kept.flatMap((range, i) => {
    passed += range.end - range.start
    // Ortası bu aralığa düşen sözcükler; aralığın içinde eşit bölünür.
    const count = i === kept.length - 1 ? tokens.length - next : Math.max(0, Math.round(passed / slot) - next)
    const mine = tokens.slice(next, next + count)
    next += count
    const step = (range.end - range.start) / mine.length
    return mine.map((text, n) => ({ start: range.start + n * step, end: range.start + (n + 1) * step, text }))
  })
}

/** Sözcük sayısı aynıysa zamanlar korunur; değiştiyse yalnız değişen yerin süresi eşit bölünür; boşsa cümle atılır. */
export function editSentence(words: CaptionWord[], text: string, drop: Clip[] = []): CaptionWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === words.length) return words.map((w, i) => ({ ...w, text: tokens[i]! }))
  if (!words.length || !tokens.length) return []
  const shared = Math.min(words.length, tokens.length)
  let head = 0
  while (head < shared && tokens[head] === words[head]!.text) head++
  let tail = 0
  while (tail < shared - head && tokens.at(-1 - tail) === words.at(-1 - tail)!.text) tail++
  // Yalnız sözcük eklendiyse süresini komşusuyla bölüşür.
  if (head + tail === words.length) head ? head-- : tail--
  const from = words.slice(head, words.length - tail)
  const changed = tokens.slice(head, tokens.length - tail)
  return [
    ...words.slice(0, head),
    ...(changed.length ? spread(changed, from[0]!.start, from.at(-1)!.end, drop) : []),
    ...(tail ? words.slice(-tail) : [])
  ]
}

/** Okunan aralık (yoksa bütün video) istenen kesiti kapsıyor mu. */
export const covers = (read: Clip | undefined, want: Clip | undefined): boolean =>
  !read || (!!want && want.start >= read.start && want.end <= read.end)

const within = (word: CaptionWord, range: Clip): boolean => {
  const middle = (word.start + word.end) / 2
  return middle >= range.start && middle <= range.end
}

/** Kesitte en az bir sözcüğü kalan cümlelerin sıra numaraları. */
export const sentencesIn = (sentences: CaptionWord[][], clip: Clip | undefined): number[] =>
  sentences.flatMap((sentence, i) => (!clip || sentence.some((w) => within(w, clip)) ? [i] : []))

const bare = (text: string): string => text.toLocaleLowerCase('tr').replace(/[^\p{L}]/gu, '')
const FILLER = /^(ı{2,}|i{2,}|e{3,}|h?m{2,}|u+m+|u+h+|e+r+m+)$/
/** "şey" yalnız iki yanında duraklama varsa dolgudur; cümle içinde gerçek bir sözcüktür. */
const ALONE = 0.3

export function fillerWords(words: CaptionWord[]): CaptionWord[] {
  return words.filter((word, i) => {
    const text = bare(word.text)
    if (FILLER.test(text)) return true
    if (text !== 'şey') return false
    const before = words[i - 1]
    const after = words[i + 1]
    return (!before || word.start - before.end >= ALONE) && (!after || after.start - word.end >= ALONE)
  })
}

/**
 * Art arda yinelenen sözcükler ("ben ben"): sonuncusu kalır, öncekiler çıkarılabilir.
 * Noktayla biten sözcük ve araya uzun duraklama giren yineleme sayılmaz.
 */
export function repeatedWords(words: CaptionWord[]): CaptionWord[] {
  return words.filter((word, i) => {
    const next = words[i + 1]
    const text = bare(word.text)
    return !!next && !!text && text === bare(next.text) && next.start - word.end <= PAUSE && !/[.!?…]$/.test(word.text)
  })
}

/** `time` anında konuşulan cümlenin sırası; yoksa -1. */
export function spokenSentence(sentences: CaptionWord[][], visible: number[], time: number): number {
  return visible.findLast((i) => time >= sentences[i]![0]!.start - 0.05 && time < sentences[i]!.at(-1)!.end + 0.25) ?? -1
}

/** Aralıkları kesite kırpar, sıralar ve örtüşenleri birleştirir. */
function merge(ranges: Clip[], clip: Clip): Clip[] {
  const out: Clip[] = []
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) {
    const range = { start: Math.max(start, clip.start), end: Math.min(end, clip.end) }
    if (range.end <= range.start) continue
    const last = out.at(-1)
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else out.push(range)
  }
  return out
}

/** Cümledeki sözcüğün düzeltilmiş yazıdaki yeri: aynı ses birden çok geçiyorsa kaçıncı olduğu sayılır. */
function tokenAt(tokens: string[], sentence: CaptionWord[], n: number): number {
  const text = bare(sentence[n]!.text)
  if (tokens.length === sentence.length && bare(tokens[n]!) === text) return n
  const same = tokens.flatMap((token, i) => (bare(token) === text ? [i] : []))
  return same[Math.min(same.length - 1, sentence.slice(0, n).filter((w) => bare(w.text) === text).length)] ?? -1
}

export interface CutPlan {
  /** Videodan çıkarılacak aralıklar, kaynak saniyesi. */
  drop: Clip[]
  /** Altyazıya yazılacak sözcükler: kesitin içinde ve çıkarılmayanlar. */
  words: CaptionWord[]
  /** Çıkarılacak toplam saniye. */
  removed: number
  /** Geriye bir şey kalmıyor. */
  all: boolean
}

export function cutPlan({ sentences, texts, cut, fillers, clip, duration }: {
  sentences: CaptionWord[][]
  texts: string[]
  /** Videodan çıkarılacak cümleler. */
  cut: number[]
  /** Videodan çıkarılacağı seçilen dolgu sesleri. */
  fillers: CaptionWord[]
  clip: Clip | undefined
  duration: number
}): CutPlan {
  const bounds = clip ?? { start: 0, end: duration }
  const visible = sentencesIn(sentences, clip)
  const chosen = new Set(fillers)
  const drop = merge(
    [
      ...visible.filter((i) => cut.includes(i)).map((i) => ({ start: sentences[i]![0]!.start, end: sentences[i]!.at(-1)!.end })),
      ...fillers.map(({ start, end }) => ({ start, end }))
    ],
    bounds
  )
  const words = visible.filter((i) => !cut.includes(i)).flatMap((i) => {
    const sentence = sentences[i]!
    const tokens = (texts[i] ?? '').trim().split(/\s+/)
    // Seçilen dolgu sesi yazıdan da çıkar; kalan sözcüklerin zamanı kaymaz.
    const gone = new Set(sentence.flatMap((word, n) => (chosen.has(word) ? [tokenAt(tokens, sentence, n)] : [])))
    return editSentence(sentence.filter((w) => !chosen.has(w)), tokens.filter((_, n) => !gone.has(n)).join(' '), drop).filter((w) => !clip || within(w, clip))
  })
  const removed = drop.reduce((sum, r) => sum + r.end - r.start, 0)
  const all = drop.length > 0 && ((visible.length > 0 && visible.every((i) => cut.includes(i))) || bounds.end - bounds.start - removed < 1)
  return { drop, words, removed, all }
}
