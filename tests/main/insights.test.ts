import { describe, expect, it } from 'vitest'
import type { ResearchVideo } from '@shared/types'
import {
  averagePerHour, engagement, keywordFacts, lengthPatterns, measuredPerHour, median, peaks, recentUploads, speedingUp, titlePatterns, toSrt, withMultiples
} from '@shared/insights'

const HOUR = 3_600_000
const video = (patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id: 'a', url: 'https://www.youtube.com/watch?v=aaaaaaa', title: 't', ...patch })

describe('ortanca ve kat', () => {
  it('ortanca tek ve çift sayıda doğru, boşta yok', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBeUndefined()
  })
  it('patlayan video kendi ölçüsünü kaydırmaz', () => {
    const list = withMultiples([100, 100, 1000, 100, 100, 100, 100].map((views) => ({ views })))
    expect(list[2]!.multiple).toBe(10)
    expect(list[0]!.multiple).toBe(1)
  })
  it('komşu yetmezse, izlenme yoksa ya da ortanca sıfırsa kat üretmez', () => {
    expect(withMultiples([1, 2, 3, 4, 5].map((views) => ({ views })))[0]!.multiple).toBeUndefined()
    expect(withMultiples([{ views: undefined }, ...[1, 1, 1, 1, 1, 1].map((views) => ({ views }))])[0]!.multiple).toBeUndefined()
    expect(withMultiples([5, 0, 0, 0, 0, 0, 0].map((views) => ({ views })))[0]!.multiple).toBeUndefined()
  })
  it('uzaktaki eski videolar değil yakın komşular ölçü olur', () => {
    const views = [...Array(12).fill(10), ...Array(30).fill(1000)]
    expect(withMultiples(views.map((v) => ({ views: v })))[0]!.multiple).toBe(1)
  })
})

describe('hız', () => {
  it('azalan izlenme hız sayılmaz', () => {
    expect(measuredPerHour([[0, 500], [5 * HOUR, 400]])).toBeUndefined()
    expect(measuredPerHour([[0, 500], [5 * HOUR, 1000]])).toBe(100)
  })
  it('bir saatten kısa ya da tek kayıt sayı vermez; pencere 48 saat', () => {
    expect(measuredPerHour([])).toBeUndefined()
    expect(measuredPerHour([[0, 10]])).toBeUndefined()
    expect(measuredPerHour([[0, 10], [HOUR / 2, 500]])).toBeUndefined()
    expect(measuredPerHour([[0, 0], [100 * HOUR, 500], [110 * HOUR, 700]])).toBe(20)
  })
  it('yayından bugüne ortalama', () => {
    expect(averagePerHour(100, 0, 10 * HOUR)).toBe(10)
    expect(averagePerHour(100, 10, 5)).toBeUndefined()
  })
  it('etkileşim', () => {
    expect(engagement({ views: 100, likes: 4, comments: 1 })).toBe(0.05)
    expect(engagement({ views: 100 })).toBeUndefined()
    expect(engagement({ views: 0, likes: 1 })).toBeUndefined()
  })
})

