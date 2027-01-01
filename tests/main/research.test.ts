import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AppEvent, ResearchVideo } from '@shared/types'
import { exportData, importData, type ImportDeps } from '../../src/main/data'
import type { RawInfo } from '../../src/main/engine/info'
import { parseJson3, pickCaption, Research, type ResearchDeps } from '../../src/main/research'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { tempDir } from './helpers'

const HOUR = 3_600_000
const CHANNEL = 'UC' + 'a'.repeat(22)
const id = (n: number) => `video${String(n).padStart(6, '0')}`

interface Item { id: string; title?: string; views: number; at: number }
const feedXml = (items: Item[], shorts = false) => `<feed><author><name>Kanal</name></author>${items.map((v) => `
  <entry><yt:videoId>${v.id}</yt:videoId><title>${v.title ?? v.id}</title>
  <link rel="alternate" href="https://www.youtube.com/${shorts ? 'shorts/' : 'watch?v='}${v.id}"/>
  <published>${new Date(v.at).toISOString()}</published><media:statistics views="${v.views}"/></entry>`).join('')}</feed>`

function make(options: { dir?: string; query?: (target: string, signal: AbortSignal) => Promise<RawInfo> } = {}) {
  const dir = options.dir ?? tempDir()
  const store = new Store(join(dir, 'state.json'), defaultSettings(join(dir, 'indirilen'), 'tr'), 60_000)
  const events: AppEvent[] = []
  const breakouts: ResearchVideo[] = []
  const world = { now: Date.parse('2026-06-01T00:00:00Z'), videos: [] as Item[], shorts: [] as Item[], down: false }
  const deps: ResearchDeps = {
    store,
    engines: {} as ResearchDeps['engines'],
    emit: (e) => events.push(e),
    thumbs: { register: (u) => u },
    cookies: async () => ({ args: [], done: async () => undefined }),
    fetchText: async (url) => {
      if (world.down) throw new Error('HTTP Error 404')
      if (url.includes('UULF')) return feedXml(world.videos)
      if (url.includes('UUSH')) return feedXml(world.shorts, true)
      if (url.includes('suggestqueries')) return '["q",["q bir","q iki"]]'
      return feedXml([])
    },
    file: join(dir, 'research.json'),
    temp: join(dir, 'tmp'),
    onBreakout: (v) => breakouts.push(v),
    log: () => undefined,
    now: () => world.now,
    pacing: { gapMs: 0, suggestMs: 0 },
    query: async (_engines, o) => (options.query ?? (async () => ({ channel_id: CHANNEL, channel: 'Kanal', entries: [] }) as unknown as RawInfo))(o.target, o.signal!)
  }
  const research = new Research(deps)
  const channelUrl = `https://www.youtube.com/channel/${CHANNEL}`
  return { dir, store, events, breakouts, world, research, deps, channelUrl }
}

/** Ortancası 100 olan beş eski video. */
const quiet = (now: number): Item[] => [1, 2, 3, 4, 5].map((n) => ({ id: id(n), views: 100, at: now - (n + 10) * 24 * HOUR }))

