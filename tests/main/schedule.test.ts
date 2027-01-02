import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composeName, freeBaseName } from '../../src/main/lib/filenames'
import { Queue } from '../../src/main/queue'
import { defaultSettings } from '../../src/main/settings'
import { Store, toPublic } from '../../src/main/store'
import { record, setup } from './helpers'

const pending = vi.hoisted(() => ({ on: false }))
const jobs = vi.hoisted(() => [] as { id: string; title: string; naming: Record<string, unknown> }[])
vi.mock('../../src/main/engine/download', async (original) => ({
  ...(await original<typeof import('../../src/main/engine/download')>()),
  download: async (_engines: unknown, job: (typeof jobs)[number] & { signal: AbortSignal }) => {
    jobs.push(job)
    return new Promise((_, reject) => job.signal.addEventListener('abort', () => reject(new Error('aborted'))))
  }
}))
vi.mock('../../src/main/engine/ytdlp', () => ({ query: async () => ({ title: 'Video', duration: 5, ...(pending.on && { live_status: 'is_upcoming' }) }) }))

const NOW = new Date('2027-01-01T12:00:00Z').getTime()
const MIN = 60_000
const DAY = 24 * 60 * MIN
const url = (n: number) => `https://vimeo.com/${1000 + n}`
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  jobs.length = 0
})
afterEach(() => {
  vi.useRealTimers()
})

