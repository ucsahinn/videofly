import type { InterestPeriod, KeywordInterest } from '@shared/types'
import { EngineError } from './engine/errors'
import { isObject } from './settings'

/** Çerezsiz, yönlendirmesiz tek istek. Ağ hatasında ve boyut aşımında reddeder. */
export type WebRequest = (url: string, options: {
  method?: 'HEAD'
  headers?: Record<string, string>
  maxBytes: number
  signal?: AbortSignal
}) => Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>

const TIMES: Record<InterestPeriod, string> = { '7d': 'now 7-d', '1m': 'today 1-m', '3m': 'today 3-m', '12m': 'today 12-m', '5y': 'today 5-y' }
export const isPeriod = (v: unknown): v is InterestPeriod => typeof v === 'string' && Object.hasOwn(TIMES, v)
const HOST = 'trends.google.com'
const MAX_BYTES = 2_000_000
const POINTS_MAX = 600
const RELATED_MAX = 20

type Json = Record<string, unknown>
interface Widget { token: string; request: Json }
export interface Interest { value: KeywordInterest; complete: boolean }

/** Google JSON'un başına ")]}'" koyar; beklenmeyen biçim null. */
function parse(body: string): Json | null {
  const start = body.indexOf('{')
  if (start < 0 || !/^\s*(\)\]\}',?\s*)?$/.test(body.slice(0, start))) return null
  try {
    const value: unknown = JSON.parse(body.slice(start))
    return isObject(value) ? value : null
  } catch {
    return null
  }
}

export function parseExplore(body: string): { series: Widget; related?: Widget } | null {
  const widgets = parse(body)?.widgets
  if (!Array.isArray(widgets)) return null
  const find = (id: string): Widget | undefined => {
    const found: unknown = widgets.find((w) => isObject(w) && w.id === id)
    return isObject(found) && typeof found.token === 'string' && /^[\w-]{1,200}$/.test(found.token) && isObject(found.request)
      ? { token: found.token, request: found.request }
      : undefined
  }
  const series = find('TIMESERIES')
  return series ? { series, related: find('RELATED_QUERIES') } : null
}

export function parseTimeline(body: string, count = 1): { at: number; values: number[] }[] | null {
  const data = parse(body)?.default
  const rows = isObject(data) ? data.timelineData : undefined
  if (!Array.isArray(rows) || rows.length > POINTS_MAX) return null
  const points: { at: number; values: number[] }[] = []
  // Süren hafta ya da gün yarım sayılır ve hep düşük görünür: çizgi sonunda sahte düşüş olmasın.
  const whole = rows.filter((row) => !isObject(row) || row.isPartial !== true)
  for (const row of whole.length ? whole : rows) {
    if (!isObject(row) || typeof row.time !== 'string' || !/^\d{1,11}$/.test(row.time) || !Array.isArray(row.value)) return null
    const values: unknown[] = row.value.slice(0, count)
    if (values.length !== count || !values.every((v): v is number => typeof v === 'number' && v >= 0 && v <= 100)) return null
    points.push({ at: Number(row.time) * 1000, values })
  }
  return points
}

/** İlk liste en çok arananlar, ikincisi yükselenler. */
export function parseRelated(body: string): { all: string[]; rising: string[] } | null {
  const data = parse(body)?.default
  const lists = isObject(data) ? data.rankedList : undefined
  if (!Array.isArray(lists)) return null
  const terms: string[][] = []
  for (const list of lists) {
    const words = isObject(list) ? list.rankedKeyword : undefined
    if (!Array.isArray(words)) return null
    const found: string[] = []
    for (const word of words) {
      if (!isObject(word) || typeof word.query !== 'string') return null
      found.push(word.query.slice(0, 100))
    }
    terms.push(found)
  }
  const unique = (all: string[]) => [...new Set(all)].slice(0, RELATED_MAX)
  return { all: unique(terms.flat()), rising: unique(terms[1] ?? []) }
}

export interface Ask { geo: string; period: InterestPeriod; language: string; signal: AbortSignal }

/** Tek çağrı boyunca süren oturum: explore belirteç verir, widgetdata veriyi. */
function session(request: WebRequest, { language, signal }: Ask) {
  let cookie = ''
  return async (path: string, params: Record<string, string>) => {
    const url = new URL(`https://${HOST}/trends/api/${path}`)
    for (const [k, v] of Object.entries({ hl: language, tz: '-180', ...params })) url.searchParams.set(k, v)
    const send = () => request(url.toString(), { headers: cookie ? { Cookie: cookie } : {}, maxBytes: MAX_BYTES, signal })
    try {
      let response = await send()
      // İlk yanıt çoğu kez 429 ile yalnız çerez verir. Çerez yalnız bu çağrı boyunca bellekte durur.
      const set = response.headers['set-cookie']
      const given = (Array.isArray(set) ? set : set ? [set] : [])
        .flatMap((line) => /^NID=[^;\s]+/.exec(line)?.[0] ?? []).join('; ')
      if (given && !cookie) {
        cookie = given
        if (response.status === 429) response = await send()
      }
      if (response.status >= 500) throw new EngineError('network', `HTTP Error ${response.status}`)
      return response.status === 200 ? response.body : null
    } catch (e) {
      if (e instanceof Error && /size limit|redirect refused/.test(e.message)) return null
      throw e
    }
  }
}

async function timeline(request: WebRequest, terms: string[], ask: Ask) {
  const get = session(request, ask)
  const comparisonItem = terms.map((keyword) => ({ keyword, geo: ask.geo, time: TIMES[ask.period] }))
  const body = await get('explore', { req: JSON.stringify({ comparisonItem, category: 0, property: 'youtube' }) })
  const widgets = body === null ? null : parseExplore(body)
  if (!widgets) return null
  const widget = (path: string, w: Widget) => get(`widgetdata/${path}`, { req: JSON.stringify(w.request), token: w.token })
  const series = await widget('multiline', widgets.series)
  const points = series === null ? null : parseTimeline(series, terms.length)
  return points && { points, widgets, widget }
}

export async function fetchComparison(request: WebRequest, terms: string[], ask: Ask): Promise<{ at: number; values: number[] }[] | null> {
  return (await timeline(request, terms, ask))?.points ?? null
}

/**
 * Google Trends'in belgesiz uçları.
 * null: Google vermedi (429, biçim değişikliği). Ağ hatası fırlar.
 */
export async function fetchInterest(request: WebRequest, term: string, ask: Ask): Promise<Interest | null> {
  const found = await timeline(request, [term], ask)
  if (!found) return null
  const { widgets, widget } = found
  const points = found.points.map(({ at, values }) => ({ at, value: values[0]! }))
  // İlgili aramalar ek bilgidir: alınamazsa grafik yine verilir.
  const extra = widgets.related ? await widget('relatedsearches', widgets.related).catch(() => null) : null
  const related = extra === null ? null : parseRelated(extra)
  return { value: { geo: ask.geo, points, related: related?.all ?? [], ...(related?.rising.length && { rising: related.rising }) }, complete: related !== null }
}
