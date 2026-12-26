/** Uygulama içi girişin açılabildiği siteler. */
export const CONNECTABLE: string[] = ['youtube', 'instagram', 'x', 'tiktok', 'facebook', 'vimeo', 'reddit', 'twitch']

/** Hesap bağlamak bu hatayı çözer mi. */
export const canConnect = (code: string | undefined, site: string): boolean =>
  (code === 'login_required' || code === 'bot_check' || code === 'private') && CONNECTABLE.includes(site)

const HOSTS: [site: string, domains: string[]][] = [
  ['youtube', ['youtube.com', 'youtu.be']], ['x', ['x.com', 'twitter.com']], ['instagram', ['instagram.com']], ['tiktok', ['tiktok.com']],
  ['facebook', ['facebook.com', 'fb.watch']], ['vimeo', ['vimeo.com']], ['reddit', ['reddit.com', 'redd.it']], ['twitch', ['twitch.tv']]
]

/** Henüz indirmeye dönüşmemiş bir bağlantının sitesi; bilinmiyorsa alan adı. */
export function siteOfUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    return HOSTS.find(([, domains]) => domains.some((d) => host === d || host.endsWith(`.${d}`)))?.[0] ?? host
  } catch {
    return ''
  }
}
