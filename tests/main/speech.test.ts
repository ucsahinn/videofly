import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppEvent, EditJob, EditRequest } from '@shared/types'
import { Edits } from '../../src/main/edits'
import { clean, parseWhisper, sentences, toAss, toSrt, type Word } from '../../src/main/engine/captions'
import { findSidecars } from '../../src/main/engine/edit'
import { EngineError } from '../../src/main/engine/errors'
import { Engines } from '../../src/main/engine/paths'
import type { RunOptions, RunResult } from '../../src/main/engine/run'
import { SPEECH_LIMIT, transcribe } from '../../src/main/speech'
import { tempDir } from './helpers'

interface Call { file: string; args: string[]; options: RunOptions; captions?: string; graph?: string }
const fake = vi.hoisted(() => ({
  calls: [] as unknown[],
  words: [] as [number, number, string][],
  hang: false,
  exit: 0
}))
vi.mock('../../src/main/engine/run', () => ({
  run: (file: string, args: string[], options: RunOptions = {}): Promise<RunResult> => {
    const done = (code = 0, stdout = ''): Promise<RunResult> => Promise.resolve({ code, stdout, stderr: '' })
    if (file === 'ffprobe') {
      return done(0, JSON.stringify({ format: { duration: '60' }, streams: [{ codec_type: 'video', width: 1280, height: 720, avg_frame_rate: '30/1' }, { codec_type: 'audio' }] }))
    }
    const call: Call = { file, args, options }
    const subs = ['captions.ass', 'subs.srt'].map((n) => join(options.cwd ?? '.', n)).find((p) => options.cwd && existsSync(p))
    if (subs) call.captions = readFileSync(subs, 'utf8')
    const graph = join(options.cwd ?? '.', 'graph.txt')
    if (options.cwd && existsSync(graph)) call.graph = readFileSync(graph, 'utf8')
    fake.calls.push(call)
    if (file === 'whisper') {
      if (fake.hang) return new Promise((resolve) => options.signal?.addEventListener('abort', () => resolve({ code: 1, stdout: '', stderr: '' })))
      options.onStderr?.('whisper_print_progress_callback: progress =  50%')
      const transcription = fake.words.map(([from, to, text]) => ({ offsets: { from: from * 1000, to: to * 1000 }, text: ` ${text}` }))
      writeFileSync(join(options.cwd!, 'transcript.json'), JSON.stringify({ result: { language: 'tr' }, transcription }))
      return done(fake.exit)
    }
    const out = args.at(-1)!
    writeFileSync(out === 'audio.wav' ? join(options.cwd!, out) : out, 'cikti')
    return done()
  }
}))

const calls = (): Call[] => fake.calls as Call[]
const word = (start: number, text: string, end = start + 0.4): Word => ({ start, end, text })

beforeEach(() => {
  fake.calls.length = 0
  fake.words = [[0, 0.5, 'Merhaba'], [0.5, 1, 'dünya.']]
  fake.hang = false
  fake.exit = 0
})

