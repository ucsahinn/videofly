import { describe, expect, it } from 'vitest'
import type { ResearchComment, ResearchVideo, VideoResearch } from '../../src/shared/types'
import {
  allCaps, channelAudit, chapterDraft, chapterProblem, chapterText, commentRepeats, draftAudit, groupSame,
  interestDirection, parseTags, recentViews, videoAudit, withPhrase
} from '../../src/renderer/src/lib/analysis'
import { coverCrop, dataUrlBytes, fitJpeg } from '../../src/renderer/src/lib/cover'
import { publishHours } from '../../src/renderer/src/lib/insights'
import { createSequencer } from '../../src/renderer/src/lib/research'
import { parseCsv, parseStudio, studioCount, studioLists, studioPercent, studioSeconds } from '../../src/renderer/src/lib/studio'

const DAY = 86_400_000
const NOW = new Date(2026, 5, 15, 12).getTime()
const video = (i: number, extra: Partial<ResearchVideo> = {}): ResearchVideo =>
  ({ id: `v${i}`, url: `u${i}`, title: `Video ${i}`, views: 1000, publishedAt: NOW - i * DAY, exact: true, ...extra }) as ResearchVideo
const comment = (text: string): ResearchComment => ({ text, likes: 0, byOwner: false })

describe('Studio dosyası', () => {
  it('tırnak içindeki ayracı, satır sonunu ve çift tırnağı okur', () => {
    expect(parseCsv('\uFEFFa,"b,c","d ""e""\nf"\r\n\r\n1,2,3')).toEqual([['a', 'b,c', 'd "e"\nf'], ['1', '2', '3']])
    expect(parseCsv('a;b\n"açık kalan')).toEqual([['a', 'b'], ['açık kalan']])
    expect(parseCsv('')).toEqual([])
  })

  it('binlik ayraçlı sayıları, yüzdeyi ve süreyi çevirir', () => {
    expect([studioCount('12,345'), studioCount('12.345'), studioCount('1 234'), studioCount(''), studioCount('yok')]).toEqual([12345, 12345, 1234, undefined, undefined])
    expect([studioPercent('4.5'), studioPercent('%4,5'), studioPercent('-')]).toEqual([4.5, 4.5, undefined])
    expect([studioSeconds('0:04:05'), studioSeconds('4:05'), studioSeconds('')]).toEqual([245, 245, undefined])
  })

  it('İngilizce ve Türkçe sütunları tanır, eksikleri söyler, toplam satırını atlar', () => {
    const en = parseStudio('Content,Video title,Views,Impressions,Impressions click-through rate (%),Average view duration\nTotal,,9,9,9,0:01:00\nabc,Bir,"1,200",30000,2.1,0:03:10')!
    expect(en.missing).toEqual([])
    expect(en.rows).toEqual([expect.objectContaining({ id: 'abc', title: 'Bir', views: 1200, impressions: 30000, ctr: 2.1, duration: 190 })])
    const tr = parseStudio('İçerik;Video başlığı;Görüntüleme sayısı;Gösterimler\nToplam;;1;1\nabc;İki;1.200;5.000')!
    expect(tr.rows).toHaveLength(1)
    expect(tr.missing).toEqual(['ctr', 'duration'])
    expect(parseStudio('a,b\n1,2')).toBeNull()
    expect(parseStudio('')).toBeNull()
  })

  it('listeler dosyanın kendi ortancasına göredir; az satırda liste yoktur', () => {
    const rows = [[100, 9], [200, 8], [9000, 1], [8000, 2]].map(([impressions, ctr], i) => ({ id: `${i}`, title: `${i}`, impressions, ctr }))
    const lists = studioLists(rows)!
    expect(lists.weakCover.map((r) => r.id)).toEqual(['2', '3'])
    expect(lists.underShown.map((r) => r.id)).toEqual(['0', '1'])
    expect(studioLists(rows.slice(0, 3))).toBeUndefined()
  })
})

