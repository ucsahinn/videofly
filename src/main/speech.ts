/** Konuşmayı yazıya çevirme: uygulamayla gelen whisper.cpp ile bilgisayarda çalışır, ses dışarı gitmez. */
import { createReadStream } from 'node:fs'
import { copyFile, link, mkdir, open, readFile } from 'node:fs/promises'
import { availableParallelism, constants } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { parseWhisper, type Word } from './engine/captions'
import { editError, inputArgs, outFraction, type Range } from './engine/edit'
import { EngineError } from './engine/errors'
import type { Engines } from './engine/paths'
import { run } from './engine/run'

/** Ölçülen: kısık konuşma düzeylenmeden hiç yazıya geçmiyor; loudnorm da yetmiyor, m=100 yetiyor. */
export const LEVEL = 'dynaudnorm=f=200:g=15:m=100:p=0.9'
/** Ses çıkarma ilerlemenin küçük bölümüdür. */
const EXTRACT = 0.1
/** whisper sesi bütünüyle belleğe alır (saatte yaklaşık 230 MB); zaman damgası bozuk dosya da diski doldurmasın. */
export const SPEECH_LIMIT = 4 * 3600
/** Windows: gereken bir DLL yok. */
const MISSING_DLL = 0xc0000135

/** Dijital sessizlik: 16 bitte 32, yaklaşık -60 dB. Duyulur ilk örnekte okuma durur. */
async function soundless(wav: string): Promise<boolean> {
  const head = Buffer.alloc(4)
  const handle = await open(wav, 'r')
  try {
    await handle.read(head, 0, 4, 0)
  } finally {
    await handle.close()
  }
  // Tanınmayan dosyanın kararı motora kalır.
  if (head.toString('latin1') !== 'RIFF') return false
  // FFmpeg'in başlığı 78 bayttır; 128 çift sayı olduğundan örnek sınırı korunur.
  for await (const chunk of createReadStream(wav, { start: 128, highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
    for (let i = 0; i + 1 < chunk.length; i += 2) if (Math.abs(chunk.readInt16LE(i)) > 32) return false
  }
  return true
}

export function canTranscribe(engines: Engines): boolean {
  try {
    engines.whisper()
    return true
  } catch {
    return false
  }
}

export interface TranscribeOptions {
  input: string
  /** Verilirse yalnız bu aralık okunur; dönen zamanlar yine kaynak zamanındadır. */
  clip?: Range
  /** Okunacak sesin uzunluğu (sn); ilerleme için. */
  length: number
  work: string
  signal: AbortSignal
  progress?: (fraction: number) => void
}

const ascii = (path: string): boolean => !isAbsolute(path) && /^[\x20-\x7e]+$/.test(path)

/**
 * whisper-cli argümanları ANSI okur: kod sayfasında olmayan harfli yol açılamaz. Çalışma klasöründen
 * göreli ASCII ad verilir; öyle bir yol yoksa model iş klasörüne bağlanır (iş bitince klasörle silinir).
 */
async function modelName(work: string, model: string): Promise<string> {
  const path = relative(work, model)
  if (ascii(path)) return path
  const local = join(work, 'model.bin')
  await link(model, local).catch(() => copyFile(model, local))
  return 'model.bin'
}

export async function transcribe(engines: Engines, options: TranscribeOptions): Promise<{ language: string; words: Word[] }> {
  const { input, clip, work, signal } = options
  if (options.length > SPEECH_LIMIT) throw new EngineError('unsupported', 'Yazıya çevirmek için çok uzun (en çok 4 saat)')
  const whisper = engines.whisper()
  const stopped = (): void => {
    if (signal.aborted) throw new EngineError('unknown', 'aborted')
  }
  await mkdir(work, { recursive: true })
  const report = options.progress ?? (() => undefined)

  const extracted = await run(engines.paths().ffmpeg, [
    '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...inputArgs(input, clip), '-map', '0:a:0', '-vn', '-sn', '-dn',
    // Geç başlayan ses başta sessizlikle doldurulur: sözcük zamanları görüntüyle aynı eksende kalır.
    '-af', `aresample=16000:async=1:first_pts=0,aformat=channel_layouts=mono,${LEVEL}`,
    '-t', String(Math.ceil(options.length > 0 ? options.length + 1 : SPEECH_LIMIT)), '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', 'audio.wav'
  ], {
    env: engines.env(), signal, cwd: work,
    onStdout: (line) => {
      const fraction = outFraction(line, options.length)
      if (fraction !== undefined) report(fraction * EXTRACT)
    }
  })
  stopped()
  if (extracted.code !== 0) throw editError(extracted.stderr)
  // whisper örneksiz dosyada hata verir, tam sessizlikte de sözcük uydurur.
  if (await soundless(join(work, 'audio.wav'))) return { language: '', words: [] }

  const env = engines.env()
  // ggml bu değişkendeki DLL'yi yükler.
  delete env.GGML_BACKEND_PATH
  const result = await run(whisper.cli, [
    '-m', await modelName(work, whisper.model), '-f', 'audio.wav', '-l', 'auto', '-ml', '1', '-sow', '-ojf', '-of', 'transcript',
    // Sözcük zamanları için; DTW hızlı dikkat (flash attention) ile birlikte çalışmaz.
    '-dtw', whisper.preset, '-nfa',
    '-t', String(Math.max(1, Math.floor(availableParallelism() / 2))), '-pp'
  ], {
    env, signal, cwd: work, priority: constants.priority.PRIORITY_BELOW_NORMAL,
    onStderr: (line) => {
      const percent = /progress\s*=\s*(\d+)%/.exec(line)?.[1]
      if (percent) report(EXTRACT + (Math.min(100, Number(percent)) / 100) * (1 - EXTRACT))
    }
  })
  stopped()
  if (result.code !== 0) {
    if (result.code >>> 0 === MISSING_DLL) throw new EngineError('engine_missing', 'whisper için gereken bir DLL yok')
    // stderr son satırları döküm metni taşımaz (döküm stdout'a yazılır).
    throw editError(result.stderr)
  }
  const json = await readFile(join(work, 'transcript.json'), 'utf8').catch(() => {
    throw new EngineError('unknown', 'döküm yazılamadı')
  })
  return parseWhisper(json, clip?.start ?? 0)
}
