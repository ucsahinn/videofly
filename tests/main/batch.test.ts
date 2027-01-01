import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportData, importData } from '../../src/main/data'
import { EngineError } from '../../src/main/engine/errors'
import { Store } from '../../src/main/store'
import { record, setup } from './helpers'

const info = vi.hoisted(() => ({ by: (_url: string): unknown => ({}), urls: [] as string[] }))
vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_e: unknown, o: { target: string }) => {
    info.urls.push(o.target)
    // Tek video sorgusu: başlık ve sanatçı listedekiyle aynı.
    const single = /v=video0(\d)$/.exec(o.target)?.[1]
    const out = single ? { id: `video0${single}`, title: `V${single}`, uploader: 'Sanatçı - Topic', duration: 60, formats: [] } : info.by(o.target)
    if (out instanceof Error) throw out
    return out
  }
}))
const jobs = vi.hoisted(() => ({ run: async (_job: Record<string, any>): Promise<any> => new Promise(() => undefined), seen: [] as Record<string, any>[] }))
vi.mock('../../src/main/engine/download', () => ({
  download: (_e: unknown, job: Record<string, any>) => (jobs.seen.push(job), jobs.run(job)),
  removeWorkDir: async () => undefined
}))

const LIST = 'https://www.youtube.com/playlist?list=PL1'
const video = (i: number) => ({ id: `video0${i}`, url: `https://www.youtube.com/watch?v=video0${i}`, title: `V${i}`, uploader: 'Sanatçı - Topic', duration: 60 })
const list = (entries: unknown[], title = 'Album - Liste') => ({ _type: 'playlist', title, entries })
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 2000 })
const fast = { batchMs: [0, 0] as [number, number], botRetryMs: 20, botDelayMs: 1 }

async function chooseRow(ctx: ReturnType<typeof setup>, url = LIST) {
  const [id] = ctx.queue.add({ text: url }).added
  await until(() => ctx.store.state.downloads.find((d) => d.id === id)?.status === 'choose')
  return id!
}

beforeEach(() => {
  info.urls.length = 0
  jobs.seen.length = 0
  jobs.run = async () => new Promise(() => undefined)
})

