import type { SiteId } from '@shared/types'

const SITE_DOMAINS: Record<SiteId, string[]> = {
  youtube: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
  instagram: ['instagram.com'],
  x: ['x.com', 'twitter.com'],
  tiktok: ['tiktok.com'],
  facebook: ['facebook.com', 'fb.watch', 'fb.com'],
  vimeo: ['vimeo.com'],
  reddit: ['reddit.com', 'redd.it'],
  twitch: ['twitch.tv']
}

export const SITE_IDS = Object.keys(SITE_DOMAINS) as SiteId[]

export const onDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`)

export function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? url : null
  } catch {
    return null
  }
}

export function knownSite(host: string): SiteId | undefined {
  return SITE_IDS.find((id) => SITE_DOMAINS[id].some((d) => onDomain(host, d)))
}

export function siteOf(value: string): string {
  const url = parseHttpUrl(value)
  if (!url) return ''
  return knownSite(url.hostname) ?? url.hostname.replace(/^www\./, '')
}

export const siteDomains = (site: SiteId): string[] => SITE_DOMAINS[site]

const BARE = /(?<![\w@./-])(?:www\.|m\.)?(?:youtube\.com|youtu\.be|instagram\.com|x\.com|twitter\.com|tiktok\.com|facebook\.com|fb\.watch|vimeo\.com|reddit\.com|twitch\.tv)\/[^\s<>"'`]+/gi
const FULL = /https?:\/\/[^\s<>"'`]+/gi

function trimTail(raw: string): string {
  let s = raw.replace(/[.,;:!?…]+$/u, '')
  // Metin içindeki "(bağlantı)" parantezi adrese dahil değil.
  while (/[)\]}]$/.test(s)) {
    const close = s.slice(-1)
    const open = close === ')' ? '(' : close === ']' ? '[' : '{'
    if (s.split(open).length >= s.split(close).length) break
    s = s.slice(0, -1).replace(/[.,;:!?…]+$/u, '')
  }
  return s
}

export function extractUrls(text: string): { urls: string[]; invalid: number } {
  const found: string[] = []
  let invalid = 0
  const rest = text.replace(FULL, (match) => {
    const s = trimTail(match)
    if (parseHttpUrl(s)) found.push(s)
    else invalid++
    return ' '
  })
  for (const match of rest.match(BARE) ?? []) found.push(`https://${trimTail(match)}`)
  const urls = [...new Set(found)]
  if (!urls.length && !invalid && text.trim()) invalid = 1
  return { urls, invalid }
}

const TRACKING = /^(utm_\w+|si|igsh|igshid|fbclid|gclid|feature|pp|ref_src|ref_url|share_id|is_from_webapp|sender_device)$/

export interface NormalizedUrl { url: string; listUrl?: string }

/** Aynı videonun farklı yazılışlarını tek biçime indirir. */
export function normalizeUrl(value: string): NormalizedUrl {
  const url = parseHttpUrl(value)
  if (!url) return { url: value }
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
  const site = knownSite(url.hostname)
  if (site === 'youtube') {
    const parts = url.pathname.split('/').filter(Boolean)
    const id = url.hostname === 'youtu.be' ? parts[0]
      : parts[0] === 'watch' ? url.searchParams.get('v')
      : parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' ? parts[1]
      : null
    if (id && /^[\w-]{6,}$/.test(id) && id !== 'videoseries') {
      const list = url.searchParams.get('list')
      const watch = `https://www.youtube.com/watch?v=${id}`
      // Karışım (RD) listeleri yalnız izleme sayfasından açılabiliyor.
      const listUrl = !list || !/^[\w-]+$/.test(list) ? undefined
        : list.startsWith('RD') ? `${watch}&list=${list}` : `https://www.youtube.com/playlist?list=${list}`
      return listUrl ? { url: watch, listUrl } : { url: watch }
    }
    // Kanal kökü sekme listesi döndürür; videolar sekmesine in.
    if (/^\/(@[^/]+|(c|channel|user)\/[^/]+)\/?$/.test(url.pathname)) {
      url.pathname = `${url.pathname.replace(/\/$/, '')}/videos`
    }
  }
  if (site === 'x') {
    url.searchParams.delete('s')
    url.searchParams.delete('t')
  }
  return { url: url.toString() }
}

/** Tek gönderi: içinde birkaç video olsa da hepsi birlikte iner. */
export function isPostUrl(value: string): boolean {
  const url = parseHttpUrl(value)
  if (!url) return false
  const path = url.pathname
  switch (knownSite(url.hostname)) {
    case 'x': return /\/status\/\d+/.test(path)
    case 'instagram': return /\/(p|reel|reels|tv)\/[\w-]+/.test(path)
    case 'tiktok': return /\/(video|photo)\/\d+/.test(path) || url.hostname.startsWith('vm.')
    case 'facebook': return /\/(posts|videos|reel|share|watch)(\/|$)/.test(path) || url.hostname === 'fb.watch'
    case 'reddit': return /\/comments\/\w+/.test(path) || url.hostname.endsWith('redd.it')
    default: return false
  }
}

export function isChannelUrl(value: string): boolean {
  const url = parseHttpUrl(value)
  if (!url) return false
  if (knownSite(url.hostname) === 'youtube') return /^\/(@|c\/|channel\/|user\/)/.test(url.pathname)
  return !/playlist|\/sets\/|showcase|album|collection/i.test(url.pathname)
}

/** Pano izleme yalnız bilinen video sitelerinin içerik bağlantılarını yakalar. */
export function videoSiteLink(text: string): string | null {
  const [first] = extractUrls(text).urls
  if (!first) return null
  const url = parseHttpUrl(first)
  if (!url || !knownSite(url.hostname) || url.pathname === '/') return null
  return first
}
