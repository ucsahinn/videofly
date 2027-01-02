import { describe, expect, it } from 'vitest'
import { ageRank, markAges, type Marks } from '@shared/insights'

const HOUR = 3600_000
const T = 1_800_000_000_000

describe('aynı yaştaki videolar', () => {
  it('yaş geçildiğinde izlenme iki kayıt arasından okunur, sonra değişmez', () => {
    const first = markAges({}, T, [T + 0.5 * HOUR, 100], [T + 1.5 * HOUR, 300])
    expect(first).toEqual({ 1: 200 })
    expect(markAges(first, T, [T + 1.5 * HOUR, 300], [T + 2.5 * HOUR, 900])).toEqual({ 1: 200 })
  })

  it('uygulama kapalıyken geçen yaş uydurulmaz', () => {
    expect(markAges({}, T, [T + 0.5 * HOUR, 100], [T + 20 * HOUR, 9000])).toEqual({})
    expect(markAges({}, T, undefined, [T + 30 * HOUR, 9000])).toEqual({})
    // Geç yaşlarda birkaç saatlik boşluk sonucu değiştirmez.
    expect(markAges({}, T, [T + 160 * HOUR, 1000], [T + 170 * HOUR, 2000])).toEqual({ 168: 1800 })
  })

  it('sıra yalnız önceki videolarla ve ortak yaşta verilir', () => {
    const videos = ['yeni', 'a', 'b', 'c', 'd'].map((id, i) => ({ id, publishedAt: T - i * 24 * HOUR }))
    const marks: Record<string, Marks> = { yeni: { 1: 50, 3: 500 }, a: { 1: 10, 3: 900 }, b: { 1: 90, 3: 100 }, c: { 3: 200 }, d: { 1: 20 } }
    expect(ageRank('yeni', videos, marks)).toEqual({ hours: 3, rank: 2, of: 4 })
    expect(ageRank('a', videos, marks)).toBeUndefined()
    expect(ageRank('c', videos, marks)).toBeUndefined()
  })
})
