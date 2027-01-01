import { describe, expect, it } from 'vitest'
import { timeline } from '../../src/renderer/src/i18n/timeline'
import { createClock, followScroll, keptLength, markEdge, mergeRanges, moveEdge, playFrom, playStep, rulerStep, shortcut, silenceCuts, snapTime, stripIndex, timeAt, wavePath, zoomBy, zoomScroll } from '../../src/renderer/src/lib/timeline'

const range = (start: number, end: number) => ({ start, end })
const whole = range(0, 100)

describe('silences to cut', () => {
  it('leaves a pad on the sides that touch speech', () => {
    expect(silenceCuts([range(10, 12)], whole)).toEqual([range(10.15, 11.85)])
    expect(silenceCuts([range(0, 2), range(98, 100)], whole)).toEqual([range(0, 1.85), range(98.15, 100)])
  })
  it('measures inside the selection, against the threshold', () => {
    expect(silenceCuts([range(10, 10.5)], whole)).toEqual([])
    expect(silenceCuts([range(10, 10.5)], whole, 0.3)).toHaveLength(1)
    expect(silenceCuts([range(9.8, 12)], range(11.7, 40))).toEqual([])
    expect(silenceCuts([range(8, 14), range(50, 60)], range(10, 40))).toEqual([range(10, 13.85)])
  })
  it('does not cut a file that is silent all the way', () => {
    expect(silenceCuts([range(0, 100)], whole)).toEqual([])
  })
})

describe('skipped places', () => {
  it('merges overlaps inside the bounds', () => {
    expect(mergeRanges([range(30, 40), range(5, 12), range(10, 20), range(90, 200)], range(8, 95))).toEqual([range(8, 20), range(30, 40), range(90, 95)])
  })
  it('counts the new length once for overlapping cuts', () => {
    expect(keptLength(range(10, 50), [range(0, 15), range(20, 30), range(25, 35)])).toBe(20)
    expect(keptLength(whole, [])).toBe(100)
  })
})

describe('playback', () => {
  const bounds = range(10, 50)
  const skips = [range(10, 12), range(20, 25), range(45, 50)]
  it('jumps over what will be removed and stops at the selection end', () => {
    expect(playStep(15, bounds, skips)).toEqual({})
    expect(playStep(20.01, bounds, skips)).toEqual({ seek: 25 })
    expect(playStep(3, bounds, skips)).toEqual({ seek: 12 })
    expect(playStep(45, bounds, skips)).toEqual({ stop: true })
    expect(playStep(50, bounds, [])).toEqual({ stop: true })
    // Atlamadan sonra aynı yere yeniden atlanmaz.
    expect(playStep(24.99, bounds, skips)).toEqual({})
  })
  it('starts over from outside or from the end', () => {
    expect(playFrom(30, bounds, skips)).toBe(30)
    expect(playFrom(2, bounds, skips)).toBe(12)
    expect(playFrom(50, bounds, skips)).toBe(12)
    expect(playFrom(22, bounds, skips)).toBe(25)
    expect(playFrom(47, bounds, skips)).toBe(12)
  })
})

describe('edges', () => {
  it('snaps within eight pixels only', () => {
    expect(snapTime(10.7, [10, 20], 10)).toBe(10)
    expect(snapTime(11, [10, 20], 10)).toBe(11)
    expect(snapTime(10.6, [10, 11], 10)).toBe(11)
  })
  it('keeps the two ends a second apart and inside the file', () => {
    expect(moveEdge(range(10, 20), 'start', 30, 100)).toEqual(range(19, 20))
    expect(moveEdge(range(10, 20), 'end', 500, 100)).toEqual(range(10, 100))
    expect(moveEdge(range(10, 20), 'start', -4, 100)).toEqual(range(0, 20))
  })
  it('opens the selection to the file end when a mark crosses the other end', () => {
    expect(markEdge(range(10, 20), 'start', 40, 100)).toEqual(range(40, 100))
    expect(markEdge(range(10, 20), 'end', 5, 100)).toEqual(range(0, 5))
    expect(markEdge(range(10, 20), 'end', 40, 100)).toEqual(range(10, 40))
  })
})

describe('time and pixels', () => {
  it('maps a pointer to a moment', () => {
    expect(timeAt(50, 200, 80)).toBe(20)
    expect(timeAt(-5, 200, 80)).toBe(0)
    expect(timeAt(900, 200, 80)).toBe(80)
    expect(timeAt(5, 0, 80)).toBe(0)
  })
  it('labels the ruler without crowding', () => {
    expect(rulerStep(1)).toBe(120)
    expect(rulerStep(100)).toBe(1)
  })
  it('keeps the moment under the pointer while zooming', () => {
    expect(zoomBy(1, 0.5)).toBe(1)
    expect(zoomBy(15, 2)).toBe(20)
    expect(zoomScroll(0, 100, 1, 2)).toBe(100)
    expect(zoomScroll(100, 100, 2, 1)).toBe(0)
  })
  it('follows the line only when it leaves the view', () => {
    expect(followScroll(0, 500, 200)).toBe(0)
    expect(followScroll(0, 500, 600)).toBe(560)
    expect(followScroll(400, 500, 100)).toBe(60)
  })
  it('picks the frame at the middle of each cell', () => {
    expect(stripIndex(0, 100, 1000, 20)).toBe(1)
    expect(stripIndex(9, 100, 1000, 20)).toBe(19)
    expect(stripIndex(10, 100, 1000, 20)).toBe(19)
  })
  it('draws one closed wave', () => {
    expect(wavePath([])).toBe('')
    expect(wavePath([0.5, 1])).toBe('M0 50L0 26H1L1 2H2L2 98H1L1 74H0Z')
  })
})

describe('keys', () => {
  const free = { typing: false, space: false, arrows: false }
  it('maps the shortcuts', () => {
    expect(shortcut(' ', false, free)).toEqual({ type: 'toggle' })
    expect(shortcut('ArrowLeft', false, free)).toEqual({ type: 'seek', by: -1 })
    expect(shortcut('ArrowRight', true, free)).toEqual({ type: 'seek', by: 5 })
    for (const key of ['i', 'I', 'İ', 'ı']) expect(shortcut(key, false, free)).toEqual({ type: 'in' })
    expect(shortcut('o', false, free)).toEqual({ type: 'out' })
    expect(shortcut('a', false, free)).toBeNull()
  })
  it('stays out of text fields and leaves a control its own keys', () => {
    for (const key of [' ', 'ArrowLeft', 'i', 'o']) expect(shortcut(key, false, { ...free, typing: true })).toBeNull()
    expect(shortcut(' ', false, { ...free, space: true })).toBeNull()
    expect(shortcut('ArrowLeft', false, { ...free, arrows: true })).toBeNull()
    expect(shortcut('i', false, { typing: false, space: true, arrows: true })).toEqual({ type: 'in' })
  })
})

describe('clock', () => {
  it('tells listeners only when the moment changes', () => {
    const clock = createClock(3)
    let calls = 0
    const stop = clock.subscribe(() => calls++)
    clock.set(3)
    clock.set(4)
    stop()
    clock.set(5)
    expect([calls, clock.get()]).toEqual([1, 5])
  })
})

describe('texts', () => {
  it('has the same keys in both languages and no Turkish in English', () => {
    expect(Object.keys(timeline.en).sort()).toEqual(Object.keys(timeline.tr).sort())
    const english = Object.values(timeline.en).map((v) => (typeof v === 'function' ? (v as (...a: unknown[]) => string)(2, '3') : v)).join(' ')
    expect(english).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/)
  })
})
