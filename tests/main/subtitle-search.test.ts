/** Gerçek FFmpeg ile gömülü altyazı araması ve bölümlere ayırma; motor yoksa atlanır. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { EditJob } from '@shared/types'
import { Edits } from '../../src/main/edits'
import { Engines } from '../../src/main/engine/paths'
import { parseCues, SubtitleSearch } from '../../src/main/subtitle-search'
import { tempDir } from './helpers'

const bin = resolve('resources/bin')
const ready = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp/yt-dlp.exe', 'deno.exe'].every((n) => existsSync(join(bin, n)))
const make = (...args: string[]): void => void execFileSync(join(bin, 'ffmpeg.exe'), ['-y', '-v', 'error', ...args], { windowsHide: true })
const srt = (...cues: [number, number, string][]) => cues.map(([a, b, t], i) => `${i + 1}\n00:00:0${a},000 --> 00:00:0${b},000\n${t}\n`).join('\n')

describe('altyazı ayrıştırma', () => {
  it('kayan otomatik altyazıyı tekilleştirir', () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n \nmerhaba<00:00:01.500><c> dünya</c>\n\n00:00:03.000 --> 00:00:03.010\nmerhaba dünya\n \n\n00:00:03.010 --> 00:00:05.000\nmerhaba dünya\nikinci satır\n'
    expect(parseCues(vtt, '.vtt')).toEqual([{ start: 1, text: 'merhaba dünya' }, { start: 3.01, text: 'ikinci satır' }])
    // Milyonlarca satırlık iki blok uygulamayı kilitlemez.
    const rows = (n: number) => Array.from({ length: 200_000 }, (_, i) => `${n}${i}`).join('\n')
    const began = Date.now()
    parseCues(`00:01.000 --> 00:02.000\n${rows(1)}\n\n00:02.000 --> 00:03.000\n${rows(2)}\n`, '.vtt')
    expect(Date.now() - began).toBeLessThan(5000)
    expect(parseCues('Dialogue: 0,0:01:02.50,0:01:03.00,Default,,0,0,0,,{\\i1}bir, iki\\Nüç', '.ass')).toEqual([{ start: 62.5, text: 'bir, iki üç' }])
  })
})

describe.skipIf(!ready)('altyazı araması (gerçek FFmpeg)', () => {
  const engines = () => new Engines({ user: join(tempDir(), 'yok'), bundled: bin, temp: tempDir() })

  it('gömülü ve yandaki altyazıda bulur, önbelleği kullanır ve eskileri siler', async () => {
    const dir = tempDir()
    const cache = join(dir, 'onbellek')
    const text = join(dir, 'kaynak.srt')
    writeFileSync(text, srt([0, 1, 'İstanbul ışıkları'], [1, 2, 'başka satır']))
    const embedded = join(dir, 'Gömülü [x].mkv')
    make('-f', 'lavfi', '-i', 'sine=duration=3', '-i', text, '-map', '0:a', '-map', '1', '-c:a', 'aac', '-c:s', 'srt', embedded)
    rmSync(text)
    const side = join(dir, 'Yan.mp3')
    make('-f', 'lavfi', '-i', 'sine=duration=1', side)
    writeFileSync(join(dir, 'Yan.tr.srt'), srt([0, 1, 'istanbul akşamı']))
    const items = [
      { id: 'e', title: 'E', status: 'done', filePath: embedded, createdAt: 1 },
      { id: 's', title: 'S', status: 'done', filePath: side, createdAt: 2 },
      { id: 'y', title: 'Y', status: 'done', filePath: join(dir, 'yok.mp4'), createdAt: 3 }
    ]
    const log = vi.fn()
    const search = new SubtitleSearch({ items: () => items, engines: engines(), cache, language: () => 'tr', log })
    expect(await search.search('i')).toEqual({ ok: true, value: [] })
    const found = await search.search('ISTANBUL')
    expect(found.ok && found.value.map((h) => [h.downloadId, h.start, h.text])).toEqual([['s', 0, 'istanbul akşamı'], ['e', 0, 'İstanbul ışıkları']])
    expect(log).not.toHaveBeenCalled()
    expect(readdirSync(cache)).toHaveLength(2)
    expect(await search.search('istanbul')).toEqual(found)

    const [old, next] = [search.search('başka'), search.search('başka satır')]
    expect(await old).toMatchObject({ ok: false, error: { detail: 'aborted' } })
    expect((await next)).toMatchObject({ ok: true })

    items.splice(0, 1)
    await search.search('istanbul')
    expect(readdirSync(cache)).toHaveLength(1)
  }, 30_000)

  it('200 sonuçta durur', async () => {
    const dir = tempDir()
    const file = join(dir, 'a.mp3')
    writeFileSync(file, 'x')
    writeFileSync(join(dir, 'a.srt'), Array.from({ length: 300 }, (_, i) => `${i + 1}\n00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')},000 --> 00:59:00,000\nsatır ${i}\n`).join('\n'))
    const search = new SubtitleSearch({ items: () => [{ id: 'a', title: 'a', status: 'done', filePath: file, createdAt: 1 }], engines: engines(), cache: join(dir, 'c'), language: () => 'tr', log: () => undefined })
    const found = await search.search('satır')
    expect(found.ok && found.value).toHaveLength(200)
  })

  it('bölümleri gerçek dosyalara ayırır', async () => {
    const dir = tempDir()
    const meta = join(dir, 'meta.txt')
    writeFileSync(meta, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=Bir\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=3000\ntitle=İki\n')
    const file = join(dir, 'Uzun.mp4')
    make('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=duration=3', '-i', meta, '-map_metadata', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', file)
    let job: EditJob | undefined
    const edits = new Edits({
      item: () => ({ filePath: file, title: 'Uzun', status: 'done' }), engines: engines(), temp: join(dir, 'tmp'), language: () => 'en',
      emit: (e) => void (e.type === 'edit' && (job = e.job)), show: () => undefined, log: () => undefined
    })
    expect((await edits.splitChapters('a', 'mp4')).ok).toBe(true)
    await vi.waitFor(() => expect(job!.status).not.toBe('running'), { timeout: 30_000 })
    expect(job!.status).toBe('done')
    expect(readdirSync(join(dir, 'Uzun (chapters)'))).toEqual(['01 Bir.mp4', '02 İki.mp4'])
    const duration = execFileSync(join(bin, 'ffprobe.exe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'Uzun (chapters)', '02 İki.mp4')], { encoding: 'utf8' })
    expect(Number(duration)).toBeCloseTo(2, 0)
  }, 60_000)
})
