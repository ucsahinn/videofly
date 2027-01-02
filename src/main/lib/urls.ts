import { BlockList, isIP } from 'node:net'
import type { Section, SiteId } from '@shared/types'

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
  // SoundCloud adı gelmemiş parçayı API adresiyle verir (api-v2.soundcloud.com): albüm iki klasöre bölünmesin.
  if (onDomain(url.hostname, 'soundcloud.com')) return 'soundcloud.com'
  return knownSite(url.hostname) ?? url.hostname.replace(/^www\./, '')
}

const FOLDERS: Record<string, string> = {
  youtube: 'YouTube', instagram: 'Instagram', x: 'X', tiktok: 'TikTok', facebook: 'Facebook', vimeo: 'Vimeo',
  reddit: 'Reddit', twitch: 'Twitch', 'soundcloud.com': 'SoundCloud'
}
/** Site başına klasörün adı. */
export const siteFolder = (site: string): string => FOLDERS[site] ?? site

export const siteDomains = (site: SiteId): string[] => SITE_DOMAINS[site]

const GOOGLE = /(^|\.)google\.(com|[a-z]{2}|(com|co)\.[a-z]{2})$/
const LOGIN_EXTRA: Partial<Record<SiteId, string[]>> = { facebook: ['messenger.com'] }

/** Bağlantı kesilirken silinecek oturum alan adları. YouTube oturumu Google hesabıdır: ülke alan adları dahil. */
export const isAuthDomain = (site: SiteId, host: string): boolean =>
  [...SITE_DOMAINS[site], ...(LOGIN_EXTRA[site] ?? [])].some((d) => onDomain(host, d)) || (site === 'youtube' && GOOGLE.test(host))

export const authDomains = (site: SiteId): string[] =>
  [...SITE_DOMAINS[site], ...(LOGIN_EXTRA[site] ?? []), ...(site === 'youtube' ? ['google.com'] : [])]

const local = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) {
  local.addSubnet(net, bits, 'ipv4')
}
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) local.addSubnet(net, bits, 'ipv6')

/** Yerel ağ, geri döngü ya da bağlantı-yerel adres (yazıldığı haliyle; DNS sorgusu yapılmaz). */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  const family = isIP(host)
  if (family) return local.check(host, family === 4 ? 'ipv4' : 'ipv6')
  return !host.includes('.') || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)
}

/** Uzak veriden gelen adres: yerel ağa yalnız kullanıcının verdiği sayfayla aynı ana makinedeyse gidilir. */
export function remoteAllowed(value: string, source: string): boolean {
  const url = parseHttpUrl(value)
  return !!url && (!isLocalHost(url.hostname) || url.hostname === parseHttpUrl(source)?.hostname)
}

