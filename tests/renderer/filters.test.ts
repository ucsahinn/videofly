import { describe, expect, it } from 'vitest'
import type { ResearchVideo } from '../../src/shared/types'
import {
  droppedCounts, emptyWallForm, filterChips, filterVideos, filterWords, foldText, NO_RESULT_FILTER, readWallForm, RESULT_PRESETS, sameFilter, seenKey, wallForm,
  type ChipTexts, type ResultFilter
} from '../../src/renderer/src/lib/discover'
import { explore } from '../../src/renderer/src/i18n/explore'

const NOW = Date.UTC(2026, 11, 1)
const DAY = 86_400_000
const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...patch }) as ResearchVideo
const list = [
  video('a', { title: 'CANLI yayın: İstanbul', multiple: 6, views: 12000, duration: 600, publishedAt: NOW - 3 * DAY }),
  video('b', { title: 'Kulübe yapımı', multiple: 2, views: 900, duration: 100, publishedAt: NOW - 40 * DAY }),
  video('c', { title: 'Isınma turu', multiple: 8, duration: 2000, publishedAt: NOW - 400 * DAY })
]
const filter = (patch: Partial<ResultFilter>): ResultFilter => ({ ...NO_RESULT_FILTER, ...patch })
const ids = (patch: Partial<ResultFilter>) => filterVideos(list, filter(patch), NOW).map((v) => v.id)
const texts = (lang: 'tr' | 'en'): ChipTexts => ({ ...explore[lang].chips, quick: (key, value) => `${key}:${value}` })

describe('ayrıntılı süzgeç', () => {
  it('en az ve en çok sınırları uçlarıyla geçerlidir', () => {
    expect(ids({ bounds: { multiple: { min: 2, max: 6 } } })).toEqual(['a', 'b'])
    expect(ids({ bounds: { views: { min: 1000 } } })).toEqual(['a'])
    expect(ids({ bounds: { minutes: { min: 2, max: 10 } } })).toEqual(['a'])
    expect(ids({ bounds: { days: { min: 30, max: 40 } } })).toEqual(['b'])
  })

  it('sözcükler Türkçe harf ve büyüklük gözetmeden aranır', () => {
    expect(foldText('IŞIK İĞNE')).toBe('isik igne')
    expect(ids({ include: 'canli' })).toEqual(['a'])
    expect(ids({ include: 'ISINMA, kulube' })).toEqual(['b', 'c'])
    expect(ids({ exclude: 'istanbul, isinma' })).toEqual(['b'])
    expect(filterWords(' canlı, CANLI ,, vlog ')).toEqual(['CANLI', 'vlog'])
  })

  it('bilinmeyen değer geçmez; yalnız bu yüzden elenen sayılır', () => {
    expect(ids({ bounds: { views: { min: 1 } } })).toEqual(['a', 'b'])
    expect(droppedCounts(list, filter({ bounds: { views: { min: 1 } } }), NOW)).toEqual({ seen: 0, unknown: 1 })
    // Zaten başka süzgeçten kalan video "bilinmiyor" diye sayılmaz.
    expect(droppedCounts(list, filter({ bounds: { views: { min: 1 } }, exclude: 'isinma' }), NOW).unknown).toBe(0)
  })

  it('hiçbir videoda verisi olmayan sınır uygulanmaz', () => {
    const bare = [video('x')]
    const f = filter({ bounds: { views: { min: 5 }, days: { max: 1 } } })
    expect(filterVideos(bare, f, NOW)).toEqual(bare)
    expect(filterChips(bare, f, texts('tr'), 'tr')).toEqual([])
  })

  it('görülenler gizlenir ve sayılır', () => {
    const hidden = [seenKey('https://youtu.be/a'), seenKey(list[1]!.url)]
    expect(ids({ hidden })).toEqual(['c'])
    expect(droppedCounts(list, filter({ hidden }), NOW)).toEqual({ seen: 2, unknown: 0 })
    expect(droppedCounts(list, filter({ hidden, include: 'kulube' }), NOW).seen).toBe(1)
  })
})

describe('çekmece alanları', () => {
  it('sayıları okur: binlik ayırıcı ve ondalık virgül', () => {
    const form = { ...emptyWallForm(), multiple: { min: '2,5', max: '' }, views: { min: '10.000', max: '1 000 000' }, exclude: 'canlı, ' }
    expect(readWallForm(form)).toEqual({ patch: { bounds: { multiple: { min: 2.5 }, views: { min: 10000, max: 1000000 } }, include: undefined, exclude: 'canlı' } })
  })

  it('en az en çoktan büyükse ya da sayı değilse hata verir', () => {
    const form = { ...emptyWallForm(), multiple: { min: '9', max: '3' }, days: { min: '-1', max: '' } }
    expect(readWallForm(form)).toEqual({ errors: { multiple: { kind: 'order', min: 9, max: 3 }, days: { kind: 'number' } } })
  })

  it('uygulanan süzgeç alanlara geri yazılır', () => {
    const f = filter({ bounds: { minutes: { max: 20 } }, include: 'a' })
    expect(wallForm(f)).toMatchObject({ minutes: { min: '', max: '20' }, include: 'a', exclude: '' })
    expect(wallForm(NO_RESULT_FILTER)).toEqual(emptyWallForm())
  })
})

describe('süzgeç çipleri', () => {
  const full = filter({ multiple: '2', bounds: { multiple: { min: 5 }, views: { min: 1000, max: 20000 } }, exclude: 'canlı, vlog', hidden: [] })

  it('her etkin süzgece bir çip yazar', () => {
    expect(filterChips(list, full, texts('tr'), 'tr').map((c) => c.text)).toEqual([
      'multiple:2', 'En az 5 kat', 'En az 1.000 izlenme', 'En çok 20.000 izlenme', 'Geçmesin: canlı', 'Geçmesin: vlog', 'Gördüklerim gizli'
    ])
    expect(filterChips(list, filter({ bounds: { days: { max: 1 } } }), texts('en'), 'en')[0]!.text).toBe('At most 1 day old')
  })

  it('çip kaldırılınca yalnız o süzgeç kalkar', () => {
    const next = (id: string) => filterChips(list, full, texts('tr'), 'tr').find((c) => c.id === id)!.next
    expect(next('multiple-min').bounds).toEqual({ views: { min: 1000, max: 20000 } })
    expect(next('views-min').bounds).toEqual({ multiple: { min: 5 }, views: { max: 20000 } })
    expect(next('exclude-canlı').exclude).toBe('vlog')
    expect(next('seen').hidden).toBeUndefined()
    expect(filterChips(list, NO_RESULT_FILTER, texts('tr'), 'tr')).toEqual([])
  })

  it('ek sınır varken hazır süzgeç seçili görünmez; gizleme bunu bozmaz', () => {
    expect(sameFilter(filter({ multiple: '3', include: 'x' }), RESULT_PRESETS.outliers)).toBe(false)
    expect(sameFilter(filter({ multiple: '3', hidden: ['a'] }), RESULT_PRESETS.outliers)).toBe(true)
  })
})

describe('metinler', () => {
  it('iki dil aynı anahtarları taşır', () => {
    const keys = (value: object, at = ''): string[] =>
      Object.entries(value).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${at}${k}.`) : [`${at}${k}`]))
    expect(keys(explore.en)).toEqual(keys(explore.tr))
  })
})
