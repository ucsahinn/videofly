/**
 * Instagram profil listesi. yt-dlp'nin `instagram:user` çıkarıcısı bozuk olduğu için Instagram web'in
 * kendi uçları, uygulama içi girişin oturumuyla okunur. İstek işlevi dışarıdan verilir; yanıt
 * içeriği ve sayfa imleci hata ayrıntısına yazılmaz.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { CollectionEntry, ErrorCode } from '@shared/types'
import { EngineError } from './engine/errors'
import type { ParsedInfo, ThumbRegistrar } from './engine/info'
import { isProfileUrl, parseHttpUrl } from './lib/urls'

const ORIGIN = 'https://www.instagram.com'
const APP_ID = '936619743392459'
const PAGE_SIZE = 33
/** Taranan gönderi üst sınırı; boş dönen sayfalar sonsuza gitmesin diye sayfa da sınırlı. */
const MAX_POSTS = 1000
const MAX_PAGES = 60
const TITLE_MAX = 80
/** Hesap kısıtlanmasın: sayfalar arası rastgele bekleme. */
const PAGE_WAIT: [number, number] = [1_500, 3_000]

/** Gerçek istek işlevinin sınırları. Yönlendirme izlenmez: giriş sayfasına yönlendirme "giriş gerek" demektir. */
export const REQUEST_LIMITS = { maxBytes: 8_000_000, timeoutMs: 20_000, allowRedirect: () => false }

export interface Reply { status: number; body: string }
export interface ProfileSource {
  request: (url: string, headers: Record<string, string>, signal: AbortSignal) => Promise<Reply>
  /** Uygulama içinde Instagram girişi var mı; yoksa hiç istek atılmaz (girişsiz istek 429 alır). */
  signedIn: () => boolean
  pause?: (ms: number, signal: AbortSignal) => Promise<unknown>
}

/** Listelenebilen profil bağlantısı: /ad ya da /ad/reels. /tagged, /saved, /reposts değil. */
export function instagramProfile(value: string): { username: string; reels: boolean } | null {
  const url = parseHttpUrl(value)
  if (!url || !/^(www\.|m\.)?instagram\.com$/.test(url.hostname) || !isProfileUrl(value)) return null
  const [username = '', tab, ...rest] = url.pathname.split('/').filter(Boolean).map((p) => p.toLowerCase())
  if (rest.length || (tab !== undefined && tab !== 'reels') || !/^[\w.]{1,30}$/.test(username)) return null
  return { username, reels: tab === 'reels' }
}

type Json = Record<string, unknown>
const record = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined)
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const amount = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

const unrecognized = () => new EngineError('unknown', 'Instagram yanıtı tanınmadı')

function failure(status: number, message: string): [ErrorCode, string] | undefined {
  if (status === 429 || /wait a few minutes|rate.?limit|feedback_required|too many/i.test(message)) return ['rate_limited', 'Instagram: çok sık istek']
  if ((status >= 300 && status < 400) || status === 401 || status === 403 || /login_required|require_login|checkpoint|challenge/i.test(message)) {
    return ['login_required', 'Instagram girişi gerekiyor']
  }
  if (status === 404) return ['unavailable', 'Instagram hesabı bulunamadı']
  if (status >= 500) return ['network', `Instagram HTTP ${status}`]
  if (status !== 200) return ['unknown', `Instagram HTTP ${status}`]
  return undefined
}

async function getJson(source: ProfileSource, path: string, username: string, signal: AbortSignal): Promise<Json> {
  const aborted = () => new EngineError('unknown', 'aborted')
  if (signal.aborted) throw aborted()
  let reply: Reply
  try {
    reply = await source.request(`${ORIGIN}${path}`, { 'x-ig-app-id': APP_ID, Referer: `${ORIGIN}/${username}/` }, signal)
  } catch (e) {
    if (signal.aborted) throw aborted()
    const reason = e instanceof Error ? e.message : ''
    if (/redirect/i.test(reason)) throw new EngineError('login_required', 'Instagram girişi gerekiyor')
    if (/size limit/i.test(reason)) throw new EngineError('unknown', 'Instagram yanıtı çok büyük')
    throw new EngineError('network', 'Instagram bağlantısı kurulamadı')
  }
  if (signal.aborted) throw aborted()
  let body: Json | undefined
  try {
    body = record(JSON.parse(reply.body))
  } catch {
    body = undefined
  }
  const message = `${text(body?.message) ?? ''}${body?.require_login === true ? ' require_login' : ''}`
  const failed = failure(reply.status, message)
  if (failed) throw new EngineError(...failed)
  if (!body) {
    if (reply.body.includes('/accounts/login')) throw new EngineError('login_required', 'Instagram girişi gerekiyor')
    throw unrecognized()
  }
  if (body.status === 'fail') throw unrecognized()
  return body
}

const isVideo = (post: Json): boolean => post.media_type === 2 || array(post.video_versions).length > 0

/** Küçük ama net görsel: en az 320 px olanların en darı. */
function cover(post: Json | undefined): string | undefined {
  const all = array(record(post?.image_versions2)?.candidates).flatMap((c) => {
    const url = text(record(c)?.url)
    return url?.startsWith('https://') ? [{ url, width: amount(record(c)?.width) ?? 0 }] : []
  })
  const wide = all.filter((c) => c.width >= 320).sort((a, b) => a.width - b.width)
  return (wide[0] ?? all[0])?.url
}

