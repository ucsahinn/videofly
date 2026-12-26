import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { EnginePaths } from './args'
import { EngineError } from './errors'

export interface EngineDirs {
  /** Güncellenen yt-dlp buraya yazılır. */
  user: string
  bundled: string
  temp: string
}

export class Engines {
  constructor(readonly dirs: EngineDirs) {}

  private find(name: string): string | undefined {
    return [join(this.dirs.user, name), join(this.dirs.bundled, name)].find((p) => existsSync(p))
  }

  /** Güncelleyici için: diğer motorlar eksik olsa da, bulunamayabilir. */
  ytdlp(): string | undefined {
    return this.find('yt-dlp.exe')
  }

  paths(): EnginePaths {
    const found = {
      ytdlp: this.find('yt-dlp.exe'), ffmpeg: this.find('ffmpeg.exe'),
      ffprobe: this.find('ffprobe.exe'), deno: this.find('deno.exe')
    }
    const missing = Object.entries(found).filter(([, p]) => !p).map(([n]) => n)
    if (missing.length) throw new EngineError('engine_missing', `Eksik motor: ${missing.join(', ')}`)
    return found as EnginePaths
  }

  /** PyInstaller açılım klasörleri öldürülen süreçten geride kalır; kendi klasörümüzde toplanıp süpürülür. */
  env(): NodeJS.ProcessEnv {
    return { ...process.env, TEMP: this.dirs.temp, TMP: this.dirs.temp, YTDLP_NO_PLUGINS: '1' }
  }
}
