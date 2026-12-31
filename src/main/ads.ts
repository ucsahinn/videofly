import { isObject } from './settings'

/** İzleme sayfasındaki `var <ad> = {...}` nesnesi. Metin içindeki ayraçlar sayılmaz; tek geçiş. */
function embedded(html: string, name: string): Record<string, unknown> | null {
  const found = new RegExp(`${name}\\s*=\\s*\\{`).exec(html)
  if (!found) return null
  const start = found.index + found[0].length - 1
  let depth = 0
  let quoted = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (quoted) {
      if (c === '\\') i++
      else if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) {
      try {
        const value: unknown = JSON.parse(html.slice(start, i + 1))
        return isObject(value) ? value : null
      } catch {
        return null
      }
    }
  }
  return null
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

function adFlags(data: Record<string, unknown> | null): string[] {
  const context = data?.responseContext
  if (!isObject(context)) return []
  return list(context.serviceTrackingParams)
    .flatMap((service) => (isObject(service) ? list(service.params) : []))
    .flatMap((p) => (isObject(p) && p.key === 'yt_ad' && typeof p.value === 'string' ? [p.value] : []))
}

/** Sayfa istenen videonun değilse, oynatılamıyorsa ya da işaret yoksa veya çelişiyorsa null. */
export function parseAds(html: string, videoId: string): boolean | null {
  const player = embedded(html, 'ytInitialPlayerResponse')
  if (!player) return null
  const { videoDetails, playabilityStatus } = player
  if (!isObject(videoDetails) || videoDetails.videoId !== videoId) return null
  if (!isObject(playabilityStatus) || playabilityStatus.status !== 'OK') return null
  const flags = new Set([...adFlags(player), ...adFlags(embedded(html, 'ytInitialData'))])
  const [flag] = flags
  if (flags.size !== 1) return null
  return flag === '1' ? true : flag === '0' ? false : null
}