describe('örüntüler', () => {
  it('en az üç videoda geçen güçlü sözcük; bağlaç ve her başlıkta geçen ad elenir', () => {
    const list = ['Kanal ve Ev İNŞA', 'Kanal ev turu', 'Kanal ve EV', 'Kanal ev', 'Kanal ve ev 2', 'Kanal araba', 'Kanal deniz', 'Kanal kedi']
      .map((title, i) => video({ title, multiple: i < 5 ? 3 : 0.5 }))
    expect(titlePatterns(list)).toEqual([{ key: 'Ev', count: 5, multiple: 3 }])
  })
  it('süre aralıkları sırayla', () => {
    const list = [100, 100, 100, 1300, 1300, 1300, 500].map((duration) => video({ duration, multiple: duration / 100 }))
    expect(lengthPatterns(list)).toEqual([{ key: 'short', count: 3, multiple: 1 }, { key: 'extra', count: 3, multiple: 13 }])
  })
  it('sözcük olguları', () => {
    const now = 1000 * 24 * HOUR
    const list = Array.from({ length: 10 }, (_, i) =>
      video({ title: i < 7 ? 'Minecraft EV yapımı' : 'başka', views: i, author: i % 2 ? 'a' : 'b', publishedAt: i < 4 ? now - HOUR : 0 }))
    expect(keywordFacts('minecraft ev', list, now)).toEqual({ medianViews: 4.5, channels: 2, fresh: 4, exact: 7, total: 10 })
  })
  it('yeni yayınlanan video başkalarının ölçüsünü düşürmez', () => {
    const now = 100 * 24 * HOUR
    const old = Array.from({ length: 5 }, () => video({ views: 100, publishedAt: 0 }))
    const young = Array.from({ length: 6 }, () => video({ views: 1, publishedAt: now - HOUR }))
    expect(withMultiples([...young, ...old, video({ views: 300, publishedAt: 0 })], now).at(-1)!.multiple).toBe(3)
  })
  it('büyük harfli İngilizce sözcük Türkçe küçültmeyle kaybolmaz', () => {
    const list = Array.from({ length: 8 }, () => video({ title: 'IPHONE ve AI' }))
    expect(keywordFacts('iphone ai', list, 0).exact).toBe(8)
    expect(keywordFacts('ISI', [video({ title: 'ısı' })], 0).exact).toBe(1)
  })
  it('kaba tarihli "1 yıl önce" son bir yıla sayılmaz', () => {
    const now = 1000 * 24 * HOUR
    const at = now - 364 * 24 * HOUR
    expect(keywordFacts('x', [video({ publishedAt: at }), video({ publishedAt: at, exact: true })], now).fresh).toBe(1)
  })
  it('son 30 gün', () => {
    expect(recentUploads([{ publishedAt: 0 }, { publishedAt: 40 * 24 * HOUR }, {}], 41 * 24 * HOUR)).toBe(1)
  })
})

describe('tepeler', () => {
  const curve = (values: number[]) => values.map((value, i) => ({ start: i * 10, end: (i + 1) * 10, value }))
  it('açılış sayılmaz, tepeler çakışmaz ve zaman sırasındadır', () => {
    const values = Array(40).fill(0.1)
    values[0] = 1
    values[30] = 0.9
    values[31] = 0.85
    values[10] = 0.8
    const found = peaks(curve(values), 2)
    expect(found.map((p) => p.value)).toEqual([0.8, 0.9])
    expect(found[1]!.start).toBeGreaterThanOrEqual(found[0]!.end)
  })
  it('düz ya da boş eğride tepe yok', () => {
    expect(peaks([])).toEqual([])
    expect(peaks(curve(Array(20).fill(0.5)))).toEqual([])
  })
})

describe('hızlanma ve SRT', () => {
  it('yalnız belirgin ve gürültüden büyük artış hızlanmadır', () => {
    expect(speedingUp([[0, 0], [4 * HOUR, 400], [8 * HOUR, 1400]])).toBe(true)
    expect(speedingUp([[0, 0], [4 * HOUR, 400], [8 * HOUR, 900]])).toBe(false)
    expect(speedingUp([[0, 0], [4 * HOUR, 10], [8 * HOUR, 100]])).toBe(false)
    expect(speedingUp([[0, 0], [HOUR, 400], [2 * HOUR, 2000]])).toBe(false)
    expect(speedingUp([])).toBe(false)
  })
  it('SRT satırları üst üste binmez', () => {
    expect(toSrt([{ start: 1.5, text: 'ğ' }, { start: 3, text: 'b' }])).toBe(
      '1\r\n00:00:01,500 --> 00:00:03,000\r\nğ\r\n\r\n2\r\n00:00:03,000 --> 00:00:08,000\r\nb\r\n')
  })
})
