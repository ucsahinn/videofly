import { describe, expect, it } from 'vitest'
import { applySettings, defaultSettings, toClip, toPreset } from '../../src/main/settings'

const base = defaultSettings('C:\\v', 'tr')

describe('ayar doğrulama', () => {
  it('geçersiz alanlar eski değerde kalır, sayılar sınırlanır', () => {
    const next = applySettings(base, {
      concurrent: 99, subscriptionIntervalMin: 1, folder: '..\\x', proxy: 'file:///x', theme: 'neon',
      speedLimitKBps: Number.NaN, notifications: 'evet', preset: { quality: 'yüksek', kind: 'audio' }, extra: 1
    })
    expect(next).toMatchObject({ concurrent: 8, subscriptionIntervalMin: 15, folder: 'C:\\v', proxy: '', theme: 'system', speedLimitKBps: 0, notifications: true })
    expect(next.preset).toMatchObject({ quality: 'best', kind: 'audio' })
    expect(next).not.toHaveProperty('extra')
  })
  it('geçerli değerler uygulanır', () => {
    expect(applySettings(base, { proxy: 'socks5://127.0.0.1:1080', folder: 'D:\\video' })).toMatchObject({ proxy: 'socks5://127.0.0.1:1080', folder: 'D:\\video' })
  })
  it('kalite: tam sayı sınırlanır, diğerleri eski değerde kalır', () => {
    const q = (quality: unknown) => toPreset({ quality }).quality
    expect([q(576), q(800), q(100), q(99999), q('720'), q(Number.NaN), q('best')]).toEqual([576, 800, 144, 8640, 'best', 'best', 'best'])
  })
  it('nesne olmayan yama ve ön ayar güvenlidir', () => {
    expect(applySettings(base, null)).toEqual(base)
    expect(toPreset('x').quality).toBe('best')
    expect(toClip({ start: 5, end: 2 })).toBeUndefined()
    expect(toClip({ start: 0, end: 6 })).toEqual({ start: 0, end: 6 })
  })
})

describe('kapsayıcı, baştan kayıt ve ad düzeni', () => {
  it('geçerli değer kalır, geçersiz ya da eksik olan yazılmaz', () => {
    expect(toPreset({ container: 'mkv', liveFromStart: true, audioFormat: 'flac' })).toMatchObject({ container: 'mkv', liveFromStart: true, audioFormat: 'flac' })
    const bad = toPreset({ container: 'avi', liveFromStart: 'evet' }, toPreset({ container: 'mkv', liveFromStart: true }))
    expect(bad).not.toHaveProperty('container')
    expect(bad).not.toHaveProperty('liveFromStart')
    expect(applySettings(base, { fileName: '%(x)s', keepHistory: 'no' })).toMatchObject({ fileName: 'title', keepHistory: true })
  })
})
