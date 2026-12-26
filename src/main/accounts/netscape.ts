import { onDomain } from '../lib/urls'

export interface CookieLike {
  name: string
  value: string
  domain?: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  expirationDate?: number
}

const HEADER = '# Netscape HTTP Cookie File'
const clean = (s: string) => s.replace(/[\t\r\n]/g, '')

export const matchesDomains = (cookieDomain: string, domains: string[]): boolean =>
  domains.some((d) => onDomain(cookieDomain.replace(/^\./, ''), d))

export function toNetscape(cookies: CookieLike[]): string {
  const lines = cookies.map((c) => {
    const domain = c.domain ?? ''
    return [
      `${c.httpOnly ? '#HttpOnly_' : ''}${domain}`,
      domain.startsWith('.') ? 'TRUE' : 'FALSE',
      c.path ?? '/',
      c.secure ? 'TRUE' : 'FALSE',
      String(Math.floor(c.expirationDate ?? 0)),
      clean(c.name),
      clean(c.value)
    ].join('\t')
  })
  return `${[HEADER, ...lines].join('\n')}\n`
}

/** Kullanıcının çerez dosyasından yalnız işe ait alan adlarını alır. */
export function filterNetscape(text: string, domains: string[]): string | null {
  const lines = text.split(/\r?\n/).filter((line) => {
    const fields = line.split('\t')
    return fields.length >= 7 && matchesDomains(fields[0]!.replace(/^#HttpOnly_/, ''), domains)
  })
  return lines.length ? `${[HEADER, ...lines].join('\n')}\n` : null
}

/** Tanınmayan siteler: yalnız tarayıcının bu adrese göndereceği çerezler; çıplak son ek eşleşmesi yok. */
export function netscapeForUrl(text: string, target: string): string | null {
  const url = new URL(target)
  const lines = text.split(/\r?\n/).filter((line) => {
    const fields = line.split('\t')
    if (fields.length < 7) return false
    const domain = fields[0]!.replace(/^#HttpOnly_/, '').replace(/^\./, '').toLowerCase()
    const path = fields[2]!
    const under = fields[1] === 'TRUE' && domain.includes('.') && url.hostname.endsWith(`.${domain}`)
    return (url.hostname === domain || under) &&
      (url.pathname === path || url.pathname.startsWith(path.endsWith('/') ? path : `${path}/`)) &&
      (fields[3] !== 'TRUE' || url.protocol === 'https:')
  })
  return lines.length ? `${[HEADER, ...lines].join('\n')}\n` : null
}