describe('bölüm kuralları', () => {
  const lines = Array.from({ length: 120 }, (_, i) => ({ start: i * 5 + (i > 40 ? 8 : 0), text: `satır ${i}.` }))

  it('taslak 0:00 ile başlar, en az 3 bölüm ve 10 saniye ister', () => {
    const draft = chapterDraft(lines, 620, 'Giriş')!
    expect(draft.length).toBeGreaterThanOrEqual(3)
    expect(draft[0]).toEqual({ start: 0, title: 'Giriş' })
    expect(draft.every((c, i) => i === 0 || c.start - draft[i - 1]!.start >= 10)).toBe(true)
    expect(chapterProblem(chapterText(draft), 620)).toBeUndefined()
    expect(chapterDraft(lines, 25, 'Giriş')).toBeUndefined()
    expect(chapterDraft([], 600, 'Giriş')).toBeUndefined()
  })

  it('elle düzenlenen metindeki kusuru adlandırır', () => {
    expect(chapterProblem('0:05 a\n0:20 b\n0:40 c', 100)).toBe('first')
    expect(chapterProblem('0:00 a\n0:20 b', 100)).toBe('count')
    expect(chapterProblem('0:00 a\n0:05 b\n0:40 c', 100)).toBe('gap')
    expect(chapterProblem('0:00 a\n0:20\n0:40 c', 100)).toBe('title')
    expect(chapterProblem('0:00 a\n0:20 b\n1:35 c', 100)).toBe('gap')
  })
})

describe('ilgi yönü ve izlenme çizgisi', () => {
  const series = (last: number) => Array.from({ length: 52 }, (_, i) => ({ at: NOW - (51 - i) * 7 * DAY, value: i >= 48 ? last : 40 }))

  it('son 4 haftayı 12 aylık ortalamayla karşılaştırır', () => {
    expect([interestDirection(series(80)), interestDirection(series(10)), interestDirection(series(42))]).toEqual(['rising', 'falling', 'flat'])
    expect(interestDirection([])).toBeUndefined()
    expect(interestDirection(series(40).slice(-5))).toBeUndefined()
    expect(interestDirection(series(0).map((p) => ({ ...p, value: 0 })))).toBeUndefined()
  })

  it('72 saatten eski ölçümü saymaz, üçten azını göstermez', () => {
    const samples = [100, 48, 24, 1].map((hours) => ({ at: NOW - hours * 3_600_000, views: 200 - hours }))
    expect(recentViews(samples, NOW)).toHaveLength(3)
    expect(recentViews(samples.slice(0, 3), NOW)).toBeUndefined()
  })
})

describe('kapak', () => {
  it('geç gelen kare yanıtı bayattır', () => {
    const next = createSequencer()
    const first = next()
    const second = next()
    expect([first(), second()]).toEqual([false, true])
  })

  it('sınırın altına inene dek kaliteyi düşürür, inemezse sonuç yoktur', () => {
    const encode = (quality: number) => `data:image/jpeg;base64,${'A'.repeat(Math.round(quality * 4000))}`
    const fitted = fitJpeg(encode, 1500)!
    expect(fitted.bytes).toBeLessThanOrEqual(1500)
    expect(fitted.bytes).toBe(dataUrlBytes(fitted.url))
    expect(fitted.bytes).toBeGreaterThan(1000)
    expect(fitJpeg(encode, 10)).toBeNull()
    expect(dataUrlBytes('data:x;base64,QUI=')).toBe(2)
    expect(coverCrop(1000, 1000)).toBeTruthy()
  })
})

