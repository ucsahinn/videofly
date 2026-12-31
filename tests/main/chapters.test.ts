import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditJob } from '@shared/types'
import { Edits } from '../../src/main/edits'
import type { RunOptions, RunResult } from '../../src/main/engine/run'
import { tempDir } from './helpers'

const fake = vi.hoisted(() => ({
  chapters: [] as { start_time: string; end_time: string; tags?: { title: string } }[],
  encodes: [] as { args: string[]; finish: (code: number) => void }[]
}))
vi.mock('../../src/main/engine/run', () => ({
  run: (file: string, args: string[], options: RunOptions = {}): Promise<RunResult> => {
    if (file === 'ffprobe') {
      const json = { format: { duration: '600' }, chapters: fake.chapters, streams: [{ codec_type: 'video', width: 1280, height: 720 }, { codec_type: 'audio' }] }
      return Promise.resolve({ code: 0, stdout: JSON.stringify(json), stderr: '' })
    }
    return new Promise((resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      fake.encodes.push({
        args,
        finish: (code) => {
          writeFileSync(args.at(-1)!, 'cikti')
          resolve({ code, stdout: '', stderr: 'Conversion failed!' })
        }
      })
    })
  }
}))

const chapter = (start: number, end: number, title?: string) => ({ start_time: String(start), end_time: String(end), ...(title && { tags: { title } }) })
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 5000, interval: 5 })

describe('bölümlere ayırma', () => {
  let dir: string
  let file: string
  let jobs: EditJob[]
  let edits: Edits
  const folder = () => join(dir, 'Konser (bölümler)')
  const finish = async (n: number, code = 0) => {
    await until(() => fake.encodes.length > n)
    fake.encodes[n]!.finish(code)
  }

  beforeEach(() => {
    dir = tempDir()
    file = join(dir, 'Konser.mp4')
    writeFileSync(file, 'x')
    fake.encodes.length = 0
    fake.chapters = [chapter(0, 100, 'Giriş: açılış/1'), chapter(100, 600)]
    jobs = []
    edits = new Edits({
      item: () => ({ filePath: file, title: 'Konser', status: 'done' }),
      engines: { paths: () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }), env: () => ({}) } as never,
      temp: join(dir, 'tmp'), language: () => 'tr', emit: (e) => void (e.type === 'edit' && jobs.push(e.job)), show: () => undefined, log: () => undefined
    })
  })

  it('her bölüm numaralı dosya olur; ilerleme bütüne göre, filePath klasördür', async () => {
    expect((await edits.splitChapters('a', 'mp4')).ok).toBe(true)
    await finish(0)
    await finish(1)
    await until(() => jobs.at(-1)!.status === 'done')
    expect(jobs.at(-1)!.filePath).toBe(folder())
    expect(readdirSync(folder()).sort()).toEqual(['01 Giriş - açılış - 1.mp4', '02 Bölüm 2.mp4'])
    expect(fake.encodes[1]!.args.join(' ')).toContain('-ss 100.000 -t 500.000')
    // Var olan klasöre dokunulmaz.
    await edits.splitChapters('a', 'mp3')
    await finish(2)
    await finish(3)
    await until(() => jobs.at(-1)!.status === 'done')
    expect(jobs.at(-1)!.filePath).not.toBe(folder())
    expect(readdirSync(folder())).toHaveLength(2)
  })

  it('iptal ve hata yalnız bu işin yazdıklarını siler', async () => {
    const started = await edits.splitChapters('a', 'mp4')
    await finish(0)
    await until(() => fake.encodes.length === 2)
    if (started.ok) edits.cancel(started.value.id)
    await until(() => jobs.at(-1)!.status === 'cancelled')
    expect(existsSync(folder())).toBe(false)

    await edits.splitChapters('a', 'mp4')
    await finish(2)
    await until(() => fake.encodes.length === 4)
    writeFileSync(join(folder(), 'benim.txt'), 'x')
    fake.encodes[3]!.finish(1)
    await until(() => jobs.at(-1)!.status === 'error')
    expect(readdirSync(folder())).toEqual(['benim.txt'])
    expect(existsSync(file)).toBe(true)
  })

  it('kapanışta yarım klasör kalmaz', async () => {
    await edits.splitChapters('a', 'mp4')
    await finish(0)
    await until(() => fake.encodes.length === 2)
    edits.shutdown()
    expect(existsSync(folder())).toBe(false)
    await until(() => readdirSync(join(dir, 'tmp')).length === 0)
  })

  it('bölüm yoksa unavailable, çıktı türü doğrulanır, en çok 200', async () => {
    expect(await edits.splitChapters('a', 'gif')).toMatchObject({ ok: false })
    fake.chapters = []
    expect(await edits.splitChapters('a', 'mp4')).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    fake.chapters = Array.from({ length: 250 }, (_, i) => chapter(i, i + 1))
    await edits.splitChapters('a', 'mp4')
    for (let i = 0; i < 200; i++) await finish(i)
    await until(() => jobs.at(-1)!.status === 'done')
    expect(readdirSync(folder())).toHaveLength(200)
    expect(readdirSync(folder())).toContain('001 Bölüm 1.mp4')
  }, 60_000)
})
