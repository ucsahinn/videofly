/**
 * Takip durum makinesi: gerçek Subscriptions + Queue + Store, sahte kanal ve sahte saat.
 * Sabit tohumlar: yeni video, düşen sekme, süzgeç, duraklatma, bırakma, yeniden açılış, geriye giden saat.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Section } from '@shared/types'
import { EngineError } from '../../src/main/engine/errors'
import { Queue } from '../../src/main/queue'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { Subscriptions } from '../../src/main/subscriptions'
import { tempDir } from './helpers'

interface Video { id: string; title: string }
const engine = vi.hoisted(() => ({
  queries: [] as { target: string; finish: (ok: boolean) => void }[],
  feeds: new Map<string, { id: string; title: string }[]>()
}))

vi.mock('../../src/main/engine/ytdlp', () => ({
  query: (_e: unknown, options: { target: string }) => new Promise((resolve, reject) => {
    // Videoların kendi çözümlemesi sonuçlanmaz: yalnız listeler sınanır.
    if (!engine.feeds.has(options.target)) return
    const call = {
      target: options.target,
      finish: (ok: boolean) => {
        engine.queries.splice(engine.queries.indexOf(call), 1)
        if (!ok) return reject(new EngineError('network', 'ağ yok'))
        resolve({
          _type: 'playlist', id: options.target.slice(-6), title: 'Kanal',
          entries: engine.feeds.get(options.target)!.map((v) => ({ id: v.id, title: v.title, url: `https://www.youtube.com/watch?v=${v.id}`, duration: 100 }))
        })
      }
    }
    engine.queries.push(call)
  })
}))

vi.mock('../../src/main/engine/entries', () => ({ details: async () => ({ found: new Map(), blocked: false }) }))

const CHANNELS = ['https://www.youtube.com/@chan1', 'https://www.youtube.com/@chan2']
const PLAYLIST = 'https://www.youtube.com/playlist?list=PLfeed1'
const TABS: Section[] = ['videos', 'shorts']
const feedUrls = [...CHANNELS.flatMap((c) => TABS.map((t) => `${c}/${t}`)), PLAYLIST]

function rng(seed: number) {
  let a = seed * 2654435761 >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number) => Math.floor(next() * n)
  return { next, int, pick: <T>(list: readonly T[]): T => list[int(list.length)]! }
}

afterEach(() => {
  vi.useRealTimers()
  engine.queries.length = 0
  engine.feeds.clear()
})

function world(seed: number) {
  const r = rng(seed)
  const dir = tempDir()
  const file = join(dir, 'state.json')
  const history: string[] = []
  const removed = new Set<string>()
  const ghosts: string[] = []
  /** takip kimliği -> inmesi gereken video kimliği -> sekme adresi */
  const required = new Map<string, Map<string, string>>()
  const old = new Map<string, Set<string>>()
  let store!: Store
  let queue!: Queue
  let subs!: Subscriptions
  let generation = 0
  let counter = 0
  const video = (): Video => {
    const n = String(++counter).padStart(8, '0')
    return { id: `v${seed % 100}x${n}`.slice(-11).padStart(11, 'v'), title: r.next() < 0.2 ? `skip ${n}` : `Video ${n}` }
  }
  for (const url of feedUrls) engine.feeds.set(url, [video(), video()])

  const boot = () => {
    const mine = ++generation
    store = new Store(file, defaultSettings(join(dir, 'indirilen'), 'tr'), 100)
    const emit = (e: any) => {
      if (mine !== generation) return
      if (e.type === 'subscription' && removed.has(e.item.id)) ghosts.push(e.item.id)
    }
    queue = new Queue({
      store, engines: {} as never, emit,
      cookies: async () => ({ args: [], done: async () => undefined }),
      thumbs: { register: (u: string) => u, prefetch: () => undefined },
      onFinished: () => undefined, onActivity: () => undefined, onNotReady: () => undefined,
      trash: async () => undefined, log: () => undefined,
      // Satırlar sırada bekler: indirme bu testin konusu değil.
      online: () => false
    } as never)
    store.state.settings.concurrent = 0
    subs = new Subscriptions(store, queue, emit, () => undefined)
    subs.schedule()
  }
  boot()

  const list = () => store.state.subscriptions
  const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms) }
  const feedsOf = (sub: { url: string; sections?: Section[] }) => (sub.sections ? sub.sections.map((s) => `${sub.url}/${s}`) : [sub.url])
  const fail = (message: string): never => {
    throw new Error(`tohum ${seed}: ${message}\n${history.slice(-25).join('\n')}\n${JSON.stringify(list().map((s) => ({ id: s.id, u: s.url.slice(-12), e: s.enabled, c: s.checking, sec: s.sections, un: s.unprimed, err: s.error?.code })))}`)
  }
  const note = (line: string) => history.push(line)
  const queued = (id: string) => store.state.downloads.some((d) => d.url.endsWith(id))

  const publish = (url: string) => {
    const item = video()
    const feed = engine.feeds.get(url)!
    if (url === PLAYLIST) feed.push(item)
    else feed.unshift(item)
    if (feed.length > 25) {
      const dropped = url === PLAYLIST ? feed.shift()! : feed.pop()!
      for (const wanted of required.values()) wanted.delete(dropped.id)
    }
    note(`yayın ${url.slice(-12)} ${item.id} ${item.title}`)
    if (item.title.startsWith('skip')) return
    for (const sub of list()) {
      const tab = url.split('/').at(-1) as Section
      if (!feedsOf(sub).includes(url) || (sub.sections && sub.unprimed?.includes(tab))) continue
      let wanted = required.get(sub.id)
      if (!wanted) required.set(sub.id, wanted = new Map())
      wanted.set(item.id, url)
    }
  }

  const ops: [number, () => unknown][] = [
    [8, () => {
      const url = r.pick([...CHANNELS, PLAYLIST])
      const sections = url === PLAYLIST ? undefined : r.pick([['videos'], ['videos', 'shorts'], ['shorts']])
      const before = new Set([...engine.feeds].filter(([feed]) => feed.startsWith(url)).flatMap(([, v]) => v.map((x) => x.id)))
      note(`takip ${url.slice(-8)} ${sections}`)
      void subs.subscribe({ url, sections, downloadLatest: 0 }).then((res) => {
        if (res.ok && !old.has(res.value.id)) old.set(res.value.id, before)
      })
    }],
    [16, () => publish(r.pick(feedUrls))],
    [28, () => {
      if (!engine.queries.length) return
      const call = r.pick(engine.queries)
      const ok = r.next() < 0.8
      note(`yanıt ${call.target.slice(-14)} ${ok}`)
      call.finish(ok)
    }],
    [7, () => { note('denetle hepsi'); void subs.check() }],
    [5, () => { if (!list().length) return; const { id } = r.pick(list()); note(`denetle ${id}`); void subs.check(id) }],
    [5, () => {
      if (!list().length) return
      const sub = r.pick(list())
      const enabled = !sub.enabled
      note(`etkin ${sub.id} ${enabled}`)
      subs.update(sub.id, { enabled })
    }],
    [4, () => {
      if (!list().length) return
      const { id } = r.pick(list())
      const filter = r.next() < 0.5 ? { exclude: 'skip' } : null
      note(`süzgeç ${id} ${filter?.exclude}`)
      subs.update(id, { filter })
    }],
    [4, () => {
      const channels = list().filter((s) => s.sections)
      if (!channels.length) return
      const sub = r.pick(channels)
      const sections = r.pick([['videos'], ['videos', 'shorts'], ['shorts']])
      note(`sekmeler ${sub.id} ${sections}`)
      for (const [video, url] of required.get(sub.id) ?? []) {
        if (!sections.includes(url.split('/').at(-1)!)) required.get(sub.id)!.delete(video)
      }
      subs.update(sub.id, { sections })
    }],
    [3, () => {
      if (!list().length) return
      const { id } = r.pick(list())
      note(`bırak ${id}`)
      removed.add(id)
      subs.remove(id)
    }],
    [4, () => { const ms = r.pick([1_000, 60_000, 3 * 60 * 60_000, 12 * 60 * 60_000]); note(`bekle ${ms}`); return flush(ms) }],
    [2, () => { const shift = r.pick([-86_400_000, 86_400_000]); note(`saat ${shift}`); vi.setSystemTime(Date.now() + shift) }],
    [3, async () => {
      note('yeniden açılış')
      subs.stop()
      queue.shutdown()
      store.flush()
      const before = list().map((s) => JSON.stringify([s.id, s.url, s.enabled, s.seen, s.sections, s.unprimed]))
      engine.queries.length = 0
      boot()
      const after = list().map((s) => JSON.stringify([s.id, s.url, s.enabled, s.seen, s.sections, s.unprimed]))
      if (before.join() !== after.join()) fail('yeniden açılışta takipler değişti')
      if (list().some((s) => s.checking)) fail('açılışta "denetleniyor" kaldı')
    }]
  ]
  const total = ops.reduce((sum, [weight]) => sum + weight, 0)

  const check = () => {
    if (ghosts.length) fail(`bırakılan takip arayüze geri yayınlandı ${ghosts}`)
    if (new Set(list().map((s) => s.url)).size !== list().length) fail('aynı takip iki kez')
    for (const sub of list()) {
      for (const id of old.get(sub.id) ?? []) {
        // Aynı videoyu başka takip de getirmiş olabilir: yalnız bu takibin satırları sayılır.
        if (store.state.downloads.some((d) => d.subscriptionId === sub.id && d.url.endsWith(id))) fail(`takipten önceki video sıraya girdi ${sub.id} ${id}`)
      }
    }
    const urls = store.state.downloads.map((d) => d.url)
    if (new Set(urls).size !== urls.length) fail('aynı video iki satır')
  }

  const drain = async () => {
    for (let round = 0; round < 100; round++) {
      await flush()
      if (!engine.queries.length) return
      for (const call of [...engine.queries]) call.finish(true)
    }
  }

  return {
    async run(steps: number) {
      for (let step = 0; step < steps; step++) {
        let roll = r.next() * total
        const [, op] = ops.find(([weight]) => (roll -= weight) < 0)!
        await op()
        await flush()
        await flush()
        check()
      }
      await drain()
      for (const sub of list()) subs.update(sub.id, { enabled: true })
      await drain()
      for (let i = 0; i < 2; i++) {
        void subs.check()
        await drain()
      }
      check()
      for (const sub of list()) {
        if (sub.checking) fail(`"denetleniyor" kaldı ${sub.id}`)
        const lost = [...(required.get(sub.id) ?? [])].filter(([id]) => !queued(id))
        if (lost.length) fail(`yeni video kayboldu ${sub.id}: ${lost.map(([id, url]) => `${id} ${url.slice(-12)}`)}`)
        if (sub.unprimed) fail(`hazırlanmamış sekme kaldı ${sub.id}`)
      }
      // Her takip, son bir yayında yeni videoyu yakalar.
      const last = list().map((sub) => {
        const url = feedsOf(sub)[0]!
        const item = { ...video(), title: 'Son video' }
        if (url === PLAYLIST) engine.feeds.get(url)!.push(item)
        else engine.feeds.get(url)!.unshift(item)
        return item.id
      })
      await flush(13 * 60 * 60_000)
      await drain()
      for (const id of last) if (!queued(id)) fail(`zamanlayıcı yeni videoyu getirmedi ${id}`)
      subs.stop()
      queue.shutdown()
      store.flush()
    }
  }
}

describe('takip rastgele diziler', () => {
  const from = Number(process.env.VF_SEED_FROM ?? 0)
  const count = Number(process.env.VF_SEEDS ?? 250)
  it(`${count} tohumda değişmezler korunur`, async () => {
    const failures: string[] = []
    for (let seed = from; seed < from + count && failures.length < 4; seed++) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: 1_800_000_000_000 })
      engine.queries.length = 0
      engine.feeds.clear()
      try {
        await world(seed).run(90)
      } catch (e) {
        failures.push((e as Error).message)
      }
      vi.clearAllTimers()
      vi.useRealTimers()
    }
    expect(failures).toEqual([])
  }, 240_000)
})
