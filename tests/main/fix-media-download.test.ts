/** Bozuk davranan yerel sunucudan gerçek yt-dlp ile indirme; motor yoksa atlanır. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_PRESET, type Clip } from '@shared/types'
import { download } from '../../src/main/engine/download'
import { Engines } from '../../src/main/engine/paths'

const bin = resolve('resources/bin')
const ready = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp/yt-dlp.exe', 'deno.exe'].every((n) => existsSync(join(bin, n)))

describe.skipIf(!ready)('bozuk sunucu (gerçek yt-dlp)', () => {
  let dir: string
  let server: http.Server
  let base: string
  let runs = 0

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vf-hunt-dl-'))
    const make = (...args: string[]): void => void execFileSync(join(bin, 'ffmpeg.exe'), ['-y', '-v', 'error', ...args], { cwd: dir, windowsHide: true })
    make('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=8', '-f', 'lavfi', '-i', 'sine=duration=8',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', 'v.mp4')
    make('-i', 'v.mp4', '-c', 'copy', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', '-hls_segment_filename', 's%d.ts', 'index.m3u8')
    server = http.createServer((req, res) => {
      const [, mode, name = ''] = req.url!.split('?')[0]!.split('/')
      const path = join(dir, name)
      if (!existsSync(path)) return void res.writeHead(404).end()
      const body = readFileSync(path)
      const type = name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : name.endsWith('.ts') ? 'video/mp2t' : 'video/mp4'
      // Bağlantı yarıda kopar.
      if (mode === 'close' && name === 'v.mp4') {
        res.writeHead(200, { 'content-type': type, 'content-length': body.length })
        return void res.write(body.subarray(0, body.length / 2), () => res.socket!.destroy())
      }
      if (mode === 'forbidden' && name === 's1.ts') return void res.writeHead(403).end()
      // Video diye web sayfası.
      if (mode === 'page') return void res.writeHead(200, { 'content-type': type }).end('<!DOCTYPE html><html><body>giriş yapın</body></html>')
      // Uzunluk bildirmeden yarıda biten yanıt: istemci eksikliği anlayamaz.
      if (mode === 'cut') {
        res.useChunkedEncodingByDefault = false
        res.writeHead(200, { 'content-type': type, connection: 'close' })
        return void res.end(body.subarray(0, body.length / 2))
      }
      res.writeHead(200, { 'content-type': type, 'content-length': body.length }).end(body)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }, 60_000)
  afterAll(() => {
    server.closeAllConnections()
    server.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  async function fetch(path: string, clip?: Clip): Promise<{ folder: string; result: Promise<unknown> }> {
    const folder = join(dir, `out${runs++}`)
    const result = download(new Engines({ user: join(dir, 'yok'), bundled: bin, temp: join(dir, 'tmp') }), {
      id: `job${runs}`, url: `${base}/${path}`, title: 't', folder, clip, duration: 8,
      preset: { ...DEFAULT_PRESET, embedThumbnail: false, embedMetadata: false },
      context: {}, rateKBps: 0, proxy: '', cookieArgs: [], signal: new AbortController().signal,
      onProgress: () => undefined, onProcessing: () => undefined, log: () => undefined
    })
    return { folder, result }
  }
  const files = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder, { recursive: true }).map(String) : [])

  it('yarıda kopan bağlantı ağ hatasıdır ve nedeni söylenir', async () => {
    const { result } = await fetch('close/v.mp4')
    await expect(result).rejects.toMatchObject({ code: 'network', detail: expect.stringContaining('more expected') })
  }, 60_000)

  it('parçalı yayında parçanın asıl hatası söylenir', async () => {
    const { result } = await fetch('forbidden/index.m3u8')
    await expect(result).rejects.toMatchObject({ code: 'network', detail: expect.stringContaining('HTTP Error 403') })
  }, 60_000)

  it('video yerine gelen web sayfası indirilmiş sayılmaz', async () => {
    const { folder, result } = await fetch('page/v.mp4')
    await expect(result).rejects.toMatchObject({ code: 'unsupported' })
    // Bozuk veri kalırsa yeniden deneme "zaten indirildi" der.
    expect(files(folder)).toEqual([])
  }, 60_000)

  it('yarısı inen kesit indirilmiş sayılmaz', async () => {
    const { folder, result } = await fetch('cut/v.mp4', { start: 0, end: 8 })
    await expect(result).rejects.toMatchObject({ code: 'network' })
    expect(files(folder)).toEqual([])
  }, 60_000)

  it('boş inen kesit indirilmiş sayılmaz', async () => {
    const { folder, result } = await fetch('cut/v.mp4', { start: 5, end: 7 })
    await expect(result).rejects.toMatchObject({ code: 'network' })
    expect(files(folder)).toEqual([])
  }, 60_000)
})
