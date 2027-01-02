/** Gerçek FFmpeg ile uçtan uca düzenleme; motor yoksa atlanır. */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AppEvent, EditJob, EditRequest } from '@shared/types'
import { Edits } from '../../src/main/edits'
import { selectExpr } from '../../src/main/engine/edit'
import { Engines } from '../../src/main/engine/paths'

const bin = resolve('resources/bin')
const ffmpeg = join(bin, 'ffmpeg.exe')
const ffprobe = join(bin, 'ffprobe.exe')
const ready = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp/yt-dlp.exe', 'deno.exe'].every((n) => existsSync(join(bin, n)))
/** Bakmak için kare ayrılacak klasör (isteğe bağlı). */
const frames = process.env.VF_FRAMES

const hash = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
const make = (...args: string[]): void => void execFileSync(ffmpeg, ['-y', '-v', 'error', ...args], { windowsHide: true })
interface Probed { format: { duration: string }; streams: { codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string }[] }
const inspect = (path: string): Probed => JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { encoding: 'utf8' }))
const picture = (path: string) => inspect(path).streams.find((s) => s.codec_type === 'video')!

describe.skipIf(!ready)('düzenleme (gerçek FFmpeg)', () => {
  // Kesme, boşluk ve Türkçe harf içeren yol bilerek seçildi.
  let dir: string
  let source: string
  let original: string
  const items = new Map<string, { filePath: string; title: string; status: string }>()
  const jobs = new Map<string, EditJob>()
  let edits: Edits

  const add = (id: string, path: string): void => void items.set(id, { filePath: path, title: id, status: 'done' })

  async function until(id: string): Promise<EditJob> {
    for (;;) {
      const job = jobs.get(id)
      if (job && job.status !== 'running') return job
      await new Promise((done) => setTimeout(done, 50))
    }
  }
  async function produce(req: EditRequest): Promise<string> {
    const started = await edits.edit(req)
    if (!started.ok) throw new Error(`${started.error.code} ${started.error.detail}`)
    const job = await until(started.value.id)
    if (job.status !== 'done') throw new Error(`${job.status} ${job.error?.detail}`)
    return job.filePath!
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "vf-e-ığ 'ş-"))
    source = join(dir, "Şarkı [deneme] %1 'x'.mp4")
    // 6 sn; 2.0-4.5 arası sessiz.
    make('-f', 'lavfi', '-i', 'testsrc2=size=641x361:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
      '-af', "volume=0:enable='between(t,2,4.5)'", '-pix_fmt', 'yuv444p', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', source)
    writeFileSync(source.replace(/\.mp4$/, '.tr.srt'), '1\n00:00:00,000 --> 00:00:06,000\n<font face="Wingdings" size="90">Ağaç ışığı, İstanbul şöleni ğşıİ</font>\n', 'utf8')
    original = hash(source)
    add('a', source)
    edits = new Edits({
      item: (id) => items.get(id),
      engines: new Engines({ user: join(dir, 'yok'), bundled: bin, temp: join(dir, 'tmp') }),
      temp: join(dir, 'tmp'),
      language: () => 'tr',
      emit: (e: AppEvent) => void (e.type === 'edit' && jobs.set(e.job.id, e.job)),
      show: () => undefined,
      log: () => undefined
    })
  })
  afterAll(() => {
    edits.shutdown()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  const keepFrame = (video: string, name: string, at = '1'): void => {
    if (frames) make('-ss', at, '-i', video, '-frames:v', '1', join(frames, name))
  }

  it('bilgiyi okur', async () => {
    const info = await edits.info('a')
    expect(info).toMatchObject({ ok: true, value: { hasAudio: true, hasSubtitles: true, chapters: [] } })
  })

  it('dikey, altyazılı, sessizliksiz ve ses düzeyli mp4 üretir', async () => {
    const out = await produce({ id: 'a', vertical: { mode: 'blur', position: 0.5 }, burnSubtitles: true, cutSilence: true, loudness: true, output: 'mp4' })
    expect(out).toBe(source.replace(/\.mp4$/, ' (dikey).mp4'))
    expect(picture(out)).toMatchObject({ width: 1080, height: 1920, codec_name: 'h264', pix_fmt: 'yuv420p' })
    // 6 sn - (2.5 sn sessizlik - 2 x 0.15 pay) = 3.8 sn
    expect(Number(inspect(out).format.duration)).toBeGreaterThan(3.6)
    expect(Number(inspect(out).format.duration)).toBeLessThan(4.1)
    keepFrame(out, 'blur.png')
  }, 30_000)

  it('kesit + kırpma; ikinci kez ezmeden yeni ad', async () => {
    const req: EditRequest = { id: 'a', clip: { start: 1, end: 2 }, vertical: { mode: 'crop', position: 0 }, burnSubtitles: true, output: 'mp4' }
    const first = await produce(req)
    const second = await produce(req)
    expect(second).not.toBe(first)
    expect([first, second].map((p) => p.slice(source.length - 4))).toEqual([' (dikey) (2).mp4', ' (dikey) (3).mp4'])
    expect(picture(first)).toMatchObject({ width: 1080, height: 1920 })
    expect(Number(inspect(first).format.duration)).toBeCloseTo(1, 1)
    keepFrame(first, 'crop.png', '0.5')
  }, 30_000)

  it('yatay altyazı: tek boyutlar çift yapılır, Windows-1254 okunur', async () => {
    const path = join(dir, 'yatay.mkv')
    make('-i', source, '-t', '1', '-vf', 'scale=641:361', '-c:v', 'ffv1', '-c:a', 'copy', path)
    // "ğşıİ" Windows-1254 baytlarıyla.
    writeFileSync(join(dir, 'yatay.srt'), Buffer.concat([Buffer.from('1\n00:00:00,000 --> 00:00:01,000\nT'), Buffer.from([0xfc]), Buffer.from('rk '), Buffer.from([0xf0, 0xfe, 0xfd, 0xdd]), Buffer.from('\n')]))
    add('b', path)
    const out = await produce({ id: 'b', burnSubtitles: true, output: 'mp4' })
    expect(picture(out)).toMatchObject({ width: 640, height: 360 })
    keepFrame(out, 'wide.png', '0.5')
  }, 30_000)

  it('gif ve mp3', async () => {
    const gif = await produce({ id: 'a', output: 'gif', cutSilence: true })
    expect(picture(gif)).toMatchObject({ codec_name: 'gif', width: 480 })
    const mp3 = await produce({ id: 'a', output: 'mp3', cutSilence: true, loudness: true })
    expect(inspect(mp3).streams.map((s) => s.codec_name)).toEqual(['mp3'])
    expect(Number(inspect(mp3).format.duration)).toBeLessThan(4.2)
  }, 30_000)

  it('döndürülmüş, HDR ve sessiz (ses akışsız) girdiler', async () => {
    const hdr = join(dir, 'hdr.mp4')
    make('-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=1', '-vf', 'format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc', '-c:v', 'libx264', '-preset', 'ultrafast', hdr)
    const turned = join(dir, 'turned.mp4')
    make('-display_rotation', '90', '-i', hdr, '-c', 'copy', turned)
    add('h', hdr)
    add('r', turned)
    expect(picture(await produce({ id: 'h', output: 'mp4', cutSilence: true, loudness: true }))).toMatchObject({ width: 320, height: 180, pix_fmt: 'yuv420p' })
    expect(picture(await produce({ id: 'r', output: 'mp4' }))).toMatchObject({ width: 180, height: 320 })
    expect(await edits.edit({ id: 'h', output: 'mp3' })).toMatchObject({ ok: false, error: { code: 'no_video' } })
  }, 30_000)

  it('gömülü altyazı ve binlerce aralıklı kesim ifadesi', async () => {
    const path = join(dir, 'gomulu.mkv')
    const srt = join(dir, 'ayri.srt')
    copyFileSync(source.replace(/\.mp4$/, '.tr.srt'), srt)
    make('-i', source, '-i', srt, '-t', '1', '-map', '0', '-map', '1', '-c', 'copy', '-c:s', 'ass', path)
    add('g', path)
    expect(await edits.info('g')).toMatchObject({ ok: true, value: { hasSubtitles: true } })
    keepFrame(await produce({ id: 'g', burnSubtitles: true, vertical: { mode: 'blur', position: 0.5 }, output: 'mp4' }), 'embedded.png', '0.3')
    const many = Array.from({ length: 4000 }, (_, i) => ({ start: i * 0.001, end: i * 0.001 + 0.0005 }))
    const graph = join(dir, 'many.txt')
    writeFileSync(graph, `[0:a]aselect='${selectExpr(many, 0)}'[a]`)
    make('-f', 'lavfi', '-i', 'sine=duration=1', '-/filter_complex', graph, '-map', '[a]', '-f', 'null', '-')
  }, 30_000)

  it('iptalde artık dosya kalmaz ve özgün dosya değişmez', async () => {
    const long = join(dir, 'uzun.mp4')
    make('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=40', '-c:v', 'libx264', '-preset', 'ultrafast', long)
    add('l', long)
    const before = readdirSync(dir).sort()
    const started = await edits.edit({ id: 'l', vertical: { mode: 'blur', position: 0.5 }, output: 'mp4' })
    if (!started.ok) throw new Error(started.error.detail)
    const part = (): boolean => readdirSync(dir).some((n) => n.startsWith('.vf-'))
    while (!part()) await new Promise((done) => setTimeout(done, 20))
    edits.cancel(started.value.id)
    expect((await until(started.value.id)).status).toBe('cancelled')
    expect(readdirSync(dir).sort()).toEqual(before)
    expect(readdirSync(join(dir, 'tmp'))).toEqual([])

    // Çıkışta da yarım dosya kalmaz.
    await edits.edit({ id: 'l', vertical: { mode: 'blur', position: 0.5 }, output: 'mp4' })
    while (!part()) await new Promise((done) => setTimeout(done, 20))
    edits.shutdown()
    expect(part()).toBe(false)
    expect(hash(source)).toBe(original)
  }, 30_000)

  describe('biçim, başlık ve düzeltilmiş sözcükler', () => {
    const words = [[0.2, 'Ağaç'], [0.9, 'ışığı,'], [1.6, 'İstanbul'], [2.3, 'şöleni'], [3.1, 'ğüşıöç'], [3.8, 'ĞÜŞİÖÇ'], [4.5, 'çok'], [5.2, 'güzel.']]
      .map(([start, text]) => ({ start: start as number, end: (start as number) + 0.6, text: text as string }))
    const long = 'İstanbul’da ışıklı şöleni ÇOK GÜZEL geçen yılın EN BÜYÜK anları ğüşıöç burada'
    let plain: string

    beforeAll(() => {
      plain = join(dir, 'duz.mp4')
      make('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6',
        // Mono ve sessiz başlangıç bilerek: AAC'nin varsayılan yöntemi bu kaynakta takılıyordu.
        '-af', "volume=0:enable='lt(t,2)'", '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', plain)
      add('d', plain)
      // Önceki test kapanışı dener; kapanmış kuyruk iş almaz.
      edits = new Edits({
        item: (id) => items.get(id),
        engines: new Engines({ user: join(dir, 'yok'), bundled: bin, temp: join(dir, 'tmp') }),
        temp: join(dir, 'tmp'),
        language: () => 'tr',
        emit: (e: AppEvent) => void (e.type === 'edit' && jobs.set(e.job.id, e.job)),
        show: () => undefined,
        log: () => undefined
      })
    })

    const shapes = [['9:16', 1920], ['1:1', 1080], ['4:5', 1350]] as const

    it.each(shapes)('%s: bulanık ve kırpma, altyazı ve başlıkla', async (shape, height) => {
      for (const mode of ['blur', 'crop'] as const) {
        const captionStyle = mode === 'blur' ? 'words' as const : 'lines' as const
        const out = await produce({ id: 'd', output: 'mp4', vertical: { mode, position: 0.5, shape }, burnSubtitles: true, words, captionStyle, headline: long })
        expect(picture(out)).toMatchObject({ width: 1080, height })
        keepFrame(out, `${shape.replace(':', 'x')}-${mode}.png`)
        keepFrame(out, `${shape.replace(':', 'x')}-${mode}-4s.png`, '4.6')
      }
    }, 120_000)

    it('2. saniyeden başlayan kesit, baştaki sessizlik kesimi, üst ve orta yer', async () => {
      const clipped = await produce({ id: 'd', output: 'mp4', clip: { start: 2, end: 6 }, burnSubtitles: true, words, headline: 'Kesit başlığı: şölen', captionLook: { size: 'l', place: 'top' } })
      keepFrame(clipped, 'clip-top-large.png', '0.5')
      const cut = await produce({ id: 'd', output: 'mp4', cutSilence: true, silenceGap: 0.5, burnSubtitles: true, words, captionStyle: 'words', headline: 'Sessizlik kesildi', captionLook: { size: 's', place: 'middle' } })
      expect(Number(inspect(cut).format.duration)).toBeLessThan(4.5)
      keepFrame(cut, 'cut-middle-small.png', '0.5')
      const middle = await produce({ id: 'd', output: 'mp4', vertical: { mode: 'blur', position: 0.5 }, burnSubtitles: true, words, captionLook: { size: 'm', place: 'middle' } })
      keepFrame(middle, '9x16-lines-middle.png')
      const top = await produce({ id: 'd', output: 'mp4', vertical: { mode: 'crop', position: 0.5, shape: '1:1' }, burnSubtitles: true, words, captionStyle: 'words', headline: long, captionLook: { size: 'l', place: 'top' } })
      keepFrame(top, '1x1-words-top.png')
      const gif = await produce({ id: 'd', output: 'gif', headline: 'Yalnız başlık {\\an2} \\N' })
      keepFrame(gif, 'gif-headline.png')
    }, 120_000)
  })
})
