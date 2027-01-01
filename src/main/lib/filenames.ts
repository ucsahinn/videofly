import type { Settings } from '@shared/types'

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
const URLS = /\bhttps?:\/\/\S+|\bpic\.twitter\.com\/\S+/gi
/** MAX_PATH 260; yan dosya uzantıları (.pt-BR.srt) için pay bırakılır. */
export const PATH_LIMIT = 250

const segmenter = new Intl.Segmenter()

/** Emojiyi ya da birleşik harfi ortadan bölmeden kısaltır (ölçü UTF-16 birimi). */
export function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  let out = ''
  for (const { segment } of segmenter.segment(value)) {
    if (out.length + segment.length > max) break
    out += segment
  }
  return out
}

export function safeName(value: string, max: number, fallback = 'video'): string {
  let name = value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/[<>"|?*]/g, '')
    .replace(/[\\/:]+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
  name = truncate(name, Math.max(1, max)).replace(/^[. ]+|[. ]+$/g, '')
  if (RESERVED.test(name)) name = `_${name}`
  return name || fallback
}

export interface Naming {
  pattern?: Settings['fileName']
  author?: string
  /** yt-dlp'nin yükleme tarihi: 20260531. */
  date?: string
  /** Numaralı liste: numara her düzende en başta kalır. */
  prefix?: string
}

/** Ayardaki düzene göre ad; bilinmeyen parça atlanır. Güvenli ada freeBaseName çevirir. */
export function composeName(title: string, { pattern = 'title', author = '', date = '', prefix }: Naming = {}): string {
  const day = pattern.startsWith('date') ? /^(\d{4})(\d\d)(\d\d)$/.exec(date)?.slice(1).join('-') : undefined
  // Uzun kanal adı başlığı adın dışına itmesin.
  const channel = pattern === 'channel' || pattern === 'date-channel' ? safeName(author, 60, '') : ''
  const named = channel && !title.startsWith(`${channel} - `) ? `${channel} - ${title}` : title
  return [prefix, day, named].filter(Boolean).join(' ')
}

export interface TitleSource { title?: string; description?: string; uploader?: string; id?: string }

const SOCIAL = new Set(['x', 'instagram', 'tiktok', 'facebook', 'reddit'])
const GENERIC = /^(video|post|reel) by |^tiktok video #|^instagram$|^facebook$/i

function atWord(value: string, max: number): string {
  if (value.length <= max) return value
  const cut = truncate(value, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`
}

/** Sosyal gönderilerde başlık bütün metindir; bağlantıları atıp kısa bir ad çıkarır. */
export function cleanTitle(site: string, info: TitleSource): string {
  const clean = (s: string) => s.replace(URLS, ' ').replace(/\s+/g, ' ').trim()
  let title = clean(info.title ?? '')
  if (SOCIAL.has(site)) {
    const firstLine = clean((info.description ?? '').split(/\r?\n/).find((l) => clean(l)) ?? '')
    if ((!title || GENERIC.test(title)) && firstLine) {
      title = info.uploader ? `${info.uploader} - ${firstLine}` : firstLine
    }
    title = atWord(title.replace(/[\s-]+$/, ''), 90)
  }
  return title || [site, info.id].filter(Boolean).join(' ') || 'video'
}

export interface NameRequest {
  dir: string
  title: string
  /** Noktayla başlayan bütün son ekler: ['.mp4', '.tr.srt']. */
  suffixes: string[]
  id?: string
  exists: (path: string) => boolean
  join: (dir: string, file: string) => string
}

/** Var olan dosyayı asla ezmeyen ad: önce yalın başlık, çakışırsa kimlik, sonra sayaç. */
export function freeBaseName({ dir, title, suffixes, id, exists, join }: NameRequest): string {
  const longest = Math.max(...suffixes.map((s) => s.length))
  const room = PATH_LIMIT - dir.length - 1 - longest
  const tag = id ? ` [${safeName(id, 24, '')}]` : ''
  const taken = (base: string) => suffixes.some((s) => exists(join(dir, base + s)))
  const plain = safeName(title, Math.min(150, room))
  if (!taken(plain)) return plain
  for (let n = 1; n < 1000; n++) {
    const extra = `${tag}${n > 1 || !tag ? ` (${n + (tag ? 0 : 1)})` : ''}`
    const base = safeName(title, Math.min(150, room - extra.length)) + extra
    if (!taken(base)) return base
  }
  throw new Error('Unable to create file: no free name')
}

export const MEDIA_EXTENSIONS = ['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.flv', '.wmv', '.mpg', '.mpeg', '.ts', '.m2ts', '.mts', '.3gp', '.ogv',
  '.m4a', '.mp3', '.opus', '.ogg', '.wav', '.aac', '.flac', '.mka', '.weba']
/** İndirme çıktısı olarak kullanıcı klasörüne girebilen her şey: medya, altyazı, görsel. */
export const OUTPUT_EXTENSIONS = new Set([...MEDIA_EXTENSIONS, '.srt', '.vtt', '.ass', '.ssa', '.lrc', '.ttml', '.jpg', '.jpeg', '.png', '.webp', '.gif'])
