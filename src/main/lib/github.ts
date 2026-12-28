const HOSTS = new Set(['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'])

/** GitHub sürüm dosyaları başka sunucuya yönlenir; yönlendirme de yalnız bu sunuculara izlenir. */
export function githubUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && HOSTS.has(url.hostname) && !url.port && !url.username && !url.password
  } catch {
    return false
  }
}
