import { copyFile, mkdir, mkdtemp, open, readFile, rm, stat, type FileHandle } from 'node:fs/promises'
import { constants } from 'node:os'
import { extname, join } from 'node:path'
import { protocol } from 'electron'
import type { Clip, MediaPart, MediaTracks, Result } from '@shared/types'
import { FORMAT_GUARD } from './engine/args'
import { editError, isSilenceLine, parseSilences, probeSource, SILENCE_MIN, silenceArgs, toneFilter, type SourceInfo } from './engine/edit'
import { EngineError, toFailure } from './engine/errors'
import { probe } from './engine/ffmpeg'
import type { Engines } from './engine/paths'
import { run, type RunOptions } from './engine/run'
import { MEDIA_EXTENSIONS } from './lib/filenames'

export const MEDIA_SCHEME = 'vf-media'

export interface MediaSource { filePath?: string; missing?: boolean; status: string }
export interface MediaDeps {
  engines: Engines
  temp: string
  item: (id: string) => MediaSource | undefined
  log: (message: string) => void
  run?: typeof run
}

const PEAKS = 1200
const PCM_RATE = 8000
const FRAMES = 24
const STRIP_HEIGHT = 90
/** Aşırı geniş görüntüde şerit JPEG sınırını aşmasın. */
const STRIP_WIDTH_MAX = 640
const SCENES = 500
const TIMEOUT = 600_000
const CACHED = 8
const CHUNK = 256 * 1024

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.m4a': 'audio/mp4', '.webm': 'video/webm', '.weba': 'audio/webm',
  '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.ogv': 'video/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.aac': 'audio/aac'
}
/** Chromium'un açabildiği kapsayıcılar ve codec'ler. */
const PLAYABLE = new Set(['.mp4', '.m4a', '.webm', '.mp3', '.ogg', '.opus', '.wav', '.flac'])
const PLAYABLE_VIDEO = new Set(['h264', 'vp8', 'vp9', 'av1'])
const PLAYABLE_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_u8', 'pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le'])

/**
 * Range başlığı: null ise bütün dosya (200), 'unsatisfiable' ise 416, yoksa iki ucu dahil aralık (206).
 * Bozuk ya da çok parçalı istek yok sayılır (RFC 9110 buna izin verir).
 */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^\s*bytes=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return null
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size)
    return length > 0 ? { start: size - length, end: size - 1 } : 'unsatisfiable'
  }
  const start = Number(match[1])
  const end = match[2] ? Number(match[2]) : Infinity
  if (end < start) return null
  return start < size ? { start, end: Math.min(end, size - 1) } : 'unsatisfiable'
}

/** Dosyayı istendikçe okur; bitince, vazgeçilince ya da istek iptal edilince kapatır. */
function fileStream(handle: FileHandle, start: number, end: number, signal: AbortSignal): ReadableStream<Uint8Array> {
  let position = start
  let closed = false
  let abort = (): void => undefined
  const close = async (): Promise<void> => {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', abort)
    await handle.close().catch(() => undefined)
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => {
        controller.error(new DOMException('aborted', 'AbortError'))
        void close()
      }
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, { once: true })
    },
    async pull(controller) {
      if (closed) return
      try {
        const buffer = new Uint8Array(Math.min(CHUNK, end - position + 1))
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
        if (closed) return
        // Dosya bu sırada kısaldıysa bildirilen uzunluk tutmaz.
        if (!bytesRead) throw new Error('dosya kısaldı')
        controller.enqueue(buffer.subarray(0, bytesRead))
        position += bytesRead
        if (position <= end) return
        controller.close()
      } catch (e) {
        if (closed) return
        controller.error(e)
      }
      await close()
    },
    cancel: close
  })
}

/** 16 bit mono PCM dosyasından eşit aralıklı en yüksek değerler; dosya belleğe bütün alınmaz. */
async function readPeaks(path: string, signal: AbortSignal): Promise<{ peaks: number[]; samples: number }> {
  const handle = await open(path, 'r')
  try {
    const samples = Math.floor((await handle.stat()).size / 2)
    const peaks = new Array<number>(Math.min(PEAKS, samples)).fill(0)
    const buffer = Buffer.alloc(CHUNK)
    for (let index = 0; index < samples;) {
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK, (samples - index) * 2), index * 2)
      if (bytesRead < 2) break
      for (let at = 0; at + 1 < bytesRead; at += 2, index++) {
        const bucket = Math.floor((index * peaks.length) / samples)
        const value = Math.abs(buffer.readInt16LE(at)) / 32768
        if (value > peaks[bucket]!) peaks[bucket] = value
      }
    }
    return { peaks: peaks.map((p) => Math.round(p * 1000) / 1000), samples }
  } finally {
    await handle.close()
  }
}

/** Biten indirmenin zaman çizgisi verileri ve uygulama içinde oynatılması. */
export class Media {
  private readonly running = new Map<MediaPart, AbortController>()
  private readonly cache = new Map<string, MediaTracks[MediaPart]>()

