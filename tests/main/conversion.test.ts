import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRESET, type Preset } from '@shared/types'
import type { JobRequest } from '../../src/main/engine/download'
import type { Engines } from '../../src/main/engine/paths'
import { tempDir } from './helpers'

const bin = resolve('resources/bin')
const paths = { ytdlp: join(bin, 'yt-dlp', 'yt-dlp.exe'), deno: join(bin, 'deno.exe'), ffmpeg: join(bin, 'ffmpeg.exe'), ffprobe: join(bin, 'ffprobe.exe') }
const engines = { paths: () => paths, env: () => ({ ...process.env, YTDLP_NO_PLUGINS: '1' }) } as unknown as Engines
const FAILED = 'ERROR: Postprocessing: Conversion failed!'

const job = (folder: string, url: string, preset: Partial<Preset>, logs: string[] = []): JobRequest => ({
  id: 'j', url, title: 'Deneme', preset: { ...DEFAULT_PRESET, ...preset }, folder, context: {}, rateKBps: 0, proxy: '', cookieArgs: [],
  signal: new AbortController().signal, onProgress: () => undefined, onProcessing: () => undefined, log: (m) => logs.push(m)
})

afterEach(() => {
  vi.doUnmock('../../src/main/engine/run')
  vi.resetModules()
})

describe('yt-dlp hangi adımda durduysa ona göre toparlanır', () => {
  /** Her çağrı için: durduğu adım ya da başarı. */
  const scripted = async (steps: (string | null)[], preset: Partial<Preset> = {}, bavail = 1e9) => {
    const calls: string[][] = []
    const folder = tempDir()
    vi.resetModules()
    vi.doMock('node:fs/promises', async (original) => ({ ...(await original<typeof import('node:fs/promises')>()), statfs: async () => ({ bavail, bsize: 1 }) }))
    vi.doMock('../../src/main/engine/run', () => ({
      run: async (exe: string, args: string[], options: { onStdout?: (line: string) => void; onStderr?: (line: string) => void }) => {
        if (exe !== paths.ytdlp) return { code: 1, stdout: '', stderr: '' }
        const step = steps[calls.push(args) - 1]
        const dir = args[args.indexOf('-P') + 1]!.replace(/^home:/, '')
        const file = join(dir, `0.${args[args.indexOf('--merge-output-format') + 1] === 'mkv' ? 'mkv' : 'mp4'}`)
        writeFileSync(file, 'x'.repeat(1000))
        if (step) {
          options.onStderr?.(`__vfpp__\t${step}`)
          return { code: 1, stdout: '', stderr: FAILED }
        }
        options.onStdout?.(`__vffile__\t${file}`)
        return { code: 0, stdout: '', stderr: '' }
      }
    }))
    const { download } = await import('../../src/main/engine/download')
    const result = await download(engines, job(folder, 'https://example.com/v', { embedMetadata: true, embedThumbnail: true, ...preset })).catch((e: unknown) => e)
    vi.doUnmock('node:fs/promises')
    return { calls, result }
  }

  it.each([
    ['EmbedThumbnail', 'thumbnail', '--embed-thumbnail'], ['ThumbnailsConvertor', 'thumbnail', '--embed-thumbnail'], ['Metadata', 'metadata', '--embed-metadata']
  ])('%s: yalnız o özellik bırakılır, video iner', async (step, warning, flag) => {
    const { calls, result } = await scripted([step, null])
    expect(result).toMatchObject({ warnings: [warning] })
    expect(calls[0]).toContain(flag)
    expect(calls[1]).not.toContain(flag)
  })

  it('birleştirme MP4 olmuyorsa MKV denenir', async () => {
    const { calls, result } = await scripted(['Merger', null])
    expect(calls[1]![calls[1]!.indexOf('--merge-output-format') + 1]).toBe('mkv')
    expect((result as { files: string[] }).files[0]).toMatch(/\.mkv$/)
  })

  it('başka adımda bir kez baştan indirilir; yine olmazsa adım söylenir', async () => {
    const { calls, result } = await scripted(['FixupM3u8', 'FixupM3u8'])
    expect(calls).toHaveLength(2)
    expect(result).toMatchObject({ code: 'unknown', detail: expect.stringContaining('(FixupM3u8)') })
  })

  it('kopya için yer yoksa neden olarak disk söylenir', async () => {
    expect((await scripted(['Merger', null], {}, 500)).result).toMatchObject({ code: 'disk_full' })
  })
})

describe.skipIf(!existsSync(paths.ffmpeg))('gerçek motorla bozuk ekler', () => {
  it.each([['bozuk.jpg', 'image/jpeg'], ['bozuk.webp', 'image/webp']])('bozuk kapak (%s) videoyu düşürmez', async (name, type) => {
    const dir = tempDir()
    const source = join(dir, 'v.mp4')
    execFileSync(paths.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15', '-t', '2', '-pix_fmt', 'yuv420p', source])
    const video = readFileSync(source)
    const server = http.createServer((req, res) => {
      const [kind, body] = req.url === '/v.mp4' ? ['video/mp4', video] : req.url === `/${name}` ? [type, Buffer.from('<html>yok</html>')]
        : ['text/html', Buffer.from(`<title>Deneme</title><video poster="/${name}" src="/v.mp4" type="video/mp4"></video>`)]
      res.writeHead(200, { 'content-type': kind as string, 'content-length': body!.length })
      res.end(req.method === 'HEAD' ? undefined : body)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const logs: string[] = []
    try {
      const { download } = await import('../../src/main/engine/download')
      const folder = join(dir, 'cikti')
      mkdirSync(folder)
      const result = await download(engines, job(folder, `http://127.0.0.1:${(server.address() as AddressInfo).port}/sayfa`, { embedMetadata: true, embedThumbnail: true }, logs))
      expect(result.warnings, logs.join('\n')).toEqual(['thumbnail'])
      expect(result.media).toMatchObject({ width: 160, height: 120 })
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }, 60_000)
})
