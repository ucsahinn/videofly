import { beforeEach, describe, expect, it } from 'vitest'
import type { Research, ResearchVideo, VideoflyApi, WatchedChannel } from '@shared/types'
import { setApi } from '../../src/renderer/src/api'
import { breakouts, compareChannels, filterForm, filterFrom, ideaFrom, ideasCsv, videoIdOf, EMPTY_FILTER, filterable, filterVideos, NO_RESULT_FILTER, type ResultFilter } from '../../src/renderer/src/lib/discover'
import { fileName, transcriptText } from '../../src/renderer/src/lib/research'
import { runResearch } from '../../src/renderer/src/store/research'
import { applyEvent, useStore } from '../../src/renderer/src/store/store'

const DAY = 86_400_000
const now = 100 * DAY
const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...patch })
const channel = (patch: Partial<WatchedChannel>): WatchedChannel => ({ id: 'c', url: 'https://youtube.com/@c', title: 'Kanal', addedAt: 0, checking: false, videos: [], ...patch })

describe('öne çıkanlar', () => {
  it('en az 3 kat ve son 7 gün, yeniden eskiye, yinelemesiz', () => {
    const list = [
      video('eski', { multiple: 9, publishedAt: now - 8 * DAY }),
      video('az', { multiple: 2.9, publishedAt: now }),
      video('b', { multiple: 3, publishedAt: now - 7 * DAY }),
      video('a', { multiple: 4, publishedAt: now - DAY }),
      video('tarihsiz', { multiple: 8 })
    ]
    const found = breakouts([channel({ videos: list }), channel({ id: 'd', videos: [list[3]!] })], now)
    expect(found.map((v) => v.id)).toEqual(['a', 'b'])
    expect(found[0]!.author).toBe('Kanal')
  })
})

describe('kanal karşılaştırması', () => {
  it('bilinmeyen değer boş kalır', () => {
    expect(compareChannels([channel({})], now)[0]).toMatchObject({ median: undefined, uploads: undefined, perHour: undefined, atLeast: false })
  })
  it('akış 30 günü doldurmuyorsa sayı alt sınırdır', () => {
    const videos = Array.from({ length: 15 }, (_, i) => video(`v${i}`, { publishedAt: now - i * DAY, views: 100, perHour: i }))
    expect(compareChannels([channel({ videos, medianViews: 50 })], now)[0]).toMatchObject({ median: 50, uploads: 15, atLeast: true, perHour: 14 })
  })
})

describe('fikirler', () => {
  it('video kimliği bağlantı biçimlerinden okunur', () => {
    for (const url of ['https://www.youtube.com/watch?v=ab-1', 'https://youtu.be/ab-1?t=3', 'https://youtube.com/shorts/ab-1']) expect(videoIdOf(url)).toBe('ab-1')
    expect(ideaFrom(video('x', { url: 'https://youtu.be/q' })).id).toBe('q')
  })
  it('CSV notu taşır ve formülü etkisizleştirir', () => {
    const csv = ideasCsv([{ id: 'a', url: 'u', title: 't', multiple: 3.5, savedAt: 0, note: '=SUM(1)' }], ['a'], 'tr', { idea: 'Fikir', writing: 'Yazılıyor', filmed: 'Çekildi', published: 'Yayında' })
    expect(csv).toContain('"3,50";"";"\'=SUM(1)"')
  })
})

describe('takip süzgeci', () => {
  it('dakika saniyeye, boş form süzgeçsizliğe döner', () => {
    expect(filterFrom(EMPTY_FILTER)).toBeNull()
    expect(filterFrom({ include: ' a, b ', exclude: '', min: '1,5', max: '10' })).toEqual({ include: 'a, b', minSeconds: 90, maxSeconds: 600 })
    expect(filterForm({ minSeconds: 90 })).toEqual({ ...EMPTY_FILTER, min: '1.5' })
  })
  it('geçersiz süre ve ters aralık', () => {
    expect(filterFrom({ ...EMPTY_FILTER, min: 'x' })).toBe('invalid')
    expect(filterFrom({ ...EMPTY_FILTER, max: '0' })).toBe('invalid')
    expect(filterFrom({ ...EMPTY_FILTER, min: '5', max: '2' })).toBe('invalid')
  })
})

describe('bildirimden Araştır', () => {
  const report = { kind: 'keyword', term: 'eski' } as unknown as Research
  beforeEach(() => {
    setApi({ cancelResearch: async () => undefined, research: () => new Promise(() => undefined) } as unknown as VideoflyApi)
    useStore.setState({ view: 'downloads', toasts: [] })
  })
  it('eski raporu geride bırakır', () => {
    useStore.setState((s) => ({ research: { ...s.research, result: report, loading: false, back: [] } }))
    applyEvent({ type: 'navigate', view: 'research' })
    expect(useStore.getState()).toMatchObject({ view: 'research', research: { result: null, back: [report] } })
    expect(useStore.getState().toasts).toHaveLength(0)
  })
  it('süren aramayı söyleyerek durdurur', () => {
    void runResearch('kulübe', false)
    applyEvent({ type: 'navigate', view: 'research' })
    expect(useStore.getState().research.loading).toBe(false)
    expect(JSON.stringify(useStore.getState().toasts)).toContain('kulübe')
  })
})

describe('sonuç süzgeçleri', () => {
  const list = [
    video('kisa', { multiple: 5, publishedAt: now - DAY, duration: 239 }),
    video('orta', { multiple: 2, publishedAt: now - 40 * DAY, duration: 1200 }),
    video('uzun', { publishedAt: now - 400 * DAY, duration: 1201 })
  ]
  const ids = (patch: Partial<ResultFilter>, videos = list) => filterVideos(videos, { ...NO_RESULT_FILTER, ...patch }, now).map((v) => v.id)

  it('kat, yaş ve süre sınırları', () => {
    expect(ids({})).toEqual(['kisa', 'orta', 'uzun'])
    expect(ids({ multiple: '3' })).toEqual(['kisa'])
    expect(ids({ multiple: '2' })).toEqual(['kisa', 'orta'])
    expect(ids({ age: '90' })).toEqual(['kisa', 'orta'])
    expect(ids({ length: 'short' })).toEqual(['kisa'])
    expect(ids({ length: 'medium' })).toEqual(['orta'])
    expect(ids({ length: 'long' })).toEqual(['uzun'])
    expect(ids({ multiple: '5', length: 'long' })).toEqual([])
  })
  it('verisi olmayan süzgeç uygulanmaz', () => {
    const bare = [video('a')]
    expect(filterable(bare)).toEqual({ multiple: false, age: false, length: false })
    expect(ids({ multiple: '5', age: '30', length: 'long' }, bare)).toEqual(['a'])
  })
})

describe('döküm dışa aktarma', () => {
  it('zamanlı metin ve dosya adı uzantısı', () => {
    expect(transcriptText([{ start: 5, text: 'a' }, { start: 65, text: 'b' }])).toBe('0:05 a\r\n1:05 b\r\n')
    expect(fileName('a/b', 'srt')).toBe('a b.srt')
  })
})
