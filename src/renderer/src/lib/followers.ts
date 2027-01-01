/** Takipçi çizgisi ve uyarı ayarının saf mantığı. */
import type { ResearchVideo, WatchAlert, WatchedChannel } from '@shared/types'

const DAY = 24 * 3_600_000
/** Bundan uzun ölçüm boşluğu çizgiyle bağlanmaz: arası bilinmiyor. */
const MAX_LINK = 2 * DAY

export type FollowerPoint = NonNullable<WatchedChannel['followers']>[number]
/** Gün sayısı; 0: tümü. */
export type Range = 0 | 7 | 28 | 90
export const RANGES: Range[] = [7, 28, 90, 0]

/** Yalnız tarihi kesin videolar: "2 ay önce" gibi kaba tarih eksene yerleştirilemez. */
const dated = (videos: ResearchVideo[]) => videos.filter((v) => v.exact && v.publishedAt !== undefined)

export function followerWindow(points: FollowerPoint[], videos: ResearchVideo[], range: Range, now: number) {
  const known = dated(videos)
  const to = Math.max(now, points.at(-1)?.at ?? now)
  const from = range ? to - range * DAY : Math.min(to - DAY, ...points.map((p) => p.at), ...known.map((v) => v.publishedAt!))
  return {
    from,
    to,
    points: points.filter((p) => p.at >= from),
    videos: known.filter((v) => v.publishedAt! >= from && v.publishedAt! <= to)
  }
}

/** Arka arkaya ölçümler bir parçadır. */
export function segments(points: FollowerPoint[]): FollowerPoint[][] {
  const found: FollowerPoint[][] = []
  for (const point of points) {
    const last = found.at(-1)
    if (last && point.at - last.at(-1)!.at <= MAX_LINK) last.push(point)
    else found.push([point])
  }
  return found
}

export interface MarkDay {
  at: number
  /** O gün ölçüm yoksa yok. */
  count?: number
  videos: ResearchVideo[]
}
export interface Mark {
  /** Eksendeki yeri, 0-1. */
  x: number
  days: MarkDay[]
}

const dayKey = (at: number) => new Date(at).toDateString()

/** Videoları güne, eksende üst üste binecek günleri tek işarete toplar. */
export function groupMarks(videos: ResearchVideo[], points: FollowerPoint[], from: number, to: number, gap: number): Mark[] {
  const days = new Map<string, MarkDay>()
  for (const video of [...videos].sort((a, b) => a.publishedAt! - b.publishedAt!)) {
    const key = dayKey(video.publishedAt!)
    const day = days.get(key)
    if (day) day.videos.push(video)
    else days.set(key, { at: video.publishedAt!, count: points.findLast((p) => dayKey(p.at) === key)?.count, videos: [video] })
  }
  // İşaret ilk günün yerinde durur: komşusuyla arası en az gap kalır.
  const marks: Mark[] = []
  for (const day of days.values()) {
    const x = (day.at - from) / (to - from)
    const last = marks.at(-1)
    if (last && x - last.x < gap) last.days.push(day)
    else marks.push({ x, days: [day] })
  }
  return marks
}

export interface AlertDraft { multiple: string; perHour: string; words: string }
export interface AlertErrors { multiple?: 'number' | 'range'; perHour?: 'number' | 'range' }

/** Boşsa undefined, sayı değilse NaN. Binlik ayırıcı olarak nokta, virgül ve boşluk kabul edilir. */
export function parseCount(text: string): number | undefined {
  const value = text.trim()
  if (!value) return undefined
  return /^(\d+|\d{1,3}([., ]\d{3})+)$/.test(value) ? Number(value.replace(/\D/g, '')) : NaN
}

export function parseAlert(draft: AlertDraft): { value?: WatchAlert; errors: AlertErrors } {
  const errors: AlertErrors = {}
  const text = draft.multiple.trim().replace(',', '.')
  const multiple = /^\d+(\.\d+)?$/.test(text) ? Math.round(Number(text) * 10) / 10 : NaN
  if (Number.isNaN(multiple)) errors.multiple = 'number'
  else if (Number(text) < 1.5 || Number(text) > 20) errors.multiple = 'range'
  const perHour = parseCount(draft.perHour) ?? 0
  if (Number.isNaN(perHour)) errors.perHour = 'number'
  else if (perHour > 100_000_000) errors.perHour = 'range'
  if (errors.multiple || errors.perHour) return { errors }
  return { errors, value: { multiple, perHour, words: draft.words.trim() } }
}

export interface AlertText {
  multiple: (n: number) => string
  perHour: (n: number) => string
  words: (list: string[]) => string
  sentence: (parts: string[]) => string
}

/** Kaydedilince ne olacağını söyleyen tek cümle; ölçütlerin hepsi birden aranır. */
export function alertSentence(alert: WatchAlert, text: AlertText): string {
  const words = alert.words.split(',').map((w) => w.trim()).filter(Boolean)
  return text.sentence([
    text.multiple(alert.multiple),
    ...(alert.perHour > 0 ? [text.perHour(alert.perHour)] : []),
    ...(words.length ? [text.words(words)] : [])
  ])
}
