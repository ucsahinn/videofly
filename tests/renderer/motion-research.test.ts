import { describe, expect, it, vi } from 'vitest'
import { recall, running, track } from '../../src/renderer/src/lib/research'
import { countFrame } from '../../src/renderer/src/views/research/motion'
import { nearest, stepTo } from '../../src/renderer/src/views/research/Reader'
import { shapeOf } from '../../src/renderer/src/views/research/Waiting'

describe('süren istek', () => {
  it('ikinci kez açılmaz, dönen aynı yanıtı bekler, bitince unutulur', async () => {
    const report = {}
    let finish!: (value: number) => void
    const request = vi.fn(() => new Promise<number>((resolve) => { finish = resolve }))
    const first = track(report, 'transcript', '', request)
    expect(running(report, 'transcript').get('')).toBe(first)
    expect(track(report, 'transcript', '', request)).toBe(first)
    expect(request).toHaveBeenCalledTimes(1)
    finish(7)
    expect(await first).toBe(7)
    expect(running(report, 'transcript').size).toBe(0)
    // Saklanan yanıtlarla karışmaz.
    expect(recall(report, 'transcript')).toBeUndefined()
  })

  it('vazgeçilen istek bitince yenisinin kaydını silmez', async () => {
    const report = {}
    let finish!: (value: number) => void
    const old = track(report, 'rank', '', () => new Promise<number>((resolve) => { finish = resolve }))
    running(report, 'rank').delete('')
    const fresh = track(report, 'rank', '', () => new Promise<number>(() => {}))
    finish(1)
    await old
    expect(running(report, 'rank').get('')).toBe(fresh)
  })

  it('raporlar ve bölümler birbirinden ayrıdır', () => {
    const report = {}
    void track(report, 'interest', 'TR', () => new Promise(() => {}))
    expect(running({}, 'interest').size).toBe(0)
    expect(running(report, 'rivals').size).toBe(0)
  })
})

describe('sayan sayı', () => {
  it('ayracı ve eki korur, sonunda yazının kendisidir', () => {
    expect(countFrame('12,5 B', 0.5, 'tr')).toBe('6,3 B')
    expect(countFrame('1.234', 1, 'tr')).toBe('1.234')
    expect(countFrame('%4,0', 0, 'tr')).toBe('%0,0')
    expect(countFrame('2,000 videos', 0.5, 'en')).toBe('1,000 videos')
    expect(countFrame('yok', 0, 'tr')).toBeUndefined()
  })
})

describe('grafik okuma', () => {
  it('en yakın noktayı bulur ve okla uçlarda durur', () => {
    expect(nearest([0, 0.5, 1], 0.7)).toBe(1)
    expect(stepTo('ArrowRight', 2, 3)).toBe(2)
    expect(stepTo('ArrowLeft', 2, 3)).toBe(1)
    expect(stepTo('Home', 2, 3)).toBe(0)
    expect(stepTo('a', 1, 3)).toBeUndefined()
  })
})

describe('yer tutucunun biçimi', () => {
  it('sorguya göre seçilir', () => {
    expect(shapeOf('https://www.youtube.com/watch?v=abcdefghijk')).toBe('video')
    expect(shapeOf('https://www.youtube.com/@kuzey')).toBe('channel')
    expect(shapeOf('kulübe yapımı')).toBe('keyword')
  })
})
