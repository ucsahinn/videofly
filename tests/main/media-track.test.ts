/** Zaman çizgisi verileri ve vf-media sunumu; gerçek FFmpeg testleri motor yoksa atlanır. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isSilenceLine, parseSilences, silenceArgs } from '../../src/main/engine/edit'
import { Engines } from '../../src/main/engine/paths'
import { run } from '../../src/main/engine/run'
import { Media, parseRange, type MediaSource } from '../../src/main/media'

// Gerçek FFmpeg çalışır: yüklü bilgisayarda 5 saniyelik varsayılan sınır yetmez.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

const served = vi.hoisted(() => ({ handler: undefined as ((request: Request) => Promise<Response>) | undefined }))
vi.mock('electron', () => ({
  protocol: { handle: (_scheme: string, handler: (request: Request) => Promise<Response>) => void (served.handler = handler) }
}))

const bin = resolve('resources/bin')
const ffmpeg = join(bin, 'ffmpeg.exe')
const ready = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp/yt-dlp.exe', 'deno.exe'].every((n) => existsSync(join(bin, n)))

describe('parseRange', () => {
  it.each<[string | null, ReturnType<typeof parseRange>]>([
    [null, null],
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=90-500', { start: 90, end: 99 }],
    ['bytes=99-99', { start: 99, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    ['bytes=100-', 'unsatisfiable'],
    ['bytes=-0', 'unsatisfiable'],
    ['bytes=20-10', null],
    ['bytes=-', null],
    ['bytes=0-1,5-6', null],
    ['items=0-1', null]
  ])('%s', (header, expected) => expect(parseRange(header, 100)).toEqual(expected))

  it('boş dosyada her aralık karşılanamaz', () => {
    expect(parseRange('bytes=0-', 0)).toBe('unsatisfiable')
    expect(parseRange('bytes=-5', 0)).toBe('unsatisfiable')
  })
})

describe('vf-media sunumu', () => {
  let dir: string
  const data = Buffer.from(Array.from({ length: 700_000 }, (_, i) => i % 251))
  const items = new Map<string, MediaSource>()
  let media: Media

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "vf-m-ığ 'ş-"))
    const file = join(dir, 'Şarkı %1.mp4')
    writeFileSync(file, data)
    writeFileSync(join(dir, 'gizli.txt'), 'gizli')
    items.set('a b/ç?#', { filePath: file, status: 'done' })
    items.set('süren', { filePath: file, status: 'downloading' })
    items.set('silinen', { filePath: join(dir, 'yok.mp4'), status: 'done' })
    items.set('kayıp', { filePath: file, status: 'done', missing: true })
    items.set('klasör', { filePath: dir, status: 'done' })
    items.set('metin', { filePath: join(dir, 'gizli.txt'), status: 'done' })
    media = new Media({ engines: new Engines({ user: dir, bundled: dir, temp: dir }), temp: join(dir, 'tmp'), item: (id) => items.get(id), log: () => undefined })
    media.serve()
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))

  const address = (id: string): string => `vf-media://f/${encodeURIComponent(id)}`
  const get = (url: string, range?: string, init: RequestInit = {}): Promise<Response> =>
    served.handler!(new Request(url, { ...init, headers: range ? { range } : {} }))
  const body = async (response: Response): Promise<Buffer> => Buffer.from(await response.arrayBuffer())

  it('bütün dosyayı parça parça verir', async () => {
    const response = await get(address('a b/ç?#'))
    expect(response.status).toBe(200)
    expect(Object.fromEntries(response.headers)).toMatchObject({ 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': '700000' })
    expect((await body(response)).equals(data)).toBe(true)
  })

  it.each([
    ['bytes=5-14', 5, 14], ['bytes=262000-600000', 262_000, 600_000], ['bytes=699990-', 699_990, 699_999], ['bytes=-7', 699_993, 699_999]
  ])('aralık %s', async (header, start, end) => {
    const response = await get(address('a b/ç?#'), header)
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(`bytes ${start}-${end}/700000`)
    expect(response.headers.get('content-length')).toBe(String(end - start + 1))
    expect((await body(response)).equals(data.subarray(start, end + 1))).toBe(true)
  })

  it('karşılanamayan aralık 416', async () => {
    const response = await get(address('a b/ç?#'), 'bytes=700000-')
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */700000')
  })

  it('listede olmayanı, bitmemişi, eksiği, medya olmayanı ve yolu reddeder', async () => {
    const refused = [
      ...['yok', 'süren', 'silinen', 'kayıp', 'klasör', 'metin', join(dir, 'Şarkı %1.mp4'), '../gizli.txt'].map(address),
      'vf-media://f/', 'vf-media://f/%E0%A4%A', `vf-media://x/${encodeURIComponent('a b/ç?#')}`
    ]
    for (const url of refused) expect((await get(url)).status, url).toBe(404)
    expect((await get(address('a b/ç?#'), undefined, { method: 'POST' })).status).toBe(405)
  })

  it('iptalde ve vazgeçmede dosyayı kapatır', async () => {
    const abort = new AbortController()
    const first = (await get(address('a b/ç?#'), undefined, { signal: abort.signal })).body!.getReader()
    await first.read()
    abort.abort()
    await expect(async () => {
      while (!(await first.read()).done);
    }).rejects.toThrow()
    const second = (await get(address('a b/ç?#'))).body!.getReader()
    await second.read()
    await second.cancel()
    // Windows'ta açık dosyanın üstündeki klasör yeniden adlandırılamaz.
    const moved = `${dir}-2`
    await vi.waitFor(() => renameSync(dir, moved))
    renameSync(moved, dir)
  })

  it('biten, var olan medya olmayanda adres ve veri vermez', async () => {
    expect(await media.url('yok')).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(await media.url(join(dir, 'Şarkı %1.mp4'))).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(await media.track('silinen', 'sound')).toMatchObject({ ok: false, error: { code: 'file_missing' } })
    expect(await media.track('metin', 'strip')).toMatchObject({ ok: false, error: { code: 'file_access' } })
  })
})

