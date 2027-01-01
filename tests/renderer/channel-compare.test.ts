import { describe, expect, it } from 'vitest'
import type { ResearchVideo, WatchedChannel } from '@shared/types'
import { compareCells, subscriberChange, subscriberTrend } from '@/lib/channelCompare'
import { hourlyAverage, observedAt, welcomeNext } from '@/lib/quickLook'

const NOW = new Date(2027, 0, 30, 12).getTime()
const HOUR = 3_600_000
const DAY = 24 * HOUR
const ago = (days: number) => NOW - days * DAY

const video = (daysAgo: number, views?: number, extra: Partial<ResearchVideo> = {}): ResearchVideo => ({
  id: 'v', url: `u${daysAgo}-${views}`, title: 't', views, publishedAt: ago(daysAgo), exact: true, ...extra
})
const channel = (over: Partial<WatchedChannel> = {}): WatchedChannel =>
  ({ id: 'c', url: 'c', title: 'C', videos: [], checkedAt: NOW, followers: [], ...over }) as WatchedChannel
const followers = (...list: [number, number][]) => list.map(([daysAgo, count]) => ({ at: ago(daysAgo), count }))

describe('abone değişimi', () => {
  it('aralığın başındaki ölçümden sonuncuya sayar', () => {
    expect(subscriberChange(followers([8, 900], [7, 1000], [3, 1050], [0, 1100]), 7, NOW)).toEqual({ change: 100, ratio: 0.1, days: 7 })
  })

  it('başlangıcı ya da bugünü ölçülmemişse değer vermez', () => {
    expect(subscriberChange(followers([3, 100], [0, 200]), 7, NOW)).toBeUndefined()
    expect(subscriberChange(followers([7, 100], [3, 200]), 7, NOW)).toBeUndefined()
    expect(subscriberChange(followers([0, 200]), 0, NOW)).toBeUndefined()
    expect(subscriberChange([], 28, NOW)).toBeUndefined()
  })

  it('Tümü ilk ölçümden başlar; gerçek sıfır değişim yazılır', () => {
    expect(subscriberChange(followers([40, 500], [0, 500]), 0, NOW)).toMatchObject({ change: 0, ratio: 0, days: 40 })
  })
})

describe('kıyas hücreleri', () => {
  it('tarihi kesin olmayan videoyu saymaz ve ortanca için üç video ister', () => {
    const cells = compareCells(channel({ videos: [video(1, 10), video(2, 30), video(3, 20, { exact: false })] }), 7, NOW)
    expect(cells.uploads).toEqual({ count: 2, atLeast: false })
    expect(cells.median).toBeUndefined()
  })

  it('uzun video ortancasına Shorts katmaz', () => {
    const videos = [video(1, 10), video(2, 20), video(3, 30), video(1, 9000, { short: true })]
    expect(compareCells(channel({ videos }), 7, NOW).median).toEqual({ value: 20, count: 3 })
  })

  it('akış dolu ve aralık daha eskiye uzanıyorsa en az der', () => {
    const videos = Array.from({ length: 15 }, (_, i) => video(i * 0.4, 100 + i))
    expect(compareCells(channel({ videos }), 7, NOW).uploads).toEqual({ count: 15, atLeast: true })
    expect(compareCells(channel({ videos: [video(1, 5), video(20, 5)] }), 7, NOW).uploads).toEqual({ count: 1, atLeast: false })
    expect(compareCells(channel({ videos: [video(1, 5)] }), 0, NOW).uploads).toEqual({ count: 1, atLeast: true })
  })

  it('bilinmeyeni sıfır yazmaz', () => {
    expect(compareCells(channel(), 7, NOW).uploads).toBeUndefined()
    expect(compareCells(channel({ checkedAt: ago(10), videos: [video(20, 5)] }), 7, NOW).uploads).toBeUndefined()
    // Denetim taze, akış dolu değil: sıfır ölçülmüş bir sayıdır.
    expect(compareCells(channel({ videos: [video(20, 5)] }), 7, NOW).uploads).toEqual({ count: 0, atLeast: false })
  })
})

describe('abone çizgisi', () => {
  it('ilk ölçüme göre oran verir, uzun boşlukta böler, tek ölçümlü kanala çizgi çizmez', () => {
    const a = channel({ id: 'a', followers: followers([28, 100], [20, 100], [19, 110], [2, 120], [1, 130]) })
    const b = channel({ id: 'b', followers: followers([1, 50]) })
    const trend = subscriberTrend([a, b], 28, NOW)!
    expect(trend.lines[0]!.parts.length).toBeGreaterThan(1)
    expect(trend.lines[0]!.parts.at(-1)!.at(-1)!.ratio).toBeCloseTo(0.3)
    expect(trend.lines[1]!.parts).toEqual([])
    expect(trend.low).toBe(0)
    expect(trend.high).toBeCloseTo(0.3)
    expect(subscriberTrend([b], 28, NOW)).toBeUndefined()
    // Tablo "ölçüm az" derken grafik oran göstermez.
    const fresh = channel({ followers: followers([13, 100], [1, 103]) })
    expect(subscriberChange(fresh.followers!, 28, NOW)).toBeUndefined()
    expect(subscriberTrend([fresh], 28, NOW)).toBeUndefined()
    expect(subscriberTrend([fresh], 0, NOW)).toBeDefined()
    // Taban aralıktan birkaç saat önceyse de ikisi aynı oranı gösterir.
    const early = followers([7.2, 100], [6, 110], [0.1, 120])
    expect(subscriberTrend([channel({ followers: early })], 7, NOW)!.lines[0]!.parts.at(-1)!.at(-1)!.ratio).toBeCloseTo(subscriberChange(early, 7, NOW)!.ratio!)
  })
})

describe('saatlik ortalama', () => {
  it('yalnız kesin tarihte ve bir saatten sonra verilir', () => {
    expect(hourlyAverage({ views: 2400, publishedAt: ago(1), exact: true }, NOW)).toBe(100)
    expect(hourlyAverage({ views: 2400, publishedAt: ago(1) }, NOW)).toBeUndefined()
    expect(hourlyAverage({ views: 2400, publishedAt: NOW - HOUR / 2, exact: true }, NOW)).toBeUndefined()
    expect(hourlyAverage({ publishedAt: ago(1), exact: true }, NOW)).toBeUndefined()
  })

  it('izlenen kanalda sayının okunduğu ana böler', () => {
    const watched = [channel({ checkedAt: ago(3), videos: [video(4, 1)] })]
    expect(observedAt(watched, 'u4-1')).toBe(ago(3))
    expect(observedAt(watched, 'başka')).toBeUndefined()
  })
})

describe('ilk açılış kartı', () => {
  const empty = { watched: 0, ideas: 0, downloads: 0 }

  it('geçmişi olana açılmaz, boş kullanıcıya açılır', () => {
    expect(welcomeNext(undefined, empty).closed).toBe(false)
    expect(welcomeNext(undefined, { ...empty, downloads: 1 }).closed).toBe(true)
  })

  it('adımlar işaretli kalır, hepsi bitince kapanır ve geri gelmez', () => {
    let state = welcomeNext(undefined, empty)
    state = welcomeNext(state, { ...empty, watched: 1 })
    state = welcomeNext(state, { ...empty, ideas: 1 })
    expect(state).toEqual({ closed: false, watch: true, search: false, save: true })
    state = welcomeNext({ ...state, search: true }, empty)
    expect(state.closed).toBe(true)
    expect(welcomeNext(state, empty)).toBe(state)
  })
})
