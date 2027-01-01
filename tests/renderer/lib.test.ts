import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET, type Download, type Preset } from '@shared/types'
import { folderName, formatBytes, formatDuration, formatPercent, formatRemaining, formatSpeed, parseTime } from '@/lib/format'
import { extractLinks } from '@/lib/links'
import { QUALITIES, presetSentence, qualityChoices } from '@/lib/preset'
import { languageLabel, splitLanguages } from '@/lib/languages'
import { clearable, counts, visibleIds, type ListView } from '@/lib/list'
import { EMPTY_SELECTION, select, selectAll } from '@/lib/selection'

describe('biçimleme', () => {
  it('boyut ve hızı dile göre yazar', () => {
    expect(formatBytes(1.5 * 1024 ** 3, 'tr')).toBe('1,5 GB')
    expect(formatBytes(1.5 * 1024 ** 3, 'en')).toBe('1.5 GB')
    expect(formatBytes(512, 'en')).toBe('512 B')
    expect(formatSpeed(12 * 1024 ** 2, 'tr')).toBe('12 MB/sn')
    expect(formatSpeed(12 * 1024 ** 2, 'en')).toBe('12 MB/s')
  })
  it('yüzde ve süreyi yazar', () => {
    expect(formatPercent(0.429, 'tr')).toBe('%42')
    expect(formatPercent(0.429, 'en')).toBe('42%')
    expect(formatRemaining(61, 'tr')).toBe('1 dk kaldı')
    expect(formatRemaining(12, 'en')).toBe('12 s left')
    expect(formatRemaining(3720, 'tr')).toBe('1 sa 2 dk kaldı')
    expect(formatDuration(3723)).toBe('1:02:03')
    expect(formatDuration(65)).toBe('1:05')
  })
  it('zaman alanını okur', () => {
    expect(parseTime('1:02:03')).toBe(3723)
    expect(parseTime('90')).toBe(90)
    expect(parseTime('a:1')).toBeNull()
    expect(parseTime('')).toBeNull()
  })
  it('klasör adını alır', () => {
    expect(folderName('C:\\Users\\a\\Downloads\\Videofly\\')).toBe('Videofly')
  })
})

describe('bağlantı bulma', () => {
  it('metindeki bağlantıları ayıklar ve yinelenenleri atar', () => {
    expect(extractLinks('bak: https://youtu.be/abc, ve (https://x.com/a/status/1) https://youtu.be/abc')).toEqual([
      'https://youtu.be/abc',
      'https://x.com/a/status/1'
    ])
  })
  it('şemasız bağlantıyı tamamlar', () => {
    expect(extractLinks('youtube.com/watch?v=1')).toEqual(['https://youtube.com/watch?v=1'])
    expect(extractLinks('www.tiktok.com')).toEqual(['https://www.tiktok.com'])
  })
  it('arama metnini bağlantı saymaz', () => {
    expect(extractLinks('lofi müzik 2.5 saat')).toEqual([])
    expect(extractLinks('node.js dersi')).toEqual([])
  })
})

describe('tercih cümlesi', () => {
  const read = (preset: Preset, lang: 'tr' | 'en') => presetSentence(preset, 'C:\\x\\Videofly', lang).map((s) => s.text).join('')
  it('video cümlesi', () => {
    expect(read(DEFAULT_PRESET, 'tr')).toBe('Video olarak, en yüksek kalitede, özgün biçimde, altyazısız, Videofly klasörüne indir.')
    expect(read(DEFAULT_PRESET, 'en')).toBe('Download as video in the highest quality, in its original format, without subtitles, to the Videofly folder.')
    const p: Preset = { ...DEFAULT_PRESET, quality: 2160, compat: 'universal', subtitles: { ...DEFAULT_PRESET.subtitles, enabled: true } }
    expect(read(p, 'tr')).toBe('Video olarak, 4K kalitede, MP4 (H.264) olarak, Türkçe ve İngilizce altyazıyla, Videofly klasörüne indir.')
  })
  it('ses cümlesinde görüntü ve altyazı yoktur', () => {
    const p: Preset = { ...DEFAULT_PRESET, kind: 'audio', audioFormat: 'mp3' }
    expect(read(p, 'tr')).toBe('Ses olarak, MP3 biçiminde, Videofly klasörüne indir.')
    expect(read(p, 'en')).toBe('Download as audio in MP3 format, to the Videofly folder.')
    expect(read({ ...p, audioFormat: 'original' }, 'en')).toBe('Download as audio in its original format, to the Videofly folder.')
  })
})

const item = (id: string, patch: Partial<Download>): Download => ({
  id, url: id, site: 'youtube', title: id, status: 'done', preset: DEFAULT_PRESET, progress: 1, folder: 'f', createdAt: 0, ...patch
})

