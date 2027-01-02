/** Parçalar, ayrı dosyalar, kayıpsız kesme, gürültü azaltma ve yeni altyazı stilleri. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AppEvent, EditJob, EditRequest } from '@shared/types'
import { Edits, parseEditRequest, parseSteps } from '../../src/main/edits'
import { captionLayout, toAss } from '../../src/main/engine/captions'
import { copyExtension, encodeArgs, filterGraph, joinGraph, type Plan, type SourceInfo } from '../../src/main/engine/edit'
import { Engines } from '../../src/main/engine/paths'

const source: SourceInfo = {
  duration: 10, hasAudio: true, video: { width: 1920, height: 1080, rate: '30/1', fps: 30, codec: 'h264' },
  audioCodecs: ['aac'], subtitles: [], chapters: []
}
const plan: Plan = { input: 'in.mp4', output: 'out.mp4', format: 'mp4', source }

describe('yeni kesim alanları', () => {
  const part = { start: 1, end: 2 }
  const base = { id: 'a', output: 'mp4' }

  it('parça, ayrı, kayıpsız ve gürültü alanlarını alır', () => {
    const parts = [{ start: 5, end: 6 }, { start: 1, end: 5.5 }]
    expect(parseEditRequest({ ...base, parts, separate: true, lossless: true })).toEqual({ ...base, parts, separate: true, lossless: true })
    expect(parseEditRequest({ ...base, clip: part, lossless: true, separate: false })).toEqual({ ...base, clip: part, lossless: true })
    expect(parseEditRequest({ ...base, denoise: true, captionStyle: 'box' })).toMatchObject({ denoise: true, captionStyle: 'box' })
    expect(parseEditRequest({ ...base, captionStyle: 'single' }).captionStyle).toBe('single')
    expect(parseEditRequest({ ...base, parts: Array(50).fill(part) }).parts).toHaveLength(50)
    expect(parseSteps({ output: 'mp3', denoise: true, parts: [part], lossless: true, separate: true })).toEqual({ output: 'mp3', denoise: true })
  })

  it('geçersiz birleşimleri reddeder', () => {
    const cut = { ...base, clip: part, lossless: true }
    for (const bad of [
      { ...base, parts: [] }, { ...base, parts: Array(51).fill(part) }, { ...base, parts: [{ start: 1, end: 1.05 }] },
      { ...base, parts: [{ start: -1, end: 2 }] }, { ...base, parts: [null] }, { ...base, parts: [part], clip: part },
      { ...base, separate: true }, { ...base, clip: part, separate: true }, { ...base, denoise: 'yes' },
      { ...base, lossless: true }, { ...cut, output: 'mp3' }, { ...cut, output: 'gif' },
      { ...cut, vertical: { mode: 'blur', position: 0 } }, { ...cut, headline: 'a' }, { ...cut, burnSubtitles: true },
      { ...cut, cutSilence: true }, { ...cut, drop: [part] }, { ...cut, loudness: true }, { ...cut, denoise: true }
    ]) expect(() => parseEditRequest(bad), JSON.stringify(bad)).toThrow('invalid request')
  })

  it('gürültü azaltma ses düzeyinden önce; istenmezse süzgeç ve komut değişmez', () => {
    const graph = filterGraph({ ...plan, denoise: true, loudness: true }).graph
    expect(graph.indexOf('highpass=')).toBeGreaterThan(0)
    expect(graph.indexOf('highpass=')).toBeLessThan(graph.indexOf('afftdn='))
    expect(graph.indexOf('afftdn=')).toBeLessThan(graph.indexOf('loudnorm='))
    expect(filterGraph({ ...plan, format: 'mp3', denoise: true }).graph).toContain('afftdn=')
    expect(filterGraph(plan).graph).not.toMatch(/afftdn|highpass|apad|tpad|fps=/)
    expect(encodeArgs(plan, 'g', []).join(' ')).not.toContain('pcm_s16le')
    expect(joinGraph({ ...plan, source: { ...source, hasAudio: false } })).toEqual({ graph: '', maps: ['-map', '0:v:0'] })
  })

  it('kopyalanamayacak codec için mkv seçer', () => {
    expect(copyExtension(source)).toBe('.mp4')
    expect(copyExtension({ ...source, audioCodecs: [] })).toBe('.mp4')
    expect(copyExtension({ ...source, audioCodecs: ['aac', 'opus'] })).toBe('.mkv')
    expect(copyExtension({ ...source, video: { ...source.video!, codec: 'vp9' } })).toBe('.mkv')
  })

  it('kutu ve tek sözcük: satır kuralları ve Türkçe harfler aynı, words değişmez', () => {
    const words = ['Ağaç', 'ışığı', 'İstanbul', 'şöleni.'].map((text, i) => ({ start: i, end: i + 0.5, text }))
    const layout = captionLayout('words', false)
    const lines = (ass: string): string[] => ass.split('\n').filter((l) => l.startsWith('Dialogue'))
    expect(toAss(words, false, layout, false, 'words')).toBe(toAss(words, false, layout))
    const box = toAss(words, false, layout, false, 'box')
    expect(box).toMatch(/^Style: B,.*&H0042C5FF,.*,3,/m)
    expect(lines(box)).toHaveLength(8)
    expect(lines(box)[1]).toContain('{\\c&H000000&\\bord0}Ağaç{\\r} ışığı')
    const single = lines(toAss(words, false, layout, false, 'single'))
    expect(single.map((l) => l.split(',,').at(-1)!.replace(/^0,,/, ''))).toEqual(['Ağaç', 'ışığı', 'İstanbul', 'şöleni.'])
    const long = toAss([{ start: 0, end: 1, text: 'Ç'.repeat(60) }], true, captionLayout('words', true), true, 'single')
    expect(long).toMatch(/\{\\fs[\d.]+\}Ç{60}/)
  })
})

const bin = resolve('resources/bin')
const ffmpeg = join(bin, 'ffmpeg.exe')
const ready = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp/yt-dlp.exe', 'deno.exe'].every((n) => existsSync(join(bin, n)))
/** Bakmak için kare ayrılacak klasör (isteğe bağlı). */
const frames = process.env.VF_FRAMES

