import { dirname } from 'node:path'
import { baseArgs, networkArgs } from './args'
import { EngineError, mapError } from './errors'
import type { RawInfo } from './info'
import type { Engines } from './paths'
import { run } from './run'

export interface QueryOptions {
  target: string
  proxy: string
  cookieArgs: string[]
  signal?: AbortSignal
  /** Yalnız ilk N öğe. */
  limit?: number
  /** Ek yt-dlp seçenekleri (yorumlar gibi). */
  extra?: string[]
}

/** İndirmeden bilgi alır; listeler düz (öğe başına istek yok) döner. */
export async function query(engines: Engines, options: QueryOptions): Promise<RawInfo> {
  const paths = engines.paths()
  // Binlerce öğelik kanallar ve listeler sayfa sayfa gelir.
  const long = /[?&]list=|\/(playlist|videos|shorts|streams|playlists|channel)\b|\/@/.test(options.target)
  const args = [
    ...baseArgs(paths, dirname(paths.ffmpeg)),
    ...networkArgs({ rateKBps: 0, proxy: options.proxy }),
    ...options.cookieArgs,
    '-J', '--flat-playlist', '--no-warnings',
    // Kanal sekmelerinde yayın tarihi yaklaşık ("3 gün önce") olarak çıkar; ek istek gerektirmez.
    '--extractor-args', 'youtubetab:approximate_date',
    ...(options.limit ? ['--playlist-end', String(options.limit)] : []),
    ...(options.extra ?? []),
    '--', options.target
  ]
  const result = await run(paths.ytdlp, args, {
    signal: options.signal, capture: true, env: engines.env(), holdsEngine: true, timeoutMs: long ? 900_000 : 180_000
  })
  if (result.code !== 0) {
    const failure = mapError(result.stderr)
    throw new EngineError(failure.code, failure.detail)
  }
  try {
    const info = JSON.parse(result.stdout) as RawInfo | null
    if (info) return info
  } catch {
    // Aşağıda tek hata olarak bildirilir.
  }
  throw new EngineError('unknown', 'yt-dlp bilgi döndürmedi')
}