describe('süzme ve sıralama', () => {
  const items = [
    item('a', { title: 'Işık Gösterisi', createdAt: 1, bytesTotal: 10 }),
    item('b', { title: 'Zeytin', createdAt: 3, status: 'downloading', bytesTotal: 30 }),
    item('c', { title: 'Arı', createdAt: 2, status: 'error', preset: { ...DEFAULT_PRESET, kind: 'audio' } })
  ]
  const view: ListView = { query: '', state: 'all', kind: 'all', sort: 'newest' }
  it('sıralar', () => {
    expect(visibleIds(items, view)).toEqual(['b', 'c', 'a'])
    expect(visibleIds(items, { ...view, sort: 'title' })).toEqual(['c', 'a', 'b'])
    expect(visibleIds(items, { ...view, sort: 'size' })).toEqual(['b', 'a', 'c'])
  })
  it('durum, tür ve aramayla süzer', () => {
    expect(visibleIds(items, { ...view, state: 'active' })).toEqual(['b'])
    expect(visibleIds(items, { ...view, state: 'error' })).toEqual(['c'])
    expect(visibleIds(items, { ...view, kind: 'audio' })).toEqual(['c'])
    expect(visibleIds(items, { ...view, query: 'isik' })).toEqual(['a'])
  })
})

describe('seçim', () => {
  const order = ['a', 'b', 'c', 'd']
  it('tek, ekle çıkar ve aralık', () => {
    const one = select(EMPTY_SELECTION, order, 'b', {})
    expect([...one.ids]).toEqual(['b'])
    expect([...select(one, order, 'd', { shift: true }).ids]).toEqual(['b', 'c', 'd'])
    const two = select(one, order, 'd', { ctrl: true })
    expect([...two.ids]).toEqual(['b', 'd'])
    expect([...select(two, order, 'b', { ctrl: true }).ids]).toEqual(['d'])
  })
  it('tümünü seçer', () => {
    expect([...selectAll(order).ids]).toEqual(order)
  })
})

describe('özel kalite yüksekliği', () => {
  it('menülerde sırasına girer, sabitlerde liste değişmez', () => {
    expect(qualityChoices(1080)).toBe(QUALITIES)
    expect(qualityChoices('best')).toBe(QUALITIES)
    expect(qualityChoices(576)).toEqual(['best', 4320, 2160, 1440, 1080, 720, 576, 480, 360])
  })
  it('cümlede okunur', () => {
    const text = presetSentence({ ...DEFAULT_PRESET, quality: 576 }, 'C:\\Videolar', 'tr').map((s) => s.text).join('')
    expect(text).toContain('576p kalitede')
  })
})

describe('sayaçlar', () => {
  it('toplam, süren ve biten', () => {
    const item = (status: Download['status']) => ({ status }) as Download
    expect(counts({ a: item('done'), b: item('downloading'), c: item('processing'), d: item('error') })).toEqual({ total: 4, videos: 4, running: 2, done: 1 })
  })
})

describe('languages', () => {
  const auto = (code: string) => ({ code, name: code, auto: true })
  it('adları arayüz dilinde yazar, tanımadığında motorun adını bırakır', () => {
    expect(languageLabel(auto('en-US'), 'tr')).toBe('İngilizce (ABD)')
    expect(languageLabel(auto('en-orig'), 'tr')).toBe('İngilizce (özgün)')
    expect(languageLabel({ code: 'en-ehkg1hFWq8A', name: 'English - CC1' }, 'tr')).toBe('English - CC1')
  })
  it('tercih, Türkçe, İngilizce, özgün dil ve elle hazırlananları öne alır', () => {
    const options = [auto('ab'), auto('ja-orig'), { code: 'fr', name: 'French' }, auto('en'), auto('tr'), auto('de')]
    const { featured, rest } = splitLanguages(options, ['de'], ['ja'], true)
    expect(featured.map((o) => o.code)).toEqual(['de', 'tr', 'en', 'ja-orig', 'fr'])
    expect(rest.map((o) => o.code)).toEqual(['ab'])
  })
})

describe('tamamlananları temizle', () => {
  it('üzerinde düzenleme bekleyen ya da süren satıra dokunmaz', () => {
    const rows = { a: { id: 'a', status: 'done' }, b: { id: 'b', status: 'done', editPending: true }, c: { id: 'c', status: 'done' }, d: { id: 'd', status: 'error' } }
    const edits = { j: { id: 'j', downloadId: 'c', status: 'running' }, k: { id: 'k', downloadId: 'a', status: 'done' } }
    expect(clearable(rows as never, edits as never)).toEqual(['a'])
  })
})
