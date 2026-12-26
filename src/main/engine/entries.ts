import { dirname } from 'node:path'
import { baseArgs, networkArgs } from './args'
import { mapError } from './errors'
import type { RawInfo } from './info'
import type { Engines } from './paths'
import { run } from './run'

export interface DetailOptions { urls: string[]; proxy: string; cookieArgs: string[]; signal: AbortSignal }

/**
 * Düz listede yalnız adresi gelen girdilerin ayrıntıları: tek yt-dlp süreci, birkaç adres.
 * blocked: site zorlanıyor, sürdürülmemeli.
 */
export async function details(engines: Engines, options: DetailOptions): Promise<{ found: Map<string, RawInfo>; blocked: boolean }> {
  const paths = engines.paths()
  const args = [
    ...baseArgs(paths, dirname(paths.ffmpeg)),
    ...networkArgs({ rateKBps: 0, proxy: options.proxy }),
    ...options.cookieArgs,
    '--dump-json', '--no-playlist', '--ignore-errors', '--no-warnings',
    '--', ...options.urls
  ]
  const result = await run(paths.ytdlp, args, { signal: options.signal, capture: true, env: engines.env(), holdsEngine: true, timeoutMs: 180_000 })
  const found = new Map<string, RawInfo>()
  for (const line of result.stdout.split('\n')) {
    try {
      const info = JSON.parse(line) as (RawInfo & { original_url?: string }) | null
      if (info?.original_url) found.set(info.original_url, info)
    } catch {
      // Boş ya da yarım satır.
    }
  }
  const code = result.code === 0 ? undefined : mapError(result.stderr).code
  return { found, blocked: code === 'bot_check' || code === 'rate_limited' }
}
