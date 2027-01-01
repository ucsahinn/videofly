import { describe, expect, it } from 'vitest'
import type { ResearchVideo } from '@shared/types'
import { barShares, keywordNumbers, perThousand } from '../../src/renderer/src/lib/reports'

const NOW = Date.UTC(2027, 0, 1)
const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...patch })

describe('ortanca çubukları', () => {
  it('uzunluklar sıfırdan başlar ve izlenmeyle orantılıdır', () => {
    expect(barShares(400, 100)).toEqual({ video: 1, median: 0.25 })
    expect(barShares(50, 200)).toEqual({ video: 0.25, median: 1 })
    expect(barShares(0, 200)).toEqual({ video: 0, median: 1 })
  })
  it('iki sayıdan biri yoksa ya da ikisi de sıfırsa çizilmez', () => {
    expect(barShares(undefined, 100)).toBeUndefined()
    expect(barShares(100, undefined)).toBeUndefined()
    expect(barShares(0, 0)).toBeUndefined()
  })
})

describe('1000 izlenme başına', () => {
  it('izlenme ya da sayı bilinmiyorsa değer yoktur', () => {
    expect(perThousand(50, 10_000)).toBe(5)
    expect(perThousand(0, 10)).toBe(0)
    expect(perThousand(undefined, 10)).toBeUndefined()
    expect(perThousand(5, 0)).toBeUndefined()
    expect(perThousand(5, undefined)).toBeUndefined()
  })
})

describe('sözcük raporunun sayıları', () => {
  it('sonuç yoksa hiçbir sayı yazılmaz', () => {
    expect(keywordNumbers('kamp', [], NOW)).toEqual({})
  })
  it('kanal ve tarih bilinmiyorsa sıfır değil boş döner', () => {
    expect(keywordNumbers('kamp', [video('a', { title: 'Kamp günü' })], NOW)).toEqual({ results: 1, channels: undefined, medianViews: undefined, fresh: undefined, exact: 1 })
  })
  it('kanalları, son yılı ve bütün sözcükleri geçen başlıkları sayar', () => {
    const list = [
      video('a', { title: 'Kamp ocağı', author: 'x', views: 10, publishedAt: NOW - 86_400_000 }),
      video('b', { title: 'Orman', author: 'x', views: 30, publishedAt: NOW - 800 * 86_400_000 })
    ]
    expect(keywordNumbers('kamp', list, NOW)).toMatchObject({ results: 2, channels: 1, medianViews: 20, fresh: 1, exact: 1 })
  })
})