describe('altyazı metni', () => {
  it('ASS ayraçlarını ve satır sonlarını etkisizleştirir', () => {
    expect(clean('{\\an8}a\\Nb\r\n<i>c</i>')).toBe('(/an8)a/Nb ‹i›c‹/i›')
    const events = toAss([word(0, clean('{\\pos(0,0)}x'))], false).split('[Events]')[1]!
    expect(events).not.toContain('\\pos(0,0)}')
    expect(events).toContain('{\\c&H42C5FF&}(/pos(0,0))x{\\r}')
  })

  it('zamanları kaynak zamanına taşır ve uzayan sözcüğü kısaltır', () => {
    const json = JSON.stringify({ result: { language: 'tr' }, transcription: [{ offsets: { from: 0, to: 0 }, text: '' }, { offsets: { from: 500, to: 9000 }, text: ' Ağaç' }] })
    expect(parseWhisper(json, 30)).toEqual({ language: 'tr', words: [{ start: 30.5, end: 32.5, text: 'Ağaç' }] })
    expect(parseWhisper('{"result":{"language":"../x"}}').language).toBe('und')
  })

  it('DTW zamanı varsa baştaki sessizliği ilk sözcüğe katmaz', () => {
    const part = (from: number, to: number, text: string, ...t: number[]) => ({ offsets: { from, to }, text, tokens: t.map((t_dtw) => ({ text: 'x', t_dtw })) })
    const json = JSON.stringify({ result: { language: 'tr' }, transcription: [part(0, 790, ' Aynı', 290, 312), part(790, 1260, ' ay', 336)] })
    const [first, second] = parseWhisper(json, 10).words
    expect(first!.start).toBeCloseTo(12.6)
    expect(first!.end).toBeCloseTo(13.12)
    expect(second!.start).toBeCloseTo(13.12)
  })

  it('ayraç içi parçaları ve arka arkaya yinelenen cümleyi atar', () => {
    const words = [word(0, '[Müzik]'), word(1, '(soft'), word(1.5, 'music)'), word(3, 'Evet.'), word(4, 'Evet.'), word(5, 'evet!'), word(6, 'Hayır.'), word(7, '♪')]
    expect(sentences(words).map((s) => s.map((w) => w.text).join(' '))).toEqual(['Evet.', 'Hayır.'])
    expect(toSrt([word(0, '[Music]')])).toBe('')
  })

  it('SRT en çok iki satır, satır başına sınırlı karakter verir', () => {
    const srt = toSrt(Array.from({ length: 40 }, (_, i) => word(i * 0.5, 'sözcük')), 20)
    const cues = srt.trim().split('\n\n')
    expect(cues.length).toBeGreaterThan(1)
    for (const cue of cues) {
      const lines = cue.split('\n').slice(2)
      expect(lines.length).toBeLessThanOrEqual(2)
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(20)
    }
    expect(cues[0]).toMatch(/^1\n00:00:00,000 --> 00:00:0\d,\d{3}\n/)
  })

  it('ASS 3-4 sözcük gösterir, her an tek sözcük vurgulu ve olaylar çakışmaz', () => {
    const ass = toAss(Array.from({ length: 9 }, (_, i) => word(i * 0.5, `s${i}`, i * 0.5 + 0.7)), true)
    const events = ass.split('\n').filter((l) => l.startsWith('Dialogue:'))
    expect(events).toHaveLength(9)
    const times = events.map((l) => l.split(',').slice(1, 3))
    for (let i = 1; i < times.length; i++) expect(times[i]![0]! >= times[i - 1]![1]!).toBe(true)
    // Öbekler arasındaki kısa boşlukta yazı kaybolmaz, uzun sessizlikte kalkar.
    const gaps = toAss([word(0, 'bir'), word(1, 'iki.'), word(2, 'üç.'), word(9, 'dört.')], true).split('\n').filter((l) => l.startsWith('Dialogue:')).map((l) => l.split(',').slice(1, 3).join(' '))
    expect(gaps).toEqual(['0:00:00.00 0:00:01.00', '0:00:01.00 0:00:02.00', '0:00:02.00 0:00:03.20', '0:00:09.00 0:00:10.20'])
    for (const line of events) {
      expect(line.match(/\\c&H42C5FF&/g)).toHaveLength(1)
      expect(line.split(',,').at(-1)!.replace(/\{[^}]*\}/g, '').split(' ').length).toBeLessThanOrEqual(4)
    }
  })
})

