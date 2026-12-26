import { redact } from '../engine/errors'
import { siteOf } from './urls'

/**
 * Günlüğe ve tanılama raporuna giren her satır buradan geçer: dosya yolları (başlıklar oradadır),
 * bağlantıların yalnız site adı kalır, hesap ve video kimlikleri, adresler, çerez ve jetonlar silinir.
 */

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Uygulamanın kendi dosyaları kişisel değildir: hata izinin dosya ve satırı kalır. */
const APP_PATH = /(?:file:\/{2,3})?[A-Za-z]:[\\/][^'"<>|\r\n]*?app\.asar[\\/]/gi
/** Tırnaklı yol satırdaki son aynı tırnağa kadar sürer: başlıkta kesme işareti olabilir. */
const QUOTED_PATH = /(['"`])(?:file:\/{2,3})?(?:[A-Za-z]:[\\/]|\\\\|\/(?:[a-z]\/)?Users\/).*\1/gi
/** Tırnaksız yolun nerede bittiği bilinemez (boşluklu adlar): satır sonuna kadar silinir. */
const PATH = /(?:file:\/{2,3}[A-Za-z]:|(?<![A-Za-z])[A-Za-z]:(?=[\\/])|\\\\(?=[\w?.])|\/(?:[a-z]\/)?Users\/|%5CUsers%5C).*$/gim
const URL_PATTERN = /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s'"<>]+/gi
const BARE_URL = /(?<![\w.@/-])((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?\/[^\s'"<>]*/gi

function site(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return '[adres]'
  }
  // Kimlikli, kapılı ya da IP'li adres vekil ya da yerel sunucu olabilir: adı da yazılmaz.
  if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.port || /^[\d.]+$|^\[|^localhost$/.test(parsed.hostname) || !parsed.hostname.includes('.')) return '[adres]'
  return `[${siteOf(url)}]`
}

export function scrub(line: string, secrets: readonly string[] = []): string {
  let out = line.slice(0, 8000)
  // Netscape çerez satırı: alanlar sekmeyle ayrılır.
  if (/(?:[^\t]*\t){5}/.test(out)) return '[gizli]'
  out = out
    .replace(/\b(cookie|set-cookie|authorization)["']?\s*:.*$/gi, '$1: [gizli]')
    .replace(/\bbearer\s+\S+/gi, 'Bearer [gizli]')
    .replace(APP_PATH, 'app:/')
    .replace(QUOTED_PATH, '$1[yol]$1')
    .replace(PATH, '[yol]')
    .replace(URL_PATTERN, site)
    .replace(BARE_URL, (_match, host: string) => `[${siteOf(`https://${host}`)}]`)
  // Bilinen metinler yol ve adreslerden sonra silinir: önce silinseydi yol tanınmaz, dosya adı kalırdı.
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (!secret) continue
    const body = escape(secret)
    out = out.replace(new RegExp(secret.length < 4 ? `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])` : body, 'giu'), '[gizli]')
  }
  out = out
    // yt-dlp satırları "[youtube] <video ya da hesap kimliği>: ..." biçimindedir.
    .replace(/(\[(?!download\]|info\]|debug\]|ffmpeg\]|merger\])[a-z][\w:+.-]*\]) (?!\[)[^\s:]+:(?=\s|$)/gi, '$1 [kimlik]:')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-posta]')
    .replace(/(?<![\p{L}\p{N}\]])@[\p{L}\p{N}_.-]{2,}/gu, '[hesap]')
    .replace(/\bhost=(['"])[^'"]*\1/gi, 'host=[adres]')
    .replace(/\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT) (?!\[)[\w-]+\.[\w.:-]+/g, '$1 [adres]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[adres]')
    .replace(/\b(?:[0-9a-f]{1,4}:){4,}[0-9a-f:]*/gi, '[adres]')
  return redact(out).replace(/[A-Za-z0-9_+/=-]{40,}/g, '[gizli]')
}
