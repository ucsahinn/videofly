import { chmodSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { writeM3u8 } from '../../src/main/lib/m3u8'
import { record, setup, tempDir } from './helpers'

describe('kaldırma sürerken sürdürme', () => {
  it('kaldırılmakta olan satır yeniden indirilmeye başlamaz', async () => {
    let release = (): void => undefined
    const cookies = vi.fn(async () => ({ args: [], done: async () => undefined }))
    const { dir, queue, store } = setup({ cookies, dropEdits: () => new Promise<void>((done) => { release = done }) })
    store.state.downloads = [record({ status: 'paused', folder: dir })]
    const removing = queue.remove(['a1'], false)
    queue.resume(['a1'])
    await new Promise((done) => setTimeout(done, 20))
    const started = cookies.mock.calls.length
    release()
    await removing
    expect(started).toBe(0)
    expect(store.state.downloads).toHaveLength(0)
  })
})

describe('çalma listesi', () => {
  it('liste yazılamazsa kullanıcının klasöründe geçici dosya kalmaz', () => {
    const folder = join(tempDir(), 'albüm')
    mkdirSync(folder)
    const track = join(folder, 'bir.mp3')
    writeFileSync(track, 'x')
    const tracks = [{ order: 1, file: track, title: 'Bir' }]
    const list = writeM3u8(folder, 'Albüm', 'g1', tracks)!
    // Salt okunur hedefin üstüne yeniden adlandırma Windows'ta reddedilir.
    chmodSync(list, 0o444)
    try {
      expect(() => writeM3u8(folder, 'Albüm', 'g1', tracks)).toThrow()
      expect(readdirSync(folder).filter((n) => n.endsWith('.vftmp'))).toEqual([])
    } finally {
      chmodSync(list, 0o666)
    }
  })
})
