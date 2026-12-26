import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { record, setup } from './helpers'

vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_e: unknown, o: { target: string }) => o.target.endsWith('/videos')
    ? { _type: 'playlist', channel: 'A', entries: [{ id: 'video01', url: 'https://www.youtube.com/watch?v=video01', title: 'V1' }] }
    : o.target.endsWith('/playlists')
      ? { _type: 'playlist', channel: 'A', entries: [{ id: 'PL1', url: 'https://www.youtube.com/playlist?list=PL1', title: 'L1' }] }
      : new (await import('../../src/main/engine/errors')).EngineError('unknown', 'This channel does not have a shorts tab')
}))

const temp = (folder: string, id: string): string => {
  const dir = join(folder, '.videofly-temp', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '0.png'), 'x')
  return dir
}

describe('yarım indirme klasörleri', () => {
  it('satır kaldırılınca silinir', async () => {
    const ctx = setup()
    const item = record({ id: 'aaaaaaaaaa', status: 'error' })
    ctx.store.state.downloads.push(item)
    const dir = temp(item.folder, item.id)
    await ctx.queue.remove([item.id], false)
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(join(item.folder, '.videofly-temp'))).toBe(false)
  })

  it('açılışta yalnız sahipsiz olanlar süpürülür', async () => {
    const ctx = setup()
    ctx.store.healthy = true
    const nested = join(ctx.store.state.settings.folder, 'Liste')
    const item = record({ id: 'bbbbbbbbbb', status: 'error', folder: nested })
    ctx.store.state.downloads.push(item)
    const kept = temp(nested, item.id)
    const stale = temp(nested, 'cccccccccc')
    const root = temp(ctx.store.state.settings.folder, 'dddddddddd')
    // Bizim kimlik biçimimizde olmayan dizin ve temp dışındaki dosya kullanıcının olabilir.
    const foreign = temp(nested, 'belgelerim')
    const outside = join(nested, 'eeeeeeeeee')
    mkdirSync(outside)
    await ctx.queue.sweepTemp()
    expect([kept, foreign, outside].map((p) => existsSync(p))).toEqual([true, true, true])
    expect([stale, root].map((p) => existsSync(p))).toEqual([false, false])
  })

  it('durum dosyası okunamadıysa hiçbir şey silinmez', async () => {
    const ctx = setup()
    ctx.store.healthy = false
    const dir = temp(ctx.store.state.settings.folder, 'cccccccccc')
    await ctx.queue.sweepTemp()
    expect(existsSync(dir)).toBe(true)
  })
})

describe('kanal sayacı', () => {
  it('oynatma listeleri video sayılmaz', async () => {
    const ctx = setup()
    const [id] = ctx.queue.add({ text: 'https://www.youtube.com/@a' }).added
    await vi.waitFor(() => expect(ctx.store.state.downloads.find((d) => d.id === id)?.status).toBe('choose'))
    expect(ctx.store.state.downloads[0]!.collection).toMatchObject({ kind: 'channel', count: 1 })
    expect(ctx.store.list(id!)!.entries).toHaveLength(2)
  })
})
