import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditSteps, Preset } from '@shared/types'
import { exportData, importData } from '../../src/main/data'
import { Edits } from '../../src/main/edits'
import type { RunOptions, RunResult } from '../../src/main/engine/run'
import { defaultSettings } from '../../src/main/settings'
import { Store, toPublic } from '../../src/main/store'
import { record, setup, tempDir } from './helpers'

const fake = vi.hoisted(() => ({ presets: [] as unknown[], encodes: [] as { args: string[]; finish: () => void }[] }))
vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_engines: unknown, options: { target: string }) => ({
    id: 'aaaaaaaaaaa', title: 'Video', webpage_url: options.target, duration: 10,
    formats: [{ vcodec: 'none', acodec: 'mp4a', language: 'de-DE', language_preference: 10 }]
  })
}))
vi.mock('../../src/main/engine/download', async (original) => ({
  ...(await original<object>()),
  download: async (_engines: unknown, request: { id: string; folder: string; preset: unknown }) => {
    fake.presets.push(request.preset)
    const file = join(tempDir(), `${request.id}.mp4`)
    writeFileSync(file, 'x')
    return { files: [file], extras: [], warnings: ['subtitles'], bytes: 1 }
  }
}))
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
        finish: () => {
          writeFileSync(args.at(-1)!, 'cikti')
          resolve({ code: 0, stdout: '', stderr: '' })
        }
      })
    })
  }
}))

const URL = 'https://www.youtube.com/watch?v=aaaaaaaaaaa'
const steps: EditSteps = { output: 'mp4', vertical: { mode: 'blur', position: 0.5 }, burnSubtitles: true }
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 5000, interval: 5 })

beforeEach(() => {
  fake.presets.length = 0
  fake.encodes.length = 0
})

describe('indirme sonrası düzenleme', () => {
  it('doğrular; altyazıyı yalnız bu indirme için açar; bir kez çalışır ve yeniden başlatmada yinelenmez', async () => {
    const after = vi.fn(async () => undefined)
    const { queue, store, dir } = setup({ after })
    expect(() => queue.add({ text: URL, then: { output: 'exe' } as unknown as EditSteps })).toThrow('invalid request')
    queue.add({ text: URL, then: { ...steps, id: 'başka', extra: 1 } as unknown as EditSteps })
    await until(() => !!store.state.downloads[0]?.thenDone)
    const item = store.state.downloads[0]!
    expect(item.then).toEqual(steps)
    expect(item.preset.subtitles.enabled).toBe(false)
    expect((fake.presets[0] as Preset).subtitles).toEqual({ enabled: true, auto: true, embed: true, langs: ['tr', 'de'] })
    expect(item.status).toBe('done')
    expect(after.mock.calls).toEqual([[item.id, steps]])
    expect(toPublic(item)).not.toHaveProperty('then')
    expect(toPublic(item).editPending).toBeUndefined()
    expect(toPublic({ ...item, thenDone: undefined }).editPending).toBe(true)
    void queue.resumeThen()
    expect(after).toHaveBeenCalledTimes(1)

    store.save()
    store.flush()
    const again = new Store(join(dir, 'state.json'), defaultSettings(dir, 'tr'))
    expect(again.state.downloads[0]).toMatchObject({ then: steps, thenDone: true })
    const backup = join(dir, 'yedek.json')
    await exportData(store, 'backup', backup)
    expect((await import('node:fs')).readFileSync(backup, 'utf8')).not.toContain('"then')
  })

  it('yarım kalan düzenleme açılışta yeniden denenir; dosyası olmayan beklemede kalır', async () => {
    const after = vi.fn(() => new Promise<void>(() => undefined))
    const { queue, store, dir } = setup({ after })
    const file = join(dir, 'a.mp4')
    writeFileSync(file, 'x')
    store.state.downloads.push(record({ filePath: file, then: steps }), record({ id: 'b2', filePath: join(dir, 'yok.mp4'), then: steps }))
    void queue.resumeThen()
    void queue.resumeThen()
    expect(after.mock.calls).toEqual([['a1', steps]])
    expect(store.state.downloads[0]!.thenDone).toBeUndefined()
  })

  it('açılışta bekleyenler sırayla başlar', async () => {
    const release: (() => void)[] = []
    const after = vi.fn(() => new Promise<void>((done) => release.push(done)))
    const { queue, store, dir } = setup({ after })
    const file = join(dir, 'a.mp4')
    writeFileSync(file, 'x')
    store.state.downloads.push(record({ filePath: file, then: steps }), record({ id: 'b2', filePath: file, then: steps }))
    const all = queue.resumeThen()
    await new Promise((done) => setTimeout(done, 20))
    expect(after).toHaveBeenCalledTimes(1)
    release[0]!()
    await until(() => after.mock.calls.length === 2)
    release[1]!()
    await all
    expect(store.state.downloads.every((d) => d.thenDone)).toBe(true)
  })

  it('kesit bütünün kopyası sayılmaz; yarım işin düzenlemesi yedekte kalır', async () => {
    const { queue, store, dir } = setup()
    store.state.settings.concurrent = 0
    queue.add({ text: URL, clip: { start: 1, end: 4 }, then: steps })
    expect(queue.add({ text: URL }).added).toHaveLength(1)
    expect(queue.add({ text: URL }).duplicates).toHaveLength(1)
    const backup = join(dir, 'yedek2.json')
    await exportData(store, 'backup', backup)
    const other = setup()
    other.store.state.settings.concurrent = 0
    await importData({ store: other.store, queue: other.queue, emit: () => undefined, updateSettings: () => undefined }, backup)
    expect(other.store.state.downloads.map((d) => d.then).filter(Boolean)).toEqual([steps])
  })

  it('farklı düzenlemeyle istenen bağlantı kopya sayılmaz; aynısı ve düzenlemesizi sayılır', () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    const add = (then?: EditSteps) => queue.add({ text: URL, then })
    expect(add().added).toHaveLength(1)
    expect(add(steps).added).toHaveLength(1)
    expect(add(steps).duplicates).toHaveLength(1)
    expect(add().duplicates).toHaveLength(1)
    expect(add({ output: 'mp3' }).added).toHaveLength(1)
    expect(add(steps).duplicates).toHaveLength(1)
  })

  it('altyazısız dosyada gömmeden kodlar; iş bitince çözülür, kapanışta çözülmez', async () => {
    const dir = tempDir()
    const file = join(dir, 'v.mp4')
    writeFileSync(file, 'x')
    const make = () => new Edits({
      item: () => ({ filePath: file, title: 'v', status: 'done' }),
      engines: { paths: () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }), env: () => ({}) } as never,
      temp: join(dir, 'tmp'), language: () => 'tr', emit: () => undefined, show: () => undefined, log: () => undefined
    })
    let settled = false
    const edits = make()
    void edits.after('a', steps).then(() => (settled = true))
    await until(() => fake.encodes.length === 1)
    expect(settled).toBe(false)
    fake.encodes[0]!.finish()
    await until(() => settled)
    expect(existsSync(join(dir, 'v (dikey).mp4'))).toBe(true)

    let closed = false
    const other = make()
    void other.after('a', steps).then(() => (closed = true))
    await until(() => fake.encodes.length === 2)
    other.shutdown()
    await new Promise((done) => setTimeout(done, 100))
    expect(closed).toBe(false)
    await until(() => readdirSync(join(dir, 'tmp')).length === 0)
  })
})
