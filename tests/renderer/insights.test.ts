import { describe, expect, it } from 'vitest'
import type { ResearchVideo, WatchedChannel } from '@shared/types'
import { en } from '../../src/renderer/src/i18n/en'
import { tr } from '../../src/renderer/src/i18n/tr'
import {
  coverOk, extremes, hook, markdown, neighbours, parseRpm, promo, quarters, revenue, shuffled, similarQuery, uploadFacts,
  weekdays, wordRows, wordsPerMinute
} from '../../src/renderer/src/lib/insights'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 31, 12)
const video = (i: number, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({
  id: `v${i}`, url: `https://youtu.be/v${i}`, title: `Video ${i}`, publishedAt: NOW - (i * 4 + 4) * DAY, exact: true,
  duration: 600, views: 1000, multiple: 1, ...patch
})
const many = (n: number, patch: (i: number) => Partial<ResearchVideo> = () => ({})) => Array.from({ length: n }, (_, i) => video(i, patch(i)))

describe('yükleme düzeni', () => {
  it('aralık, son 30 gün ve tipik süre', () => {
    expect(uploadFacts(many(10), NOW)).toEqual({ interval: 4, recent: 7, atLeast: false, length: 600 })
  })
  it('tarih ve süre yoksa sayı verilmez, 0 yazılmaz', () => {
    expect(uploadFacts(many(10, () => ({ publishedAt: undefined, duration: undefined })), NOW))
      .toEqual({ interval: undefined, recent: undefined, atLeast: false, length: undefined })
  })
  it('kaba tarihlerden aralık ölçülmez', () => {
    expect(uploadFacts(many(10, () => ({ exact: false })), NOW).interval).toBeUndefined()
  })
  it('az videoda hiçbiri yoktur', () => {
    expect(uploadFacts([video(0)], NOW)).toMatchObject({ interval: undefined, length: undefined })
    expect(uploadFacts([], NOW).recent).toBeUndefined()
  })
})

describe('çeyrekler ve uçlar', () => {
  it('her grupta 5 video yoksa karşılaştırma yoktur', () => {
    expect(quarters(many(19), NOW)).toBeUndefined()
    expect(quarters(many(20), NOW)?.best.count).toBe(5)
  })
  it('en iyi ve en zayıf ayrılır; süresi bilinmeyen grupta süre yazılmaz', () => {
    const list = many(20, (i) => ({ multiple: 20 - i, duration: i < 5 ? 900 : i >= 15 ? undefined : 600, title: 'a'.repeat(i < 5 ? 40 : 20) }))
    expect(quarters(list, NOW)).toEqual({ best: { count: 5, length: 900, titleLength: 40 }, worst: { count: 5, length: undefined, titleLength: 20 } })
  })
  it('üç günden yeni video "en zayıf" sayılmaz', () => {
    const list = many(8, (i) => ({ multiple: i + 1 }))
    list[0] = { ...list[0]!, multiple: 0.01, publishedAt: NOW - DAY }
    expect(extremes(list, NOW)?.worst.map((v) => v.id)).toEqual(['v1', 'v2', 'v3'])
    expect(extremes(many(5), NOW)).toBeUndefined()
  })
})

describe('başlık sözcükleri', () => {
  it('İ, I ve ı aynı sözcükte buluşur; küçük yazım gösterilir', () => {
    const titles = ['IŞIK testi', 'Işık nasıl', 'ışık deneyi', 'İstanbul turu', 'İSTANBUL gece', "istanbul'da sabah"]
    const rows = wordRows(many(6, (i) => ({ title: titles[i]!, multiple: i < 3 ? 3 : 1 })), NOW, 'tr')
    expect(rows).toEqual([
      { word: 'ışık', count: 3, multiple: 3, rest: 1 },
      { word: 'istanbul', count: 3, multiple: 1, rest: 3 }
    ])
  })
  it('boş sözcükler ve çıplak sayılar sayılmaz, yıl sayılır', () => {
    const rows = wordRows(many(8, (i) => ({ title: i < 4 ? 'ne ve the of 12 100 2026' : 'başka' })), NOW, 'tr')
    expect(rows.map((r) => r.word).sort()).toEqual(['2026', 'başka'])
  })
  it('en çok 8 satır, uzun girdide de', () => {
    const long = Array.from({ length: 30 }, (_, i) => `sözcük${String.fromCharCode(97 + (i % 26))}${i}`).join(' ')
    expect(wordRows(many(60, (i) => ({ title: i % 2 ? long : 'x' })), NOW, 'tr')).toHaveLength(8)
  })
})

describe('yayın günü ve gelir', () => {
  it('kesin tarih azsa gün dökümü yoktur', () => {
    expect(weekdays(many(9), NOW)).toBeUndefined()
    expect(weekdays(many(30, () => ({ exact: false })), NOW)).toBeUndefined()
    const found = weekdays(many(14), NOW)!
    expect(found.total).toBe(14)
    expect(found.rows.reduce((sum, r) => sum + r.count, 0)).toBe(14)
  })
  it('RPM yalnız kullanıcının yazdığıdır', () => {
    expect(['', ' ', 'abc', '0', '-1', '1,2,3', '1e9'].map(parseRpm)).toEqual(Array(7).fill(undefined))
    expect([parseRpm('1,5'), parseRpm('2.25')]).toEqual([1.5, 2.25])
  })
  it('izlenmesi eksik yükleme varsa toplam verilmez', () => {
    expect(revenue(many(10), 2, NOW)).toEqual({ recent: 14, median: 2, recentCount: 7 })
    expect(revenue(many(10, (i) => (i === 1 ? { views: undefined } : {})), 2, NOW).recent).toBeUndefined()
    expect(revenue(many(3, () => ({ views: undefined, publishedAt: undefined })), 2, NOW)).toEqual({ recent: undefined, median: undefined, recentCount: 0 })
  })
})

describe('açıklamadaki tanıtım izleri', () => {
  it('izleme parametreleri aynı bağlantıyı çoğaltmaz', () => {
    const { links } = promo('Al: https://www.shop.com/a?utm_source=x.\nhttps://shop.com/a/?fbclid=1 ve https://shop.com/b\n(bit.ly/abc)')
    expect(links.map(({ domain, count }) => [domain, count])).toEqual([['shop.com', 2], ['bit.ly', 1]])
  })
  it('e-posta, dosya adı ve saat damgası bağlantı değildir', () => {
    expect(promo('mail: a.b@firma.com\n00:00 Giriş\nindex.html dosyası... bitti.Sonra').links).toEqual([])
  })
  it('kod kalıpları', () => {
    const text = 'Use code SAVE10 today\nkod: yaz2026\nORMAN koduyla indirim\nİNDİRİM KODU: KIŞ25\nKAMP15 indirim koduyla'
    expect(promo(text).codes.map((c) => c.code)).toEqual(['SAVE10', 'yaz2026', 'ORMAN', 'KIŞ25', 'KAMP15'])
  })
  it('sıradan cümleler kod sayılmaz', () => {
    expect(promo('code review yaptık\nkaynak kodu açık\nkodu inceleyin\nhttps://a.com/?code=ABC123').codes).toEqual([])
  })
  it('sponsor satırları kaynak hâliyle gösterilir', () => {
    const lines = ['Bu videonun SPONSORU Acme', 'REKLAM içerir', 'Bir İŞ BİRLİĞİ', '#ad', 'affiliate link', 'Satış ortaklığı']
    expect(promo([...lines, '#adventure', 'düz satır'].join('\n')).sponsors).toEqual(lines)
  })
  it('boş ve çok uzun girdi', () => {
    expect(promo('')).toEqual({ links: [], codes: [], sponsors: [] })
    const started = performance.now()
    promo(`${'a.'.repeat(100_000)}\n${'kod '.repeat(50_000)}`)
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe('döküm', () => {
  const lines = [{ start: 0, text: 'bir iki üç dört beş altı yedi sekiz dokuz on' }, { start: 29, text: 'on bir on iki on üç on dört on beş' }, { start: 30, text: 'sonrası [Müzik]' }]
  it('dakikadaki sözcük ve açılış', () => {
    expect(wordsPerMinute(lines, 60)).toBe(21)
    expect(hook(lines)).not.toContain('sonrası')
    expect(wordsPerMinute([{ start: 0, text: 'kısa' }], 60)).toBeUndefined()
    expect(wordsPerMinute([], undefined)).toBeUndefined()
  })
})

describe('benzer arama, deneme ve kopyalama', () => {
  it('en çok 5 ayırt edici sözcük; kanal adı ve sayılar yok', () => {
    const query = similarQuery('Kuzey: Ormanda TEK başıma kulübe kurdum 12', ['kulübe', 'kamp', 'ahşap'], 'Kuzey Atölyesi', 'tr')
    expect(query.split(' ')).toHaveLength(5)
    expect(query).toContain('kulübe')
    expect(query).not.toMatch(/kuzey|12/)
    expect(similarQuery('ne ve bu', [], undefined, 'tr')).toBe('')
  })
  it('çevredeki videolar önce geride duran rapordan gelir', () => {
    const watched = [{ title: 'K', videos: [video(9)] }] as unknown as WatchedChannel[]
    expect(neighbours([{ type: 'keyword', term: 'x', videos: [video(1), video(1)], suggestions: [] }], watched, []).map((v) => v.url)).toEqual([video(1).url])
    expect(neighbours([], watched, [])[0]).toMatchObject({ url: video(9).url, author: 'K' })
    expect(neighbours([], [], [])).toEqual([])
  })
  it('karıştırma öğe kaybetmez', () => {
    expect(shuffled([1, 2, 3, 4], () => 0).sort()).toEqual([1, 2, 3, 4])
  })
  it('yalnız png, jpeg ve webp', () => {
    expect(coverOk({ type: 'image/webp', size: 10 })).toBe(true)
    expect([{ type: 'image/gif', size: 10 }, { type: 'image/png', size: 0 }, { type: 'image/png', size: 30e6 }].map(coverOk)).toEqual([false, false, false])
  })
  it('boş bölüm rapora girmez', () => {
    expect(markdown('T', [{ lines: ['a'] }, { heading: 'B', lines: [] }, { heading: 'C', lines: ['c'] }])).toBe('# T\n\n- a\n\n## C\n\n- c\n')
  })
})

describe('sözlükler', () => {
  const keys = (value: object, path = ''): string[] =>
    Object.entries(value).flatMap(([key, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${path}${key}.`) : [`${path}${key}`]))
  it('tr ve en aynı anahtarlara sahiptir', () => {
    expect(keys(en).sort()).toEqual(keys(tr).sort())
  })
})
