import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanTitle, composeName, freeBaseName, PATH_LIMIT, safeName, truncate } from '../../src/main/lib/filenames'

describe('dosya adı', () => {
  it('Windows için güvenli, Türkçe ve emoji korunur', () => {
    expect(safeName('İstanbul: "Boğaz" <turu>? 🚀 a/b|*. ', 100)).toBe('İstanbul - Boğaz turu 🚀 a - b')
    expect(safeName('CON', 100)).toBe('_CON')
    expect(safeName('com1.txt', 100)).toBe('_com1.txt')
    expect(safeName('...', 100, 'video')).toBe('video')
  })
  it('emojiyi ortadan bölmez', () => {
    expect(truncate('ab👨‍👩‍👧cd', 5)).toBe('ab')
  })
  it('gönderi başlığından bağlantıları atar ve kısaltır', () => {
    const title = cleanTitle('x', { title: 'NASA - @NASA_Astronauts Splashdown confirmed! https://t.co/G5tVyqFbAu' })
    expect(title).toBe('NASA - @NASA_Astronauts Splashdown confirmed!')
    expect(cleanTitle('x', { title: `NASA - ${'uzun '.repeat(60)}` }).length).toBeLessThanOrEqual(91)
    expect(cleanTitle('instagram', { title: 'Video by ali', uploader: 'Ali', description: '\nGün batımı\n#x' })).toBe('Ali - Gün batımı')
  })
  it('var olanı ezmez: önce kimlik, sonra sayaç; yol sınırı', () => {
    const dir = 'C:\\v'
    const files = new Set([join(dir, 'ad.mp4')])
    const ask = (id?: string) => freeBaseName({ dir, title: 'ad', id, suffixes: ['.mp4'], exists: (p) => files.has(p), join })
    expect(ask('xyz')).toBe('ad [xyz]')
    expect(ask()).toBe('ad (2)')
    files.add(join(dir, 'ad [xyz].mp4'))
    expect(ask('xyz')).toBe('ad [xyz] (2)')
    const long = freeBaseName({ dir: `C:\\${'k'.repeat(150)}`, title: 'u'.repeat(300), suffixes: ['.mp4', '.pt-BR.srt'], exists: () => false, join })
    expect(154 + long.length + '.pt-BR.srt'.length).toBeLessThanOrEqual(PATH_LIMIT)
  })
})

describe('ad düzeni', () => {
  const parts = { author: 'Kanal', date: '20260531' }
  it('dört düzen; numara her zaman en başta', () => {
    expect(composeName('Başlık', { ...parts, pattern: 'title' })).toBe('Başlık')
    expect(composeName('Başlık', { ...parts, pattern: 'channel' })).toBe('Kanal - Başlık')
    expect(composeName('Başlık', { ...parts, pattern: 'date' })).toBe('2026-05-31 Başlık')
    expect(composeName('Başlık', { ...parts, pattern: 'date-channel', prefix: '07' })).toBe('07 2026-05-31 Kanal - Başlık')
    expect(composeName('Başlık')).toBe('Başlık')
  })
  it('bilinmeyen parça atlanır, başlıktaki kanal yinelenmez', () => {
    expect(composeName('Başlık', { pattern: 'date-channel' })).toBe('Başlık')
    expect(composeName('Başlık', { pattern: 'date-channel', author: '...', date: 'NA' })).toBe('Başlık')
    expect(composeName('Ali - Gün batımı', { pattern: 'channel', author: 'Ali' })).toBe('Ali - Gün batımı')
  })
  it('kötü niyetli kanal adı klasör dışına çıkamaz, başlığı da yutamaz', () => {
    const name = safeName(composeName('Başlık', { pattern: 'channel', author: '..\\..\\Windows/<x>|"?*:\u202e\u0000' }), 150)
    expect(name).not.toMatch(/[\\/:<>|"?*\u0000\u202e]/)
    expect(name.startsWith('.')).toBe(false)
    expect(name.endsWith('Başlık')).toBe(true)
    expect(safeName(composeName('Başlık', { pattern: 'channel', author: 'u'.repeat(500) }), 150)).toContain('Başlık')
    expect(safeName(composeName('a', { pattern: 'channel', author: 'CON.x' }), 150).startsWith('_')).toBe(true)
  })
})
