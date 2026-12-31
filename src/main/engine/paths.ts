import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { EnginePaths } from './args'
import { EngineError } from './errors'

export interface EngineDirs {
  /** Güncellenen yt-dlp buraya yazılır. */
  user: string
  bundled: string
  temp: string
}

/** whisper-cli.exe'nin yanında bulunması gerekenler; model adı sabit, hangisi olduğu fetch-engines'te seçilir. */
const WHISPER_FILES = ['whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll', 'model.bin', 'model.preset']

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

  /** İsteğe bağlı değil, ayrı: eksikse yalnız yazıya çevirme durur, indirme ve düzenleme sürer. */
  whisper(): { cli: string; model: string; preset: string } {
    const cli = this.find(join('whisper', 'whisper-cli.exe'))
    const missing = WHISPER_FILES.filter((name) => !cli || !existsSync(join(dirname(cli), name)))
    if (missing.length) throw new EngineError('engine_missing', `Eksik motor: whisper (${missing.join(', ')})`)
    const dir = dirname(cli!)
    // Modelin adı (sözcük zamanlaması bunu ister); modeli kuran betik yazar.
    const preset = readFileSync(join(dir, 'model.preset'), 'utf8').trim()
    return { cli: cli!, model: join(dir, 'model.bin'), preset }
  }

  /** PyInstaller açılım klasörleri öldürülen süreçten geride kalır; kendi klasörümüzde toplanıp süpürülür. */
  env(): NodeJS.ProcessEnv {
    return { ...process.env, TEMP: this.dirs.temp, TMP: this.dirs.temp, YTDLP_NO_PLUGINS: '1' }
  }
}
