/** Niş sonucundan okunan olgular. Yalnız gelen veriden hesaplanır; toplam puan yoktur. */
import { fold, median } from '@shared/insights'
import type { NicheChannel, NicheResearch, ResearchVideo } from '@shared/types'
import { SMALL_CHANNEL } from './analysis'

const YEAR = 365 * 24 * 3_600_000
/** Daha az örnekten oran çıkarılmaz. */
const MIN_CHANNELS = 3
const MIN_VIDEOS = 5

export type EntryCheck =
  | { id: 'small'; good: boolean; small: number; known: number }
  | { id: 'smallViews'; good: boolean; small: number; large: number }
  | { id: 'fresh'; good: boolean; fresh: number; dated: number }
  | { id: 'top'; good: boolean; title: string; share: number }

/** Verisi yetmeyen denetim listeye hiç girmez. */
export function entryChecks(channels: NicheResearch['channels'], now: number): EntryCheck[] {
  const found: EntryCheck[] = []
  const known = channels.filter((c) => c.followers !== undefined)
  const small = known.filter((c) => c.followers! < SMALL_CHANNEL)
  const large = known.filter((c) => c.followers! >= SMALL_CHANNEL)
  if (known.length >= MIN_CHANNELS) found.push({ id: 'small', good: small.length * 2 >= known.length, small: small.length, known: known.length })
  const smallViews = median(small.flatMap((c) => (c.medianViews > 0 ? [c.medianViews] : [])))
  const largeViews = median(large.flatMap((c) => (c.medianViews > 0 ? [c.medianViews] : [])))
  if (smallViews !== undefined && largeViews !== undefined) found.push({ id: 'smallViews', good: smallViews * 2 >= largeViews, small: smallViews, large: largeViews })
  const dated = channels.flatMap((c) => c.videos.flatMap((v) => v.publishedAt ?? []))
  const fresh = dated.filter((at) => now - at <= YEAR).length
  if (dated.length >= MIN_VIDEOS) found.push({ id: 'fresh', good: fresh * 2 >= dated.length, fresh, dated: dated.length })
  const totals = channels.map((c) => ({ title: c.title, views: c.videos.reduce((sum, v) => sum + (v.views ?? 0), 0) }))
  const all = totals.reduce((sum, c) => sum + c.views, 0)
  if (totals.length >= MIN_CHANNELS && all > 0) {
    const top = totals.reduce((best, c) => (c.views > best.views ? c : best))
    found.push({ id: 'top', good: top.views * 2 <= all, title: top.title, share: Math.round((top.views / all) * 100) })
  }
  return found
}

/** 0: sınır yok. Takipçisi bilinmeyen kanal sınırlı listeye girmez. */
export const underFollowers = <C extends { followers?: number }>(channels: C[], limit: number): C[] =>
  limit ? channels.filter((c) => c.followers !== undefined && c.followers < limit) : channels

export interface ChannelLimits { minSubs?: number; maxSubs?: number; minViews?: number }

/** Sınırlar dahildir. Bilinmeyen değer, o değere bakan sınırı geçemez. */
export const limitChannels = <C extends { followers?: number; medianViews: number }>(channels: C[], { minSubs, maxSubs, minViews }: ChannelLimits): C[] =>
  channels.filter(
    (c) =>
      (minSubs === undefined || (c.followers !== undefined && c.followers >= minSubs)) &&
      (maxSubs === undefined || (c.followers !== undefined && c.followers <= maxSubs)) &&
      (minViews === undefined || (c.medianViews > 0 && c.medianViews >= minViews))
  )

const DAY = 24 * 3_600_000

/** Aramalarda görülen en yeni videonun tarihi; kanalın gerçek son yüklemesi daha yeni olabilir. */
export function lastSeenUpload(channel: Pick<NicheChannel, 'videos'>): number | undefined {
  const dates = channel.videos.flatMap((v) => v.publishedAt ?? [])
  return dates.length ? Math.max(...dates) : undefined
}

/** Tarihi bilinmeyen video "son N gün"e girmez. */
export const withinDays = (videos: ResearchVideo[], days: number, now: number): ResearchVideo[] =>
  days ? videos.filter((v) => v.publishedAt !== undefined && now - v.publishedAt <= days * DAY) : videos

/** Bir süzgeç: adı ve geçiş koşulu. */
export interface Filter<T, K extends string = string> { key: K; test: (item: T) => boolean }

export const applyFilters = <T>(items: T[], filters: Filter<T>[]): T[] => items.filter((item) => filters.every((f) => f.test(item)))

/** Sonuç boşsa: hangi süzgeç tek başına kaldırılınca kaç öğe geri gelir. Boş dizi: tek süzgeç yetmiyor. */
export function blockers<T, K extends string>(items: T[], filters: Filter<T, K>[]): { key: K; back: number }[] {
  if (!items.length || applyFilters(items, filters).length) return []
  return filters.flatMap(({ key }) => {
    const back = applyFilters(items, filters.filter((f) => f.key !== key)).length
    return back ? [{ key, back }] : []
  })
}

/** lastDays: örnekte son yükleme; perWeek: haftada en az. 0: sınır yok. */
export interface ChannelFilters extends ChannelLimits { lastDays: number; perWeek: number }
export type ChannelFilterKey = keyof ChannelFilters

/** Yalnız etkin olanlar. Bilinmeyen değer, ona bakan süzgeci geçemez. */
export function channelFilters(filters: ChannelFilters, rates: Map<string, number>, now: number): Filter<NicheChannel, ChannelFilterKey>[] {
  const found: Filter<NicheChannel, ChannelFilterKey>[] = (['minSubs', 'maxSubs', 'minViews'] as const)
    .filter((key) => filters[key] !== undefined)
    .map((key) => ({ key, test: (c) => limitChannels([c], { [key]: filters[key] }).length > 0 }))
  const { lastDays, perWeek } = filters
  if (lastDays) {
    found.push({
      key: 'lastDays',
      test: (c) => {
        const at = lastSeenUpload(c)
        return at !== undefined && now - at <= lastDays * DAY
      }
    })
  }
  if (perWeek) found.push({ key: 'perWeek', test: (c) => (rates.get(c.url) ?? -1) >= perWeek })
  return found
}

export interface Part { text: string; added: boolean }

/** Öneride aranan sözcüğe eklenen kısım: ek almış sözcükte yalnız ek sayılır. */
export function addedParts(term: string, suggestion: string): Part[] {
  const wanted = fold(term).split(/\s+/).filter(Boolean)
  const parts: Part[] = []
  const push = (text: string, added: boolean) => {
    const last = parts.at(-1)
    if (last && last.added === added) last.text += text
    else parts.push({ text, added })
  }
  for (const piece of suggestion.split(/(\s+)/).filter(Boolean)) {
    if (!piece.trim()) {
      push(piece, parts.at(-1)?.added ?? false)
      continue
    }
    const folded = fold(piece)
    const stem = wanted.filter((w) => folded.startsWith(w)).sort((a, b) => b.length - a.length)[0]
    if (!stem) push(piece, true)
    else {
      push(piece.slice(0, stem.length), false)
      if (piece.length > stem.length) push(piece.slice(stem.length), true)
    }
  }
  return parts
}
