import { describe, expect, it } from 'vitest'
import { pickAlerts } from '../../src/main/research'
import type { ResearchVideo, WatchAlert } from '@shared/types'

const NOW = 1_800_000_000_000
const DAY = 24 * 3600_000
const ready = { videos: true, shorts: true }
const alert = (patch: Partial<WatchAlert> = {}): WatchAlert => ({ multiple: 3, perHour: 0, words: '', ...patch })
const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, multiple: 4, publishedAt: NOW - DAY, ...patch })
const ids = (videos: ResearchVideo[]) => videos.map((v) => v.id)

describe('izlenen kanal uyarısı', () => {
  it('kat ayardan gelir; tutturmayan işaretlenmez, sonra tutturursa haber verilir', () => {
    const first = pickAlerts([video('a')], [], ready, alert({ multiple: 5 }), NOW)
    expect(first).toEqual({ broke: [], fresh: [] })
    const later = pickAlerts([video('a', { multiple: 5 })], first.broke, ready, alert({ multiple: 5 }), NOW)
    expect(ids(later.fresh)).toEqual(['a'])
    expect(pickAlerts([video('a', { multiple: 6 })], later.broke, ready, alert({ multiple: 5 }), NOW).fresh).toEqual([])
  })

  it('saatlik hız istenince bilinmeyen ya da düşük hız haber olmaz', () => {
    const videos = [video('bilinmiyor'), video('yavas', { perHour: 99 }), video('hizli', { perHour: 100 })]
    expect(ids(pickAlerts(videos, [], ready, alert({ perHour: 100 }), NOW).fresh)).toEqual(['hizli'])
  })

  it('sözcüklerden biri yeter; Türkçe harf ve büyüklük fark etmez', () => {
    const videos = [video('a', { title: 'YAPAY ZEKÂ ile IŞIK' }), video('b', { title: 'istanbul gezisi' }), video('c', { title: 'yemek' })]
    expect(ids(pickAlerts(videos, [], ready, alert({ words: ' ışık, İSTANBUL ,' }), NOW).fresh)).toEqual(['a', 'b'])
    expect(pickAlerts(videos, [], ready, alert({ words: ' , ' }), NOW).fresh).toHaveLength(3)
  })

  it('ölçüt gevşetilince yalnız son 7 günden en çok 3 haber gelir, kalanlar sonra da gelmez', () => {
    const videos = [video('eski', { multiple: 9, publishedAt: NOW - 8 * DAY }), ...[2, 6, 4, 5, 3].map((multiple) => video(`k${multiple}`, { multiple }))]
    const loose = pickAlerts(videos, [], ready, alert({ multiple: 2 }), NOW)
    expect(ids(loose.fresh)).toEqual(['k6', 'k5', 'k4'])
    expect(pickAlerts(videos, loose.broke, ready, alert({ multiple: 2 }), NOW).fresh).toEqual([])
  })

  it('ilk denetimde patlamış olan, hızı ve sözcüğü tutmasa da bir daha haber olmaz', () => {
    const strict = alert({ perHour: 100, words: 'gezi' })
    const first = pickAlerts([video('a')], [], {}, strict, NOW)
    expect(first).toEqual({ broke: ['a'], fresh: [] })
    expect(pickAlerts([video('a', { perHour: 500, title: 'gezi' })], first.broke, ready, strict, NOW).fresh).toEqual([])
  })
})
