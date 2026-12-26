export interface ProxyAuth { username: string; password: string }
export interface ChromiumProxy { rules: string; auth?: ProxyAuth }

/** Kimsenin dinlemediği adres: uygulanamayan vekilde doğrudan bağlanmak yerine bağlantı kurulamaz. */
export const BLOCKED_RULES = 'http://127.0.0.1:9'

// Chromium proxyRules yalnız bu adları bilir; socks5 zaten adı vekilde çözer.
const SCHEMES: Record<string, string> = { http: 'http', https: 'https', socks4: 'socks4', socks4a: 'socks4', socks5: 'socks5', socks5h: 'socks5' }

/** Boş olmayan vekil ayarını Chromium'un anladığı biçime çevirir; kimlik kurala yazılamaz. */
export function chromiumProxy(value: string): ChromiumProxy {
  try {
    const url = new URL(value)
    const scheme = SCHEMES[url.protocol.slice(0, -1)]
    if (!scheme || !url.hostname) return { rules: BLOCKED_RULES }
    const rules = `${scheme}://${url.hostname}${url.port ? `:${url.port}` : ''}`
    if (!url.username || scheme === 'socks4') return { rules }
    // Chromium SOCKS5 kimlik doğrulaması yapamaz.
    if (scheme === 'socks5') return { rules: BLOCKED_RULES }
    return { rules, auth: { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } }
  } catch {
    return { rules: BLOCKED_RULES }
  }
}

export function withoutCredentials(value: string): string {
  return value.replace(/^([a-z0-9]+:\/\/)[^/]*@/i, '$1')
}