const make = (...args: string[]): void => void execFileSync(ffmpeg, ['-y', '-v', 'error', ...args], { windowsHide: true })
const raw = (...args: string[]): Buffer => execFileSync(ffmpeg, ['-v', 'error', ...args, '-'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
interface Probed { format: { duration: string; tags?: { title?: string } }; streams: { codec_type: string; codec_name: string; width?: number; height?: number }[] }
const inspect = (path: string): Probed =>
  JSON.parse(execFileSync(join(bin, 'ffprobe.exe'), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { encoding: 'utf8' }))
const duration = (path: string): number => Number(inspect(path).format.duration)
const codecs = (path: string): string[] => inspect(path).streams.map((s) => s.codec_name)

/** Yanıp sönmelerin başladığı anlar. */
const onsets = (values: number[], rate: number, limit: number): number[] =>
  values.flatMap((v, i) => (v > limit && !(values[i - 1]! > limit) && !(values.slice(Math.max(0, i - rate / 5), i).some((x) => x > limit)) ? [i / rate] : []))
const flashes = (path: string): number[] => onsets([...raw('-i', path, '-vf', 'fps=30,scale=1:1,format=gray', '-f', 'rawvideo')], 30, 128)
const samples = (path: string): number[] => {
  const data = raw('-i', path, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le')
  return Array.from({ length: data.length / 2 }, (_, i) => Math.abs(data.readInt16LE(i * 2)))
}
const beeps = (path: string): number[] => onsets(samples(path), 8000, 1000)
const level = (path: string, from: number, to: number): number => {
  const part = samples(path).slice(from * 8000, to * 8000)
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length)
}

describe.skipIf(!ready)('parçalar ve kayıpsız kesme (gerçek FFmpeg)', () => {
  let dir: string
  let video: string
  let edits: Edits
  const items = new Map<string, { filePath: string; title: string; status: string }>()
  const jobs = new Map<string, EditJob>()
  const add = (id: string, path: string): void => void items.set(id, { filePath: path, title: id, status: 'done' })

  async function run(req: EditRequest): Promise<EditJob> {
    const started = await edits.edit(req)
    if (!started.ok) throw new Error(`${started.error.code} ${started.error.detail}`)
    for (;;) {
      const job = jobs.get(started.value.id)
      if (job && job.status !== 'running') return job
      await new Promise((done) => setTimeout(done, 50))
    }
  }
  async function produce(req: EditRequest): Promise<string> {
    const job = await run(req)
    if (job.status !== 'done') throw new Error(`${job.status} ${job.error?.detail}`)
    return job.filePath!
  }
  const keepFrame = (from: string, name: string, at: string): void => {
    if (frames) make('-ss', at, '-i', from, '-frames:v', '1', join(frames, name))
  }
  const leftovers = (folder: string): string[] => readdirSync(folder).filter((n) => n.startsWith('.vf-'))

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "vf-p-ığ 'ş-"))
    video = join(dir, "Şarkı 'x'.mp4")
    // 12 sn; her saniyenin başında aynı anda beyaz parlama ve bip. Anahtar kare 2 sn'de bir.
    make('-f', 'lavfi', '-i', 'color=black:size=640x360:rate=30:duration=12,drawbox=color=white:t=fill:enable=\'lt(mod(t+0.001,1),0.1)\'',
      '-f', 'lavfi', '-i', 'sine=frequency=880:duration=12', '-af', "volume='lt(mod(t,1),0.1)':eval=frame",
      '-metadata', 'title=Özgün başlık', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-sc_threshold', '0', '-c:a', 'aac', video)
    add('a', video)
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

  const parts = [{ start: 7, end: 9.5 }, { start: 1, end: 2.5 }, { start: 8, end: 10 }, { start: 3, end: 3.5 }, { start: 5, end: 6.7 }]
  const words = Array.from({ length: 12 }, (_, i) => ({ start: i + 0.05, end: i + 0.9, text: `ğüş${i}` }))

  const inSync = (out: string): void => {
    const seen = flashes(out)
    const heard = beeps(out)
    expect(heard).toHaveLength(seen.length)
    for (const [i, at] of seen.entries()) expect(Math.abs(at - heard[i]!), `${i}: ${at} / ${heard[i]}`).toBeLessThan(0.06)
  }

  it('parçaları verilen sırayla birleştirir; ses ve görüntü kaymaz', async () => {
    const out = await produce({ id: 'a', output: 'mp4', parts })
    expect(basename(out)).toBe("Şarkı 'x' (parçalar).mp4")
    expect(codecs(out)).toEqual(['h264', 'aac'])
    expect(inspect(out).format.tags?.title).toBe('Özgün başlık')
    expect(duration(out)).toBeCloseTo(8.2, 1)
    // Parça sınırları: 0, 2.5, 4, 6, 6.5.
    const expected = [0, 1, 2, 2.5, 3.5, 4, 5, 6, 6.5, 7.5]
    const seen = flashes(out)
    expect(seen).toHaveLength(expected.length)
    for (const [i, at] of expected.entries()) expect(Math.abs(seen[i]! - at)).toBeLessThan(0.05)
    inSync(out)
    expect(leftovers(dir)).toEqual([])
  }, 60_000)

  it('altyazı, başlık, sessizlik, drop, ses işlemleri ve dikey her parçada çalışır', async () => {
    const out = await produce({
      id: 'a', output: 'mp4', parts: [{ start: 7, end: 9 }, { start: 1, end: 4 }], burnSubtitles: true, words, captionStyle: 'box',
      headline: 'Başlık ikinci parçaya taşar', drop: [{ start: 2, end: 3 }], denoise: true, loudness: true, vertical: { mode: 'blur', position: 0.5 }
    })
    expect(duration(out)).toBeCloseTo(4, 1)
    expect(inspect(out).streams[0]).toMatchObject({ width: 1080, height: 1920 })
    keepFrame(out, 'parts-box-1.png', '0.5')
    keepFrame(out, 'parts-box-2.png', '2.5')
    keepFrame(out, 'parts-box-3.png', '3.5')
    const quiet = await produce({ id: 'a', output: 'mp4', parts: [{ start: 1, end: 3 }, { start: 5, end: 7 }], cutSilence: true, silenceGap: 0.5 })
    expect(duration(quiet)).toBeLessThan(2)
    inSync(quiet)
  }, 120_000)

  it('mp3 ve gif', async () => {
    const mp3 = await produce({ id: 'a', output: 'mp3', parts, denoise: true })
    expect(codecs(mp3)).toEqual(['mp3'])
    expect(duration(mp3)).toBeCloseTo(8.2, 0)
    const gif = await produce({ id: 'a', output: 'gif', parts })
    expect(codecs(gif)).toEqual(['gif'])
    expect(duration(gif)).toBeCloseTo(8.2, 0)
  }, 60_000)

  it('ayrı dosyalar: klasör, adlar; hatada yarım iş kalmaz', async () => {
    const folder = await produce({ id: 'a', output: 'mp4', parts: [{ start: 7, end: 9 }, { start: 1, end: 2.5 }], separate: true })
    expect(basename(folder)).toBe("Şarkı 'x' (parçalar)")
    expect(readdirSync(folder).sort()).toEqual(['1 - 0.07-0.09.mp4', '2 - 0.01-0.02.mp4'])
    expect(duration(join(folder, '2 - 0.01-0.02.mp4'))).toBeCloseTo(1.5, 1)
    inSync(join(folder, '1 - 0.07-0.09.mp4'))

    const before = readdirSync(dir).sort()
    // İkinci parçanın tamamı silinir, birincide konuşma yok: iş hata verir.
    const failed = await run({ id: 'a', output: 'mp4', parts: [{ start: 1, end: 2 }], separate: true, burnSubtitles: true, words: [{ start: 9, end: 10, text: 'a' }] })
    expect(failed.status).toBe('error')
    expect(readdirSync(dir).sort()).toEqual(before)
  }, 60_000)

  it('süreyi aşan parça reddedilir', async () => {
    expect(await edits.edit({ id: 'a', output: 'mp4', parts: [{ start: 1, end: 13 }] })).toMatchObject({ ok: false, error: { detail: expect.stringContaining('parts') } })
  })

  it('kayıpsız: codec aynı, fark en çok bir anahtar kare aralığı', async () => {
    const one = await produce({ id: 'a', output: 'mp4', clip: { start: 3, end: 6 }, lossless: true })
    expect(basename(one)).toBe("Şarkı 'x' (kesit).mp4")
    expect(codecs(one)).toEqual(['h264', 'aac'])
    expect(duration(one)).toBeGreaterThanOrEqual(2.95)
    expect(duration(one)).toBeLessThanOrEqual(5.1)
    inSync(one)
    const many = await produce({ id: 'a', output: 'mp4', parts: [{ start: 7, end: 9 }, { start: 3, end: 5 }], lossless: true })
    expect(codecs(many)).toEqual(['h264', 'aac'])
    expect(duration(many)).toBeGreaterThanOrEqual(3.9)
    expect(duration(many)).toBeLessThanOrEqual(8.2)
    inSync(many)
    const folder = await produce({ id: 'a', output: 'mp4', parts: [{ start: 2, end: 4 }], separate: true, lossless: true })
    expect(readdirSync(folder)).toEqual(['1 - 0.02-0.04.mp4'])

    const webm = join(dir, 'ağ.webm')
    make('-i', video, '-t', '6', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-g', '60', '-c:a', 'libopus', webm)
    add('w', webm)
    const copied = await produce({ id: 'w', output: 'mp4', parts: [{ start: 4, end: 6 }, { start: 0, end: 2 }], lossless: true })
    expect(copied.endsWith('.mkv')).toBe(true)
    expect(codecs(copied)).toEqual(['vp9', 'opus'])
    expect(duration(copied)).toBeCloseTo(4, 0)
    expect(leftovers(dir)).toEqual([])
  }, 60_000)

  it('gürültü azaltma uğultu ve hışırtıyı azaltır, konuşma bandındaki sesi korur', async () => {
    const noisy = join(dir, 'gurultu.m4a')
    // Hışırtı + 50 Hz uğultu; 3-5 sn arasında 300 Hz ses.
    make('-f', 'lavfi', '-i', 'anoisesrc=amplitude=0.02:duration=6:sample_rate=48000', '-f', 'lavfi', '-i', 'sine=frequency=50:duration=6:sample_rate=48000',
      '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6:sample_rate=48000',
      '-filter_complex', "[1]volume=0.5[hum];[2]volume='between(t,3,5)*3':eval=frame[tone];[0][hum][tone]amix=inputs=3:normalize=0", '-c:a', 'aac', noisy)
    add('n', noisy)
    const out = await produce({ id: 'n', output: 'mp3', denoise: true })
    expect(basename(out)).toBe('gurultu (gürültüsüz).mp3')
    expect(level(out, 1, 2)).toBeLessThan(level(noisy, 1, 2) / 2)
    expect(level(out, 3.5, 4.5)).toBeGreaterThan(level(noisy, 3.5, 4.5) * 0.7)
  }, 60_000)

  it.each(['box', 'single'] as const)('%s altyazı görüntüde görünür', async (captionStyle) => {
    const plain = join(dir, `${captionStyle}.mp4`)
    make('-f', 'lavfi', '-i', 'color=0x305070:size=1280x720:rate=30:duration=3', plain)
    add(captionStyle, plain)
    const text = ['Ağaç', 'ışığı', 'İstanbul', 'şöleni'].map((t, i) => ({ start: i * 0.7, end: i * 0.7 + 0.6, text: t }))
    for (const vertical of [undefined, { mode: 'crop' as const, position: 0.5 }]) {
      const out = await produce({ id: captionStyle, output: 'mp4', burnSubtitles: true, words: text, captionStyle, vertical })
      // Vurgu rengi (kutu) ya da beyaz yazı gerçekten basılmış mı.
      const rgb = raw('-ss', '1.6', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24')
      let hits = 0
      for (let i = 0; i < rgb.length; i += 3) {
        if (rgb[i]! > 220 && rgb[i + 1]! > 170 && (captionStyle === 'box' ? rgb[i + 2]! < 110 : rgb[i + 2]! > 220)) hits++
      }
      expect(hits).toBeGreaterThan(1000)
      keepFrame(out, `${captionStyle}-${vertical ? 'dikey' : 'yatay'}.png`, '1.6')
    }
  }, 120_000)

})