describe('saatli indirme', () => {
  it('başlamamış prömiyer saatini bekler, saatinde iner; saatsizse nedeni yazar', async () => {
    pending.on = true
    const { queue, store } = setup()
    queue.add({ text: url(1), startAt: NOW + 5 * MIN })
    queue.add({ text: url(2) })
    await wait()
    const find = (n: number) => store.state.downloads.find((d) => d.url === url(n))!
    expect(find(1)).toMatchObject({ status: 'queued', title: 'Video', startAt: NOW + 5 * MIN })
    expect(find(1).error).toBeUndefined()
    expect(find(2)).toMatchObject({ status: 'error', error: { code: 'not_started' } })
    pending.on = false
    await wait(5 * MIN + 1000)
    expect(jobs).toHaveLength(1)
  })

  it('inceler, saatine kadar bekler, saatinde başlar', async () => {
    const { queue, store, events } = setup()
    queue.add({ text: url(1), startAt: NOW + 5 * MIN })
    await wait()
    const item = store.state.downloads[0]!
    expect(item).toMatchObject({ status: 'queued', title: 'Video', startAt: NOW + 5 * MIN })
    expect(toPublic(item).startAt).toBe(NOW + 5 * MIN)
    // "Bitince kapat" saatli bekleyeni iş sayar.
    expect(queue.busy()).toBe(true)
    await wait(5 * MIN - 1)
    expect(jobs).toHaveLength(0)
    await wait(1)
    expect(jobs).toHaveLength(1)
    expect(item.startAt).toBeUndefined()
    const last = events.filter((e) => e.type === 'download').at(-1)
    expect(last?.type === 'download' && last.item.startAt).toBeUndefined()
  })

  it('null hemen başlatır; duraklatılan saat verilince sıraya döner; süren iş değişmez', async () => {
    const { queue, store } = setup()
    const [id] = queue.add({ text: url(1), startAt: NOW + DAY }).added
    await wait()
    await queue.pause([id!])
    queue.schedule([id!], NOW + 10 * MIN)
    expect(store.state.downloads[0]).toMatchObject({ status: 'queued', startAt: NOW + 10 * MIN })
    queue.schedule([id!], null)
    await wait()
    expect(jobs).toHaveLength(1)
    queue.schedule([id!], NOW + DAY)
    expect(store.state.downloads[0]!.startAt).toBeUndefined()
    expect(store.state.downloads[0]!.status).toBe('downloading')
  })

  it('biten ve hatalı satıra saat verilmez', () => {
    const { queue, store } = setup()
    store.state.downloads.push(record(), record({ id: 'b1', status: 'error' }))
    queue.schedule(['a1', 'b1'], NOW + DAY)
    expect(store.state.downloads.map((d) => [d.status, d.startAt])).toEqual([['done', undefined], ['error', undefined]])
  })

  it('saatinden önce ağ yüzünden düşen iş saatinde yeniden denenir', async () => {
    const { queue, store } = setup()
    queue.add({ text: url(1), startAt: NOW + 5 * MIN })
    await wait()
    const item = store.state.downloads[0]!
    Object.assign(item, { status: 'error', error: { code: 'network', detail: '' }, attempts: 4 })
    await wait(5 * MIN)
    expect(jobs).toHaveLength(1)
    expect(item.error).toBeUndefined()
  })

  it('bekleyen saatli satır yuva tutmaz', async () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 1
    queue.add({ text: url(1), startAt: NOW + DAY })
    const [second] = queue.add({ text: url(2) }).added
    await wait()
    expect(jobs.map((j) => j.id)).toEqual([second])
  })

  it('24,8 günden uzak saat erken başlatmaz; uykudan uyanınca en geç bir dakikada başlar', async () => {
    const { queue } = setup()
    queue.add({ text: url(1), startAt: NOW + 30 * DAY })
    await wait(10 * MIN)
    expect(jobs).toHaveLength(0)
    // Uykuda zamanlayıcı ilerlemez, yalnız duvar saati atlar.
    vi.setSystemTime(NOW + 31 * DAY)
    await wait(MIN)
    expect(jobs).toHaveLength(1)
  })

  it.each([NOW + 999, NOW + 30 * DAY + 1, NOW - MIN, Number.NaN, Infinity, 'yarın'])('geçersiz saat yok sayılır: %s', async (startAt) => {
    const { queue, store } = setup()
    const [id] = queue.add({ text: url(1), startAt: startAt as number }).added
    await wait()
    expect(store.state.downloads[0]!.startAt).toBeUndefined()
    expect(jobs).toHaveLength(1)
    await queue.pause([id!])
    queue.schedule([id!], startAt as number)
    expect(store.state.downloads[0]!.status).toBe('paused')
  })

  it('yeniden açılışta saat ve ad korunur; kapalıyken geçen saat hemen başlar', async () => {
    const first = setup()
    first.queue.add({ text: url(1), startAt: NOW + 10 * MIN, fileTitle: 'Benim' })
    first.queue.add({ text: url(2), startAt: NOW + 2 * DAY })
    await wait()
    first.queue.shutdown()
    first.store.flush()
    await wait(DAY)
    expect(jobs).toHaveLength(0)
    const store = new Store(join(first.dir, 'state.json'), defaultSettings(first.dir, 'tr'), 60_000)
    expect(store.state.downloads.map((d) => [d.startAt, d.fileTitle])).toEqual([[NOW + 10 * MIN, 'Benim'], [NOW + 2 * DAY, undefined]])
    const queue = new Queue({ ...first.deps, store })
    queue.pump()
    await wait()
    expect(jobs.map((j) => j.title)).toEqual(['Benim'])
    await wait(DAY)
    expect(jobs).toHaveLength(2)
    queue.shutdown()
  })

  it('yakındaki saat için uyanık kalınır; uzaktaki ve duraklatılan için kalınmaz', async () => {
    const { queue, store } = setup()
    queue.add({ text: url(1), startAt: NOW + 13 * 60 * MIN })
    await wait()
    expect(queue.activity()).toMatchObject({ active: 0, awake: false })
    await wait(60 * MIN)
    expect(queue.activity()).toMatchObject({ active: 0, awake: true })
    queue.pause([store.state.downloads[0]!.id])
    expect(queue.activity().awake).toBe(false)
  })

  it('diskteki bozuk saat ve ad atılır', () => {
    const { store, dir } = setup()
    store.state.downloads.push(record({ startAt: 'x' as unknown as number, fileTitle: 5 as unknown as string }), record({ id: 'b1', startAt: NOW + 90 * DAY }))
    store.flush()
    const read = new Store(join(dir, 'state.json'), defaultSettings(dir, 'tr')).state.downloads
    expect(read.map((d) => [d.startAt, d.fileTitle])).toEqual([[undefined, undefined], [undefined, undefined]])
  })

  it('oynatma listesi satırından çıkan videolar saati devralır', async () => {
    const { queue, store } = setup()
    const expand = { folder: 'C:\\v' }
    store.state.downloads.push(record({ id: 'r1', status: 'paused', expand, startAt: NOW + DAY }))
    ;(queue as unknown as { expand: (...a: unknown[]) => void }).expand(store.state.downloads[0], {
      type: 'collection', kind: 'playlist', title: 'L', url: url(9), entries: [{ id: 'e', url: url(3), title: 'E' }]
    }, expand)
    await wait()
    expect(store.state.downloads.map((d) => d.startAt)).toEqual([NOW + DAY])
    expect(jobs).toHaveLength(0)
  })
})

describe('dosya adı', () => {
  it('yalnız tek bağlantıda, temizlenmiş ve 150 karakter; listedeki başlık değişmez', async () => {
    const { queue, store } = setup()
    store.state.settings.fileName = 'channel'
    queue.add({ text: url(1), fileTitle: ` Tatil\u0000\n: 1/2? ${'a'.repeat(200)}` })
    await wait()
    const item = store.state.downloads[0]!
    expect(item.title).toBe('Video')
    expect(item.fileTitle).toHaveLength(150)
    expect(item.fileTitle!.startsWith('Tatil: 1/2? a')).toBe(true)
    const [job] = jobs
    expect(job!.naming).toEqual({ pattern: 'title' })
    const name = freeBaseName({ dir: 'C:\\v', title: composeName(job!.title, job!.naming), suffixes: ['.mp4'], exists: () => false, join })
    expect(name.startsWith('Tatil - 1 - 2 a')).toBe(true)
  })

  it('birden çok bağlantıda ve ada çevrilemeyen metinde yok sayılır', () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    queue.add({ text: `${url(1)}\n${url(2)}`, fileTitle: 'Ad' })
    queue.add({ text: url(3), fileTitle: ' .. ' })
    expect(store.state.downloads.map((d) => d.fileTitle)).toEqual([undefined, undefined, undefined])
  })
})
