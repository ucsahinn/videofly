import { describe, expect, it } from 'vitest'
import { nicheCsv } from '../../src/renderer/src/lib/analysis'
import { parseCsv } from '../../src/renderer/src/lib/studio'
import { csvText } from '../../src/renderer/src/lib/research'
import { addTemplate, type Template } from '../../src/renderer/src/lib/templates'
import { medianViews, withMultiples } from '../../src/shared/insights'
import type { NicheResearch, ResearchVideo } from '../../src/shared/types'

/** Sabit tohum: başarısız örnek her koşuda aynıdır. */
function seeded(seed: number) {
  return (limit: number): number => {
    seed = (seed * 48271) % 2147483647
    return seed % limit
  }
}

describe('niş CSV', () => {
  it('bilinmeyen ortanca 0 diye yazılmaz', () => {
    const channel = (url: string, medianViews: number) => ({ url, title: url, videos: [], medianViews })
    const data = { term: 'a', branches: [], channels: [channel('x', 0), channel('y', 1234.5)] } as unknown as NicheResearch
    const [, unknown, known] = parseCsv(nicheCsv(data, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'tr'))
    expect(unknown![4]).toBe('')
    expect(known![4]).toBe('1235')
  })
})

describe('şablon adı', () => {
  it('Türkçe İ ve i aynı ad sayılır', () => {
    let raw: string | null = null
    const store = () => ({ getItem: () => raw, setItem: (_k: string, v: string) => void (raw = v) })
    const template = (id: string, name: string): Template => ({ id, kind: 'tags', name, text: 'x' })
    expect(addTemplate(store, template('1', 'İlan')).ok).toBe(true)
    expect(addTemplate(store, template('2', 'ilan'))).toEqual({ ok: false, error: 'exists' })
    expect(addTemplate(store, template('3', 'İLAN'))).toEqual({ ok: false, error: 'exists' })
  })
})

describe('sabit tohumlu özellikler', () => {
  it('yazılan CSV aynen geri okunur', () => {
    const random = seeded(7)
    const parts = ['a', 'İ', 'ı', ' ', '"', ';', ',', '\n', '\r\n', '\t', '=', '+', '-', '@', '🎬', 'مرحبا', '\uFEFF', "'"]
    const word = () => Array.from({ length: random(6) }, () => parts[random(parts.length)]).join('')
    for (let round = 0; round < 400; round++) {
      const width = 2 + random(4)
      const headers = Array.from({ length: width }, (_, i) => `h${i}`)
      const rows = Array.from({ length: random(5) }, () => ['k', ...Array.from({ length: width - 1 }, word)])
      const read = parseCsv(csvText(headers, rows, round % 2 ? 'tr' : 'en'))
      // Formül koruması dışında hücre değişmez.
      expect(read).toEqual([headers, ...rows.map((r) => r.map((c) => (/^[=+\-@\t\r]/.test(c) ? `'${c}` : c)))])
    }
  })

  it('ortanca ve katlar sıralı referansla uyuşur, bilinmeyen izlenme NaN üretmez', () => {
    const random = seeded(11)
    const now = Date.parse('2027-01-01T00:00:00Z')
    for (let round = 0; round < 300; round++) {
      const videos = Array.from({ length: random(30) }, (_, i): ResearchVideo => ({
        id: `v${random(20)}`, url: `u${i}`, title: 't',
        views: random(5) ? random(3) ? random(1000) : random(2_000_000_000) * 1000 : undefined,
        publishedAt: random(5) ? now - random(400) * 86_400_000 : undefined
      }))
      const known = videos.flatMap((v) => (v.views === undefined ? [] : [v.views])).sort((a, b) => a - b)
      const half = known.length >> 1
      const expected = !known.length ? undefined : known.length % 2 ? known[half] : (known[half - 1]! + known[half]!) / 2
      expect(medianViews(videos)).toBe(expected)
      for (const v of withMultiples(videos, now)) {
        expect(v.multiple === undefined || (Number.isFinite(v.multiple) && v.multiple >= 0)).toBe(true)
        if (v.views === undefined) expect(v.multiple).toBeUndefined()
      }
    }
  })
})
