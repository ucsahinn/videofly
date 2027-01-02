import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AppEvent } from '@shared/types'
import { exportData, importData } from '../../src/main/data'
import { SavedChannels } from '../../src/main/saved-channels'
import { setup, tempDir } from './helpers'

const ID = `UC${'a'.repeat(22)}`
const channel = (extra = {}) => ({ url: `https://youtube.com/channel/${ID}/videos?x=1`, title: 'Kanal', coverId: 'abcdefghijk', followers: 100, medianViews: 50, ...extra })

function make(dir = tempDir()) {
  const events: AppEvent[] = []
  const file = join(dir, 'saved-channels.json')
  const saved = new SavedChannels({ file, thumbs: { register: (u) => `vf:${u}` }, emit: (e) => events.push(e), log: () => undefined })
  return { dir, file, saved, events }
}

describe('kaydedilen kanallar', () => {
  it('yalnız YouTube kanal adresi; adres ve görsel yeniden kurulur', () => {
    const { saved } = make()
    for (const url of ['https://kotu.example/@a', 'https://www.youtube.com/watch?v=abcdefghijk', 'https://www.youtube.com/channel/kisa', 'dosya', 5]) {
      expect(saved.save(channel({ url })).ok).toBe(false)
    }
    expect(saved.save(channel({ title: ' ' })).ok).toBe(false)
    const first = saved.save(channel({ note: 'dışarıdan', tags: ['x'], savedAt: 1, thumb: 'https://kotu.example/t.jpg' }))
    expect(first.ok && first.value).toMatchObject({ id: ID, url: `https://www.youtube.com/channel/${ID}`, thumb: 'vf:https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg', note: '' })
    expect(first.ok && first.value.tags).toBeUndefined()
    expect(first.ok && first.value.savedAt).toBeGreaterThan(1)
  })

  it('yeniden kaydetmek kaydedildiği andaki sayıları değiştirmez; @ad tek kayıttır', () => {
    const { saved, events, dir } = make()
    saved.save(channel({ url: 'https://www.youtube.com/@Kuzey' }))
    const again = saved.save(channel({ url: 'https://youtube.com/@kuzey', followers: 999 }))
    expect(again.ok && again.value).toMatchObject({ id: '@kuzey', followers: 100 })
    expect(events.map((e) => e.type)).toEqual(['saved-channel'])
    expect(make(dir).saved.list()).toHaveLength(1)
  })

  it('not, en çok 10 etiket, silme ve geri alma', () => {
    const { saved, events, dir } = make()
    saved.save(channel())
    saved.note(ID, 'n'.repeat(3000))
    saved.update(ID, { tags: Array.from({ length: 14 }, (_, i) => `e${i}`), followers: 7 })
    const before = saved.list()[0]!
    expect(before).toMatchObject({ note: 'n'.repeat(2000), followers: 100 })
    expect(before.tags).toHaveLength(10)
    saved.remove(ID)
    expect(events.at(-1)).toEqual({ type: 'saved-channel-removed', id: ID })
    expect(make(dir).saved.list()).toEqual([])
    const back = saved.restore(before)
    expect(back.ok && back.value).toEqual(before)
    expect(make(dir).saved.list()).toEqual([before])
  })

  it('yazılamayan değişiklik geri alınır', () => {
    const { saved, file } = make()
    saved.save(channel())
    saved.note(ID, 'eski')
    // Geçici dosyanın yerinde klasör varken yazılamaz.
    mkdirSync(`${file}.tmp`)
    expect(() => saved.note(ID, 'yeni')).toThrow()
    expect(() => saved.remove(ID)).toThrow()
    expect(saved.update(ID, { tags: ['a'] }).ok).toBe(false)
    expect(saved.save(channel({ url: 'https://www.youtube.com/@b' })).ok).toBe(false)
    expect(saved.list().map((c) => [c.id, c.note, c.tags])).toEqual([[ID, 'eski', undefined]])
  })

  it('en çok 500; bozuk dosya saklanır', () => {
    const { saved, dir, file } = make()
    for (let i = 0; i < 500; i++) saved.save(channel({ url: `https://www.youtube.com/@k${i}` }))
    expect(saved.save(channel()).ok).toBe(false)
    expect(saved.save(channel({ url: 'https://www.youtube.com/@k0' })).ok).toBe(true)
    writeFileSync(file, '{bozuk')
    expect(make(dir).saved.list()).toEqual([])
    expect(existsSync(`${file}.corrupt`)).toBe(true)
  }, 30_000) // 500 eşzamanlı ve diske boşaltılan yazım yük altında yavaş

  it('yedekle taşınır; var olan ezilmez; eski yedek yüklenir', async () => {
    const source = make()
    source.saved.save(channel())
    source.saved.save(channel({ url: 'https://www.youtube.com/@b', title: 'B' }))
    const { store, queue } = setup()
    const backup = join(tempDir(), 'yedek.json')
    await exportData(store, 'backup', backup, [], source.saved.list())
    expect(readFileSync(backup, 'utf8')).not.toContain('vf:https')

    const target = make()
    target.saved.save(channel({ followers: 5 }))
    const deps = { store, queue, emit: () => undefined, updateSettings: () => undefined, savedChannels: target.saved }
    await importData(deps, backup)
    expect(target.saved.list().map((c) => [c.title, c.followers])).toEqual([['Kanal', 5], ['B', 100]])

    const old = join(tempDir(), 'eski.json')
    writeFileSync(old, JSON.stringify({ videofly: 1, downloads: [] }))
    await importData(deps, old)
    expect(target.saved.list()).toHaveLength(2)
  }, 30_000)
})
