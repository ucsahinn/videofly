import { describe, expect, it } from 'vitest'
import type { ResearchVideo, WatchedChannel } from '../../src/shared/types'
import { filterVideos, isNew, overview, RESULT_PRESETS, resultPresets } from '../../src/renderer/src/lib/discover'

const NOW = Date.UTC(2026, 11, 1)
const DAY = 86_400_000
const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...patch }) as ResearchVideo

describe('hazır süzgeçler', () => {
  const videos = [
    video('a', { multiple: 4, publishedAt: NOW - 5 * DAY, duration: 100 }),
    video('b', { multiple: 2.1, publishedAt: NOW - 60 * DAY, duration: 2000 }),
    video('c', { multiple: 0.5, publishedAt: NOW - 2 * DAY, duration: 600 })
  ]

  it('sayı, süzgecin gerçekten listelediği video kadardır', () => {
    const found = resultPresets(videos, NOW)
    expect(found).toEqual([{ key: 'outliers', count: 1 }, { key: 'month', count: 1 }, { key: 'brief', count: 1 }, { key: 'long', count: 1 }])
    for (const { key, count } of found) expect(filterVideos(videos, RESULT_PRESETS[key], NOW)).toHaveLength(count)
  })

  it('verisi olmayan ya da boş dönecek süzgeç çıkmaz', () => {
    expect(resultPresets([video('a', { multiple: 2.5 })], NOW)).toEqual([])
    expect(resultPresets([video('a', { duration: 90, publishedAt: NOW })], NOW)).toEqual([])
    expect(resultPresets([video('a', { multiple: 5 })], NOW)).toEqual([{ key: 'outliers', count: 1 }])
  })
})

describe('son bakıştan beri yeni', () => {
  it('yalnız kesin tarihli ve sonra yayınlanan sayılır', () => {
    const since = NOW - DAY
    expect(isNew(video('a', { exact: true, publishedAt: NOW }), since)).toBe(true)
    expect(isNew(video('a', { publishedAt: NOW }), since)).toBe(false)
    expect(isNew(video('a', { exact: true, publishedAt: since }), since)).toBe(false)
    expect(isNew(video('a', { exact: true, publishedAt: NOW }), undefined)).toBe(false)
  })
})

describe('genel bakış', () => {
  const channel = (id: string, videos: ResearchVideo[]) => ({ id, url: id, title: id, addedAt: 0, checking: false, videos }) as WatchedChannel
  it('bütün kanalların son 7 gününü toplar, aynı videoyu iki kez saymaz', () => {
    const a = video('a', { views: 100, multiple: 4, publishedAt: NOW - DAY, perHour: 9 })
    const all = overview([channel('x', [a]), channel('y', [a, video('b', { views: 50, multiple: 1, publishedAt: NOW - 2 * DAY }), video('c', { views: 9, publishedAt: NOW - 30 * DAY })])], NOW)
    expect(all).toMatchObject({ week: 2, views: 150, perHour: 9, breakouts: 1 })
    expect(all.videos).toHaveLength(3)
  })
  it('izlenmesi bilinmeyen video varsa toplam verilmez', () => {
    expect(overview([channel('x', [video('a', { publishedAt: NOW })])], NOW)).toMatchObject({ week: 1, views: undefined, perHour: undefined })
  })
})
