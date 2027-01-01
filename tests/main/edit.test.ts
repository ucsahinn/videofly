import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppEvent, EditJob } from '@shared/types'
import { Edits, parseEditRequest } from '../../src/main/edits'
import {
  decodeText, editError, encodeArgs, filterGraph, findSidecars, isSilenceLine, keepRanges, outFraction, parseSilences, parseSource, pickSubtitle,
  plainSrt, uniqueSrt, selectExpr, snapRanges, subtitleFilter, verticalFilter, type Plan, type SourceInfo
} from '../../src/main/engine/edit'
import type { RunOptions, RunResult } from '../../src/main/engine/run'
import { tempDir } from './helpers'

/** FFmpeg yerine: kodlama çağrıları test bitirene (ya da iptale) kadar bekler. */
const fake = vi.hoisted(() => ({ encodes: [] as { args: string[]; finish: (code: number, stderr?: string) => void }[] }))
vi.mock('../../src/main/engine/run', () => ({
  run: (file: string, args: string[], options: RunOptions = {}): Promise<RunResult> => {
    if (file === 'ffprobe') {
      const json = { format: { duration: '10' }, streams: [{ codec_type: 'video', width: 1280, height: 720, avg_frame_rate: '30/1' }, { codec_type: 'audio' }] }
      return Promise.resolve({ code: 0, stdout: JSON.stringify(json), stderr: '' })
    }
    return new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      fake.encodes.push({
        args,
        finish: (code, stderr = '') => {
          writeFileSync(args.at(-1)!, 'cikti')
          resolve({ code, stdout: '', stderr })
        }
      })
    })
  }
}))

const source: SourceInfo = { duration: 10, hasAudio: true, video: { width: 1920, height: 1080, rate: '30/1', fps: 30 }, subtitles: [], chapters: [] }
const plan: Plan = { input: 'in.mp4', output: 'out.mp4', format: 'mp4', source }