  constructor(protected readonly deps: MediaDeps) {}

  /** Arayüz yalnız kimlik verir; yol her zaman listeden gelir. */
  private async source(id: unknown): Promise<{ file: string; size: number; mtime: number }> {
    const item = typeof id === 'string' ? this.deps.item(id) : undefined
    if (!item?.filePath || item.status !== 'done') throw new EngineError('unavailable', 'Dosya bulunamadı')
    const file = item.filePath
    const info = item.missing ? undefined : await stat(file).catch(() => undefined)
    if (!info?.isFile()) throw new EngineError('file_missing', 'Dosya silinmiş ya da taşınmış')
    if (!MEDIA_EXTENSIONS.includes(extname(file).toLowerCase())) throw new EngineError('file_access', 'Bu dosya türü açılmaz')
    return { file, size: info.size, mtime: info.mtimeMs }
  }

  async track<P extends MediaPart>(id: unknown, part: P, gap?: unknown): Promise<Result<MediaTracks[P]>> {
    this.running.get(part)?.abort()
    const controller = new AbortController()
    this.running.set(part, controller)
    const { signal } = controller
    try {
      const { file, size, mtime } = await this.source(id)
      const silence = typeof gap === 'number' && gap >= 0.3 && gap <= 3 ? gap : SILENCE_MIN
      const key = JSON.stringify([part, part === 'sound' ? silence : 0, file, size, mtime])
      let value = this.cache.get(key)
      if (!value) {
        signal.throwIfAborted()
        const source = await probeSource(this.deps.engines.paths(), file, this.options(signal))
        if (part === 'sound' ? !source.hasAudio : !source.video) {
          throw new EngineError('no_video', part === 'sound' ? 'Dosyada ses yok' : 'Dosyada görüntü yok')
        }
        value = part === 'sound' ? await this.sound(file, source, silence, signal)
          : part === 'strip' ? await this.strip(file, source, signal)
            : await this.scenes(file, signal)
      }
      signal.throwIfAborted()
      // En son kullanılan sona: sınır aşılınca en eskisi düşer.
      this.cache.delete(key)
      this.cache.set(key, value)
      if (this.cache.size > CACHED) this.cache.delete(this.cache.keys().next().value!)
      return { ok: true, value: value as MediaTracks[P] }
    } catch (e) {
      if (signal.aborted) return { ok: false, error: { code: 'unknown', detail: 'aborted' } }
      const error = toFailure(e)
      this.deps.log(`media ${part}: ${error.code} ${error.detail}`)
      return { ok: false, error }
    } finally {
      if (this.running.get(part) === controller) this.running.delete(part)
    }
  }

  cancel(): void {
    for (const controller of this.running.values()) controller.abort()
    this.running.clear()
  }

  private options(signal: AbortSignal): RunOptions {
    return { env: this.deps.engines.env(), signal, priority: constants.priority.PRIORITY_BELOW_NORMAL, timeoutMs: TIMEOUT }
  }

  private async ffmpeg(args: string[], options: RunOptions): Promise<void> {
    const result = await (this.deps.run ?? run)(this.deps.engines.paths().ffmpeg, args, options)
    options.signal?.throwIfAborted()
    if (result.code !== 0) throw editError(result.stderr)
  }

  private async scratch<T>(work: (dir: string) => Promise<T>): Promise<T> {
    await mkdir(this.deps.temp, { recursive: true })
    const dir = await mkdtemp(join(this.deps.temp, 'media-'))
    try {
      return await work(dir)
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    }
  }

  private sound(file: string, source: SourceInfo, gap: number, signal: AbortSignal): Promise<MediaTracks['sound']> {
    return this.scratch(async (dir) => {
      const pcm = join(dir, 'a.pcm')
      // Düzenlemenin tespit komutu aynen kullanılır; yalnız çıktısı "yok" yerine düşük örneklemeli PCM olur.
      const args = silenceArgs(file, undefined, gap).slice(0, -3)
      const filter = args.indexOf('-af') + 1
      args[filter] = `${args[filter]},aresample=${PCM_RATE}`
      // Bozuk zaman damgaları sessizlikle doldurulur: küçük bir dosya diski dolduramasın.
      const limit = Math.ceil((source.duration ? source.duration * 1.1 + 60 : 12 * 3600) * PCM_RATE * 2)
      const lines: string[] = []
      await this.ffmpeg(['-y', '-nostdin', ...args, '-ac', '1', '-c:a', 'pcm_s16le', '-f', 's16le', '-fs', String(limit), pcm], {
        ...this.options(signal),
        onStderr: (line) => void (isSilenceLine(line) && lines.push(line))
      })
      const { peaks, samples } = await readPeaks(pcm, signal)
      const silences: Clip[] = parseSilences(lines.join('\n'), source.duration || samples / PCM_RATE)
      return { peaks, silences }
    })
  }

