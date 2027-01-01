import type { NicheChannel, ResearchVideo } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { map } from '../../src/renderer/src/i18n/map'
import { applyFilters, blockers, channelFilters, lastSeenUpload, withinDays } from '../../src/renderer/src/lib/niche'
import { buildMap, heatLevel, mapColumns, standing, titleMatches } from '../../src/renderer/src/lib/nicheMap'

const DAY = 86_400_000
const NOW = 1_000 * DAY

const video = (title: string, views?: number, age?: number): ResearchVideo => ({
  id: title, url: `u:${title}`, title, views, publishedAt: age === undefined ? undefined : NOW - age * DAY
})
const channel = (url: string, videos: ResearchVideo[], followers?: number, medianViews = 0): NicheChannel => ({ url, title: url, videos, followers, medianViews })
const branch = (term: string) => ({ term, results: 20 })

describe('konu haritası', () => {
  it('alt aramada yalnız eklenen sözcüğü arar, yinelenen sütun açmaz', () => {
    const columns = mapColumns('kulübe yapımı', [branch('kulübe yapımı'), branch('kulübe yapımı fiyatları'), branch('Kulübe yapımı FİYATLARI')])
    expect(columns.map((c) => c.needles)).toEqual([['kulübe', 'yapimi'], ['fiyatlari']])
    expect(columns.map((c) => c.shown)).toEqual([['kulübe', 'yapımı'], ['fiyatları']])
  })

  it('ek almış sözcüğü ve Türkçe büyük harfi sayar, iki harfliyi yalnız tam eşler', () => {
    expect(titleMatches('KULÜBEYE İLK GECE', ['kulübe', 'ilk'])).toBe(true)
    expect(titleMatches('evde bir gün', ['ev'])).toBe(false)
    expect(titleMatches('ev turu', ['ev'])).toBe(true)
    expect(titleMatches('her şey', [])).toBe(false)
  })

  it('hücrede sayı ve ortanca verir, eşleşme yoksa boş bırakır', () => {
    const a = channel('a', [video('fırın fiyatları', 10), video('fiyatları neden arttı', 30), video('fiyatları gizli')])
    const b = channel('b', [video('fırın turu', 5)])
    const data = buildMap('fırın', [branch('fırın'), branch('fırın fiyatları')], [a, b])
    expect(data.rows[0]!.cells[1]).toMatchObject({ median: 20 })
    expect(data.rows[0]!.cells[1]!.videos.map((v) => v.views)).toEqual([30, 10, undefined])
    expect(data.rows[0]!.cells[1]!.videos[0]).toMatchObject({ author: 'a', channelUrl: 'a' })
    expect(data.rows[1]!.cells[1]).toBeUndefined()
    expect(data.max).toBe(20)
  })

  it('renk basamağı 1-4, bilinmeyen izlenmede renksiz', () => {
    expect([1, 25, 26, 100].map((v) => heatLevel(v, 100))).toEqual([1, 1, 2, 4])
    expect(heatLevel(undefined, 100)).toBe(0)
    expect(heatLevel(0, 0)).toBe(0)
  })
})

describe('siz nerede olurdunuz', () => {
  const channels = [channel('a', [], 100, 50), channel('b', [], 500, 0), channel('c', [], undefined, 900)]

  it('iki ayrı sırayı yalnız bilinen değerlerle verir', () => {
    expect(standing(channels, 'followers', 200)).toMatchObject({ rank: 2, total: 3, unknown: 1 })
    expect(standing(channels, 'medianViews', 60)).toMatchObject({ rank: 2, total: 3, unknown: 1 })
  })

  it('eşitlik aynı sırayı paylaşır, kendi kanalınız iki kez sayılmaz', () => {
    expect(standing(channels, 'followers', 500).rank).toBe(1)
    const own = standing(channels, 'followers', 100, 'a')
    expect(own).toMatchObject({ rank: 2, total: 2, unknown: 1 })
    expect(own.rows.map((r) => r.you)).toEqual([false, true])
  })
})

describe('süzgeçler', () => {
  const fresh = channel('fresh', [video('x', 1, 100), video('y', 1, 3)], 100)
  const old = channel('old', [video('z', 1, 60)], 5_000)
  const dateless = channel('dateless', [video('w', 1)])
  const all = [fresh, old, dateless]
  const rates = new Map([['old', 3]])
  const none = { lastDays: 0, perWeek: 0 }

  it('son yükleme ve haftalık sayıda bilinmeyen geçemez', () => {
    expect(lastSeenUpload(fresh)).toBe(NOW - 3 * DAY)
    expect(applyFilters(all, channelFilters({ ...none, lastDays: 90 }, rates, NOW))).toEqual([fresh, old])
    expect(applyFilters(all, channelFilters({ ...none, lastDays: 7 }, rates, NOW))).toEqual([fresh])
    expect(applyFilters(all, channelFilters({ ...none, perWeek: 2 }, rates, NOW))).toEqual([old])
    expect(applyFilters(all, channelFilters(none, rates, NOW))).toEqual(all)
  })

  it('son 30 günde tarihi bilinmeyen video yoktur', () => {
    expect(withinDays([video('a', 1, 30), video('b', 1, 31), video('c', 1)], 30, NOW).map((v) => v.id)).toEqual(['a'])
    expect(withinDays([video('c', 1)], 0, NOW)).toHaveLength(1)
  })

  it('sonucu sıfırlayan süzgeci ve geri gelecek sayıyı söyler', () => {
    expect(blockers(all, channelFilters({ ...none, maxSubs: 200, perWeek: 1 }, rates, NOW))).toEqual([
      { key: 'maxSubs', back: 1 },
      { key: 'perWeek', back: 1 }
    ])
    // Tek süzgeci kaldırmak yetmiyorsa ad verilmez.
    expect(blockers(all, channelFilters({ ...none, minSubs: 1_000_000, perWeek: 9 }, rates, NOW))).toEqual([])
    expect(blockers(all, channelFilters(none, rates, NOW))).toEqual([])
  })
})

it('tr ve en aynı anahtarları taşır', () => {
  expect(Object.keys(map.en)).toEqual(Object.keys(map.tr))
})