describe('düzenleme kurucuları', () => {
  it('dikey yerleşim ve altyazı süzgeci', () => {
    expect(verticalFilter({ mode: 'blur', position: 0.5 })).toContain('overlay=(W-w)/2:(H-h)/2')
    expect(verticalFilter({ mode: 'crop', position: 1 })).toContain("x='(iw-ow)*1.0000'")
    expect(subtitleFilter('subs.srt', true, 0)).toContain('subtitles=f=subs.srt')
    expect(subtitleFilter('subs.srt', false, 5)).toMatch(/^setpts=PTS\+5\.000\/TB,subtitles=.*,setpts=PTS-5\.000\/TB$/)
  })

  it('sıra: altyazı, sonra kesim; kesit giriş tarafında', () => {
    const { graph, maps } = filterGraph({ ...plan, clip: { start: 2, end: 8 }, subtitle: 'subs.srt', keep: [{ start: 0, end: 1 }, { start: 3, end: 4 }], loudness: true })
    expect(graph.indexOf('subtitles=')).toBeLessThan(graph.indexOf("select='"))
    expect(graph).toContain('loudnorm=I=-14:TP=-1.5')
    expect(maps).toEqual(['-map', '[v]', '-map', '[a]'])
    const args = encodeArgs({ ...plan, clip: { start: 2, end: 8 } }, 'graph.txt', maps)
    expect(args.join(' ')).toContain('-ss 2.000 -t 6.000')
    expect(args.join(' ')).toContain('-c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p')
    expect(args.join(' ')).toContain('-c:a aac -aac_coder fast -b:a 192k -movflags +faststart')
    expect(args.at(-1)).toBe('out.mp4')
  })

  it('mp3 görüntüsüz, gif sessiz; ses akışı yoksa ses süzgeci kurulmaz', () => {
    expect(filterGraph({ ...plan, format: 'mp3' }).maps).toEqual(['-map', '[a]'])
    const gif = filterGraph({ ...plan, format: 'gif' })
    expect(gif.maps).toEqual(['-map', '[v]'])
    expect(gif.graph).toContain('trim=duration=15')
    expect(gif.graph).toContain('paletteuse')
    expect(filterGraph({ ...plan, source: { ...source, hasAudio: false }, loudness: true }).maps).toEqual(['-map', '[v]'])
  })

  it('sessizlikleri okuyup payla tutulacak aralıklara çevirir', () => {
    const log = [
      '[silencedetect @ 0] silence_start: -0.01', '[silencedetect @ 0] silence_end: 1 | silence_duration: 1.01',
      '[silencedetect @ 0] silence_start: 4', '[silencedetect @ 0] silence_end: 6 | silence_duration: 2',
      '[silencedetect @ 0] silence_start: 9'
    ].join('\n')
    const silences = parseSilences(log, 10)
    // Dosya açıklamasındaki benzer metin süzgeç çıktısı sayılmaz.
    expect(isSilenceLine('                    : silence_start: 20')).toBe(false)
    expect(isSilenceLine('[Parsed_silencedetect_0 @ 0000021c] silence_start: 0.99')).toBe(true)
    expect(silences).toEqual([{ start: 0, end: 1 }, { start: 4, end: 6 }, { start: 9, end: 10 }])
    expect(keepRanges(silences, 10)).toEqual([{ start: 0.85, end: 4.15 }, { start: 5.85, end: 9.15 }])
    expect(keepRanges([], 10)).toEqual([{ start: 0, end: 10 }])
    expect(keepRanges([{ start: 0, end: 10 }], 10)).toEqual([])
    expect(snapRanges([{ start: 0.01, end: 1.02 }, { start: 1.01, end: 2 }], 10)).toEqual([{ start: 0, end: 2 }])
    expect(selectExpr([{ start: 0, end: 1 }, { start: 2, end: 3 }], 0)).toBe(
      'if(lt(t,2.0000),gte(t,0.0000)*lt(t,1.0000),gte(t,2.0000)*lt(t,3.0000))'
    )
  })

  it('ilerleme, hata kodu, döndürme ve resim altyazısı', () => {
    expect(outFraction('out_time_us=5000000', 10)).toBe(0.5)
    expect(outFraction('out_time_us=N/A', 10)).toBeUndefined()
    expect(editError('av_interleaved_write_frame(): No space left on device\nConversion failed!').code).toBe('disk_full')
    expect(editError('out.mp4: Permission denied\nx').code).toBe('file_access')
    expect(editError('Conversion failed!').code).toBe('unknown')
    const probed = parseSource(JSON.stringify({ streams: [
      { codec_type: 'video', width: 320, height: 180, side_data_list: [{ rotation: -90 }] },
      { codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle' },
      { codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'tur' } }
    ] }), 'a.mkv')
    expect(probed.video).toMatchObject({ width: 180, height: 320 })
    expect(probed.subtitles).toEqual([{ index: 1, lang: 'tur' }])
  })

  it('altyazıyı seçer, çözer ve sadeleştirir', () => {
    const names = ['a.en.vtt', 'a.srt', 'a.tr.srt', 'a.part.mp4', 'ab.srt', 'a.not a lang.srt']
    const found = findSidecars(join('k', 'a.mp4'), 'tr', () => names)
    expect(found.map((s) => s.lang)).toEqual(['tr', undefined, 'en'])
    expect(findSidecars(join('k', 'a.mp4'), 'en', () => names)[0]!.lang).toBe('en')
    expect(pickSubtitle([{ path: 'x.en.srt', lang: 'en' }], [{ index: 0, lang: 'tur' }], 'tr')).toEqual({ stream: 0 })
    expect(pickSubtitle([], [], 'tr')).toBeUndefined()
    expect(decodeText(Uint8Array.from([0xf0, 0xfe, 0xfd, 0xdd]), 'tr')).toBe('ğşıİ')
    const cue = (n: number, at: string, body: string) => `${n}\n00:00:0${at} --> 00:00:09,000\n${body}`
    expect(uniqueSrt([cue(1, '1,000', 'a\u200b b'), cue(2, '1,100', 'a b'), cue(3, '5,000', 'a b'), cue(4, '6,000', '\u200b')].join('\n\n')))
      .toBe(`${cue(1, '1,000', 'a b')}\n\n${cue(2, '5,000', 'a b')}\n`)
    // FFmpeg dosyayı içeriğinden tanır: saatin önündeki ve metindeki işaretleme listeye dönüşemez.
    const hostile = uniqueSrt(`<MPD\nprofiles="x">\n${cue(1, '1,000', 'bir <MPD\n<BaseURL\n>x 1 < 2')}`)
    expect(hostile).toBe(`${cue(1, '1,000', 'bir ‹MPD\n‹BaseURL\n>x 1 < 2')}\n`)
    expect(plainSrt('<font size="90"><i>a</i></font> {\\an8}b 1 < 2')).toBe('a b 1 < 2')
  })

  it('isteği doğrular', () => {
    expect(parseEditRequest({ id: 'a', output: 'mp4', loudness: false, extra: 1 })).toEqual({ id: 'a', output: 'mp4' })
    for (const bad of [
      null, [], { output: 'mp4' }, { id: 'a', output: 'exe' }, { id: 'a', output: 'mp4', clip: { start: 5, end: 5 } },
      { id: 'a', output: 'mp4', clip: { start: -1, end: 5 } }, { id: 'a', output: 'mp4', clip: { start: 0, end: Infinity } },
      { id: 'a', output: 'mp4', vertical: { mode: 'zoom', position: 0 } }, { id: 'a', output: 'mp4', vertical: { mode: 'crop', position: 2 } },
      { id: 'a', output: 'mp4', cutSilence: 'yes' }
    ]) expect(() => parseEditRequest(bad)).toThrow('invalid request')
  })
})