describe.skipIf(!ready)('zaman çizgisi (gerçek FFmpeg)', () => {
  let dir: string
  const items = new Map<string, MediaSource>()
  let calls = 0
  let onRun: (() => void) | undefined
  let media: Media

  const path = (name: string): string => join(dir, name)
  const make = (name: string, ...args: string[]): void => {
    execFileSync(ffmpeg, ['-y', '-v', 'error', ...args, path(name)], { windowsHide: true })
    items.set(name, { filePath: path(name), status: 'done' })
  }
  const value = async <T>(result: Promise<{ ok: true; value: T } | { ok: false; error: unknown }>): Promise<T> => {
    const done = await result
    if (!done.ok) throw new Error(JSON.stringify(done.error))
    return done.value
  }
  const aborted = { ok: false, error: { code: 'unknown', detail: 'aborted' } }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "vf-t-ığ 'ş %1-"))
    // 6 sn: 3. saniyede renk kırmızıdan maviye döner; 2.0-4.5 arası sessiz.
    const sound = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-af', "volume=0:enable='between(t,2,4.5)'"]
    make('a.mp4', '-f', 'lavfi', '-i', 'color=red:size=322x182:rate=30:duration=3', '-f', 'lavfi', '-i', 'color=blue:size=322x182:rate=30:duration=3',
      ...sound.slice(0, 4), '-filter_complex', '[0][1]concat=n=2:v=1[v]', '-map', '[v]', '-map', '2:a', ...sound.slice(4),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
    make('ses.mp3', ...sound)
    make('sessiz.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=10:duration=1.5', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p')
    make('eski.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=1', '-c:v', 'mpeg4')
    // Görüntü 2 sn, ses 6 sn: sondaki anlarda kare yok.
    make('kisa.mp4', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10:duration=2', '-f', 'lavfi', '-i', 'sine=duration=6',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
    media = new Media({
      engines: new Engines({ user: path('yok'), bundled: bin, temp: path('tmp') }),
      temp: path('tmp'), item: (id) => items.get(id), log: () => undefined,
      run: (...args) => {
        calls++
        const result = run(...args)
        onRun?.()
        return result
      }
    })
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))

  it('1200 tepe ve düzenlemeyle aynı sessizlikleri verir', async () => {
    const sound = await value(media.track('a.mp4', 'sound'))
    expect(sound.peaks).toHaveLength(1200)
    expect(Math.max(...sound.peaks)).toBeLessThanOrEqual(1)
    expect(Math.min(...sound.peaks)).toBeGreaterThanOrEqual(0)
    expect(sound.peaks[100]).toBeGreaterThan(0.05)
    expect(sound.peaks[600]).toBeLessThan(0.01)
    expect(sound.silences).toHaveLength(1)
    expect(sound.silences[0]!.start).toBeCloseTo(2, 1)
    expect(sound.silences[0]!.end).toBeCloseTo(4.5, 1)

    const lines: string[] = []
    await run(ffmpeg, silenceArgs(path('a.mp4')), { onStderr: (line) => void (isSilenceLine(line) && lines.push(line)) })
    expect(sound.silences).toEqual(parseSilences(lines.join('\n'), 6))
    // gap sessizlikten uzunsa bulunmaz; sınır dışı değer varsayılana döner.
    expect((await value(media.track('a.mp4', 'sound', 3))).silences).toEqual([])
    expect((await value(media.track('a.mp4', 'sound', 99))).silences).toEqual(sound.silences)
    expect((await value(media.track('ses.mp3', 'sound'))).silences).toHaveLength(1)
  })

  it('ters fazlı stereoyu sessiz saymaz: tespit tek kanala indirmeden önce', async () => {
    make('ters.wav', '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*440*t)|-0.5*sin(2*PI*440*t):duration=2')
    expect((await value(media.track('ters.wav', 'sound'))).silences).toEqual([])
  })

  it('kare şeridi: en-boy, kare sayısı, renkler ve kısa görüntü', async () => {
    const strip = await value(media.track('a.mp4', 'strip'))
    expect(strip).toMatchObject({ count: 6, width: 160, height: 90 })
    const jpeg = path('strip.jpg')
    writeFileSync(jpeg, Buffer.from(strip.image.replace('data:image/jpeg;base64,', ''), 'base64'))
    const rgb = execFileSync(ffmpeg, ['-v', 'error', '-i', jpeg, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 10_000_000 })
    expect(rgb.length).toBe(6 * 160 * 90 * 3)
    const pixel = (frame: number): number[] => [...rgb.subarray((45 * 960 + frame * 160 + 80) * 3).subarray(0, 3)]
    expect(pixel(0)[0]).toBeGreaterThan(200)
    expect(pixel(5)[2]).toBeGreaterThan(200)

    expect(await value(media.track('sessiz.mp4', 'strip'))).toMatchObject({ count: 1, width: 50, height: 90 })
    expect(await value(media.track('kisa.mp4', 'strip'))).toMatchObject({ count: 6 })
  })

  it('sahne değişimini bulur', async () => {
    const { at } = await value(media.track('a.mp4', 'scenes'))
    expect(at).toHaveLength(1)
    expect(at[0]).toBeCloseTo(3, 1)
  })

  it('ses ya da görüntü yoksa no_video', async () => {
    expect(await media.track('sessiz.mp4', 'sound')).toMatchObject({ ok: false, error: { code: 'no_video' } })
    expect(await media.track('ses.mp3', 'strip')).toMatchObject({ ok: false, error: { code: 'no_video' } })
    expect(await media.track('ses.mp3', 'scenes')).toMatchObject({ ok: false, error: { code: 'no_video' } })
  })

  it('sonucu saklar; dosya değişince yeniden okur', async () => {
    const first = await value(media.track('a.mp4', 'scenes'))
    calls = 0
    expect(await value(media.track('a.mp4', 'scenes'))).toEqual(first)
    expect(calls).toBe(0)
    utimesSync(path('a.mp4'), new Date(), new Date(Date.now() + 5000))
    await value(media.track('a.mp4', 'scenes'))
    expect(calls).toBe(1)
  })

  it('yeni istek eskisini, cancel hepsini durdurur; geçici dosya kalmaz', async () => {
    const old = media.track('ses.mp3', 'sound', 0.4)
    const next = media.track('ses.mp3', 'sound', 0.5)
    expect(await old).toEqual(aborted)
    expect((await next).ok).toBe(true)

    utimesSync(path('kisa.mp4'), new Date(), new Date(Date.now() + 7000))
    const both = [media.track('kisa.mp4', 'sound', 0.4), media.track('kisa.mp4', 'strip')]
    media.cancel()
    expect(await Promise.all(both)).toEqual([aborted, aborted])

    // FFmpeg başladıktan hemen sonra iptal.
    for (const part of ['sound', 'strip', 'scenes'] as const) {
      onRun = () => media.cancel()
      calls = 0
      // Önceki testlerin sakladığı sonuç kullanılmasın.
      utimesSync(path('kisa.mp4'), new Date(), new Date(Date.now() + 9000))
      expect(await media.track('kisa.mp4', part, 0.7), part).toEqual(aborted)
      expect(calls, part).toBe(1)
    }
    onRun = undefined
    expect(readdirSync(path('tmp'))).toEqual([])
  })

  it('oynatılabilen dosyaya adres, diğerine null', async () => {
    expect(await media.url('a.mp4')).toEqual({ ok: true, value: 'vf-media://f/a.mp4' })
    expect(await media.url('ses.mp3')).toEqual({ ok: true, value: 'vf-media://f/ses.mp3' })
    expect(await media.url('eski.mp4')).toEqual({ ok: true, value: null })
  })
})
