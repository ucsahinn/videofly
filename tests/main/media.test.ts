import { execFile, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { presetArgs } from '../../src/main/engine/args'
import { finishClip } from '../../src/main/engine/clip'
import { download } from '../../src/main/engine/download'
import type { Engines } from '../../src/main/engine/paths'
import { tempDir } from './helpers'

const bin = resolve('resources/bin')
const paths = { ytdlp: join(bin, 'yt-dlp', 'yt-dlp.exe'), deno: '', ffmpeg: join(bin, 'ffmpeg.exe'), ffprobe: join(bin, 'ffprobe.exe') }
const ffmpeg = (args: string[]) => execFileSync(paths.ffmpeg, ['-v', 'error', '-y', ...args])
const probe = (file: string) => JSON.parse(execFileSync(paths.ffprobe, ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' })) as
  { format: { duration: string; format_name: string }; streams: { codec_name: string; tags?: Record<string, string>; disposition: { attached_pic: number } }[] }

describe.skipIf(!existsSync(paths.ffmpeg))('gerçek FFmpeg ve yt-dlp', () => {
  it('opus kesitte kapak ve etiketler korunur, fazlalık atılır', async () => {
    const dir = tempDir()
    const cover = join(dir, 'c.jpg')
    ffmpeg(['-f', 'lavfi', '-i', 'color=red:size=64x64', '-frames:v', '1', cover])
    const source = join(dir, 's.opus')
    ffmpeg(['-f', 'lavfi', '-i', 'sine', '-t', '12', '-c:a', 'libopus', '-metadata', 'title=Parça', source])
    // Kapaklı kaynak: kodun kendi resim bloğuyla.
    const { pictureBlock } = await import('../../src/main/engine/clip')
    const meta = join(dir, 'm.txt')
    writeFileSync(meta, `;FFMETADATA1\ntitle=Parça\nMETADATA_BLOCK_PICTURE=${pictureBlock(readFileSync(cover), { width: 64, height: 64, codec: 'mjpeg' }).replace(/=/g, '\\=')}\n`)
    const file = join(dir, 'v.opus')
    ffmpeg(['-i', source, '-f', 'ffmetadata', '-i', meta, '-map', '0:a', '-map_metadata:s:a:0', '1:g', '-c', 'copy', file])
    expect(probe(file).streams.some((s) => s.disposition.attached_pic)).toBe(true)

    await finishClip(paths, file, { start: 0, end: 10 }, { ...DEFAULT_PRESET, kind: 'audio', audioFormat: 'opus' }, new AbortController().signal)
    const out = probe(file)
    expect(Number(out.format.duration)).toBeLessThan(10.3)
    expect(out.streams.some((s) => s.disposition.attached_pic)).toBe(true)
    expect(out.streams[0]!.tags?.title).toBe('Parça')
  }, 30_000)

  it('yalnız birleşik WebM veren kaynakta kesit mkv olur', async () => {
    const dir = tempDir()
    const source = join(dir, 'k.webm')
    ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15', '-f', 'lavfi', '-i', 'sine', '-t', '4', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', source])
    const data = readFileSync(source)
    const server = http.createServer((req, res) => {
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
      res.writeHead(from ? 206 : 200, { 'content-type': 'video/webm', 'content-length': data.length - from, 'accept-ranges': 'bytes', ...(from ? { 'content-range': `bytes ${from}-${data.length - 1}/${data.length}` } : {}) })
      res.end(data.subarray(from))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    try {
      const preset = { ...DEFAULT_PRESET, embedThumbnail: false, embedMetadata: false }
      await promisify(execFile)(paths.ytdlp, [
        '--ignore-config', '--ffmpeg-location', bin, ...presetArgs(preset, { clip: { start: 1, end: 3 } }),
        '-o', join(dir, 'out.%(ext)s'), '--', `http://127.0.0.1:${(server.address() as AddressInfo).port}/k.webm`
      ])
    } finally {
      server.closeAllConnections()
      server.close()
    }
    expect(probe(join(dir, 'out.mkv')).streams.map((s) => s.codec_name)).toEqual(['h264', 'aac'])
  }, 60_000)

  it('diller eşitken istenen dublaj iki kez eklenmez', () => {
    const dir = tempDir()
    const info = join(dir, 'i.json')
    const audio = (id: string, language: string, abr: number) => ({ format_id: id, url: 'http://x/a', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', language, abr })
    writeFileSync(info, JSON.stringify({
      id: 'x', title: 'x', extractor: 'generic', extractor_key: 'Generic', webpage_url: 'http://x',
      // Eşitlikte en yüksek bit hızlısı (es) "ba" olur.
      formats: [{ format_id: 'v', url: 'http://x/v', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 144 }, audio('en', 'en', 64), audio('es', 'es', 128)]
    }))
    const args = presetArgs({ ...DEFAULT_PRESET, audioLangs: ['es'] }, { availableAudio: ['en', 'es'] })
    const format = args.slice(args.indexOf('-f'), args.indexOf('-f') + 2)
    const picked = execFileSync(paths.ytdlp, ['--ignore-config', '--load-info-json', info, ...format, '--audio-multistreams', '--simulate', '--print', 'format_id'], { encoding: 'utf8' })
    expect(picked.trim()).toBe('v+en+es')
  }, 30_000)

  it('429 veren altyazı dili bir kez yeniden denenir, yalnız o dil eksik kalır', async () => {
    const dir = tempDir()
    ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15', '-f', 'lavfi', '-i', 'sine', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'hls', '-hls_playlist_type', 'vod', join(dir, 'v.m3u8')])
    const media = ['en', 'tr'].map((l) => `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",LANGUAGE="${l}",NAME="${l}",URI="s_${l}.m3u8"`).join('\n')
    writeFileSync(join(dir, 'master.m3u8'), `#EXTM3U\n${media}\n#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=160x120,CODECS="avc1.42c00c,mp4a.40.2",SUBTITLES="s"\nv.m3u8\n`)
    for (const l of ['en', 'tr']) {
      writeFileSync(join(dir, `s_${l}.vtt`), `WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n${l}\n`)
      writeFileSync(join(dir, `s_${l}.m3u8`), `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\ns_${l}.vtt\n#EXT-X-ENDLIST\n`)
    }
    const asked: string[] = []
    const server = http.createServer((req, res) => {
      const name = req.url!.slice(1)
      asked.push(name)
      if (name.startsWith('s_tr')) return res.writeHead(429).end()
      if (!existsSync(join(dir, name))) return res.writeHead(404).end()
      res.end(readFileSync(join(dir, name)))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const logs: string[] = []
    try {
      const engines = { paths: () => paths, env: () => process.env } as unknown as Engines
      const result = await download(engines, {
        id: 'sub429', url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/master.m3u8`, title: 't', folder: join(dir, 'out'),
        preset: { ...DEFAULT_PRESET, embedThumbnail: false, subtitles: { enabled: true, langs: ['en', 'tr'], auto: false, embed: true } },
        context: {}, rateKBps: 0, proxy: '', cookieArgs: [], signal: new AbortController().signal, subtitleRetryMs: 1,
        onProgress: () => undefined, onProcessing: () => undefined, log: (m) => logs.push(m)
      })
      expect(result.warnings).toEqual(['subtitles'])
      const langs = probe(result.files[0]!).streams.filter((x) => x.codec_name === 'mov_text' || x.codec_name === 'subrip').map((x) => x.tags?.language)
      expect(langs).toEqual(['eng'])
      expect(logs.filter((l) => l.includes('yeniden deneniyor: tr'))).toHaveLength(1)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }, 90_000)

  it.each([true, false])('altyazısı olmayan videoda uyarı verilir (gömme: %s)', async (embed) => {
    const dir = tempDir()
    ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15', '-f', 'lavfi', '-i', 'sine', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'v.mp4')])
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'video/mp4' })
      res.end(readFileSync(join(dir, 'v.mp4')))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const run = async (enabled: boolean) => (await download({ paths: () => paths, env: () => process.env } as unknown as Engines, {
      id: `nosub${enabled}`, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v.mp4`, title: 't', folder: join(dir, 'out'),
      preset: { ...DEFAULT_PRESET, embedThumbnail: false, subtitles: { enabled, langs: ['tr'], auto: true, embed } },
      context: {}, rateKBps: 0, proxy: '', cookieArgs: [], signal: new AbortController().signal,
      onProgress: () => undefined, onProcessing: () => undefined, log: () => undefined
    })).warnings
    try {
      expect(await run(true)).toEqual(['subtitles'])
      expect(await run(false)).toEqual([])
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }, 90_000)
})
