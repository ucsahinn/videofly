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
const WHISPER_FILES = ['whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll', 'model.bin', 'model.preset', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']

/**
 * yt-dlp klasör olarak durur: tek dosyalık sürüm her çağrıda 40 MB'ı geçici klasöre açar, tek bir arama saniyelerce uzar.
 * 1.4.0 ve öncesinin kullanıcı klasörüne indirdiği tek dosya yalnız paketteki motordan yeniyse ya da başka motor yoksa kullanılır.
 */
export const YTDLP = join('yt-dlp', 'yt-dlp.exe')
const OLD_YTDLP = 'yt-dlp.exe'
/** Klasörün açıldığı arşivin özeti: güncel olup olmadığı buna bakılarak anlaşılır. */
export const YTDLP_SOURCE = 'kaynak.sha256'

export class Engines {
  /** Kullanıcının tek dosyası paketteki klasörden yeniyse, klasör hali inene dek o çalışır (refresh belirler). */
  preferOld = false

  constructor(readonly dirs: EngineDirs) {}

  private find(name: string): string | undefined {
    return [join(this.dirs.user, name), join(this.dirs.bundled, name)].find((p) => existsSync(p))
  }

  /** Güncelleyici için: diğer motorlar eksik olsa da, bulunamayabilir. */
  ytdlp(): string | undefined {
    const own = join(this.dirs.user, YTDLP)
    if (existsSync(own)) return own
    return (this.preferOld ? this.oldYtdlp() : undefined) ?? this.find(YTDLP) ?? this.find(OLD_YTDLP)
  }

  /** Kurulu klasörün arşiv özeti; tek dosyalık eski sürümde yoktur. */
  ytdlpSource(): string | undefined {
    const file = this.find(YTDLP)
    try {
      return file && readFileSync(join(dirname(file), YTDLP_SOURCE), 'utf8').trim()
    } catch {
      return undefined
    }
  }

  /** Eski sürümlerin indirdiği tek dosya. */
  oldYtdlp(): string | undefined {
    const file = join(this.dirs.user, OLD_YTDLP)
    return existsSync(file) ? file : undefined
  }

  paths(): EnginePaths {
    const found = {
      ytdlp: this.ytdlp(), ffmpeg: this.find('ffmpeg.exe'),
      ffprobe: this.find('ffprobe.exe'), deno: this.find('deno.exe')
    }
    const missing = Object.entries(found).filter(([, p]) => !p).map(([n]) => n)
    if (missing.length) throw new EngineError('engine_missing', `Eksik motor: ${missing.join(', ')}`)
    return found as EnginePaths
  }

  /** İsteğe bağlı değil, ayrı: eksikse yalnız yazıya çevirme durur, indirme ve düzenleme sürer. */
  whisper(): { cli: string; model: string; preset: string } {
    // Yalnız kurulumla gelen: güncellenmediği için kullanıcı klasöründe aranmaz.
    const dir = join(this.dirs.bundled, 'whisper')
    const missing = ['whisper-cli.exe', ...WHISPER_FILES].filter((name) => !existsSync(join(dir, name)))
    if (missing.length) throw new EngineError('engine_missing', `Eksik motor: whisper (${missing.join(', ')})`)
    // Modelin adı (sözcük zamanlaması bunu ister); modeli kuran betik yazar.
    const preset = readFileSync(join(dir, 'model.preset'), 'utf8').trim()
    return { cli: join(dir, 'whisper-cli.exe'), model: join(dir, 'model.bin'), preset }
  }

  /** Motorların geçici dosyaları öldürülen süreçten geride kalır; kendi klasörümüzde toplanıp süpürülür. */
  env(): NodeJS.ProcessEnv {
    return { ...process.env, TEMP: this.dirs.temp, TMP: this.dirs.temp, YTDLP_NO_PLUGINS: '1' }
  }
}
