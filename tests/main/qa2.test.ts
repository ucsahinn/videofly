import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { normalizeUrl } from '../../src/main/lib/urls'
import { toPublic } from '../../src/main/store'
import { strings } from '../../src/main/strings'
import { record, setup } from './helpers'

const info = vi.hoisted(() => ({ by: (_url: string): unknown => ({}) }))
vi.mock('../../src/main/engine/ytdlp', () => ({ query: async (_e: unknown, o: { target: string }) => info.by(o.target) }))
const fill = vi.hoisted(() => ({ calls: [] as { urls: string[]; signal: AbortSignal }[], blocked: false }))
vi.mock('../../src/main/engine/entries', () => ({
  details: async (_e: unknown, o: { urls: string[]; signal: AbortSignal }) => {
    fill.calls.push(o)
    const found = new Map(o.urls.map((u) => [u, { id: u.slice(-2), title: `Parça ${u.slice(-2)}`, uploader: 'S', duration: 100, thumbnail: `${u}.jpg`, webpage_url: u }]))
    return { found, blocked: fill.blocked }
  }
}))
vi.mock('../../src/main/engine/download', () => ({ download: () => new Promise(() => undefined), removeWorkDir: async () => undefined }))

const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 2000 })
const SET = 'https://soundcloud.com/a/sets/s'
const track = (i: number) => `https://soundcloud.com/a/bir-parca-${10 + i}`
const bareSet = (n: number) => ({ _type: 'playlist', title: 'Set', entries: Array.from({ length: n }, (_, i) => ({ _type: 'url_transparent', id: `99${i}`, url: track(i) })) })

describe('çıplak liste girdileri', () => {
  it('liste hemen döner, ayrıntılar gruplarla olayla gelir; eklenen satır adını alır', async () => {
    fill.calls.length = 0
    const ctx = setup()
    ctx.store.state.settings.concurrent = 0
    info.by = () => bareSet(8)
    const first = await ctx.queue.analyze(SET)
    if (!first.ok || first.value.type !== 'collection') throw new Error('liste değil')
    expect(first.value.entries[0]).toMatchObject({ title: 'bir parca 10', duration: undefined })
    expect((first.value as { audioOnly?: boolean }).audioOnly).toBe(true)
    const sent = () => ctx.events.flatMap((e) => (e.type === 'collection-entries' && e.url === SET ? e.entries : []))
    await until(() => sent().length === 8)
    expect(fill.calls.map((c) => c.urls.length)).toEqual([6, 2])
    expect(sent()[0]).toMatchObject({ id: '990', url: track(0), title: 'Parça 10', duration: 100, thumb: `${track(0)}.jpg` })
    // Önbellek: yeniden açınca istek atılmaz; seçenek penceresinden eklenen satır da adını taşır.
    const again = await ctx.queue.analyze(SET)
    expect(again.ok && again.value.type === 'collection' && again.value.entries[0]!.title).toBe('Parça 10')
    ctx.queue.add({ text: track(1) })
    expect(ctx.store.state.downloads[0]).toMatchObject({ title: 'Parça 11', duration: 100, thumb: `${track(1)}.jpg` })
    expect(fill.calls).toHaveLength(2)
  })

  it('seçim penceresi: saklanan liste güncellenir; site zorlanınca durulur', async () => {
    fill.calls.length = 0
    fill.blocked = true
    const ctx = setup()
    info.by = () => bareSet(20)
    const [id] = ctx.queue.add({ text: SET }).added
    await until(() => ctx.store.state.downloads[0]?.status === 'choose')
    ctx.queue.collection(id!)
    await until(() => ctx.store.list(id!)!.entries[0]!.title === 'Parça 10')
    await new Promise((r) => setTimeout(r, 20))
    expect(fill.calls).toHaveLength(1)
    fill.blocked = false
    ctx.store.state.settings.concurrent = 0
    const chosen = ctx.queue.chooseEntries(id!, { entryIds: ['9915'] })
    expect(chosen.ok).toBe(true)
    await until(() => ctx.store.state.downloads[0]?.title === 'Parça 25')
  })
})

describe('bilerek bekletilen iş', () => {
  it('sırada görünür, bekleme zamanını söyler, başlayınca temizlenir', async () => {
    const ctx = setup({ pacing: { batchMs: [0, 0], botRetryMs: 20, botDelayMs: 10_000_000 } })
    info.by = () => new Error('x')
    ctx.queue['strike']('youtube')
    const [id] = ctx.queue.add({ text: 'https://youtu.be/aaaaaaaaaaa' }).added
    const item = ctx.store.state.downloads.find((d) => d.id === id)!
    expect(item.status).toBe('queued')
    expect(item.heldUntil! - Date.now()).toBeGreaterThan(50_000)
    expect(item.heldUntil! - Date.now()).toBeLessThanOrEqual(60_000)
    expect(toPublic({ ...item, status: 'paused' }).heldUntil).toBeUndefined()
    info.by = () => new Promise(() => undefined)
    ctx.queue.unthrottle(['youtube'])
    await until(() => item.status === 'analyzing')
    expect(item.heldUntil).toBeUndefined()
  })
})

describe('aynı içerik, farklı adres', () => {
  it.each([
    ['https://www.twitch.tv/kanal/clip/Abc-12?filter=x', 'https://clips.twitch.tv/Abc-12'],
    ['https://twitter.com/a/status/1?s=20', 'https://x.com/a/status/1'],
    ['https://mobile.twitter.com/a/status/1', 'https://x.com/a/status/1'],
    ['https://instagram.com/reels/Cx1/?igsh=1', 'https://www.instagram.com/p/Cx1/'],
    ['https://www.instagram.com/tv/Cx1', 'https://www.instagram.com/p/Cx1/'],
    ['https://youtube.com/shorts/aaaaaaaaaaa', 'https://youtu.be/aaaaaaaaaaa']
  ])('%s', (a, b) => expect(normalizeUrl(a).url).toBe(normalizeUrl(b).url))

  it('eski yazılışla inmiş kayıt kopya sayılır; klasör sitenin görünen adıyla', () => {
    const ctx = setup()
    ctx.store.state.settings.concurrent = 0
    ctx.store.state.settings.subfolderPerSite = true
    ctx.store.state.downloads = [record({ url: 'https://www.twitch.tv/kanal/clip/Abc-12', site: 'twitch' })]
    expect(ctx.queue.add({ text: 'https://clips.twitch.tv/Abc-12' }).duplicates).toHaveLength(1)
    ctx.queue.add({ text: 'https://soundcloud.com/a/b' })
    expect(ctx.store.state.downloads[1]!.folder).toBe(join(ctx.store.state.settings.folder, 'SoundCloud'))
  })

  it('tepsi arayüzle aynı sözcüğü kullanır', () => expect(strings('tr').downloads).toBe('İndirilenler'))
})
