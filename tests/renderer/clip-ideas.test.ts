import { describe, expect, it } from 'vitest'
import { clips as words } from '../../src/renderer/src/i18n/clips'
import { clipIdeas, LENGTHS, MAX_IDEAS, momentUrl, punctuated, type ClipLength } from '../../src/renderer/src/lib/clipIdeas'

const heat = (peaksAt: number[], total = 100) =>
  Array.from({ length: total }, (_, i) => ({ start: i * 10, end: (i + 1) * 10, value: 0.1 + peaksAt.reduce((sum, p, n) => sum + (0.8 - n * 0.1) * Math.exp(-((i - p) ** 2) / 8), 0) }))

const video = { duration: 1000, heatmap: heat([40, 70]), chapters: [{ start: 0, title: 'Giriş' }, { start: 120, title: 'Temel' }, { start: 390, title: 'Duvarlar' }] }

// 7 saniyede bir satır; her üçüncü satır cümleyi bitirir.
const lines = Array.from({ length: 143 }, (_, i) => ({ start: i * 7, text: i % 3 === 2 ? `son ${i}.` : `satır ${i}` }))

const overlap = (list: { start: number; end: number }[]) => list.some((a, i) => list.slice(i + 1).some((b) => Math.min(a.end, b.end) - Math.max(a.start, b.start) > 1))

describe('klip adayları', () => {
  it('her uzunlukta sınırlar içinde, sıralı ve üst üste binmeden verir', () => {
    for (const length of Object.keys(LENGTHS) as ClipLength[]) {
      const [min, max] = LENGTHS[length]
      for (const transcript of [undefined, lines]) {
        const found = clipIdeas(video, transcript, length)
        expect(found.length).toBeGreaterThan(1)
        for (const idea of found) {
          expect(idea.end - idea.start).toBeGreaterThanOrEqual(min)
          expect(idea.end - idea.start).toBeLessThanOrEqual(max)
        }
        expect(found.map((i) => i.start)).toEqual(found.map((i) => i.start).sort((a, b) => a - b))
        expect(overlap(found)).toBe(false)
      }
    }
  })

  it('gerekçeyi yazar: en yüksek tepe, diğer tepe, bölüm; tepeyle çakışan bölüm teke iner', () => {
    const found = clipIdeas(video, undefined, 'medium')
    expect(found.map((i) => [i.source, i.chapter])).toEqual([
      ['chapter', 'Giriş'], ['chapter', 'Temel'], ['top', 'Duvarlar'], ['replay', 'Duvarlar']
    ])
    expect(found.every((i) => i.sentence === undefined)).toBe(true)
  })

  it('döküm varsa başlangıç ve bitişi cümle sınırına oturtur, ilk cümleyi verir', () => {
    for (const idea of clipIdeas(video, lines, 'medium')) {
      expect(idea.start % 21).toBe(0)
      expect(idea.end % 21).toBe(0)
      expect(idea.sentence).toBe(`satır ${idea.start / 7} satır ${idea.start / 7 + 1} son ${idea.start / 7 + 2}.`)
      expect(idea.rough).toBeUndefined()
    }
  })

  it('noktalamasız dökümde satır sınırını kullanır', () => {
    const bare = lines.map((l) => ({ ...l, text: 'söz' }))
    expect(punctuated(bare)).toBe(false)
    const found = clipIdeas(video, bare, 'short')
    expect(found.length).toBeGreaterThan(0)
    for (const idea of found) expect([idea.start % 7, idea.end % 7, idea.sentence]).toEqual([0, 0, 'söz'])
  })

  it('cümle sığmayacak kadar uzunsa satır sınırına düşer ve bunu söyler', () => {
    const long = lines.map((l, i) => ({ ...l, text: i < 20 ? 'nokta.' : i === 142 ? 'bitti.' : 'söz' }))
    const found = clipIdeas(video, long, 'short')
    expect(found.some((i) => i.rough)).toBe(true)
  })

  it('en çok on iki aday verir', () => {
    const many = { duration: 3000, heatmap: [], chapters: Array.from({ length: 30 }, (_, i) => ({ start: i * 100, title: `B${i}` })) }
    expect(clipIdeas(many, undefined, 'medium')).toHaveLength(MAX_IDEAS)
  })

  it('veri yoksa ya da video kısaysa aday uydurmaz', () => {
    expect(clipIdeas({ duration: 600, heatmap: [], chapters: [] }, lines, 'medium')).toEqual([])
    expect(clipIdeas({ ...video, duration: 20, heatmap: [] }, undefined, 'medium')).toEqual([])
  })

  it('videonun sonunu aşmaz', () => {
    const found = clipIdeas({ duration: 200, heatmap: [], chapters: [{ start: 190, title: 'Son' }, { start: 150, title: 'Önce' }] }, undefined, 'medium')
    expect(found).toEqual([{ start: 150, end: 190, source: 'chapter', chapter: 'Önce' }])
  })

  it('ana giden adresi kurar', () => {
    expect(momentUrl('https://www.youtube.com/watch?v=abc&t=5s', 90.7)).toBe('https://www.youtube.com/watch?v=abc&t=90s')
    expect(momentUrl('https://youtu.be/abc', 3)).toBe('https://youtu.be/abc?t=3s')
  })

  it('iki dil aynı anahtarları taşır', () => {
    expect(Object.keys(words.en)).toEqual(Object.keys(words.tr))
    expect(Object.keys(words.en.lengths)).toEqual(Object.keys(words.tr.lengths))
    expect(JSON.stringify(words.en)).not.toMatch(/[çğışöüİ]/i)
  })
})