  private strip(file: string, source: SourceInfo, signal: AbortSignal): Promise<MediaTracks['strip']> {
    const { duration } = source
    const video = source.video!
    if (!(duration > 0)) throw new EngineError('unknown', 'Süre okunamadı')
    const count = Math.max(1, Math.min(FRAMES, Math.floor(duration)))
    const width = Math.min(STRIP_WIDTH_MAX, Math.max(2, Math.round((STRIP_HEIGHT * video.width) / video.height / 2) * 2))
    const filters = [...(video.hdr ? [toneFilter(video.hdr)] : []), `scale=${width}:${STRIP_HEIGHT},setsar=1`].join(',')
    return this.scratch(async (dir) => {
      const name = (i: number): string => join(dir, `s${String(i).padStart(2, '0')}.png`)
      let first = -1
      let failure: unknown
      for (let i = 0; i < count; i++) {
        const time = ((i + 0.5) * duration) / count
        try {
          await this.ffmpeg([
            '-y', '-v', 'error', '-nostdin', '-ss', time.toFixed(3), ...FORMAT_GUARD, '-i', file,
            '-map', '0:V:0', '-frames:v', '1', '-vf', filters, '-f', 'image2', '-update', '1', name(i)
          ], this.options(signal))
        } catch (e) {
          signal.throwIfAborted()
          failure = e
        }
        if (await stat(name(i)).then((s) => s.size > 0, () => false)) {
          if (first < 0) first = i
        } else if (first >= 0) await copyFile(name(i - 1), name(i))
      }
      // Görüntü sesten kısaysa ya da bir an okunamadıysa komşu kare yinelenir.
      if (first < 0) throw failure ?? new EngineError('unknown', 'Kare alınamadı')
      for (let i = 0; i < first; i++) await copyFile(name(first), name(i))
      await this.ffmpeg([
        '-y', '-v', 'error', '-nostdin', '-framerate', '1', ...FORMAT_GUARD, '-i', 's%02d.png',
        '-vf', `tile=${count}x1`, '-frames:v', '1', '-q:v', '4', '-f', 'image2', '-update', '1', 'strip.jpg'
      ], { ...this.options(signal), cwd: dir })
      const image = `data:image/jpeg;base64,${(await readFile(join(dir, 'strip.jpg'))).toString('base64')}`
      return { image, count, width, height: STRIP_HEIGHT }
    })
  }

  private async scenes(file: string, signal: AbortSignal): Promise<MediaTracks['scenes']> {
    const at: number[] = []
    await this.ffmpeg([
      '-v', 'error', '-nostats', '-nostdin', ...FORMAT_GUARD, '-i', file, '-map', '0:V:0', '-an', '-sn', '-dn',
      '-vf', "scale=160:-2,select='gt(scene,0.3)',metadata=print:file=-", '-f', 'null', '-'
    ], {
      ...this.options(signal),
      onStdout: (line) => {
        const time = /^frame:\d+\s+pts:\s*-?\d+\s+pts_time:\s*(-?\d+(?:\.\d+)?)/.exec(line)?.[1]
        if (time !== undefined && at.length < SCENES) at.push(Math.max(0, Number(time)))
      }
    })
    return { at: at.sort((a, b) => a - b) }
  }

  async url(id: unknown): Promise<Result<string | null>> {
    try {
      const { file } = await this.source(id)
      if (!PLAYABLE.has(extname(file).toLowerCase())) return { ok: true, value: null }
      const { vcodec, acodec } = await probe(this.deps.engines.paths(), file)
      const playable = (!!vcodec || !!acodec) &&
        (!vcodec || PLAYABLE_VIDEO.has(vcodec)) && (!acodec || PLAYABLE_AUDIO.has(acodec))
      return { ok: true, value: playable ? `${MEDIA_SCHEME}://f/${encodeURIComponent(id as string)}` : null }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  /** vf-media isteklerini karşılar; yalnız listedeki biten dosyalar. */
  serve(): void {
    protocol.handle(MEDIA_SCHEME, (request) => this.respond(request))
  }

  private async respond(request: Request): Promise<Response> {
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } })
    let handle: FileHandle | undefined
    try {
      const url = new URL(request.url)
      if (url.host !== 'f') return new Response(null, { status: 404 })
      const { file } = await this.source(decodeURIComponent(url.pathname.slice(1)))
      handle = await open(file, 'r')
      const { size } = await handle.stat()
      const range = parseRange(request.headers.get('range'), size)
      const headers: Record<string, string> = {
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
        'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
      }
      if (range === 'unsatisfiable') {
        await handle.close()
        return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } })
      }
      const { start, end } = range ?? { start: 0, end: size - 1 }
      headers['content-length'] = String(end - start + 1)
      if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`
      if (!size) {
        await handle.close()
        return new Response(null, { headers })
      }
      return new Response(fileStream(handle, start, end, request.signal), { status: range ? 206 : 200, headers })
    } catch {
      await handle?.close().catch(() => undefined)
      return new Response(null, { status: 404 })
    }
  }
}
