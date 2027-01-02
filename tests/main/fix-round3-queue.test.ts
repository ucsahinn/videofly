import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setup } from './helpers'

const engine = vi.hoisted(() => ({ jobs: [] as any[] }))

vi.mock('../../src/main/engine/download', async (original) => ({
  ...(await original<object>()),
  removeWorkDir: async () => undefined,
  download: (_e: unknown, job: any) => new Promise((resolve) => {
    engine.jobs.push({
      job,
      done: () => {
        mkdirSync(job.folder, { recursive: true })
        const file = join(job.folder, `${job.id}.mp4`)
        writeFileSync(file, 'x')
        resolve({ files: [file], extras: [], media: {}, bytes: 1, warnings: [] })
      }
    })
  })
}))

vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_e: unknown, options: { target: string }) => ({ id: options.target.slice(-7), title: 'Video', duration: 10 })
}))

afterEach(() => {
  vi.useRealTimers()
  engine.jobs.length = 0
})

const clock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: 1_800_000_000_000 })
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const HOUR = 60 * 60_000
const url = (n: number) => `https://www.youtube.com/watch?v=vid000${n}`

describe('saat geri alınınca', () => {
  it('grup videoları saatlerce beklemez', async () => {
    clock()
    const { queue, store, dir } = setup({ pacing: { batchMs: [500, 2_000], botRetryMs: 60_000, botDelayMs: 5_000, netPollMs: 5_000 } })
    queue.addEntries(
      [1, 2, 3].map((n) => ({ id: `vid000${n}`, url: url(n), title: `V${n}`, alreadyDownloaded: false })),
      { preset: store.state.settings.preset, folder: dir, group: { id: 'g', title: 'Liste', kind: 'playlist', url: 'https://www.youtube.com/playlist?list=PL1' } }
    )
    await wait()
    vi.setSystemTime(Date.now() - HOUR)
    for (let i = 0; i < 10; i++) {
      engine.jobs.splice(0).forEach((j) => j.done())
      await wait(2_000)
    }
    expect(queue.list().map((i) => i.status)).toEqual(['done', 'done', 'done'])
  })

  it('ilerleme çubuğu donmaz', async () => {
    clock()
    const { queue, events } = setup()
    queue.add({ text: url(1), allowDuplicate: false })
    await wait()
    const progress = (fraction: number) => engine.jobs[0].job.onProgress({ fraction, bytesDone: 1, bytesTotal: 10, speed: 1, eta: 1 })
    progress(0.1)
    await wait(300)
    vi.setSystemTime(Date.now() - HOUR)
    progress(0.6)
    await wait(1_000)
    const last = events.filter((e) => e.type === 'download').at(-1)
    expect(last?.type === 'download' && last.item.progress).toBe(0.6)
  })
})

it('dosyası silinmiş biten satır yeniden indirilince "indirme sonrası" düzenleme de yeniden çalışır', async () => {
  clock()
  const after = vi.fn(async () => undefined)
  const { queue } = setup({ after })
  queue.add({ text: url(1), allowDuplicate: false, then: { output: 'mp4', loudness: true } })
  await wait()
  engine.jobs.shift().done()
  await wait()
  expect(after).toHaveBeenCalledTimes(1)
  const row = queue.list()[0]!
  rmSync(row.filePath!)
  queue.retry([row.id])
  await wait()
  engine.jobs.shift().done()
  await wait()
  expect(queue.list()[0]!.status).toBe('done')
  expect(after).toHaveBeenCalledTimes(2)
})

it('kaldırma iki kez istenince ikincinin silme hatası satırı arayüze geri getirmez', async () => {
  clock()
  const stops: (() => void)[] = []
  const { queue, events } = setup({
    dropEdits: () => new Promise<void>((done) => stops.push(done)),
    trash: async () => { throw new Error('kilitli') }
  })
  queue.add({ text: url(1), allowDuplicate: false })
  await wait()
  engine.jobs.shift().done()
  await wait()
  const { id } = queue.list()[0]!
  const first = queue.remove([id], false)
  const second = queue.remove([id], true)
  stops[0]!()
  await first
  stops[1]!()
  await second
  const removed = events.findIndex((e) => e.type === 'download-removed')
  expect(events.slice(removed + 1).filter((e) => e.type === 'download')).toEqual([])
})
