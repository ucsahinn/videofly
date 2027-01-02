import { describe, expect, it } from 'vitest'
import { en } from '../../src/renderer/src/i18n/en'
import { formatRemaining } from '../../src/renderer/src/lib/format'

describe('kalan süre', () => {
  it('dakika 60 olunca saate taşınır', () => {
    expect(formatRemaining(7199, 'tr')).toBe('2 sa 0 dk kaldı')
    expect(formatRemaining(3599, 'tr')).toBe('1 sa 0 dk kaldı')
    expect(formatRemaining(3599, 'en')).toBe('1 h 0 min left')
    expect(formatRemaining(3569, 'en')).toBe('59 min left')
    expect(formatRemaining(5400, 'en')).toBe('1 h 30 min left')
  })
})

describe('İngilizce tekil', () => {
  it('bir öğe tekil yazılır', () => {
    expect(en.nav.active(1)).toBe('1 download in progress')
    expect(en.nav.active(2)).toBe('2 downloads in progress')
    expect(en.list.countdown.sleep(1)).toBe('The computer will sleep in 1 second.')
    expect(en.list.countdown.shutdown(2)).toBe('The computer will shut down in 2 seconds.')
    expect(en.settings.historyCleared(1)).toBe('1 entry deleted')
    expect(en.settings.historyCleared(0)).toBe('0 entries deleted')
  })
})
