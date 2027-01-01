import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AppEvent } from '@shared/types'
import { exportData, importData } from '../../src/main/data'
import { Ideas } from '../../src/main/ideas'
import { setup, tempDir } from './helpers'

const video = (id = 'abcdefghijk', extra = {}) => ({ id, title: 'Başlık', url: 'https://kotu.example/x', ...extra })
function make(dir = tempDir()) {
  const events: AppEvent[] = []
  const file = join(dir, 'ideas.json')
  const ideas = new Ideas({ file, thumbs: { register: (u) => `vf:${u}` }, emit: (e) => events.push(e), log: () => undefined })
  return { dir, file, ideas, events }
}

describe('fikirler', () => {
  it('adres ve görsel kimlikten kurulur; not korunur, sayılar yenilenir; yeniden açılışta kalır', () => {
    const { ideas, events, dir } = make()
    expect(ideas.save({ id: 'kısa', title: 't' }).ok).toBe(false)
    const first = ideas.save(video(undefined, { views: 10, thumb: 'https://kotu.example/t.jpg', channelUrl: 'https://kotu.example/@a' }))
    expect(first.ok && first.value).toMatchObject({ url: 'https://www.youtube.com/watch?v=abcdefghijk', thumb: 'vf:https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg', note: '' })
    expect(first.ok && first.value.channelUrl).toBeUndefined()
    ideas.note('abcdefghijk', 'n'.repeat(3000))
    const again = ideas.save(video(undefined, { views: 20 }))
    expect(again.ok && again.value).toMatchObject({ views: 20, note: 'n'.repeat(2000) })
    expect(events.map((e) => e.type)).toEqual(['idea', 'idea', 'idea'])
    expect(make(dir).ideas.list()[0]).toMatchObject({ views: 20 })
    ideas.remove('abcdefghijk')
    expect(events.at(-1)).toEqual({ type: 'idea-removed', id: 'abcdefghijk' })
    expect(make(dir).ideas.list()).toEqual([])
  })

  it('silinen kayıt aşaması, etiketi, notu ve tarihiyle geri gelir; yeniden kaydedilen ezilmez', () => {
    const { ideas, dir } = make()
    ideas.save(video())
    ideas.update('abcdefghijk', { stage: 'idea', tags: ['a'] })
    ideas.note('abcdefghijk', 'not')
    const old = ideas.list()[0]!
    ideas.remove(old.id)
    expect(ideas.restore({ ...old, savedAt: 5 }).ok).toBe(true)
    expect(make(dir).ideas.list()[0]).toMatchObject({ stage: 'idea', tags: ['a'], note: 'not', savedAt: 5 })
    expect(ideas.restore({ ...old, note: 'başka' })).toMatchObject({ value: { note: 'not' } })
    expect(ideas.restore({ id: '../x', title: 't' }).ok).toBe(false)
  })

  it('yazılamayan not ve silme hata verir, eski hâl kalır', () => {
    const { ideas, file } = make()
    ideas.save(video())
    ideas.note('abcdefghijk', 'eski')
    // Geçici dosyanın yerinde klasör varken yazılamaz.
    mkdirSync(`${file}.tmp`)
    expect(() => ideas.note('abcdefghijk', 'yeni')).toThrow()
    expect(() => ideas.remove('abcdefghijk')).toThrow()
    expect(ideas.save(video('zzzzzzzzzzz')).ok).toBe(false)
    expect(ideas.list().map((i) => [i.id, i.note])).toEqual([['abcdefghijk', 'eski']])
  })

  it('en çok 500; bozuk dosya saklanır', () => {
    const { ideas, dir, file } = make()
    for (let i = 0; i < 500; i++) ideas.save(video(`id${String(i).padStart(9, '0')}`))
    expect(ideas.save(video('zzzzzzzzzzz')).ok).toBe(false)
    expect(ideas.save(video('id000000000')).ok).toBe(true)
    writeFileSync(file, '{bozuk')
    expect(make(dir).ideas.list()).toEqual([])
    expect(existsSync(`${file}.corrupt`)).toBe(true)
  }, 30_000) // 500 eşzamanlı ve diske boşaltılan yazım yük altında yavaş

  it('yedekle taşınır; yedekteki girdi doğrulanır ve var olanı ezmez', async () => {
    const source = make()
    source.ideas.save(video())
    const { store, queue, dir } = setup()
    const backup = join(dir, 'yedek.json')
    await exportData(store, 'backup', backup, source.ideas.list())
    expect(readFileSync(backup, 'utf8')).not.toContain('mqdefault')
    const data = JSON.parse(readFileSync(backup, 'utf8'))
    data.ideas.push({ id: '../../x', title: 'kötü' }, { id: 'bbbbbbbbbbb', title: 'b', publishedAt: 1e300, url: 'https://www.youtube.com/shorts/x' }, 5)
    writeFileSync(backup, JSON.stringify(data))
    const to = make()
    to.ideas.save(video(undefined, { title: 'benim' }))
    await importData({ store, queue, emit: () => undefined, updateSettings: () => undefined, ideas: to.ideas }, backup)
    expect(to.ideas.list().map((i) => [i.title, i.url])).toEqual([
      ['benim', 'https://www.youtube.com/watch?v=abcdefghijk'],
      ['b', 'https://www.youtube.com/shorts/bbbbbbbbbbb']
    ])
    // Takvim dışı an CSV'yi düşürürdü.
    expect(to.ideas.list()[1]!.publishedAt).toBeUndefined()
  })
})
