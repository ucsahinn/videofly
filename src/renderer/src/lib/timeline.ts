import type { Clip } from '@shared/types'

/** Kesim işiyle aynı (main/engine/edit.ts): konuşmanın iki yanında bırakılan pay ve varsayılan eşik. */
export const SILENCE_PAD = 0.15
export const SILENCE_MIN = 0.6
export const SNAP_PX = 8
export const ZOOM_MAX = 20

export const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))
const round = (value: number): number => Math.round(value * 100) / 100

export const total = (ranges: Clip[]): number => ranges.reduce((sum, r) => sum + r.end - r.start, 0)

/** Aralıkları sınırın içine alır, sıralar ve üst üste binenleri birleştirir. */
export function mergeRanges(ranges: Clip[], bounds: Clip): Clip[] {
  const out: Clip[] = []
  for (const each of [...ranges].sort((a, b) => a.start - b.start)) {
    const start = Math.max(each.start, bounds.start)
    const end = Math.min(each.end, bounds.end)
    if (end <= start) continue
    const last = out.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else out.push({ start, end })
  }
  return out
}

/**
 * Kesim işinin atacağı yerler: sessizlik kesitin içinde eşikten uzunsa, konuşmaya değen
 * yanlarında pay bırakılır. Her şey sessizse dosya kesilmez.
 */
export function silenceCuts(silences: Clip[], bounds: Clip, gap = SILENCE_MIN, pad = SILENCE_PAD): Clip[] {
  const cuts = mergeRanges(silences, bounds).flatMap(({ start, end }) => {
    if (end - start < gap - 0.001) return []
    const a = start <= bounds.start + 0.05 ? bounds.start : start + pad
    const b = end >= bounds.end - 0.05 ? bounds.end : end - pad
    return b > a ? [{ start: a, end: b }] : []
  })
  return total(cuts) >= bounds.end - bounds.start - 0.05 ? [] : cuts
}

/** Yeni dosyanın tahmini süresi. */
export const keptLength = (bounds: Clip, skips: Clip[]): number =>
  Math.max(0, bounds.end - bounds.start - total(mergeRanges(skips, bounds)))

const skipAt = (time: number, skips: Clip[]): Clip | undefined => skips.find((r) => time >= r.start && time < r.end - 0.02)

/** Oynatırken her adımda: atılacak yerin sonuna atla, kesitin sonunda dur. `skips` birleştirilmiş olmalı. */
export function playStep(time: number, bounds: Clip, skips: Clip[]): { seek?: number; stop?: true } {
  if (time >= bounds.end - 0.02) return { stop: true }
  const at = Math.max(time, bounds.start)
  const skip = skipAt(at, skips)
  const next = skip ? skip.end : at
  if (next >= bounds.end - 0.02) return { stop: true }
  return next - time > 0.02 ? { seek: next } : {}
}

/** Oynat'a basınca nereden başlanacağı: kesitin dışındaysa ya da sonundaysa baştan. */
export function playFrom(time: number, bounds: Clip, skips: Clip[]): number {
  const first = skipAt(bounds.start, skips)?.end ?? bounds.start
  if (time < bounds.start || time >= bounds.end - 0.05) return first
  const next = skipAt(time, skips)?.end ?? time
  return next >= bounds.end - 0.05 ? first : next
}

/** `pxPerSecond` ölçeğinde `px` piksel içindeki en yakın sınıra yapışır. */
export function snapTime(time: number, targets: number[], pxPerSecond: number, px = SNAP_PX): number {
  let best = time
  let distance = px / pxPerSecond
  for (const target of targets) {
    const gap = Math.abs(target - time)
    if (gap <= distance) {
      best = target
      distance = gap
    }
  }
  return best
}

export const timeAt = (x: number, width: number, duration: number): number =>
  width > 0 ? round(clamp(x / width, 0, 1) * duration) : 0

export const percent = (time: number, duration: number): string => `${clamp(time / (duration || 1), 0, 1) * 100}%`

