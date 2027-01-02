import { describe, expect, it, vi } from 'vitest'
import { Store } from '../../src/main/store'
import { defaultSettings } from '../../src/main/settings'
import { join } from 'node:path'
import { record, setup } from './helpers'

const started = vi.hoisted(() => [] as string[])
vi.mock('../../src/main/engine/download', async (original) => ({
  ...(await original<typeof import('../../src/main/engine/download')>()),
  download: async (_engines: unknown, job: { id: string }) => {
    started.push(job.id)
    return new Promise(() => undefined)
  }
}))

const row = (id: string, patch = {}) => record({ id, url: `https://vimeo.com/${id.charCodeAt(0)}`, site: 'vimeo', status: 'queued', analyzed: true, ...patch })

const seeded = (rows = ['a', 'b', 'c', 'd'].map((id) => row(id))) => {
  const made = setup()
  made.store.state.settings.concurrent = 0
  made.store.state.downloads.push(...rows)
  const order = () => made.store.state.downloads.map((d) => d.id).join('')
  return { ...made, order }
}

describe('sırayı değiştirme', () => {
  it('verilen sırayla öne ya da sona taşır ve yeniden açılınca korunur', () => {
    const { queue, order, store, dir } = seeded()
    queue.reorder(['d', 'c'], 'a')
    expect(order()).toBe('dcab')
    queue.reorder(['d'], null)
    expect(order()).toBe('cabd')
    store.flush()
    expect(new Store(join(dir, 'state.json'), defaultSettings(dir, 'tr')).state.downloads.map((d) => d.id).join('')).toBe('cabd')
  })

  it('bilinmeyen kimlik, taşınanın önü ve bekleyen olmayan satır sırayı bozmaz', () => {
    const { queue, order } = seeded([row('a', { status: 'done' }), row('b'), row('c', { status: 'paused' }), row('d')])
    queue.reorder(['d'], 'yok')
    queue.reorder(['b', 'd'], 'd')
    queue.reorder(['yok', 'a', 'c'], 'b')
    expect(order()).toBe('abcd')
    queue.reorder(['yok', 'd'], 'a')
    expect(order()).toBe('dabc')
  })

  it('grupta bekleyenler numaralarını yeni sırayla paylaşır, biten yerinde kalır', () => {
    const group = { id: 'g', title: 'G', kind: 'playlist' as const, url: 'https://vimeo.com/x', folder: 'C:\\v', total: 3 }
    const { queue, store, events } = seeded([
      row('a', { group, groupIndex: 1, status: 'done' }), row('b', { group, groupIndex: 2 }), row('c', { group, groupIndex: 3 })
    ])
    queue.reorder(['c'], 'b')
    expect(store.state.downloads.map((d) => [d.id, d.groupIndex])).toEqual([['a', 1], ['c', 2], ['b', 3]])
    expect(events.filter((e) => e.type === 'download')).toHaveLength(2)
  })

  it('sıradaki başlayan iş yeni sıraya uyar', async () => {
    const { queue, store } = seeded()
    queue.reorder(['c'], 'a')
    store.state.settings.concurrent = 1
    queue.pump()
    await vi.waitFor(() => expect(started).toEqual(['c']))
    expect(queue.busy()).toBe(true)
    // Süren iş taşınmaz.
    queue.reorder(['c'], null)
    expect(store.state.downloads[0]!.id).toBe('c')
  })

  it('duraklatılmış ve bitmiş satırlar iş sayılmaz', () => {
    const { queue } = seeded([row('a', { status: 'done' }), row('b', { status: 'paused' }), row('c', { status: 'error' })])
    expect(queue.busy()).toBe(false)
    // Kaldırılmaları "bitince kapat" seçimini bozmaz.
    expect(queue.holds(['a', 'b', 'c', 'yok'])).toBe(false)
  })

  it('indirme sonrası düzenleme iş sayılır; bitince haber verilir', async () => {
    let finish!: () => void
    const onActivity = vi.fn()
    const made = setup({ onActivity, after: () => new Promise<void>((done) => { finish = done }) })
    made.store.state.downloads.push(row('a', { status: 'done', then: { output: 'mp4' }, filePath: process.execPath }))
    const running = made.queue.resumeThen()
    expect(made.queue.busy()).toBe(true)
    expect(made.queue.holds(['a'])).toBe(true)
    onActivity.mockClear()
    finish()
    await running
    await vi.waitFor(() => expect(onActivity).toHaveBeenCalled())
    await vi.waitFor(() => expect(made.queue.busy()).toBe(false))
  })
})