const BARE = /(?<![\w@./-])(?:www\.|m\.)?(?:youtube\.com|youtu\.be|instagram\.com|x\.com|twitter\.com|tiktok\.com|facebook\.com|fb\.watch|vimeo\.com|reddit\.com|twitch\.tv)\/[^\s<>"'`]+/gi
const FULL = /https?:\/\/[^\s<>"'`]+/gi

const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
const PUNCTUATION = '.,;:!?…'

function trimTail(raw: string): string {
  const count: Record<string, number> = {}
  for (const c of raw) if ('()[]{}'.includes(c)) count[c] = (count[c] ?? 0) + 1
  let end = raw.length
  for (; end > 0; end--) {
    const c = raw[end - 1]!
    if (PUNCTUATION.includes(c)) continue
    const open = PAIRS[c]
    // Metin içindeki "(bağlantı)" parantezi adrese dahil değil.
    if (!open || (count[open] ?? 0) >= count[c]!) break
    count[c]!--
  }
  return raw.slice(0, end)
}

export function extractUrls(text: string): { urls: string[]; invalid: number } {
  const found: string[] = []
  let invalid = 0
  const rest = text.replace(FULL, (match) => {
    // Hiçbir adres bu kadar uzun değildir; kuyruğu temizlemek de uzadıkça karesel yavaşlar.
    const s = match.length > 4000 ? '' : trimTail(match)
    if (parseHttpUrl(s)) found.push(s)
    else invalid++
    return ' '
  })
  for (const match of rest.match(BARE) ?? []) if (match.length <= 4000) found.push(`https://${trimTail(match)}`)
  const urls = [...new Set(found)]
  if (!urls.length && !invalid && text.trim()) invalid = 1
  return { urls, invalid }
}

const TRACKING = /^(utm_\w+|si|igsh|igshid|fbclid|gclid|feature|pp|ref_src|ref_url|share_id|is_from_webapp|sender_device)$/

export interface NormalizedUrl { url: string; listUrl?: string }

const CHANNEL = /^(\/(@[^/]+|(?:c|channel|user)\/[^/]+))(?:\/(videos|shorts|streams|playlists|featured))?\/?$/

/** YouTube kanal kökü ya da sekmesi: kök adres ve varsa istenen sekme. */
export function channelRoot(value: string): { base: string; tab: Section | undefined } | null {
  const url = parseHttpUrl(value)
  if (!url || knownSite(url.hostname) !== 'youtube') return null
  const match = CHANNEL.exec(url.pathname)
  if (!match) return null
  return { base: `https://${url.host}${match[1]}`, tab: match[3] === 'featured' ? undefined : (match[3] as Section | undefined) }
}

/** Aynı videonun farklı yazılışlarını tek biçime indirir. */
export function normalizeUrl(value: string): NormalizedUrl {
  const url = parseHttpUrl(value)
  if (!url) return { url: value }
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
  const site = knownSite(url.hostname)
  if (site === 'youtube') {
    // http bağlantıyla hesap çerezleri şifresiz gitmesin.
    url.protocol = 'https:'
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
    // Kanal kökü olduğu gibi kalır (sekmeler ayrı ayrı sorgulanır); /featured aynı şeydir.
    const channel = CHANNEL.exec(url.pathname)
    if (channel) url.pathname = channel[3] && channel[3] !== 'featured' ? `${channel[1]}/${channel[3]}` : channel[1]!
  }
  if (site === 'twitch') {
    const clip = url.hostname === 'clips.twitch.tv' ? /^\/([\w-]+)\/?$/.exec(url.pathname) : /^\/[^/]+\/clip\/([\w-]+)\/?$/.exec(url.pathname)
    if (clip && clip[1] !== 'embed') return { url: `https://clips.twitch.tv/${clip[1]}` }
  }
  if (site === 'instagram') {
    const post = /^\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)\/?$/.exec(url.pathname)
    // Aynı gönderi /p, /reel ve /tv altında da açılır: tek adres, aynı video iki kez inmesin.
    if (post) return { url: `https://www.instagram.com/p/${post[2]}/` }
  }
  if (site === 'x') {
    if (/^(www\.|mobile\.)?(twitter|x)\.com$/.test(url.hostname)) url.hostname = 'x.com'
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

/** Giriş, ana sayfa, mesaj gibi video olmayan sayfalar: site penceresi buralarda indirme önermez. */
export function isMediaPage(value: string): boolean {
  const url = parseHttpUrl(value)
  if (!url || url.pathname === '/' || GOOGLE.test(url.hostname) || /^(accounts?|login|auth|id|passport)\./.test(url.hostname)) return false
  return !/^\/(login|log_in|signin|sign_in|signup|register|join|accounts?|i\/flow|checkpoint|challenge|two_factor|two_step_verification|recover|oauth2?|consent|home|explore|notifications|messages|direct|settings|feed)([/.]|$)/i.test(url.pathname)
}

/** Yolun ilk parçası kullanıcı adı olmayan sayfalar. */
const X_PAGES = new Set(['home', 'explore', 'search', 'i', 'intent', 'share', 'settings', 'messages', 'notifications', 'login', 'signup', 'hashtag', 'compose', 'tos', 'privacy', 'about', 'jobs'])
const INSTAGRAM_PAGES = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct', 's', 'share', 'about', 'developer', 'legal', 'web', 'highlights', 'api'])
const FACEBOOK_PAGES = new Set(['watch', 'reel', 'reels', 'share', 'videos', 'video', 'story', 'photo', 'events', 'groups', 'plugins', 'login', 'sharer', 'gaming', 'marketplace', 'posts', 'permalink', 'hashtag', 'stories', 'search', 'help', 'ads'])

/** Tek tek gönderisi inen ama bütünü inmeyen profil sayfası (yt-dlp'de çalışan profil çıkarıcısı yok). */
export function isProfileUrl(value: string): boolean {
  const url = parseHttpUrl(value)
  if (!url) return false
  const parts = url.pathname.split('/').filter(Boolean)
  const [first = '', second, ...rest] = parts.map((p) => p.toLowerCase())
  const tab = (tabs: string[]) => !rest.length && (second === undefined || tabs.includes(second))
  switch (knownSite(url.hostname)) {
    case 'x':
      return !!first && !X_PAGES.has(first) && /^\w{1,15}$/.test(first) && tab(['media', 'with_replies', 'likes', 'highlights', 'articles', 'superfollows'])
    case 'instagram':
      return !!first && !INSTAGRAM_PAGES.has(first) && /^[\w.]+$/.test(first) && tab(['reels', 'tagged', 'saved', 'reposts'])
    case 'facebook': {
      if (onDomain(url.hostname, 'fb.watch')) return false
      if (first === 'profile.php') return parts.length === 1
      if (first === 'people' || first === 'pg') return parts.length >= 2 && parts.length <= (first === 'people' ? 3 : 2)
      return !!first && !first.endsWith('.php') && !FACEBOOK_PAGES.has(first) && tab(['videos', 'reels', 'photos', 'about'])
    }
    case 'reddit':
      return (first === 'user' || first === 'u') && !!second && (!rest.length || (rest.length === 1 && ['submitted', 'posts', 'overview'].includes(rest[0]!)))
    default:
      return false
  }
}

export function isChannelUrl(value: string): boolean {
  const url = parseHttpUrl(value)
  if (!url) return false
  if (knownSite(url.hostname) === 'youtube') return /^\/(@|c\/|channel\/|user\/)/.test(url.pathname)
  return !/playlist|\/sets\/|showcase|album|collection/i.test(url.pathname)
}

/** Listenin başında en yeni video mu duruyor: kanallar ve YouTube "yüklemeler" listesi. */
export function isNewestFirst(value: string): boolean {
  return isChannelUrl(value) || /[?&]list=UU/.test(value)
}

/** Pano izleme yalnız bilinen video sitelerinin içerik bağlantılarını yakalar. */
export function videoSiteLink(text: string): string | null {
  const [first] = extractUrls(text).urls
  if (!first) return null
  const url = parseHttpUrl(first)
  if (!url || !knownSite(url.hostname) || url.pathname === '/') return null
  return first
}