/** Kesitin bir ucunu taşır; uçlar birbirine 1 saniyeden fazla yaklaşmaz. */
export function moveEdge(clip: Clip, edge: keyof Clip, time: number, duration: number): Clip {
  return edge === 'start'
    ? { start: round(clamp(time, 0, clip.end - 1)), end: clip.end }
    : { start: clip.start, end: round(clamp(time, clip.start + 1, duration)) }
}

/** I ve O: seçilen an öbür ucu geçiyorsa kesit o yöne dosyanın sonuna kadar açılır. */
export function markEdge(clip: Clip, edge: keyof Clip, time: number, duration: number): Clip {
  const crosses = edge === 'start' ? time > clip.end - 1 : time < clip.start + 1
  return moveEdge(crosses ? { start: 0, end: duration } : clip, edge, time, duration)
}

const STEPS =[1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]

/** Cetveldeki yazılar arasında en az `min` piksel kalacak saniye adımı. */
export const rulerStep = (pxPerSecond: number, min = 70): number => STEPS.find((s) => s * pxPerSecond >= min) ?? STEPS.at(-1)!

export const zoomBy = (zoom: number, factor: number): number => {
  const next = clamp(zoom * factor, 1, ZOOM_MAX)
  return next < 1.01 ? 1 : next
}

/** Yakınlaştırınca imlecin altındaki an yerinde kalsın diye yeni kaydırma. */
export const zoomScroll = (scroll: number, anchor: number, from: number, to: number): number =>
  Math.max(0, ((scroll + anchor) * to) / from - anchor)

/** Oynatma çizgisi görünümden çıkıyorsa yeni kaydırma; görünüyorsa aynısı. */
export function followScroll(scroll: number, view: number, x: number): number {
  return x < scroll || x > scroll + view * 0.92 ? Math.max(0, x - view * 0.08) : scroll
}

/** Ses dalgası tek yol: orta çizginin iki yanında dolu alan. Görüş kutusu `0 0 n 100`. */
export function wavePath(peaks: number[]): string {
  if (!peaks.length) return ''
  const half = peaks.map((p) => round(Math.max(1, clamp(p, 0, 1) * 48)))
  const top = half.map((h, i) => `L${i} ${50 - h}H${i + 1}`).join('')
  const bottom = half.map((h, i) => `L${i + 1} ${50 + h}H${i}`).reverse().join('')
  return `M0 50${top}${bottom}Z`
}

/** Şeritteki `cell`. kutunun ortasındaki ana düşen kare. */
export const stripIndex = (cell: number, cellWidth: number, width: number, count: number): number =>
  clamp(Math.floor((((cell + 0.5) * cellWidth) / width) * count), 0, count - 1)

export type Shortcut = { type: 'toggle' } | { type: 'seek'; by: number } | { type: 'in' } | { type: 'out' } | { type: 'split' }

/**
 * `typing`: yazı alanında hiçbiri çalışmaz. `space` ve `arrows`: odaktaki denetim o tuşu
 * kendisi kullanıyor (düğmede boşluk, seçenek grubunda oklar).
 */
export function shortcut(key: string, shift: boolean, focus: { typing: boolean; space: boolean; arrows: boolean }): Shortcut | null {
  if (focus.typing) return null
  if (key === ' ') return focus.space ? null : { type: 'toggle' }
  if (key === 'ArrowLeft' || key === 'ArrowRight') return focus.arrows ? null : { type: 'seek', by: (key === 'ArrowLeft' ? -1 : 1) * (shift ? 5 : 1) }
  // Türkçe klavyede büyük i "İ", noktasız "ı" da aynı tuş sayılır.
  if (['i', 'I', 'İ', 'ı'].includes(key)) return { type: 'in' }
  if (key === 'o' || key === 'O') return { type: 'out' }
  if (key === 's' || key === 'S') return { type: 'split' }
  return null
}

/** Oynatma anı React durumunun dışında: her karede yalnız çizgi ve sayaç yeniden çizilir. */
export function createClock(initial: number) {
  let time = initial
  const listeners = new Set<() => void>()
  return {
    get: () => time,
    set: (next: number) => {
      if (next === time) return
      time = next
      listeners.forEach((each) => each())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
}

export type Clock = ReturnType<typeof createClock>
