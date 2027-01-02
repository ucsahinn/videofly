import { describe, expect, it, vi } from 'vitest'
import type { Queue } from '../../src/main/queue'
import type { StoredSubscription } from '../../src/main/store'
import { Subscriptions } from '../../src/main/subscriptions'
import { setup } from './helpers'

const sub = (id: string): StoredSubscription => ({
  id, url: `https://www.youtube.com/playlist?list=PL${id}`, site: 'youtube', title: id, kind: 'playlist',
  preset: {} as StoredSubscription['preset'], folder: 'C:\\v', enabled: true, downloadedCount: 0, checking: false, seen: []
})

/** "Tümünü denetle" ilk takibin sorgusunda beklerken duran bir düzenek. */
function checkingAll() {
  const { store } = setup()
  store.state.subscriptions = [sub('a1'), sub('b2')]
  let answer!: () => void
  const lookup = vi.fn((_url: string) => new Promise((done) => {
    answer = () => done({ analysis: { type: 'collection', entries: [] } })
  }))
  const emit = vi.fn()
  const subs = new Subscriptions(store, { lookup, addEntries: () => undefined } as unknown as Queue, emit, () => undefined)
  const done = subs.check()
  return { subs, emit, lookup, finish: async () => { answer(); await done } }
}

describe('tümü denetlenirken sıradaki takip', () => {
  it('bırakıldıysa arayüze geri yayınlanmaz', async () => {
    const { subs, emit, lookup, finish } = checkingAll()
    subs.remove('b2')
    emit.mockClear()
    await finish()
    expect(emit.mock.calls.map(([e]) => e.item?.id)).not.toContain('b2')
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('duraklatıldıysa denetlenmez', async () => {
    const { subs, lookup, finish } = checkingAll()
    subs.update('b2', { enabled: false })
    const all = finish()
    await new Promise((done) => setTimeout(done, 0))
    expect(lookup).toHaveBeenCalledTimes(1)
    await all
  })
})

it('denetim sürerken eklenen sekme saat başını beklemeden taranır', async () => {
  const { store } = setup()
  store.state.subscriptions = [{ ...sub('a1'), url: 'https://www.youtube.com/@kanal', kind: 'channel', sections: ['videos'] }]
  const answers: (() => void)[] = []
  const lookup = vi.fn((_url: string, _limit: number, _sections: string[]) => new Promise((done) => {
    answers.push(() => done({ analysis: { type: 'collection', entries: [] } }))
  }))
  const subs = new Subscriptions(store, { lookup, addEntries: () => undefined } as unknown as Queue, () => undefined, () => undefined)
  const done = subs.check('a1')
  subs.update('a1', { sections: ['videos', 'shorts'] })
  answers[0]!()
  await new Promise((next) => setTimeout(next, 0))
  expect(lookup.mock.calls.map((c) => c[2])).toEqual([['videos'], ['videos', 'shorts']])
  answers[1]!()
  await done
  expect(store.state.subscriptions[0]!.unprimed).toBeUndefined()
})

it('sekmesi yazmayan takipte okunamayan sekme denetimi döngüye sokmaz', async () => {
  const { store } = setup()
  store.state.subscriptions = [{ ...sub('a1'), url: 'https://www.youtube.com/@kanal', kind: 'channel', sections: undefined, primeAll: true }]
  const lookup = vi.fn(async () => {
    if (lookup.mock.calls.length > 3) throw new Error('döngü')
    return { analysis: { type: 'collection', entries: [], failedSections: ['videos'] } }
  })
  await new Subscriptions(store, { lookup, addEntries: () => undefined } as unknown as Queue, () => undefined, () => undefined).check('a1')
  expect(lookup).toHaveBeenCalledTimes(1)
})