describe('toplu indirme', () => {
  it('grup, sıra, numara, albüm ve tek site klasörü', async () => {
    const ctx = setup({ pacing: fast })
    ctx.store.state.settings.concurrent = 0
    ctx.store.state.settings.subfolderPerSite = true
    info.by = () => list([video(1), video(2), video(3)])
    const id = await chooseRow(ctx)
    const preset = { ...ctx.store.state.settings.preset, kind: 'audio' as const, audioFormat: 'mp3' as const }
    expect(ctx.queue.chooseEntries(id, { entryIds: ['artık yok'] }).ok).toBe(false)
    expect(ctx.store.state.downloads.find((d) => d.id === id)?.status).toBe('choose')
    const result = ctx.queue.chooseEntries(id, { entryIds: ['video02', 'video03'], preset, numbered: true, asAlbum: true })
    expect(result.ok && result.value.added).toHaveLength(2)
    const items = ctx.store.state.downloads
    expect(items.map((d) => d.groupIndex)).toEqual([1, 2])
    expect(new Set(items.map((d) => d.group!.id)).size).toBe(1)
    const folder = join(ctx.store.state.settings.folder, 'YouTube', 'Album - Liste')
    expect(items[0]!.folder).toBe(folder)
    expect(items[0]!.group).toMatchObject({ title: 'Album - Liste', kind: 'playlist', url: LIST, total: 2, folder })
    ctx.store.state.settings.concurrent = 2
    ctx.queue.pump()
    await until(() => jobs.seen.length === 2)
    expect(jobs.seen[0]).toMatchObject({ title: 'V2', naming: { prefix: '02' }, context: { album: { title: 'Liste', track: 2, total: 3, artist: 'Sanatçı' } } })
  })

  it('biten parçalar m3u8 dosyasına liste sırasıyla yazılır', async () => {
    const ctx = setup({ pacing: fast })
    ctx.store.state.settings.concurrent = 0
    info.by = () => list([video(1), video(2)])
    const id = await chooseRow(ctx)
    const preset = { ...ctx.store.state.settings.preset, kind: 'audio' as const }
    ctx.queue.chooseEntries(id, { entryIds: null, preset, asAlbum: true })
    jobs.run = async (job) => {
      const file = join(job.folder, `${job.title}.mp3`)
      const { mkdirSync } = await import('node:fs')
      mkdirSync(job.folder, { recursive: true })
      // İkinci parça önce biter.
      if (job.title === 'V1') await new Promise((r) => setTimeout(r, 40))
      writeFileSync(file, 'x')
      return { files: [file], extras: [], media: {}, bytes: 1, warnings: [] }
    }
    ctx.store.state.settings.concurrent = 2
    ctx.queue.pump()
    await until(() => ctx.store.state.downloads.every((d) => d.status === 'done'))
    const path = join(ctx.store.state.downloads[0]!.folder, 'Liste.m3u8')
    await vi.waitFor(() => readFileSync(path), { timeout: 3000 })
    expect(readFileSync(path, 'utf8')).toMatch(/V1\.mp3\n#VFTRACK:2\n#EXTINF:60,Sanatçı - V2\nV2\.mp3/)
  })

  it('seçilen oynatma listeleri arka planda kendi grubuna açılır, hata satırda kalır', async () => {
    const ctx = setup({ pacing: fast })
    ctx.store.state.settings.concurrent = 0
    const pl = (n: number) => ({ id: `PL${n}`, url: `https://www.youtube.com/playlist?list=PL${n}`, title: `L${n}` })
    info.by = (url) => {
      if (url.endsWith('/playlists')) return list([pl(7), pl(8)], 'Kanal - Playlists')
      if (url.endsWith('PL7')) return list([video(1), video(2)], 'L7')
      if (url.endsWith('PL8')) return new EngineError('private', 'özel')
      return new EngineError('unknown', 'This channel does not have a tab')
    }
    const id = await chooseRow(ctx, 'https://www.youtube.com/@a/playlists')
    ctx.queue.chooseEntries(id, { entryIds: ['PL7', 'PL8'] })
    await until(() => ctx.store.state.downloads.length === 3 && ctx.store.state.downloads.some((d) => d.status === 'error'))
    const items = ctx.store.state.downloads
    const videos = items.filter((d) => d.group)
    expect(videos.map((d) => [d.group!.title, d.groupIndex, d.group!.total])).toEqual([['L7', 1, 2], ['L7', 2, 2]])
    expect(items.find((d) => d.status === 'error')).toMatchObject({ title: 'L8', error: { code: 'private' } })
  })

  it('bot denetimi bir kez kendiliğinden yeniden denenir, sonra satırda kalır', async () => {
    const ctx = setup({ pacing: fast })
    info.by = () => ({ id: 'video01', title: 'V', formats: [] })
    jobs.run = async () => {
      throw new EngineError('bot_check', 'not a bot')
    }
    const [id] = ctx.queue.add({ text: 'https://www.youtube.com/watch?v=video01' }).added
    await until(() => ctx.store.state.downloads[0]!.status === 'error')
    expect(jobs.seen).toHaveLength(2)
    expect(ctx.store.state.downloads[0]!.error!.code).toBe('bot_check')
    ctx.queue.retry([id!])
    await until(() => jobs.seen.length === 4)
  })

  it('listedeki iş bot denetiminden sonra üç kez, artan arayla denenir', async () => {
    const ctx = setup({ pacing: fast })
    info.by = () => ({ id: 'video01', title: 'V', formats: [] })
    const times: number[] = []
    jobs.run = async () => {
      times.push(Date.now())
      throw new EngineError('bot_check', 'not a bot')
    }
    ctx.store.state.settings.concurrent = 0
    ctx.queue.add({ text: 'https://www.youtube.com/watch?v=video01' })
    const item = ctx.store.state.downloads[0]!
    item.group = { id: 'g', title: 'L' } as typeof item.group
    ctx.store.state.settings.concurrent = 1
    ctx.queue.pump()
    await until(() => item.status === 'error')
    expect(times).toHaveLength(4)
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(95)
    expect(times[3]! - times[2]!).toBeGreaterThanOrEqual(295)
  })

  it('hesap bağlanınca bot beklemesindeki iş hemen sürer', async () => {
    const ctx = setup({ pacing: { ...fast, botRetryMs: 600_000 } })
    info.by = () => ({ id: 'video01', title: 'V', formats: [] })
    jobs.run = async () => {
      if (jobs.seen.length === 1) throw new EngineError('bot_check', 'x')
      return new Promise(() => undefined)
    }
    ctx.queue.add({ text: 'https://www.youtube.com/watch?v=video01' })
    await until(() => ctx.store.state.downloads[0]!.botRetried === 1)
    ctx.queue.unthrottle(['youtube'])
    await until(() => jobs.seen.length === 2)
  })

  it('bot denetimi sırasında sitede aynı anda tek iş yürür', async () => {
    const ctx = setup({ pacing: { ...fast, botRetryMs: 10_000 } })
    ctx.store.state.settings.concurrent = 3
    info.by = () => ({ id: 'video01', title: 'V', formats: [] })
    jobs.run = async () => {
      if (jobs.seen.length === 1) throw new EngineError('bot_check', 'x')
      return new Promise(() => undefined)
    }
    ctx.queue.add({ text: 'https://www.youtube.com/watch?v=video01' })
    await until(() => jobs.seen.length === 1)
    await new Promise((r) => setTimeout(r, 30))
    ctx.queue.add({ text: [2, 3, 4].map((i) => `https://www.youtube.com/watch?v=video0${i}`).join(' ') })
    await new Promise((r) => setTimeout(r, 80))
    expect(jobs.seen).toHaveLength(2)
  })

  it('liste içeriği durum dosyasına yazılmaz, yeniden açılışta korunur', async () => {
    const ctx = setup({ pacing: fast })
    info.by = () => list(Array.from({ length: 300 }, (_, i) => ({ id: `id${1000 + i}`, url: `https://www.youtube.com/watch?v=id${1000 + i}xx`, title: 'uzun başlık' })))
    const id = await chooseRow(ctx)
    ctx.store.flush()
    const file = join(ctx.dir, 'state.json')
    expect(readFileSync(file, 'utf8').length).toBeLessThan(3000)
    const again = new Store(file, ctx.store.state.settings)
    expect(again.list(id)?.entries).toHaveLength(300)
    ctx.queue.remove([id], false)
    await until(() => !existsSync(join(ctx.dir, 'lists', `${id}.json`)))
  })

  it('eski durum dosyasındaki bekleyen liste ve takip taşınır', () => {
    const ctx = setup()
    const file = join(ctx.dir, 'state.json')
    const pending = { type: 'collection', url: LIST, site: 'youtube', title: 'L', kind: 'playlist', entries: [] }
    writeFileSync(file, JSON.stringify({
      version: 1, settings: {},
      downloads: [record({ status: 'choose', pending } as never)],
      subscriptions: [
        { id: 's1', url: 'https://www.youtube.com/@a/videos', seen: ['x'] },
        { id: 's2', url: LIST, seen: [] }
      ]
    }))
    const store = new Store(file, ctx.store.state.settings)
    expect(store.list('a1')).toMatchObject({ title: 'L' })
    expect(store.state.subscriptions[0]).toMatchObject({ kind: 'channel', sections: ['videos'], seen: ['x'] })
    expect(store.state.subscriptions[1]).toMatchObject({ kind: 'playlist' })
    expect(store.state.subscriptions[1]!.sections).toBeUndefined()
  })

  it('yedek grubu, sırayı ve albüm bilgisini korur', async () => {
    const source = setup()
    const group = { id: 'abc123', title: 'L', kind: 'playlist' as const, url: LIST, folder: 'C:\\v', total: 2 }
    source.store.state.downloads.push(record({ status: 'paused', group, groupIndex: 2, naming: { prefix: '02', album: { title: 'L', track: 2, total: 2 } } }))
    const file = join(source.dir, 'b.json')
    await exportData(source.store, 'backup', file)
    const to = setup()
    await importData({ store: to.store, queue: to.queue, emit: to.deps.emit, updateSettings: () => undefined }, file)
    expect(to.store.state.downloads[0]).toMatchObject({ group: { id: 'abc123', total: 2 }, groupIndex: 2, naming: { prefix: '02', album: { track: 2 } } })
  })
})