describe('research', () => {
  it('yeni araştırma öncekini iptal eder, boş metin yalnız iptal eder', async () => {
    const { research } = make({
      query: (target, signal) => target.includes('yavas')
        ? new Promise((_done, fail) => signal.addEventListener('abort', () => fail(new Error('aborted'))))
        : Promise.resolve({ entries: [] } as unknown as RawInfo)
    })
    const gone = { ok: false, error: { code: 'unknown', detail: 'aborted' } }
    const first = research.research('yavas')
    const second = await research.research('hizli')
    expect(await first).toEqual(gone)
    expect(second).toMatchObject({ ok: true, value: { type: 'keyword', suggestions: ['q bir', 'q iki'] } })
    const third = research.research('yavas')
    expect(await research.research('  ')).toEqual(gone)
    expect(await third).toEqual(gone)
  })

  it('YouTube dışı bağlantı ve oynatma listesi desteklenmez', async () => {
    const { research } = make()
    for (const url of ['https://vimeo.com/1', 'https://www.youtube.com/playlist?list=PLabcdefghij']) {
      expect(await research.research(url)).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    }
  })

  it('akış okunamasa da kanal araştırması sonuç verir', async () => {
    const { research, world, channelUrl } = make({
      query: async () => ({ channel_id: CHANNEL, channel: 'Kanal', entries: [{ id: id(1), title: 'bir', view_count: 10 }] }) as unknown as RawInfo
    })
    world.down = true
    const result = await research.research(channelUrl)
    expect(result).toMatchObject({ ok: true, value: { type: 'channel', title: 'Kanal', shorts: [], videos: [{ id: id(1), views: 10, exact: false }] } })
  })

  it('akıştaki kesin sayılar listenin üstüne yazılır', async () => {
    const { research, world, channelUrl } = make({
      query: async () => ({ channel_id: CHANNEL, entries: [{ id: id(1), view_count: 1000 }, { id: id(2), view_count: 5 }] }) as unknown as RawInfo
    })
    world.videos = [{ id: id(1), views: 1234, at: world.now }]
    const result = await research.research(channelUrl)
    expect(result).toMatchObject({ ok: true, value: { videos: [{ views: 1234, exact: true }, { views: 5, exact: false }] } })
  })

  it('eksik gelen video sayfası işaretlenir; yorum istekleri art arda gider', async () => {
    let running = 0
    let most = 0
    const { research } = make({
      query: async () => {
        most = Math.max(most, ++running)
        await new Promise((done) => setTimeout(done, 5))
        running--
        return { id: id(9), title: 'x', view_count: 5, comments: [] } as unknown as RawInfo
      }
    })
    const url = `https://www.youtube.com/watch?v=${id(9)}`
    expect(await research.research(url)).toMatchObject({ ok: true, value: { partial: true } })
    most = 0
    await Promise.all([research.comments(url), research.comments(url)])
    expect(most).toBe(1)
  })

  it('@ad ile açılan kanal raporu kimlikli adresi taşır', async () => {
    const { research, channelUrl } = make()
    expect(await research.research('https://www.youtube.com/@kanal')).toMatchObject({ ok: true, value: { url: channelUrl } })
  })

  it('listeden eski videoya kat verilmez, araya giren video komşularıyla ölçülür', async () => {
    const day = (n: number) => Date.parse('2026-05-31T00:00:00Z') / 1000 - n * 86_400
    let at = 3.5
    const { research } = make({
      query: async (target) => (target.includes('watch?v=')
        ? { id: id(99), title: 'aranan', channel_id: CHANNEL, view_count: 1000, timestamp: day(at) }
        : { channel_id: CHANNEL, entries: [1, 2, 3, 4, 5, 6].map((n) => ({ id: id(n), title: 'x', view_count: 100, timestamp: day(n) })) }) as unknown as RawInfo
    })
    const url = `https://www.youtube.com/watch?v=${id(99)}`
    expect(await research.research(url)).toMatchObject({ ok: true, value: { multiple: 10, channelMedian: 100 } })
    at = 900
    const old = await research.research(url)
    expect(old).toMatchObject({ ok: true, value: { channelMedian: 100 } })
    expect(old.ok && old.value.type === 'video' && old.value.multiple).toBeUndefined()
  })

  it('örnekler yarım saatte bir alınır, 72 saat saklanır, akıştan düşen videonunki silinir', async () => {
    const { research, world, channelUrl, dir } = make()
    const at = world.now
    world.videos = [{ id: id(1), views: 100, at }, { id: id(2), views: 1, at }]
    await research.watch(channelUrl)
    const samples = () => JSON.parse(readFileSync(join(dir, 'research.json'), 'utf8')).channels[CHANNEL].samples
    world.now = at + HOUR / 4
    await research.checkWatched(CHANNEL)
    expect(samples()[id(1)]).toEqual([[at, 100]])
    world.now = at + HOUR
    world.videos = [{ id: id(1), views: 700, at }]
    await research.checkWatched(CHANNEL)
    expect(samples()).toEqual({ [id(1)]: [[at, 100], [at + HOUR, 700]] })
    expect(research.list()[0]!.videos[0]!.perHour).toBeGreaterThan(0)
    world.now = at + 74 * HOUR
    await research.checkWatched(CHANNEL)
    expect(samples()[id(1)]).toEqual([[at + 74 * HOUR, 700]])
  })

  it('hızlanan video işaretlenir; ölçüm bayatlayınca işaret kalkar', async () => {
    const { research, world, channelUrl } = make()
    const at = world.now
    const views = [100, 200, 1200]
    for (const [i, count] of views.entries()) {
      world.now = at + i * 3 * HOUR
      world.videos = [{ id: id(1), views: count, at }, { id: id(2), views: 5, at }]
      if (i) await research.checkWatched(CHANNEL)
      else await research.watch(channelUrl)
    }
    const flags = () => Object.fromEntries(research.list()[0]!.videos.map((v) => [v.id, v.speeding]))
    expect(flags()).toEqual({ [id(1)]: true, [id(2)]: undefined })
    world.now += 25 * HOUR
    expect(flags()).toEqual({ [id(1)]: undefined, [id(2)]: undefined })
  })

  it('başlık değişikliğini kaydeder; başarısız denetim eski veriyi korur', async () => {
    const { research, world, channelUrl, dir, deps } = make()
    world.videos = [{ id: id(1), title: 'eski', views: 1, at: world.now }]
    await research.watch(channelUrl)
    world.videos = [{ ...world.videos[0]!, title: 'yeni' }]
    await research.checkWatched()
    expect(research.list()[0]!.videos[0]).toMatchObject({ title: 'yeni', renames: [{ at: world.now, from: 'eski' }] })
    world.down = true
    await research.checkWatched(CHANNEL)
    expect(research.list()[0]).toMatchObject({ checking: false, error: { code: expect.any(String) }, videos: [{ title: 'yeni' }] })
    expect(JSON.parse(readFileSync(join(dir, 'research.json'), 'utf8')).channels[CHANNEL].videos).toHaveLength(1)
    expect(new Research(deps).list()[0]!.videos[0]).toMatchObject({ title: 'yeni', renames: [{ from: 'eski' }] })
  })

  it('patlayan video bir kez bildirilir; ilk denetimde patlamış olan ve eskisi hiç', async () => {
    const { research, world, channelUrl, breakouts, deps } = make()
    const hot = { id: id(20), views: 900, at: world.now - HOUR }
    world.videos = [hot, ...quiet(world.now)]
    await research.watch(channelUrl)
    await research.checkWatched(CHANNEL)
    expect(breakouts).toEqual([])
    const fresh = { id: id(21), views: 800, at: world.now - 2 * HOUR }
    const old = { id: id(22), views: 800, at: world.now - 8 * 24 * HOUR }
    world.videos = [hot, fresh, old, ...quiet(world.now)]
    await research.checkWatched(CHANNEL)
    await research.checkWatched(CHANNEL)
    expect(breakouts.map((v) => v.id)).toEqual([fresh.id])
    await new Research(deps).checkWatched(CHANNEL)
    expect(breakouts).toHaveLength(1)
  })

  it('en çok 25 kanal; yinelenen ekleme var olanı döndürür', async () => {
    const { research, store, channelUrl } = make()
    const first = await research.watch(channelUrl)
    const again = await research.watch(`${channelUrl}/videos`)
    expect(first).toMatchObject({ ok: true, value: { id: CHANNEL } })
    expect(again).toMatchObject({ ok: true, value: { id: CHANNEL } })
    expect(store.state.watched).toHaveLength(1)
    for (let i = 0; i < 24; i++) store.state.watched.push({ id: `UC${String(i).padStart(22, '0')}`, url: '', title: 't', addedAt: 0 })
    expect(await research.watch(`https://www.youtube.com/channel/UC${'b'.repeat(22)}`))
      .toEqual({ ok: false, error: { code: 'unsupported', detail: 'watch_limit' } })
    research.unwatch(CHANNEL)
    expect(store.state.watched).toHaveLength(24)
  })

  it('ayrı akış düşünce karma akışta olmayan videoların kaydı silinmez', async () => {
    const { research, world, store, deps } = make()
    world.videos = quiet(world.now)
    await research.watch(`https://www.youtube.com/channel/${CHANNEL}`)
    const fetch = deps.fetchText
    deps.fetchText = async (url, signal) => {
      if (url.includes('UULF')) throw new Error('HTTP Error 500')
      return url.includes('channel_id=') ? feedXml(world.videos.slice(0, 2)) : fetch(url, signal)
    }
    world.now += HOUR
    await research.checkWatched(CHANNEL)
    expect(store.state.watched[0]!.error).toBeUndefined()
    const [shown] = research.list()
    expect(shown!.videos).toHaveLength(5)
    // Yanıtta olmayan videoya eski sayıyla yeni örnek yazılmaz.
    expect(shown!.videos.map((v) => v.perHour)).toEqual([0, 0, undefined, undefined, undefined])
  })

  it('ilk denetim sürerken bırakılan kanal geri eklenmiş gibi dönmez', async () => {
    const { research, channelUrl } = make()
    const pending = research.watch(channelUrl)
    research.unwatch(CHANNEL)
    expect(await pending).toMatchObject({ ok: false, error: { detail: 'aborted' } })
  })

  it('http kanal bağlantısı yalnız https olarak sorulur; içe aktarma var olan kaydı değiştirmez', async () => {
    const targets: string[] = []
    const { research, store, dir, events } = make({
      query: async (target) => {
        targets.push(target)
        return { channel_id: CHANNEL, channel: 'Kanal', entries: [] } as unknown as RawInfo
      }
    })
    await research.research('http://www.youtube.com/@kanal')
    await research.watch('http://www.youtube.com/@kanal')
    expect(targets.length).toBeGreaterThan(1)
    expect(targets.every((t) => t.startsWith('https://'))).toBe(true)
    const kept = store.state.watched[0]
    const file = join(dir, 'yedek.json')
    writeFileSync(file, JSON.stringify({ videofly: 1, watched: [{ id: CHANNEL, title: 'başka' }] }))
    await importData({ store, queue: { restore: () => undefined } as unknown as ImportDeps['queue'], emit: (e) => events.push(e), updateSettings: () => undefined }, file)
    expect(store.state.watched[0]).toBe(kept)
  })

  it('yedekten gelen izleme listesi doğrulanır ve yeniden açılışta korunur', async () => {
    const { store, dir, events } = make()
    const file = join(dir, 'yedek.json')
    writeFileSync(file, JSON.stringify({
      videofly: 1,
      watched: [{ id: CHANNEL, url: 'https://kotu.example/', title: 5 }, { id: CHANNEL }, { id: '../x' }, null]
    }))
    await importData({ store, queue: { restore: () => undefined } as unknown as ImportDeps['queue'], emit: (e) => events.push(e), updateSettings: () => undefined }, file)
    const expected = [{ id: CHANNEL, url: `https://www.youtube.com/channel/${CHANNEL}`, title: CHANNEL, addedAt: 0 }]
    expect(store.state.watched).toEqual(expected)
    expect(events).toMatchObject([{ type: 'watched', item: { id: CHANNEL, videos: [] } }])
    store.flush()
    expect(new Store(join(dir, 'state.json'), store.state.settings).state.watched).toEqual(expected)
    await exportData(store, 'backup', file)
    expect(JSON.parse(readFileSync(file, 'utf8')).watched).toEqual([{ id: CHANNEL, title: CHANNEL, addedAt: 0 }])
  })

  it('altyazı dili seçimi ve json3 ayrıştırma', () => {
    const auto = ['en', 'tr', 'ja-orig', 'ja']
    expect(pickCaption({ language: 'en-US', manual: ['de', 'en'], auto }, 'tr')).toEqual({ lang: 'en', auto: false })
    expect(pickCaption({ language: 'ja', manual: ['tr'], auto }, 'tr')).toEqual({ lang: 'tr', auto: false })
    expect(pickCaption({ language: 'ja', manual: ['de'], auto }, 'tr')).toEqual({ lang: 'ja-orig', auto: true })
    expect(pickCaption({ manual: [], auto }, 'tr')).toEqual({ lang: 'ja-orig', auto: true })
    expect(pickCaption({ manual: [], auto: [] }, 'tr')).toBeNull()
    const layered = [0, 0, 100, 5000].map((tStartMs) => ({ tStartMs, segs: [{ utf8: 'bir \u200b \u200b iki' }] }))
    expect(parseJson3(JSON.stringify({ events: layered }))).toEqual([{ start: 0, text: 'bir iki' }, { start: 5, text: 'bir iki' }])
    expect(parseJson3(JSON.stringify({ events: [{ tStartMs: 1500, segs: [{ utf8: 'mer' }, { utf8: 'haba\n' }] }, { segs: [{ utf8: '\n' }] }, {}] })))
      .toEqual([{ start: 1.5, text: 'merhaba' }])
  })
})
