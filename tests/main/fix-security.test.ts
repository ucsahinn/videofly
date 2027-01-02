import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guardArgs } from '../../src/main/engine/args'
import { MAX_CAPTURE, run } from '../../src/main/engine/run'
import { extractUrls } from '../../src/main/lib/urls'
import { tempDir } from './helpers'

const bin = resolve('resources/bin')
const ready = ['ffmpeg.exe', 'yt-dlp/yt-dlp.exe'].every((n) => existsSync(join(bin, n)))

describe('kötü niyetli girdi', () => {
  it('parantez yığını metni yavaşlatmaz; düzgün parantez korunur', () => {
    const started = performance.now()
    extractUrls(`https://a.example/${')'.repeat(3900)} `.repeat(500))
    expect(performance.now() - started).toBeLessThan(1500)
    expect(extractUrls('(https://a.example/x_(y)). [https://b.example/z]! https://c.example/a).').urls)
      .toEqual(['https://a.example/x_(y)', 'https://b.example/z', 'https://c.example/a'])
  })

  it('sınırsız çıktı belleği doldurmaz: süreç durur, hata döner', async () => {
    const flood = "const b = Buffer.alloc(1 << 20, 97); const go = () => { while (process.stdout.write(b)); process.stdout.once('drain', go) }; go()"
    await expect(run(process.execPath, ['-e', flood], { capture: true })).rejects.toThrow('çok büyük')
    expect(MAX_CAPTURE).toBeLessThan(512 * 1024 * 1024)
  }, 30_000)

  it.skipIf(!ready)('akış listesi kesitli indirmede yerel dosya açtıramaz; düzgün akış iner', async () => {
    const dir = tempDir()
    spawnSync(join(bin, 'ffmpeg.exe'), ['-f', 'lavfi', '-i', 'testsrc=d=2:s=160x120', '-c:v', 'libx264', '-f', 'hls', '-hls_playlist_type', 'vod', join(dir, 'yerel.m3u8')])
    const variant = (width: number, url: string) => `#EXT-X-STREAM-INF:BANDWIDTH=${width}000,RESOLUTION=${width}x120\n${url}\n`
    const server = createServer((request, response) => {
      const name = request.url!.slice(1)
      if (name.startsWith('yerel')) return void response.end(readFileSync(join(dir, name)))
      response.setHeader('content-type', 'application/vnd.apple.mpegurl')
      response.end(`#EXTM3U\n${variant(160, '/yerel.m3u8')}${name === 'kotu.m3u8' ? variant(1920, `file:${join(dir, 'yerel.m3u8').replaceAll('\\', '/')}`) : ''}`)
    }).listen(0, '127.0.0.1')
    await new Promise((done) => server.once('listening', done))
    const fetch = async (name: string) => {
      const out = join(dir, `${name}.mp4`)
      await run(join(bin, 'yt-dlp/yt-dlp.exe'), ['--ignore-config', '--ffmpeg-location', bin, '--download-sections', '*0-1', ...guardArgs(), '-o', out, `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}.m3u8`])
      return existsSync(out)
    }
    try {
      expect([await fetch('iyi'), await fetch('kotu')]).toEqual([true, false])
    } finally {
      server.close()
    }
  }, 60_000)
})