describe('denetim', () => {
  it('uzun, büyük harfli ve zayıf videoları sayar', () => {
    const videos = [
      ...Array.from({ length: 5 }, (_, i) => video(i)),
      video(5, { title: 'ÇOK BÜYÜK BİR KULÜBE', views: 10 }),
      video(6, { title: 'a'.repeat(61) })
    ]
    expect(channelAudit(videos)).toEqual([
      { id: 'longTitles', count: 1, total: 7 },
      { id: 'capsTitles', count: 1, total: 7 },
      { id: 'weak', count: 1, total: 7 }
    ])
    expect(channelAudit([])).toEqual([])
    expect(allCaps('NASIL?')).toBe(false)
  })

  it('eksik gelen sayfada boş alanı "yok" saymaz', () => {
    const data = { title: 'x', description: '', tags: [], chapters: [], duration: 900 } as unknown as VideoResearch
    expect(videoAudit(data, false)).toEqual(['emptyIntro', 'noChapters', 'noTags', 'noCaptions'])
    expect(videoAudit({ ...data, partial: true }, undefined)).toEqual([])
  })

  it('yükleme öncesi metni kurallara vurur, boş alanı geçer', () => {
    expect(draftAudit('', '', [])).toEqual([])
    const found = draftAudit(`MUTLAKA izle ${'a'.repeat(60)}`, '0:00 Giriş\n0:05 İki\nhttps://a.example www.b.example', ['kulübe', 'KULÜBE', 'x '.repeat(300)])
    expect(found.map((f) => f.id)).toEqual(['longTitle', 'capsWords', 'emptyIntro', 'chapters', 'links', 'longTags', 'repeatedTags'])
    expect(found).toContainEqual({ id: 'links', count: 2 })
    expect(found).toContainEqual({ id: 'chapters', problem: 'count' })
    expect(draftAudit('a '.repeat(60), '', [])[0]?.id).toBe('overLimit')
    expect(parseTags(' a, b\n\nc ,')).toEqual(['a', 'b', 'c'])
  })
})

describe('yorumlar ve yayın saati', () => {
  it('en az 3 yorumda geçen ikiliyi verir ve süzer', () => {
    const list = [comment('kar yükünü anlat'), comment('Kar yükünü hesapladın mı'), comment('peki kar yükünü?'), comment('güzel')]
    const found = commentRepeats(list, 'tr')
    expect(found[0]).toEqual({ phrase: 'kar yükünü', count: 3 })
    expect(found.map((r) => r.phrase)).not.toContain('kar')
    expect(withPhrase(list, found[0]!.phrase)).toHaveLength(3)
    expect(commentRepeats(list.slice(0, 2), 'tr')).toEqual([])
  })

  it('saatler 3 saatlik aralıklara ayrılır; az veride yoktur', () => {
    const videos = Array.from({ length: 12 }, (_, i) => video(i, { publishedAt: new Date(2026, 4, i + 1, i < 6 ? 10 : 22).getTime() }))
    expect(publishHours(videos, NOW)!.map((r) => [r.from, r.count])).toEqual([[9, 6], [21, 6]])
    expect(publishHours(videos.slice(0, 9), NOW)).toBeUndefined()
    expect(publishHours(videos.map((v) => ({ ...v, exact: false })), NOW)).toBeUndefined()
    expect(groupSame([{ label: 'a', detail: '1' }, { label: 'b', detail: '1' }, { label: 'c', detail: '2' }])).toEqual([
      { labels: ['a', 'b'], detail: '1' },
      { labels: ['c'], detail: '2' }
    ])
  })
})

describe('Studio sütun adları', () => {
  it('Google yardımındaki adları da tanır', () => {
    const csv = 'İçerik,Video başlığı,Görüntüleme sayısı,Küçük resim gösterimleri,Küçük resim gösterim tıklama oranı (%),Ortalama görüntüleme süresi\nabcdefghijk,Kulübe,1200,40000,"1,4",0:02:10'
    expect(parseStudio(csv)).toMatchObject({ missing: [], rows: [{ title: 'Kulübe', views: 1200, impressions: 40000, ctr: 1.4, duration: 130 }] })
    expect(parseStudio('Content,Video title,Views,Thumbnail impressions\nabcdefghijk,Cabin,1,2')!.rows[0]!.impressions).toBe(2)
  })
})
