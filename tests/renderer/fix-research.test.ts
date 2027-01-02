import { describe, expect, it } from 'vitest'
import { recall, remember, toCsv } from '../../src/renderer/src/lib/research'

describe('araştırma düzeltmeleri', () => {
  it('rapora ait yanıt o rapor için saklanır, aynı adresin yeni raporunda yoktur', () => {
    const report = { url: 'a' }
    remember(report, 'transcript', 1)
    remember(report, 'comments', 2)
    expect([recall(report, 'transcript'), recall(report, 'comments')]).toEqual([1, 2])
    expect(recall({ url: 'a' }, 'transcript')).toBeUndefined()
  })

  it('CSV günü yerel gündür: gece yarısından hemen sonra ve önce kaymaz', () => {
    for (const at of [new Date(2026, 2, 5, 0, 30), new Date(2026, 2, 5, 23, 30)]) {
      const csv = toCsv([{ id: 'x', url: 'u', title: 't', publishedAt: at.getTime() }], [], 'tr')
      expect(csv).toContain('2026-03-05')
    }
  })
})
