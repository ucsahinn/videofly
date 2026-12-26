import { describe, expect, it, vi } from 'vitest'
import type { CollectionEntry } from '@shared/types'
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
