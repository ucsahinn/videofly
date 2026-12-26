/** Uygulama içi girişin açılabildiği siteler. */
export const CONNECTABLE: string[] = ['youtube', 'instagram', 'x', 'tiktok', 'facebook', 'vimeo', 'reddit', 'twitch']

/** Hesap bağlamak bu hatayı çözer mi. */
export const canConnect = (code: string | undefined, site: string): boolean =>
  (code === 'login_required' || code === 'bot_check') && CONNECTABLE.includes(site)