function title(post: Json, username: string, code: string, publishedAt: number | undefined): string {
  const first = text(record(post.caption)?.text)?.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).find(Boolean)
  if (first) {
    const chars = [...first]
    return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('').trimEnd()}…` : first
  }
  return `${username} - ${publishedAt === undefined ? code : new Date(publishedAt).toISOString().slice(0, 10)}`
}

function toEntry(post: Json, code: string, username: string, referer: string, register: ThumbRegistrar): CollectionEntry | null {
  const children = array(post.carousel_media).flatMap((c): Json[] => (record(c) ? [c as Json] : []))
  const videos = children.filter(isVideo)
  if (!isVideo(post) && !videos.length) return null
  const taken = amount(post.taken_at)
  // Date sınırını aşan değer toISOString'i düşürür.
  const publishedAt = taken && taken < 1e11 ? taken * 1000 : undefined
  const thumb = cover(post) ?? cover(children[0])
  return {
    id: code,
    url: `${ORIGIN}/${post.product_type === 'clips' ? 'reel' : 'p'}/${code}/`,
    title: title(post, username, code, publishedAt),
    duration: amount(post.video_duration) ?? (videos.length === 1 ? amount(videos[0]!.video_duration) : undefined),
    thumb: (thumb && register(thumb, referer)) || undefined,
    author: username,
    views: amount(post.play_count) ?? amount(post.view_count),
    publishedAt,
    alreadyDownloaded: false,
    section: 'videos'
  }
}

/**
 * Profilin video içeren gönderileri, yeniden eskiye. İlk sayfadan sonraki 429 ve ağ hatasında
 * o ana kadarkiler `partial` işaretiyle döner.
 */
export async function listProfile(source: ProfileSource, url: string, register: ThumbRegistrar, signal: AbortSignal): Promise<ParsedInfo> {
  const profile = instagramProfile(url)
  if (!profile) throw new EngineError('profile', 'Profil sayfasının tamamı indirilemiyor')
  if (!source.signedIn()) throw new EngineError('login_required', 'Instagram girişi yapılmamış')
  const { username, reels } = profile
  const referer = `${ORIGIN}/${username}/`

  const info = await getJson(source, `/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`, username, signal)
  const data = record(info.data)
  if (!data) throw unrecognized()
  if (data.user === null) throw new EngineError('unavailable', 'Instagram hesabı bulunamadı')
  const user = record(data.user)
  const id = String(user?.id ?? '')
  if (!user || !/^\d{1,30}$/.test(id)) throw unrecognized()
  // Kendi özel hesabı da "takip edilmiyor" görünür: akış denenir, vermezse "gizli" denir.
  const closed = user.is_private === true && user.followed_by_viewer !== true
  const hidden = () => new EngineError('private', 'Instagram hesabı gizli')

  const entries: CollectionEntry[] = []
  const seen = new Set<string>()
  const cursors = new Set<string>()
  const pause = source.pause ?? ((ms: number, s: AbortSignal) => sleep(ms, undefined, { signal: s }))
  let cursor = ''
  let scanned = 0
  let interrupted: EngineError | undefined
  let partial = false
  for (let page = 0; ; page++) {
    let items: unknown[]
    let body: Json
    try {
      if (page) {
        await pause(PAGE_WAIT[0] + Math.random() * (PAGE_WAIT[1] - PAGE_WAIT[0]), signal)
      }
      const query = new URLSearchParams({ count: String(PAGE_SIZE), ...(cursor && { max_id: cursor }) })
      body = await getJson(source, `/api/v1/feed/user/${id}/?${query}`, username, signal)
      if (!Array.isArray(body.items)) throw unrecognized()
      items = body.items
    } catch (e) {
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
      const code = e instanceof EngineError ? e.code : undefined
      if (page && (code === 'rate_limited' || code === 'network')) {
        interrupted = e as EngineError
        partial = true
        break
      }
      if (closed && (code === 'login_required' || code === 'unknown')) throw hidden()
      throw e
    }
    let known = 0
    for (const raw of items) {
      const post = record(raw)
      const code = text(post?.code)
      if (!post || !code || !/^[\w-]{1,64}$/.test(code)) continue
      known++
      if (seen.has(code)) continue
      seen.add(code)
      scanned++
      if (reels && post.product_type !== 'clips') continue
      const entry = toEntry(post, code, username, referer, register)
      if (entry) entries.push(entry)
    }
    if (items.length && !known) throw unrecognized()
    const next = typeof body.next_max_id === 'number' ? String(body.next_max_id) : text(body.next_max_id)
    if (body.more_available !== true || !next || next.length > 200 || cursors.has(next) || !items.length) break
    if (scanned >= MAX_POSTS || page + 1 >= MAX_PAGES) {
      partial = true
      break
    }
    cursors.add(next)
    cursor = next
  }

  if (!entries.length) {
    if (interrupted) throw interrupted
    if (closed && !scanned) throw hidden()
    throw new EngineError('no_video', 'Profilde video bulunamadı')
  }
  const name = text(user.full_name)?.trim() ?? username
  const picture = text(user.profile_pic_url)
  return {
    analysis: {
      type: 'collection', url, site: 'instagram', title: name, author: username, kind: 'channel', entries,
      ...(partial && { partial: true })
    },
    thumbSource: picture?.startsWith('https://') ? picture : undefined,
    upcoming: false,
    entryCount: entries.length
  }
}
