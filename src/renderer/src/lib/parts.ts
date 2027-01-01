/** Düzenleyicinin parça listesi ve çıktı tahmini: hepsi DOM'suz, saf işlevler. */
import type { Clip, EditRequest, MediaInfo } from '@shared/types'
import { keptLength, total } from './timeline'

export interface Part extends Clip {
  /** Yalnız arayüzde: sıra değişse de kart aynı kalır. */
  id: number
}

/** Motorun sınırı (main/edits.ts). */
export const PART_LIMIT = 50
/** Bölünen ya da eklenen parça bundan kısa olmaz; tutamaçlar da bu kadar yaklaşır. */
export const PART_MIN = 1
const HISTORY_LIMIT = 50

const nextId = (parts: Part[]): number => parts.reduce((max, p) => Math.max(max, p.id), 0) + 1

export function addPart(parts: Part[], { start, end }: Clip): Part[] {
  return parts.length >= PART_LIMIT || end - start < 0.1 ? parts : [...parts, { id: nextId(parts), start, end }]
}

export const removePart = (parts: Part[], id: number): Part[] => parts.filter((p) => p.id !== id)

export const setPart = (parts: Part[], id: number, { start, end }: Clip): Part[] => parts.map((p) => (p.id === id ? { id, start, end } : p))

/** `to`: parçanın yeni sırası; listenin dışı uçlara çekilir. */
export function movePart(parts: Part[], id: number, to: number): Part[] {
  const from = parts.findIndex((p) => p.id === id)
  const at = Math.max(0, Math.min(parts.length - 1, to))
  if (from < 0 || at === from) return parts
  const next = [...parts]
  next.splice(at, 0, ...next.splice(from, 1))
  return next
}

const inside = (range: Clip, at: number): boolean => at >= range.start + PART_MIN && at <= range.end - PART_MIN

/** Bölünecek parça: seçili olan; seçim yoksa çizginin içinde durduğu ilk parça. */
export const splitTarget = (parts: Part[], selected: number | null, at: number): Part | undefined =>
  parts.find((p) => p.id === selected) ?? parts.find((p) => inside(p, at))

/** Bölünemiyorsa null. İlk yarı aynı kimlikte kalır, ikinci yarı hemen arkasına girer. */
export function splitPart(parts: Part[], id: number, at: number): Part[] | null {
  const index = parts.findIndex((p) => p.id === id)
  const part = parts[index]
  const time = Math.round(at * 100) / 100
  if (!part || parts.length >= PART_LIMIT || !inside(part, time)) return null
  return [...parts.slice(0, index), { id, start: part.start, end: time }, { id: nextId(parts), start: time, end: part.end }, ...parts.slice(index + 1)]
}

/** Bütün parçaları içine alan aralık: döküm bir kez okunur. */
export const hull = (parts: Clip[]): Clip => ({ start: Math.min(...parts.map((p) => p.start)), end: Math.max(...parts.map((p) => p.end)) })

export interface Step { parts: Part[]; tag?: string }

/** Değişiklikten önceki liste saklanır. Aynı etiketli ardışık adımlar (sürükleme) tek adımdır. */
export function record(history: Step[], parts: Part[], tag?: string): Step[] {
  if (tag && history.at(-1)?.tag === tag) return history
  return [...history, { parts, tag }].slice(-HISTORY_LIMIT)
}

/** Üretilecek toplam süre. `skipsOf`: o aralıkta atılacak yerler. */
export function producedSeconds(ranges: Clip[], skipsOf: (range: Clip) => Clip[], output: EditRequest['output'], separate: boolean, gifLimit: number): number {
  const lengths = ranges.map((range) => keptLength(range, skipsOf(range)))
  const sum = (list: number[]) => total(list.map((end) => ({ start: 0, end })))
  if (output !== 'gif') return sum(lengths)
  // Gif ilk saniyeleri gösterir: ayrı dosyalarda her biri için.
  return separate ? sum(lengths.map((l) => Math.min(l, gifLimit))) : Math.min(sum(lengths), gifLimit)
}

/** libx264 crf 20'de piksel başına kabaca bit; içerik bilinmediği için yalnız büyüklük verir. */
const VIDEO_BITS = 0.1
const AUDIO_BITRATE = 192_000
/** libmp3lame -q:a 2. */
const MP3_BITRATE = 190_000
const GIF_WIDTH = 480
const GIF_FPS = 12
const GIF_BYTES = 0.3
const SHAPE_HEIGHT = { '9:16': 1920, '1:1': 1080, '4:5': 1350 }

export interface SizeInput {
  output: EditRequest['output']
  lossless: boolean
  /** Üretilecek süre. */
  seconds: number
  sound: boolean
  vertical?: EditRequest['vertical']
  source: { duration: number; bytes?: number; media?: MediaInfo }
}

/** Yaklaşık bayt; eldeki bilgiyle hesaplanamıyorsa null. */
export function estimateSize({ output, lossless, seconds, sound, vertical, source }: SizeInput): number | null {
  if (!(seconds > 0)) return null
  if (lossless) return source.bytes && source.duration > 0 ? (source.bytes * Math.min(seconds, source.duration)) / source.duration : null
  if (output === 'mp3') return (seconds * MP3_BITRATE) / 8
  const { media } = source
  if (!media?.width || !media.height) return null
  const [width, height] = vertical ? [1080, SHAPE_HEIGHT[vertical.shape ?? '9:16']] : [media.width, media.height]
  if (output === 'gif') {
    const w = Math.min(GIF_WIDTH, width)
    return w * ((w * height) / width) * GIF_FPS * seconds * GIF_BYTES
  }
  if (!media.fps) return null
  return ((width * height * Math.min(media.fps, 60) * VIDEO_BITS + (sound ? AUDIO_BITRATE : 0)) * seconds) / 8
}
