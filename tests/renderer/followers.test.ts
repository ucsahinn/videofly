import { describe, expect, it } from 'vitest'
import type { ResearchVideo } from '@shared/types'
import { finds } from '@/i18n/finds'
import { alertSentence, followerWindow, groupMarks, parseAlert, parseCount, segments } from '@/lib/followers'
import { limitChannels } from '@/lib/niche'

const DAY = 24 * 3_600_000
const NOW = new Date(2027, 0, 30, 12).getTime()
const ago = (days: number) => NOW - days * DAY
const video = (id: string, days: number, exact = true): ResearchVideo => ({ id, url: id, title: id, publishedAt: ago(days), exact })
const points = [40, 20, 19, 3, 0].map((days) => ({ at: ago(days), count: 1000 - days }))

describe('aralık seçme', () => {
  const videos = [video('a', 60), video('b', 10), video('c', 2), video('kaba', 2, false)]
  it('yalnız aralıktaki ölçümleri ve tarihi kesin videoları alır', () => {
    const week = followerWindow(points, videos, 7, NOW)
    expect(week.points.map((p) => p.at)).toEqual([ago(3), ago(0)])
    expect(week.videos.map((v) => v.id)).toEqual(['c'])
    expect(week.from).toBe(ago(7))
  })
  it('tümü en eski ölçüm ya da videodan başlar', () => {
    const all = followerWindow(points, videos, 0, NOW)
    expect(all.from).toBe(ago(60))
    expect(all.points).toHaveLength(5)
    expect(all.videos).toHaveLength(3)
  })
  it('hiç veri yoksa da eksen boş kalmaz', () => {
    expect(followerWindow([], [], 0, NOW)).toMatchObject({ from: ago(1), to: NOW, points: [] })
  })
  it('uzun boşluk çizgiyi böler, ara değer üretilmez', () => {
    expect(segments(points).map((s) => s.length)).toEqual([1, 2, 1, 1])
    expect(segments([])).toEqual([])
  })
})

describe('işaret gruplama', () => {
  it('aynı günü ve eksende üst üste binen günleri toplar', () => {
    const marks = groupMarks([video('b', 20), video('a', 20), video('c', 19), video('d', 3)], points, ago(28), NOW, 0.05)
    expect(marks.map((m) => m.days.map((d) => d.videos.map((v) => v.id)))).toEqual([[['b', 'a'], ['c']], [['d']]])
    expect(marks[0]!.x).toBeCloseTo(8 / 28)
  })
  it('o gün ölçüm yoksa sayı vermez', () => {
    const [measured, unmeasured] = groupMarks([video('a', 20), video('b', 10)], points, ago(28), NOW, 0.05)
    expect(measured!.days[0]!.count).toBe(980)
    expect(unmeasured!.days[0]!.count).toBeUndefined()
  })
})

describe('uyarı ölçütü', () => {
  it('geçerli taslağı ayara çevirir', () => {
    expect(parseAlert({ multiple: '2,5', perHour: '1.000', words: ' yapay zeka ' }).value).toEqual({ multiple: 2.5, perHour: 1000, words: 'yapay zeka' })
    expect(parseAlert({ multiple: '20', perHour: '', words: '' }).value?.perHour).toBe(0)
  })
  it('geçersiz alanın nedenini söyler', () => {
    expect(parseAlert({ multiple: '1,4', perHour: '-3', words: '' })).toEqual({ errors: { multiple: 'range', perHour: 'number' } })
    expect(parseAlert({ multiple: '', perHour: '200000000', words: '' }).errors).toEqual({ multiple: 'number', perHour: 'range' })
    expect(parseAlert({ multiple: '21', perHour: '0', words: '' }).value).toBeUndefined()
  })
  it('binlik ayırıcıyı okur, bozuk yazıyı okumaz', () => {
    expect([parseCount('10 000'), parseCount('10,000'), parseCount('')]).toEqual([10_000, 10_000, undefined])
    expect([parseCount('1,5'), parseCount('10k')]).toEqual([NaN, NaN])
  })
  it('iki dilde cümle kurar', () => {
    const alert = { multiple: 5, perHour: 0, words: 'yapay zeka' }
    expect(alertSentence(alert, finds.tr.alert.sentence)).toBe('Olağanının 5 katını geçen ve başlığında “yapay zeka” geçen video çıkınca haber verilir.')
    expect(alertSentence({ multiple: 2.5, perHour: 1000, words: 'a, b,' }, finds.en.alert.sentence)).toBe(
      'You are notified when a video passes 2.5 times its usual views, gets at least 1,000 views an hour and has “a” or “b” in its title.'
    )
    expect(alertSentence({ multiple: 3, perHour: 0, words: ' , ' }, finds.tr.alert.sentence)).toBe('Olağanının 3 katını geçen video çıkınca haber verilir.')
  })
  it('iki dil aynı anahtarları taşır', () => {
    const keys = (value: object): string[] => Object.entries(value).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map((s) => `${k}.${s}`) : [k]))
    expect(keys(finds.en)).toEqual(keys(finds.tr))
  })
})

describe('niş sınırları', () => {
  const channels = [
    { id: 'kucuk', followers: 900, medianViews: 5000 },
    { id: 'buyuk', followers: 50_000, medianViews: 0 },
    { id: 'bilinmiyor', medianViews: 100 }
  ]
  const ids = (limits: Parameters<typeof limitChannels>[1]) => limitChannels(channels, limits).map((c) => c.id)
  it('sınır yoksa hepsi kalır', () => expect(ids({})).toHaveLength(3))
  it('bilinmeyen değer sınırı geçemez', () => {
    expect(ids({ minSubs: 900 })).toEqual(['kucuk', 'buyuk'])
    expect(ids({ maxSubs: 900 })).toEqual(['kucuk'])
    expect(ids({ minViews: 100 })).toEqual(['kucuk', 'bilinmiyor'])
  })
})
