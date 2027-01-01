import type { Download } from '@shared/types'
import { schedule as words } from '../i18n/schedule'
import type { Lang } from './format'

const MINUTE = 60_000
const DAY = 86_400_000
export const MIN_LEAD = MINUTE
export const MAX_LEAD = 30 * DAY

export type When = 'now' | 'tonight' | 'morning' | 'pick'
export type TimeProblem = 'empty' | 'soon' | 'late'

/** Takvimle kurulur: yaz saati geçişinde de duvar saati tutar. */
function atClock(now: number, dayOffset: number, hour: number): number {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dayOffset, hour).getTime()
}

export function tonight(now: number): number {
  const today = atClock(now, 0, 2)
  return today - now >= MIN_LEAD ? today : atClock(now, 1, 2)
}

export const tomorrowMorning = (now: number): number => atClock(now, 1, 8)

/** `now` seçiminde ve okunamayan elle girişte null. */
export function whenTime(when: When, custom: string, now: number): number | null {
  if (when === 'tonight') return tonight(now)
  if (when === 'morning') return tomorrowMorning(now)
  return when === 'pick' ? parseLocal(custom) : null
}

export function timeProblem(at: number | null, now: number): TimeProblem | null {
  if (at === null) return 'empty'
  if (at - now < MIN_LEAD) return 'soon'
  return at - now > MAX_LEAD ? 'late' : null
}

/** datetime-local değeri: yerel saat, dakika duyarlığında. */
export function toLocalInput(at: number): string {
  const d = new Date(at)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

export function parseLocal(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!m) return null
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number]
  return new Date(year, month - 1, day, hour, minute).getTime()
}

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US')

export function clockText(at: number, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { hour: lang === 'tr' ? '2-digit' : 'numeric', minute: '2-digit' }).format(at)
}

const daysBetween = (from: number, to: number) => {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  return Math.round((midnight(to) - midnight(from)) / DAY)
}

const dateText = (at: number, lang: Lang) => new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'long' }).format(at)

/** Türkçe bulunma eki saatin okunuşuna göre: 02:00'de, 03:00'te, 09:30'da. */
export function locative(at: number): string {
  const d = new Date(at)
  const n = d.getMinutes() || d.getHours()
  const ones = ['', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da']
  const tens = ['da', 'da', 'de', 'da', 'ta', 'de']
  return n % 10 ? ones[n % 10]! : tens[n / 10]!
}

/** "Bugün 02:00'de başlayacak" */
export function startsText(at: number, now: number, lang: Lang): string {
  const days = daysBetween(now, at)
  const w = words[lang]
  const day = days === 0 ? w.today : days === 1 ? w.tomorrow : dateText(at, lang)
  return w.starts(day, clockText(at, lang), locative(at), days > 1)
}

/** Ana düğme: 24 saatten yakınsa yalnız saat yeter, uzaksa günü de söyler. */
export function buttonText(at: number, now: number, lang: Lang): string {
  const w = words[lang]
  const day = at - now < DAY ? '' : daysBetween(now, at) === 1 ? w.tomorrow : dateText(at, lang)
  return w.downloadAt(day, clockText(at, lang), locative(at))
}

/** Henüz saati gelmemiş, başlamayı bekleyen öğe. */
export function isScheduled(item: Download, now = Date.now()): item is Download & { startAt: number } {
  return (item.status === 'queued' || item.status === 'analyzing') && (item.startAt ?? 0) > now
}

/** "Bugün/Yarın" metninin değişeceği ilk an: gece yarısı ya da saatin kendisi. */
export function nextTextChange(at: number, now: number): number {
  return Math.min(at, atClock(now, 1, 0))
}