function world(options: { whisper?: boolean } = {}) {
  const dir = tempDir()
  const media = join(dir, 'Şarkı.mp4')
  writeFileSync(media, 'x')
  const jobs = new Map<string, EditJob>()
  const history: (number | null)[] = []
  const engines = {
    paths: () => ({ ytdlp: '', deno: '', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }),
    env: () => ({}),
    whisper: () => {
      if (options.whisper === false) throw new EngineError('engine_missing', 'whisper')
      return { cli: 'whisper', model: join(dir, 'model.bin'), preset: 'small' }
    }
  } as unknown as Engines
  writeFileSync(join(dir, 'model.bin'), 'm')
  const temp = join(dir, 'tmp')
  mkdirSync(temp)
  const edits = new Edits({
    item: () => ({ filePath: media, title: 'Şarkı', status: 'done' }),
    engines, temp, language: () => 'tr', show: () => undefined, log: () => undefined,
    emit: (e: AppEvent) => {
      if (e.type !== 'edit') return
      jobs.set(e.job.id, { ...e.job })
      history.push(e.job.progress)
    }
  })
  const finished = async (id: string): Promise<EditJob> => {
    await vi.waitFor(() => expect(jobs.get(id)?.status).not.toBe('running'), { timeout: 5000, interval: 5 })
    return jobs.get(id)!
  }
  const run = async (req: Partial<EditRequest>): Promise<EditJob> => {
    const started = await edits.edit({ id: 'a', output: 'mp4', ...req })
    if (!started.ok) throw new Error(started.error.code)
    return finished(started.value.id)
  }
  const srt = async (): Promise<EditJob> => {
    const started = await edits.transcribe('a')
    if (!started.ok) throw new Error(started.error.code)
    return finished(started.value.id)
  }
  return { dir, edits, run, srt, jobs, history, temp }
}
const burn = { burnSubtitles: true, transcribe: true } as const
const encode = (): Call => calls().at(-1)!

