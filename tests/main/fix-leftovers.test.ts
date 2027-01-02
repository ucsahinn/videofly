import http from 'node:http'
import { existsSync, mkdirSync, readdirSync, rmdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Edits } from '../../src/main/edits'
import { Throttle } from '../../src/main/engine/throttle'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { tempDir } from './helpers'

it('çökmeden kalan yarım düzenleme dosyası silinir, benzer adlı kullanıcı dosyaları kalır', async () => {
  const dir = tempDir()
  const keep = ['video.mp4', '.vf-notlar.txt', 'x.vf-1a2b3c4d.part.mp4', '.vf-1a2b3c4d.mp4']
  for (const name of [...keep, '.vf-1a2b3c4d.part.mp4', '.vf-9f8e7d6c.part.gif']) writeFileSync(join(dir, name), 'x')
  mkdirSync(join(dir, 'alt'))
  const edits = new Edits({
    item: () => undefined, engines: {} as never, temp: join(dir, 'alt'), language: () => 'tr', emit: () => undefined, show: () => undefined, log: () => undefined
  })
  await edits.sweepLeftovers([join(dir, 'video.mp4'), join(dir, 'b.mp4'), join(dir, 'yok', 'c.mp4')])
  expect(readdirSync(dir).sort()).toEqual([...keep, 'alt'].sort())
})

it('hız sınırı sunucusu bir kez açılamazsa sonraki indirmede yeniden denenir', async () => {
  const throttle = new Throttle()
  throttle.setRate(100)
  const listen = vi.spyOn(http.Server.prototype, 'listen').mockImplementationOnce(function (this: http.Server) {
    queueMicrotask(() => this.emit('error', new Error('EACCES')))
    return this
  })
  await expect(throttle.route('')).rejects.toThrow('EACCES')
  expect(await throttle.route('')).toContain('127.0.0.1')
  listen.mockRestore()
  throttle.close()
})

it('yazılamayan durum, yeni değişiklik olmadan da yeniden denenir', () => {
  vi.useFakeTimers()
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    const file = join(tempDir(), 'state.json')
    const store = new Store(file, defaultSettings('C:\\v', 'tr'), 500)
    // Geçici dosyanın yerinde klasör var: yazım düşer.
    mkdirSync(`${file}.tmp`)
    store.flush()
    expect(existsSync(file)).toBe(false)
    rmdirSync(`${file}.tmp`)
    vi.advanceTimersByTime(30_000)
    expect(existsSync(file)).toBe(true)
  } finally {
    vi.useRealTimers()
    error.mockRestore()
  }
})
