import { describe, expect, it, vi } from 'vitest'
import type { CollectionEntry, Section } from '@shared/types'
import { parseInfo, type RawInfo } from '../../src/main/engine/info'
import type { Queue } from '../../src/main/queue'
import { Subscriptions } from '../../src/main/subscriptions'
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