describe('konuşmadan altyazı', () => {
  it('yalnız kesilen aralığı okur, zamanları kaynakta tutar ve ilerleme bildirir', async () => {
    const { run, history, temp } = world()
    expect((await run({ ...burn, clip: { start: 30, end: 40 } })).status).toBe('done')
    const [extract, whisper] = calls()
    expect(extract!.args.join(' ')).toContain('-ss 30.000 -t 10.000')
    expect(extract!.args.join(' ')).toContain('dynaudnorm')
    expect(whisper!.args).toContain('audio.wav')
    expect(whisper!.options.priority).toBeGreaterThan(0)
    expect(encode().captions).toContain('00:00:30,000 --> 00:00:31,800')
    expect(encode().graph).toContain('subtitles=f=subs.srt')
    expect(history.some((p) => p !== null && p > 0.2 && p < 0.6)).toBe(true)
    expect(readdirSync(temp)).toEqual([])
  })

  it('words biçiminde kendi stiliyle ASS işler', async () => {
    const { run } = world()
    await run({ ...burn, captionStyle: 'words', vertical: { mode: 'blur', position: 0.5 } })
    expect(encode().graph).toContain('subtitles=f=captions.ass')
    expect(encode().graph).not.toContain('force_style')
    expect(encode().captions).toContain('{\\c&H42C5FF&}Merhaba')
  })

  it('doğrudan istekte konuşma yoksa unavailable; whisper yoksa engine_missing; geçersiz biçim reddedilir', async () => {
    fake.words = [[0, 20, '[Music]']]
    const { run } = world()
    expect((await run(burn)).error?.code).toBe('unavailable')
    const none = world({ whisper: false })
    expect(await none.edits.edit({ id: 'a', output: 'mp4', ...burn })).toMatchObject({ ok: false, error: { code: 'engine_missing' } })
    expect(await none.edits.transcribe('a')).toMatchObject({ ok: false, error: { code: 'engine_missing' } })
    expect(await none.edits.edit({ id: 'a', output: 'mp4', captionStyle: 'x' })).toMatchObject({ ok: false, error: { detail: expect.stringContaining('captionStyle') } })
  })

  it('after(): altyazı yoksa konuşmadan çıkarır; söz yoksa altyazısız sürer; whisper yoksa düşürür', async () => {
    const speech = world()
    await speech.edits.after('a', { output: 'mp4', burnSubtitles: true })
    expect([...speech.jobs.values()][0]!.status).toBe('done')
    expect(encode().graph).toContain('subtitles=')

    fake.words = []
    fake.calls.length = 0
    const music = world()
    await music.edits.after('a', { output: 'mp4', burnSubtitles: true })
    const job = [...music.jobs.values()][0]!
    expect(job.status).toBe('done')
    expect(job.filePath).not.toMatch(/altyazı/i)
    expect(encode().graph ?? '').not.toContain('subtitles=')

    fake.calls.length = 0
    const none = world({ whisper: false })
    await none.edits.after('a', { output: 'mp4', burnSubtitles: true })
    expect([...none.jobs.values()][0]!.status).toBe('done')
    expect(calls().map((c) => c.file)).toEqual(['ffmpeg'])
  })

  it('after(): konuşma çevrilemezse dikey video altyazısız yine üretilir; doğrudan istek hata verir', async () => {
    fake.exit = 1
    const failing = world()
    await failing.edits.after('a', { output: 'mp4', burnSubtitles: true, vertical: { mode: 'blur', position: 0.5 } })
    const job = [...failing.jobs.values()][0]!
    expect(job.status).toBe('done')
    expect(job.filePath).not.toMatch(/altyazı/i)
    expect((await world().run(burn)).status).toBe('error')
  })

  it('özgün altyazı, sonradan çıkarılan numaralı kopyadan önce gelir', () => {
    const names = ['Şarkı.tr-2.srt', 'Şarkı.tr.srt', 'Şarkı.en.srt']
    expect(findSidecars('C:\\v\\Şarkı.mp4', 'tr', () => names).map((s) => s.lang)).toEqual(['tr', 'tr-2', 'en'])
  })

  it('bozuk döküm hatası metinden parça taşımaz; çok uzun ses reddedilir', async () => {
    expect(() => parseWhisper('{"text": gizli söz')).toThrow(/^(?!.*gizli).*$/)
    const options = { input: 'a.mp4', length: SPEECH_LIMIT + 1, work: tempDir(), signal: new AbortController().signal }
    await expect(transcribe({ whisper: () => ({}) } as unknown as Engines, options)).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('SRT dosyayı medyanın yanına yazar, üstüne yazmaz', async () => {
    const { srt, dir } = world()
    const first = await srt()
    expect(first.filePath).toBe(join(dir, 'Şarkı.tr.srt'))
    writeFileSync(first.filePath!, 'elle')
    expect((await srt()).filePath).toBe(join(dir, 'Şarkı.tr-2.srt'))
    expect(readFileSync(first.filePath!, 'utf8')).toBe('elle')
    expect(readFileSync(join(dir, 'Şarkı.tr-2.srt'), 'utf8')).toContain('Merhaba dünya.')
  })

  it('iptal dökümü durdurur, dosya bırakmaz', async () => {
    fake.hang = true
    const { edits, jobs, dir, temp } = world()
    const started = await edits.transcribe('a')
    if (!started.ok) throw new Error('başlamadı')
    await vi.waitFor(() => expect(calls().some((c) => c.file === 'whisper')).toBe(true), { interval: 5 })
    edits.cancel(started.value.id)
    await vi.waitFor(() => expect(jobs.get(started.value.id)!.status).toBe('cancelled'), { interval: 5 })
    expect(readdirSync(temp)).toEqual([])
    expect(readdirSync(dir).filter((n) => n.endsWith('.srt'))).toEqual([])
  })

  it('eksik DLL çıkış kodu engine_missing olur', async () => {
    fake.exit = 0xc0000135
    const { srt } = world()
    expect((await srt()).error?.code).toBe('engine_missing')
  })
})

describe('whisper dosyaları', () => {
  it('eksikse yalnız yazıya çevirme engine_missing verir', () => {
    const bundled = tempDir()
    for (const name of ['yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe']) writeFileSync(join(bundled, name), 'x')
    const engines = new Engines({ user: tempDir(), bundled, temp: tempDir() })
    expect(engines.paths().ffmpeg).toBe(join(bundled, 'ffmpeg.exe'))
    expect(() => engines.whisper()).toThrow('whisper')
    const dir = join(bundled, 'whisper')
    mkdirSync(dir)
    for (const name of ['whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu-x64.dll', 'model.bin', 'model.preset', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']) writeFileSync(join(dir, name), 'small\n')
    expect(engines.whisper()).toEqual({ cli: join(dir, 'whisper-cli.exe'), model: join(dir, 'model.bin'), preset: 'small' })
  })
})
