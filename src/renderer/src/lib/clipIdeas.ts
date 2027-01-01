/** Uzun videodan kısa klip adayları. Yalnız eldeki veriden: tekrar izlenme tepeleri, bölümler, döküm cümleleri. */
import { peaks } from '@shared/insights'
import type { TranscriptLine, VideoResearch } from '@shared/types'

export const LENGTHS = { short: [15, 30], medium: [30, 60], long: [60, 90] } as const
export type ClipLength = keyof typeof LENGTHS
export const MAX_IDEAS = 12

export interface ClipIdea {
  start: number
  end: number
  /** top: eğrinin en yüksek tepesi; replay: diğer tepeler; chapter: bölüm başı. */
  source: 'top' | 'replay' | 'chapter'
  chapter?: string
  /** Kesitin ilk cümlesi; döküm yoksa yoktur. */
  sentence?: string
  /** Bu uzunluğa uyan cümle sınırı yoktu, satır sınırı kullanıldı. */
  rough?: boolean
}

type Data = Pick<VideoResearch, 'duration' | 'chapters' | 'heatmap'>

const ENDS = /[.!?…]["'”’)\]]*$/

/** Noktalamasız (çoğu otomatik) dökümde cümle bilinemez: her satır kendi sınırıdır. */
export const punctuated = (lines: TranscriptLine[]): boolean => lines.filter((l) => ENDS.test(l.text.trim())).length >= Math.max(1, lines.length * 0.05)

interface Bounds {
  starts: number[]
  ends: number[]
  text: Map<number, string>
}

/** Satırın bitişi bilinmez: cümle, sonraki cümlenin başladığı yerde biter. */
function bounds(lines: TranscriptLine[], total: number, bySentence: boolean): Bounds {
  const text = new Map<number, string>()
  const starts: number[] = []
  let open: number | undefined
  lines.forEach((line, i) => {
    if (line.start >= total) return
    if (open === undefined || !bySentence) {
      open = Math.floor(line.start)
      starts.push(open)
      text.set(open, line.text.trim())
    } else text.set(open, `${text.get(open)} ${line.text.trim()}`)
    if (ENDS.test(line.text.trim()) || i === lines.length - 1) open = undefined
  })
  const last = Number.isFinite(total) ? total : (lines.at(-1)?.start ?? 0) + 5
  const ends = [...lines.flatMap((l, i) => (i && l.start < total && (!bySentence || ENDS.test(lines[i - 1]!.text.trim())) ? [Math.ceil(l.start)] : [])), Math.ceil(last)]
  return { starts, ends, text }
}

interface Wish {
  start: number
  end: number
  /** Kesitin içinde kalması gereken an. */
  holds?: number
  /** Başlangıç istenenden en çok bu kadar sapabilir. */
  drift?: number
}

/** İstenen aralığa en yakın, uzunluğu sınırlar içinde kalan sınır çifti. */
function snap({ starts, ends }: Bounds, wish: Wish, min: number, max: number): [number, number] | undefined {
  let best: [number, number] | undefined
  let cost = Infinity
  for (const start of starts) {
    if (wish.drift !== undefined && Math.abs(start - wish.start) > wish.drift) continue
    for (const end of ends) {
      const length = end - start
      if (length < min || length > max) continue
      if (wish.holds !== undefined && (wish.holds < start || wish.holds >= end)) continue
      const next = Math.abs(start - wish.start) + Math.abs(end - wish.end)
      if (next < cost) [best, cost] = [[start, end], next]
    }
  }
  return best
}

/** Tepeler yalnız gerçek tepelerdir: büyük bir tepenin yamacı ayrı aday sayılmaz. */
function crests(heatmap: Data['heatmap']) {
  return peaks(heatmap, heatmap.length)
    .filter((p) => {
      const i = heatmap.findIndex((h) => h.value === p.value && h.start < p.end && h.end > p.start)
      return (heatmap[i - 1]?.value ?? 0) <= p.value && (heatmap[i + 1]?.value ?? 0) <= p.value
    })
    .sort((a, b) => b.value - a.value)
}

export const totalSeconds = (data: Data): number => Math.ceil(data.duration ?? data.heatmap.at(-1)?.end ?? Infinity)

export function clipIdeas(data: Data, lines: TranscriptLine[] | undefined, length: ClipLength): ClipIdea[] {
  const [min, max] = LENGTHS[length]
  const total = totalSeconds(data)
  if (total < min) return []
  const target = (min + max) / 2
  const chapters = [...data.chapters].sort((a, b) => a.start - b.start)
  const sentences = lines?.length ? bounds(lines, total, punctuated(lines)) : undefined
  const rows = lines?.length ? bounds(lines, total, false) : undefined
  const found: ClipIdea[] = []

  const add = (wish: Wish, free: [number, number], info: Pick<ClipIdea, 'source' | 'chapter'>) => {
    if (found.length >= MAX_IDEAS) return
    let pair: [number, number] | undefined = free
    let rough = false
    let sentence: string | undefined
    if (sentences && rows) {
      pair = snap(sentences, wish, min, max)
      let used = sentences
      if (!pair) {
        pair = snap(rows, wish, min, max)
        used = rows
        rough = punctuated(lines!)
      }
      if (pair) sentence = used.text.get(pair[0])
    }
    if (!pair) return
    const [start, end] = pair
    if (end - start < min) return
    // Sınırlar tam saniyeye yuvarlanır; bir saniyelik değme üst üste binme sayılmaz.
    if (found.some((f) => Math.min(end, f.end) - Math.max(start, f.start) > 1)) return
    found.push({ start, end, ...info, ...(sentence && { sentence }), ...(rough && { rough }) })
  }

  crests(data.heatmap).forEach((p, i) => {
    const middle = (p.start + p.end) / 2
    const from = Math.floor(Math.max(0, Math.min(middle - target / 2, total - target)))
    add(
      { start: middle - target / 2, end: middle + target / 2, holds: middle },
      [from, Math.min(total, from + target)],
      { source: i ? 'replay' : 'top', chapter: chapters.filter((c) => c.start <= middle).at(-1)?.title }
    )
  })

  chapters.forEach((c, i) => {
    const next = Math.min(total, chapters[i + 1]?.start ?? total)
    const from = Math.floor(c.start)
    // Bölüm kısaysa en kısa uzunluğa kadar taşar, uzunsa hedefte kesilir.
    const span = Number.isFinite(next) ? Math.max(min, Math.min(target, Math.ceil(next) - from)) : target
    add({ start: from, end: from + span, drift: min / 2 }, [from, Math.min(total, from + span)], { source: 'chapter', chapter: c.title })
  })

  return found.sort((a, b) => a.start - b.start)
}

/** Videonun o saniyesine giden adres. */
export function momentUrl(url: string, seconds: number): string {
  const link = new URL(url)
  link.searchParams.set('t', `${Math.floor(seconds)}s`)
  return link.toString()
}
