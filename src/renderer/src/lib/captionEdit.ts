/** Döküm sözcüklerini cümle cümle düzeltme. */
import type { CaptionWord } from '@shared/types'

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