describe('düzenleme sırası', () => {
  const events: EditJob[] = []
  let edits: Edits
  let dir: string

  beforeEach(() => {
    fake.encodes.length = 0
    events.length = 0
    dir = tempDir()
    const file = join(dir, 'video.mp4')
    writeFileSync(file, 'ozgun')
    edits = new Edits({
      item: (id) => (id === 'a' ? { filePath: file, title: 'Video', status: 'done' } : id === 'gone' ? { filePath: join(dir, 'yok.mp4'), title: 'x', status: 'done' } : undefined),
      engines: { paths: () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }), env: () => ({}) } as never,
      temp: join(dir, 'tmp'),
      language: () => 'en',
      emit: (e: AppEvent) => void (e.type === 'edit' && events.push(e.job)),
      show: () => undefined,
      log: () => undefined
    })
  })

  // Bütün testler birlikte koşarken disk işleri varsayılan 1 saniyeyi aşabiliyor.
  const WAIT = { timeout: 5000 }
  const start = async (): Promise<string> => {
    const result = await edits.edit({ id: 'a', output: 'mp4', vertical: { mode: 'blur', position: 0 } })
    if (!result.ok) throw new Error(result.error.detail)
    return result.value.id
  }
  const last = (id: string): EditJob | undefined => events.findLast((j) => j.id === id)
  const encodes = (n: number) => vi.waitFor(() => expect(fake.encodes).toHaveLength(n), WAIT)

  it('olmayan öğe ve silinmiş dosya reddedilir', async () => {
    expect(await edits.edit({ id: 'yok', output: 'mp4' })).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(await edits.edit({ id: 'gone', output: 'mp4' })).toMatchObject({ ok: false, error: { code: 'file_missing' } })
    expect(await edits.edit({ id: 'a', output: 'mp4', burnSubtitles: true })).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(await edits.info('a')).toMatchObject({ ok: true, value: { duration: 10, hasSubtitles: false } })
  })

  it('aynı anda bir iş çalışır; bekleyen iptal edilir, biten gösterilir', async () => {
    const [first, second, third] = [await start(), await start(), await start()]
    await encodes(1)
    edits.cancel(second)
    expect(last(second)!.status).toBe('cancelled')
    fake.encodes[0]!.finish(0)
    await encodes(2)
    expect(last(first)).toMatchObject({ status: 'done', filePath: join(dir, 'video (vertical).mp4') })
    expect(edits.showResult(first).ok).toBe(true)
    expect(edits.showResult(second).ok).toBe(false)
    fake.encodes[1]!.finish(1, 'No space left on device')
    await vi.waitFor(() => expect(last(third)).toMatchObject({ status: 'error', error: { code: 'disk_full' } }), WAIT)
  })

  it('kaldırılan satırın süren ve bekleyen işleri durur', async () => {
    const [first, second] = [await start(), await start()]
    await encodes(1)
    await edits.drop(['başka'])
    expect(last(first)!.status).toBe('running')
    const dropped = edits.drop(['a'])
    fake.encodes[0]!.finish(1)
    await dropped
    expect([last(first)!.status, last(second)!.status]).toEqual(['cancelled', 'cancelled'])
    expect(fake.encodes).toHaveLength(1)
  })

  it('çalışan iptal edilince sıradaki başlar; kapanışta yenisi başlamaz', async () => {
    const [first, second] = [await start(), await start()]
    await encodes(1)
    edits.cancel(first)
    await encodes(2)
    expect(last(first)!.status).toBe('cancelled')
    await start()
    edits.shutdown()
    await new Promise((done) => setTimeout(done, 50))
    expect(fake.encodes).toHaveLength(2)
    expect(last(second)!.status).toBe('running')
    expect(await edits.edit({ id: 'a', output: 'mp4' })).toMatchObject({ ok: false })
    await vi.waitFor(() => expect(readdirSync(join(dir, 'tmp'))).toEqual([]), WAIT)
  })
})
