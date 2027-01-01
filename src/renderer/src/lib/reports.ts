import { keywordFacts } from '@shared/insights'
import type { ResearchVideo } from '@shared/types'

/** İki çubuk sıfırdan ve aynı ölçekle çizilir; biri bilinmiyorsa karşılaştırma yoktur. */
export function barShares(views: number | undefined, median: number | undefined): { video: number; median: number } | undefined {
  if (views === undefined || median === undefined) return undefined
  const top = Math.max(views, median)
  if (!(top > 0)) return undefined
  return { video: views / top, median: median / top }
}

export function perThousand(count: number | undefined, views: number | undefined): number | undefined {
  return count === undefined || !views ? undefined : (count * 1000) / views
}

export interface KeywordNumbers {
  results?: number
  channels?: number
  medianViews?: number
  fresh?: number
  exact?: number
}

/** Bilinmeyen sayı boş kalır: kanal adı gelmediyse ya da tarih yoksa sıfır yazılmaz. */
export function keywordNumbers(term: string, videos: ResearchVideo[], now: number): KeywordNumbers {
  const facts = keywordFacts(term, videos, now)
  if (!facts.total) return {}
  return {
    results: facts.total,
    channels: facts.channels || undefined,
    medianViews: facts.medianViews,
    fresh: videos.some((v) => v.publishedAt !== undefined) ? facts.fresh : undefined,
    exact: facts.exact
  }
}
