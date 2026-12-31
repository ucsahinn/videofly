import { describe, expect, it, vi } from 'vitest'
import type { CollectionEntry, Section } from '@shared/types'
import { parseInfo, type RawInfo } from '../../src/main/engine/info'
import type { Queue } from '../../src/main/queue'
import { join } from 'node:path'
import { exportData, importData } from '../../src/main/data'
import { passes, Subscriptions } from '../../src/main/subscriptions'
import { setup } from './helpers'

const LIST = 'https://www.youtube.com/playlist?list=PL1'
const video = (i: number, extra: RawInfo = {}): RawInfo => ({ id: `v${i}`, url: `https://www.youtube.com/watch?v=video${i}`, title: `V${i}`, ...extra })
const videos = (n: number) => Array.from({ length: n }, (_, i) => video(i))

function make(initial: RawInfo[]) {
  const listing = { entries: initial }
  const added: string[][] = []
  const { store } = setup()
  const queue = {
    lookup: async (url: string) => parseInfo({ _type: 'playlist', title: 'L', entries: listing.entries }, url, (u) => u),
    addEntries: vi.fn((entries: CollectionEntry[]) => void added.push(entries.map((e) => e.id)))
  } as unknown as Queue
  const subs = new Subscriptions(store, queue, () => undefined, () => undefined)
  return { subs, store, listing, added }
}

describe('takip', () => {
  it('2000 üstü listede ikinci denetim hiçbir şeyi yeni saymaz', async () => {
    const { subs, added } = make(videos(2500))
    await subs.subscribe({ url: LIST, downloadLatest: 0 })
    await subs.check()
    await subs.check()
    expect(added.flat()).toEqual([])
  })

  it('sorgu sürerken ikinci kez istenen takip tek kayıt olur', async () => {
    const { subs, store } = make(videos(3))
    await Promise.all([subs.subscribe({ url: LIST, downloadLatest: 0 }), subs.subscribe({ url: LIST, downloadLatest: 0 })])
    expect(store.state.subscriptions).toHaveLength(1)
  })

  it('oynatma listesinde "son N" listenin sonudur, 0 hiçbiri', async () => {
    const none = make(videos(5))
    await none.subs.subscribe({ url: LIST, downloadLatest: 0 })
    expect(none.added.flat()).toEqual([])
    const two = make(videos(5))
    await two.subs.subscribe({ url: LIST, downloadLatest: 2 })
    expect(two.added.flat()).toEqual(['v3', 'v4'])
  })

  it('tarih biliniyorsa en yeniler, kanalda listenin başı', async () => {
    const dated = make([video(0, { timestamp: 300 }), video(1, { timestamp: 100 }), video(2, { timestamp: 200 })])
    await dated.subs.subscribe({ url: LIST, downloadLatest: 2 })
    expect(dated.added.flat()).toEqual(['v2', 'v0'])
    const channel = make(videos(5))
    await channel.subs.subscribe({ url: 'https://www.youtube.com/@a/videos', downloadLatest: 2 })
    expect(channel.added.flat()).toEqual(['v1', 'v0'])
  })

  it('yaklaşan ve canlı yayın görülmüş sayılmaz; bitince alınır', async () => {
    const { subs, listing, added } = make([video(0)])
    await subs.subscribe({ url: LIST, downloadLatest: 0 })
    listing.entries = [video(0), video(1, { live_status: 'is_upcoming' }), video(2, { live_status: 'is_live' })]
    await subs.check()
    expect(added.flat()).toEqual([])
    listing.entries = [video(0), video(1, { live_status: 'was_live' }), video(2)]
    await subs.check()
    expect(added.flat()).toEqual(['v1', 'v2'])
  })

  it('unutulan kimlik bir sonraki denetimde yeniden alınır', async () => {
    const { subs, store, added } = make(videos(2))
    await subs.subscribe({ url: LIST, downloadLatest: 0 })
    subs.forget(store.state.subscriptions[0]!.id, 'v1')
    await subs.check()
    expect(added.flat()).toEqual(['v1'])
  })
})

describe('kanal takibi', () => {
  it('eklenen sekmenin var olan videoları indirilmez, sonrakiler indirilir', async () => {
    const tabs: Record<string, number[]> = { videos: [0], shorts: [10, 11] }
    const added: string[] = []
    const { store } = setup()
    const queue = {
      lookup: async (url: string, _limit?: number, sections: Section[] = ['videos']) => {
        const entries = sections.flatMap((section) => tabs[section]!.map((i) => ({ id: `v${i}`, url: `https://www.youtube.com/watch?v=video${i}`, title: 't', alreadyDownloaded: false, section })))
        return { analysis: { type: 'collection', url, site: 'youtube', title: 'A', kind: 'channel', entries }, upcoming: false, entryCount: entries.length }
      },
      addEntries: (entries: CollectionEntry[]) => void added.push(...entries.map((e) => e.id))
    } as unknown as Queue
    const subs = new Subscriptions(store, queue, () => undefined, () => undefined)
    await subs.subscribe({ url: 'https://www.youtube.com/@a/featured', downloadLatest: 0 })
    const sub = store.state.subscriptions[0]!
    expect(sub).toMatchObject({ kind: 'channel', sections: ['videos'], url: 'https://www.youtube.com/@a' })
    subs.update(sub.id, { sections: ['videos', 'shorts'] })
    await vi.waitFor(() => expect(sub.unprimed).toBeUndefined())
    await vi.waitFor(() => expect(sub.checking).toBe(false))
    expect(added).toEqual([])
    tabs.videos = [1, 0]
    tabs.shorts = [12, 10, 11]
    await subs.check()
    expect(added.sort()).toEqual(['v1', 'v12'])
  })
})

