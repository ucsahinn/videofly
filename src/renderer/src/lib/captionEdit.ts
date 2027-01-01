/** Döküm sözcüklerini cümle cümle düzeltme. */
import type { CaptionWord, Clip } from '@shared/types'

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

/** Sözcük sayısı aynıysa zamanlar korunur; değiştiyse cümlenin süresi eşit bölünür; boşsa cümle atılır. */
export function editSentence(words: CaptionWord[], text: string): CaptionWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === words.length) return words.map((w, i) => ({ ...w, text: tokens[i]! }))
  const first = words[0]
  if (!first || !tokens.length) return []
  const step = (words.at(-1)!.end - first.start) / tokens.length
  return tokens.map((token, i) => ({ start: first.start + i * step, end: first.start + (i + 1) * step, text: token }))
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
    for (const word of sentence.filter((w) => chosen.has(w))) {
      const at = tokens.findIndex((token) => bare(token) === bare(word.text))
      if (at >= 0) tokens.splice(at, 1)
    }
    return editSentence(sentence.filter((w) => !chosen.has(w)), tokens.join(' ')).filter((w) => !clip || within(w, clip))
  })
  const removed = drop.reduce((sum, r) => sum + r.end - r.start, 0)
  const all = drop.length > 0 && ((visible.length > 0 && visible.every((i) => cut.includes(i))) || bounds.end - bounds.start - removed < 1)
  return { drop, words, removed, all }
}
