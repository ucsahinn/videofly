/** İzlenen kanal kıyasının saf hesapları. Ölçülmeyen gün için değer üretilmez: yetmiyorsa alan boş döner. */
import type { ResearchVideo, WatchedChannel } from '@shared/types'
import { medianViews } from '@shared/insights'
import { segments, type Range } from './followers'

const DAY = 24 * 3_600_000
/** Aralığın başı sayılacak ölçüm, başlangıca en çok bu kadar uzak olabilir: ölçüm günde bir kezdir. */
const BASE_SLACK = 1.5 * DAY
/** Son ölçüm ya da denetim bundan eskiyse bugünü anlatmaz. */
const STALE = 2 * DAY
/** İki ölçüm arası bundan kısaysa değişim sayılmaz. */
const MIN_SPAN = 0.75 * DAY
/** Akışın bir sekmede verdiği en çok video sayısı. */
const FEED_SIZE = 15
/** Bundan az videonun ortancası ortanca sayılmaz. */
export const MEDIAN_MIN = 3

export const MIN_CHANNELS = 2
export const MAX_CHANNELS = 5

export interface SubscriberChange {
  change: number
  /** Başlangıç sıfırsa oran yoktur. */
  ratio?: number
  /** İki ölçümün arası, gün. */
  days: number
}
export interface CompareCells {
  subscribers?: SubscriberChange
  uploads?: { count: number; atLeast: boolean }
  median?: { value: number; count: number }
}

type Points = NonNullable<WatchedChannel['followers']>

/** Aralığın ilk ve son ölçümü; tablo da çizgi de buradan başlar. */
function ends(points: Points, range: Range, now: number): { base: Points[number]; last: Points[number] } | undefined {
  const last = points.at(-1)
  let base = points[0]
  if (!last || !base) return undefined
  if (range) {
    if (now - last.at > STALE) return undefined
    const from = now - range * DAY
    base = points.filter((p) => Math.abs(p.at - from) <= BASE_SLACK).sort((a, b) => Math.abs(a.at - from) - Math.abs(b.at - from))[0]
    if (!base) return undefined
  }
  return last.at - base.at < MIN_SPAN ? undefined : { base, last }
}

export function subscriberChange(points: Points, range: Range, now: number): SubscriberChange | undefined {
  const found = ends(points, range, now)
  if (!found) return undefined
  const { base, last } = found
  const span = last.at - base.at
  const change = last.count - base.count
  return { change, ratio: base.count > 0 ? change / base.count : undefined, days: Math.max(1, Math.round(span / DAY)) }
}

const dated = (videos: ResearchVideo[]) => videos.filter((v) => v.exact && v.publishedAt !== undefined)

export function compareCells(channel: WatchedChannel, range: Range, now: number): CompareCells {
  const from = range ? now - range * DAY : -Infinity
  const known = dated(channel.videos)
  const within = known.filter((v) => v.publishedAt! >= from)
  // Elde sekme başına 15 video var: dolu sekmenin en eskisi bile aralığın içindeyse gerisi görünmüyor.
  const cut = [true, false].some((short) => {
    const tab = known.filter((v) => !!v.short === short)
    return tab.length >= FEED_SIZE && tab.every((v) => v.publishedAt! >= from)
  })
  const stale = channel.checkedAt === undefined || now - channel.checkedAt > STALE
  // "Tümü" eldeki videolardan hep eskiye uzanır.
  const atLeast = !range || cut || stale
  const uploads = !known.length || (atLeast && !within.length) ? undefined : { count: within.length, atLeast }
  // Shorts ile uzun video aynı ortancaya karışmaz; yalnız Shorts yayınlayanda onlar sayılır.
  const long = channel.videos.some((v) => !v.short && v.views !== undefined)
  const viewed = within.filter((v) => v.views !== undefined && !!v.short !== long)
  return {
    subscribers: subscriberChange(channel.followers ?? [], range, now),
    uploads,
    median: viewed.length >= MEDIAN_MIN ? { value: medianViews(viewed)!, count: viewed.length } : undefined
  }
}

export interface TrendPoint {
  /** Eksendeki yeri, 0-1. */
  x: number
  /** Çizginin ilk ölçümüne göre değişim oranı. */
  ratio: number
}
export interface Trend {
  from: number
  to: number
  /** Eksen her zaman sıfırı içerir. */
  low: number
  high: number
  /** Kanal sırasıyla; ikiden az ölçümü olanın parçası yoktur. Uzun boşluk çizgiyi böler. */
  lines: { id: string; parts: TrendPoint[][] }[]
}

export function subscriberTrend(channels: WatchedChannel[], range: Range, now: number): Trend | undefined {
  const picked = channels.map((c) => {
    // Tablonun "ölçüm az" dediği kanal burada da çizilmez; 7 günün bir günü 7 gün gibi görünmesin.
    const base = ends(c.followers ?? [], range, now)?.base
    const points = base ? c.followers!.filter((p) => p.at >= base.at && p.count > 0) : []
    return { id: c.id, points: points.length > 1 ? points : [] }
  })
  const all = picked.flatMap((c) => c.points)
  if (!all.length) return undefined
  const to = Math.max(now, ...all.map((p) => p.at))
  const from = Math.min(range ? now - range * DAY : Infinity, ...all.map((p) => p.at))
  const lines = picked.map(({ id, points }) => ({
    id,
    parts: segments(points).map((part) => part.map((p) => ({ x: (p.at - from) / (to - from || 1), ratio: p.count / points[0]!.count - 1 })))
  }))
  const ratios = lines.flatMap((l) => l.parts.flat().map((p) => p.ratio))
  return { from, to, low: Math.min(0, ...ratios), high: Math.max(0, ...ratios), lines }
}
