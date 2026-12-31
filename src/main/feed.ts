import type { ResearchVideo, Trend } from '@shared/types'

/**
 * YouTube Atom akışı ve Trends RSS'i. Biçim sabit olduğu için XML kütüphanesi yerine doğrusal desenler yeter;
 * eksik alan videoyu düşürmez, yalnız o alan boş kalır.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Tek geçiş: "&amp;lt;" metinde "&lt;" olarak kalmalı. */
export function decodeXml(value: string): string {
  return value.replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, '$1').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all
    const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
}

const content = (block: string, tag: string): string | undefined => {
  const found = new RegExp(`<${tag}(?:\\s[^<>]*)?>(<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|[^<]*)</${tag}>`).exec(block)
  return found ? decodeXml(found[1]!).trim() || undefined : undefined
}

const attribute = (block: string, tag: string, name: string): string | undefined => {
  const found = new RegExp(`<${tag}\\s[^<>]*?(?<![\\w:-])${name}="([^"<>]*)"`).exec(block)
  return found ? decodeXml(found[1]!) : undefined
}

const blocks = (xml: string, tag: string): string[] =>
  xml.split(new RegExp(`<${tag}[\\s>]`)).slice(1).map((b) => b.split(`</${tag}>`)[0]!)

export interface Feed { title?: string; videos: ResearchVideo[] }

export function parseFeed(xml: string): Feed {
  const head = xml.split(/<entry[\s>]/)[0]!
  const videos = blocks(xml, 'entry').flatMap((block): ResearchVideo[] => {
    const id = content(block, 'yt:videoId')
    if (!id || !/^[\w-]{6,20}$/.test(id)) return []
    const short = /<link\s[^<>]*href="https:\/\/www\.youtube\.com\/shorts\//.test(block)
    const channel = content(block, 'yt:channelId')
    const views = attribute(block, 'media:statistics', 'views')
    const published = Date.parse(content(block, 'published') ?? '')
    return [{
      id,
      url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      title: content(block, 'title') ?? id,
      thumb: attribute(block, 'media:thumbnail', 'url'),
      author: content(block, 'name'),
      channelUrl: channel && /^UC[\w-]{22}$/.test(channel) ? `https://www.youtube.com/channel/${channel}` : undefined,
      short,
      views: views && /^\d+$/.test(views) ? Number(views) : undefined,
      publishedAt: Number.isNaN(published) ? undefined : published,
      exact: true
    }]
  })
  // Liste akışında <title> "Videos" gibi olabilir; kanal adı yazar alanındadır.
  return { title: content(head, 'name') ?? content(head, 'title'), videos }
}

export function parseTrends(xml: string): Trend[] {
  return blocks(xml, 'item').flatMap((block): Trend[] => {
    const term = content(block, 'title')
    return term ? [{ term, traffic: content(block, 'ht:approx_traffic') }] : []
  })
}
