import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { FORMAT_GUARD } from './engine/args'
import { probeSource, toneFilter } from './engine/edit'
import { EngineError, mapError } from './engine/errors'
import type { Engines } from './engine/paths'
import { run } from './engine/run'
import { MEDIA_EXTENSIONS, safeName } from './lib/filenames'

const FRAME_MAX = 8_000_000
const IMAGE_MAX = 20_000_000

export interface FrameDeps { engines: Engines; temp: string; run?: typeof run; probe?: typeof probeSource }
export interface FrameSource { filePath?: string; missing?: boolean; status: string }

/** Biten indirmeden tek JPEG kare; en uzun kenar 1920. Düzenlemeyle aynı kaynak denetimleri. */
export async function grabFrame(deps: FrameDeps, item: FrameSource | undefined, at: number, signal: AbortSignal): Promise<string> {
  if (!item?.filePath || item.status !== 'done') throw new EngineError('unavailable', 'Dosya bulunamadı')
  const file = item.filePath
  if (item.missing || !existsSync(file)) throw new EngineError('file_missing', 'Dosya silinmiş ya da taşınmış')
  if (!MEDIA_EXTENSIONS.includes(extname(file).toLowerCase())) throw new EngineError('file_access', 'Bu dosya türü düzenlenmez')
  const paths = deps.engines.paths()
  const env = deps.engines.env()
  const source = await (deps.probe ?? probeSource)(paths, file, { env, signal })
  if (!source.video) throw new EngineError('no_video', 'Dosyada görüntü yok')
  // Tam sondan kare çıkmaz.
  const time = Math.max(0, Math.min(at, source.duration ? source.duration - 0.5 : at))
  await mkdir(deps.temp, { recursive: true })
  const dir = await mkdtemp(join(deps.temp, 'frame-'))
  try {
    const output = join(dir, 'f.jpg')
    const filters = [
      ...(source.video.hdr ? [toneFilter(source.video.hdr)] : []),
      "scale='trunc(iw*sar/2)*2':ih,setsar=1",
      "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease"
    ]
    const result = await (deps.run ?? run)(paths.ffmpeg, [
      '-y', '-v', 'error', '-nostdin', '-ss', time.toFixed(3), ...FORMAT_GUARD, '-i', file,
      '-map', '0:V:0', '-frames:v', '1', '-vf', filters.join(','), '-q:v', '3', '-f', 'image2', '-update', '1', output
    ], { env, signal, timeoutMs: 60_000 })
    if (result.code !== 0) {
      const failure = mapError(result.stderr)
      throw new EngineError(failure.code, failure.detail)
    }
    const size = (await stat(output).catch(() => undefined))?.size
    if (!size || size > FRAME_MAX) throw new EngineError('unknown', 'Kare alınamadı')
    return `data:image/jpeg;base64,${(await readFile(output)).toString('base64')}`
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

const SIGNATURES = { png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], jpeg: [0xff, 0xd8, 0xff] }

/** Arayüzden gelen görsel: yalnız base64 PNG ya da JPEG, içerik de bildirilen türden. Geçersizse null. */
export function parseImage(name: unknown, dataUrl: unknown): { data: Buffer; name: string; ext: 'png' | 'jpg' } | null {
  if (typeof name !== 'string' || typeof dataUrl !== 'string' || dataUrl.length > IMAGE_MAX * 1.4) return null
  const head = /^data:image\/(png|jpeg);base64,/.exec(dataUrl)
  if (!head) return null
  const body = dataUrl.slice(head[0].length)
  if (!body || body.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return null
  const data = Buffer.from(body, 'base64')
  const type = head[1] as keyof typeof SIGNATURES
  if (data.length > IMAGE_MAX || !SIGNATURES[type].every((byte, i) => data[i] === byte)) return null
  const ext = type === 'png' ? 'png' : 'jpg'
  const stem = name.slice(0, 300).replace(/\.(png|jpe?g)$/i, '')
  return { data, ext, name: `${safeName(stem, 100, 'videofly')}.${ext}` }
}
