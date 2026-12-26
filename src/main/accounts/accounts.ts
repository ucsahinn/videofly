import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { session, type Cookie, type Session } from 'electron'
import type { Account, Settings, SiteId } from '@shared/types'
import { authDomains, isAuthDomain, knownSite, parseHttpUrl, SITE_IDS, siteDomains } from '../lib/urls'
import type { CookieLease } from '../queue'
import { filterNetscape, matchesDomains, netscapeForUrl, toNetscape } from './netscape'

export const PARTITION = 'persist:accounts'

const SESSION_COOKIES: Record<SiteId, string[]> = {
  youtube: ['SAPISID', '__Secure-3PAPISID', 'LOGIN_INFO'],
  instagram: ['sessionid'],
  x: ['auth_token'],
  tiktok: ['sessionid'],
  facebook: ['c_user'],
  reddit: ['reddit_session'],
  vimeo: ['is_logged_in', 'vimeo'],
  twitch: ['auth-token']
}

const signedIn = (site: SiteId, cookies: Cookie[]) =>
  cookies.some((c) => SESSION_COOKIES[site].includes(c.name) && !!c.value && matchesDomains(c.domain ?? '', siteDomains(site)))

/** Gerçek Chrome gibi görün: uygulama ve Electron imzaları atılır. */
export const chromeUserAgent = (ua: string): string => ua.replace(/\s(?!Chrome\/|Safari\/)[\w-]+\/[\w.-]+(?=\s|$)/g, '')

export class Accounts {
  private current: Account[] = SITE_IDS.map((site) => ({ site, connected: false }))
  private timer: NodeJS.Timeout | undefined

  constructor(
    private readonly tempDir: string,
    private readonly settings: () => Settings,
    private readonly onChange: (accounts: Account[]) => void
  ) {}

  get session(): Session {
    return session.fromPartition(PARTITION)
  }

  async init(): Promise<void> {
    const s = this.session
    s.setUserAgent(chromeUserAgent(s.getUserAgent()))
    s.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    s.setPermissionCheckHandler(() => false)
    s.on('will-download', (event) => event.preventDefault())
    s.cookies.on('changed', () => {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.refresh(), 300)
    })
    await this.refresh()
  }

  list(): Account[] {
    return this.current
  }

  private async refresh(): Promise<void> {
    const cookies = await this.session.cookies.get({})
    const next = SITE_IDS.map((site) => ({ site, connected: signedIn(site, cookies) }))
    const changed = next.some((a, i) => a.connected !== this.current[i]?.connected)
    this.current = next
    if (changed) this.onChange(next)
  }

  async disconnect(site: SiteId): Promise<void> {
    await this.signOut(site)
    // Kapanmadan yola çıkmış bir yanıt çerezi yeniden yazabilir: kısa süre sonra bir kez daha.
    await new Promise((done) => setTimeout(done, 700))
    await this.signOut(site)
    await this.refresh()
  }

  private async signOut(site: SiteId): Promise<void> {
    const hosts = new Set(authDomains(site).flatMap((d) => [d, `www.${d}`, `m.${d}`, `accounts.${d}`]))
    for (const c of await this.session.cookies.get({})) {
      const host = (c.domain ?? '').replace(/^\./, '')
      if (!isAuthDomain(site, host)) continue
      hosts.add(host)
      await this.session.cookies.remove(`http${c.secure ? 's' : ''}://${host}${c.path ?? '/'}`, c.name)
    }
    for (const host of hosts) await this.session.clearStorageData({ origin: `https://${host}` })
    await this.session.cookies.flushStore()
  }

  private async write(content: string): Promise<CookieLease> {
    await mkdir(this.tempDir, { recursive: true })
    const file = join(this.tempDir, `cookies-${randomBytes(8).toString('hex')}.txt`)
    await writeFile(file, content, { encoding: 'utf8', mode: 0o600 })
    return { args: ['--cookies', file], done: () => rm(file, { force: true }).catch(() => undefined) }
  }

  /** İş başına, yalnız bağlantının alan adına ait çerezler. */
  lease = async (url: string): Promise<CookieLease> => {
    const none: CookieLease = { args: [], done: async () => undefined }
    const parsed = parseHttpUrl(url)
    if (!parsed) return none
    const site = knownSite(parsed.hostname)
    const own = site
      ? (await this.session.cookies.get({})).filter((c) => matchesDomains(c.domain ?? '', siteDomains(site)))
      : await this.session.cookies.get({ url })
    if (site ? signedIn(site, own) : own.length) return this.write(toNetscape(own))

    const { cookieSource, cookieFile } = this.settings()
    // Firefox seçeneği bütün çerez kavanozunu yt-dlp'ye açar: yalnız tanınan sitelerde.
    if (cookieSource === 'firefox') return site ? { ...none, args: ['--cookies-from-browser', 'firefox'] } : none
    if (cookieSource === 'file' && cookieFile) {
      const text = await readFile(cookieFile, 'utf8').catch(() => '')
      const content = site ? filterNetscape(text, siteDomains(site)) : netscapeForUrl(text, url)
      if (content) return this.write(content)
    }
    return none
  }
}