describe('takip süzgeci', () => {
  const titled = (i: number, title: string, duration?: number) => video(i, { title, duration })

  it('harf ve Türkçe i ayrımı yapmaz; bilinmeyen süre elenmez', () => {
    expect(passes({ url: 'https://a.example/v', title: 'İSTANBUL Gezisi' }, { include: 'istanbul' })).toBe(true)
    expect(passes({ url: 'https://a.example/v', title: 'Interview' }, { include: 'ankara, ıNTER' })).toBe(true)
    expect(passes({ url: 'https://soundcloud.com/a/guzel-sarki', title: 'guzel sarki' }, { include: 'şarkı' })).toBe(true)
    expect(passes({ url: 'https://a.example/v', title: 'guzel sarki' }, { include: 'şarkı' })).toBe(false)
    expect(passes({ url: 'https://a.example/v', title: 'Kısa #SHORTS' }, { exclude: 'shorts' })).toBe(false)
    expect(passes({ url: 'https://a.example/v', title: 'x', duration: 30 }, { minSeconds: 60 })).toBe(false)
    expect(passes({ url: 'https://a.example/v', title: 'x', duration: 90 }, { maxSeconds: 60 })).toBe(false)
    expect(passes({ url: 'https://a.example/v', title: 'x' }, { minSeconds: 60, maxSeconds: 90 })).toBe(true)
  })

  it('son N süzgeçten geçenlerden alınır; atlananlar sayılır ve görülmüş olur', async () => {
    const { subs, store, listing, added } = make([titled(0, 'ders 1'), titled(1, 'ders 2'), titled(2, 'reklam')])
    await subs.subscribe({ url: LIST, downloadLatest: 2, filter: { include: 'DERS', exclude: 7, junk: 1 } })
    const sub = store.state.subscriptions[0]!
    expect(sub.filter).toEqual({ include: 'DERS' })
    expect(added.flat()).toEqual(['v0', 'v1'])
    expect(sub.skippedCount).toBe(1)
    listing.entries = [...listing.entries, titled(3, 'reklam 2'), titled(4, 'ders 3')]
    await subs.check()
    await subs.check()
    expect(added.flat()).toEqual(['v0', 'v1', 'v4'])
    expect(sub.skippedCount).toBe(2)
    subs.update(sub.id, { filter: { exclude: 'x'.repeat(900) } })
    expect(sub.filter!.exclude).toHaveLength(500)
    subs.update(sub.id, { enabled: true })
    expect(sub.filter).toBeDefined()
    subs.update(sub.id, { filter: null })
    expect(sub.filter).toBeUndefined()
  })

  it('yedekten görülenleri boş gelen takip ilk denetimde listeyi indirmez, sonrakileri indirir', async () => {
    const { subs, store, listing, added } = make([titled(0, 'a'), titled(1, 'b')])
    await subs.subscribe({ url: LIST, downloadLatest: 0 })
    const sub = store.state.subscriptions[0]!
    sub.seen = []
    sub.primeAll = true
    await subs.check()
    expect(added.flat()).toEqual([])
    listing.entries = [...listing.entries, titled(2, 'c')]
    await subs.check()
    expect(added.flat()).toEqual(['v2'])
  })

  it('durum dosyasında ve yedekte kalır', async () => {
    const source = setup()
    const { subs, store } = make([titled(0, 'a')])
    await subs.subscribe({ url: LIST, downloadLatest: 1, filter: { exclude: 'a', minSeconds: 5 } })
    store.save()
    store.flush()
    const file = join(source.dir, 'yedek.json')
    await exportData(store, 'backup', file)
    const result = await importData({ store: source.store, queue: source.queue, emit: () => undefined, updateSettings: () => undefined }, file)
    // Yedekteki takip onaysız indirme başlatmaz.
    expect(source.store.state.subscriptions[0]!.enabled).toBe(false)
    expect(result.pausedSubscriptions).toEqual([source.store.state.subscriptions[0]!.id])
    expect(source.store.state.subscriptions[0]).toMatchObject({ filter: { exclude: 'a', minSeconds: 5 }, skippedCount: 1 })
  })
})
