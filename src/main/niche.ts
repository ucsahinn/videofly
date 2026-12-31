import type { NicheChannel, NicheResearch, ResearchVideo } from '@shared/types'
import { medianViews } from '@shared/insights'

const BRANCH_MAX = 6
const RECENT = 30 * 24 * 3_600_000

export interface Found { video: ResearchVideo; followers?: number }
export interface Branch { term: string; found: Found[] }

/** Konunun kendisi ve arama kutusunun en çok 6 yinelenmeyen önerisi. */
export function branchTerms(term: string, suggestions: string[]): string[] {
  const seen = new Map<string, string>()
  for (const s of [term, ...suggestions]) {
    const value = s.trim().slice(0, 200)
    const key = value.toLocaleLowerCase('tr').replace(/\s+/g, ' ')
    if (value && !seen.has(key)) seen.set(key, value)
  }
  return [...seen.values()].slice(0, BRANCH_MAX + 1)
}

export function branchSummary({ term, found }: Branch, now: number): NicheResearch['branches'][number] {
  const dated = found.flatMap((f) => f.video.publishedAt ?? [])
  return {
    term,
    medianViews: medianViews(found.map((f) => f.video)),
    recent: dated.length ? dated.filter((at) => now - at <= RECENT).length : undefined,
    results: found.length
  }
}

/** Kanal adresi bilinmeyen video gruplanmaz; aynı video iki dalda çıksa bir kez sayılır. */
export function groupChannels(branches: Branch[]): NicheChannel[] {
  const channels = new Map<string, { title: string; followers?: number; videos: Map<string, ResearchVideo> }>()
  for (const { video, followers } of branches.flatMap((b) => b.found)) {
    if (!video.channelUrl) continue
    let channel = channels.get(video.channelUrl)
    if (!channel) channels.set(video.channelUrl, (channel = { title: video.author ?? video.channelUrl, videos: new Map() }))
    channel.followers ??= followers
    if (!channel.videos.has(video.id)) channel.videos.set(video.id, video)
  }
  return [...channels]
    .map(([url, c]) => {
      const videos = [...c.videos.values()].sort((a, b) => (b.views ?? 0) - (a.views ?? 0))
      return { url, title: c.title, followers: c.followers, videos, medianViews: medianViews(videos) ?? 0 }
    })
    .sort((a, b) => b.videos.length - a.videos.length || b.medianViews - a.medianViews)
}
