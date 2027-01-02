/** Zor girdilerle gerçek FFmpeg; motor yoksa atlanır. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AppEvent, EditJob, EditRequest } from '@shared/types'
import { Edits } from '../../src/main/edits'
import { findSidecars } from '../../src/main/engine/edit'
import { Engines } from '../../src/main/engine/paths'

const bin = resolve('resources/bin')
const ffmpeg = join(bin, 'ffmpeg.exe')
const ready = ['ffmpeg.exe', 'ffprobe.exe'].every((n) => existsSync(join(bin, n)))
const make = (...args: string[]): void => void execFileSync(ffmpeg, ['-y', '-v', 'error', ...args], { windowsHide: true })
const inspect = (path: string): { format: { duration: string }; streams: { codec_type: string; duration?: string }[] } =>
  JSON.parse(execFileSync(join(bin, 'ffprobe.exe'), ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', path], { encoding: 'utf8' }))
const picture = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=4']
const tone = (seconds: number): string[] => ['-f', 'lavfi', '-i', `sine=duration=${seconds}`]
const codecs = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac']

describe.skipIf(!ready)('zor girdiler (gerçek FFmpeg)', () => {
  let dir: string
  const items = new Map<string, { filePath: string; title: string; status: string }>()
  const jobs = new Map<string, EditJob>()
  let edits: Edits

  const add = (name: string, ...args: string[]): void => {
    const path = join(dir, name)
    make(...args, path)
    items.set(name, { filePath: path, title: name, status: 'done' })
  }
  async function produce(req: EditRequest): Promise<string> {
    const started = await edits.edit(req)
    if (!started.ok) throw new Error(`${started.error.code} ${started.error.detail}`)
    for (;;) {
      const job = jobs.get(started.value.id)
      if (job && job.status !== 'running') {
        if (job.status !== 'done') throw new Error(`${job.status} ${job.error?.detail}`)
        return job.filePath!
      }
      await new Promise((done) => setTimeout(done, 50))
    }
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'vf-hunt-'))
    // Ses görüntüden önce biter.
    add('short-sound.mp4', ...picture, ...tone(1), ...codecs)
    // Ses 2,5. saniyede başlar.
    add('late-sound.mkv', ...picture, '-itsoffset', '2.5', ...tone(1.5), ...codecs)
    // Baştan sona dijital sessizlik.
    add('silent.mp4', ...picture, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '4', ...codecs)
    // Dizini olmayan kapsayıcı, anahtar kareler 4 sn arayla.
    add('stream.ts', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', ...tone(10), ...codecs, '-g', '120', '-keyint_min', '120', '-sc_threshold', '0')
    // Görüntü 1. saniyede biter, ses sürer.
    add('long-sound.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=1', ...tone(4), ...codecs)
    edits = new Edits({
      item: (id) => items.get(id),
      engines: new Engines({ user: join(dir, 'yok'), bundled: bin, temp: join(dir, 'tmp') }),
      temp: join(dir, 'tmp'),
      language: () => 'tr',
      emit: (e: AppEvent) => void (e.type === 'edit' && jobs.set(e.job.id, e.job)),
      show: () => undefined,
      log: () => undefined
    })
  }, 60_000)
  afterAll(() => {
    edits.shutdown()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  it.each([
    ['short-sound.mp4', { start: 2, end: 3 }],
    ['late-sound.mkv', { start: 0, end: 1 }]
  ])('%s: sesin olmadığı aralık sessizlikle kesilir', async (id, clip) => {
    const video = await produce({ id, clip, output: 'mp4' })
    expect(inspect(video).streams.map((s) => s.codec_type).sort()).toEqual(['audio', 'video'])
    expect(Number(inspect(video).format.duration)).toBeCloseTo(1, 0)
    // Yalnız ses istenirse de açılabilen, aralık kadar uzun bir dosya.
    const sound = await produce({ id, clip, output: 'mp3' })
    expect(Number(inspect(sound).format.duration)).toBeCloseTo(1, 0)
  }, 60_000)

  it('.ts dosyasında kesim istenen yerden başlar', async () => {
    for (const lossless of [undefined, true] as const) {
      const out = await produce({ id: 'stream.ts', clip: { start: 1, end: 3 }, output: 'mp4', lossless })
      const video = inspect(out).streams.find((s) => s.codec_type === 'video') as { start_time?: string }
      expect(Number(video.start_time)).toBeLessThan(0.2)
    }
  }, 60_000)

  it('görüntünün bittiği yerden sonrası: video açık nedenle reddedilir, ses kesilir', async () => {
    const clip = { start: 2, end: 3 }
    await expect(produce({ id: 'long-sound.mp4', clip, output: 'mp4' })).rejects.toThrow('no_video')
    expect(Number(inspect(await produce({ id: 'long-sound.mp4', clip, output: 'mp3' })).format.duration)).toBeCloseTo(1, 0)
  }, 60_000)

  it('kısa ve tam sessiz aralıkta ses dengeleme işi düşürmez', async () => {
    for (const req of [
      { id: 'silent.mp4', clip: { start: 2, end: 3 }, loudness: true, output: 'mp4' },
      { id: 'silent.mp4', parts: [{ start: 2, end: 3 }, { start: 0, end: 0.5 }], loudness: true, denoise: true, output: 'mp3' }
    ] satisfies EditRequest[]) {
      const out = await produce(req)
      expect(inspect(out).streams.map((s) => s.codec_type)).toContain('audio')
      expect(Number(inspect(out).format.duration)).toBeGreaterThan(0.9)
    }
  }, 60_000)

  it.skipIf(!existsSync(join(bin, 'whisper')))('sesi olmayan aralıkta döküm "konuşma yok" der', async () => {
    for (const [id, clip] of [['short-sound.mp4', { start: 2, end: 3 }], ['late-sound.mkv', { start: 0, end: 1 }], ['silent.mp4', { start: 0, end: 3 }]] as const) {
      const started = await edits.captionDraft(id, clip)
      if (!started.ok) throw new Error(started.error.detail)
      while ((jobs.get(started.value.id)?.status ?? 'running') === 'running') await new Promise((done) => setTimeout(done, 50))
      expect(jobs.get(started.value.id)!.error).toMatchObject({ code: 'unavailable' })
    }
  }, 60_000)
})

describe('yan altyazı', () => {
  // 'İ' küçültülünce iki kod birimi olur: ad küçültülmüş uzunlukla bölünmemeli.
  it('adında İ geçen videonun altyazısı bulunur', () => {
    const names = ['İstanbul İzi.mp4', 'İstanbul İzi.tr.srt', 'İstanbul İzi.en.vtt', 'İstanbul İzi.srt', 'başka.tr.srt']
    const found = findSidecars(join('d', 'İstanbul İzi.mp4'), 'tr', () => names)
    expect(found).toEqual([
      { path: join('d', 'İstanbul İzi.tr.srt'), lang: 'tr' },
      { path: join('d', 'İstanbul İzi.srt'), lang: undefined },
      { path: join('d', 'İstanbul İzi.en.vtt'), lang: 'en' }
    ])
  })
})
