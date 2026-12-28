import { spawn } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/main/engine/run'
import { siteOf } from '../../src/main/lib/urls'

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('sahipsiz kalan alt süreç', () => {
  it('üst süreç gitmişse de durdurma alt süreci kapatır', async () => {
    // Üst süreç aynı adlı bir çocuk doğurup hemen çıkar; çocuk çıktıyı açık tutar.
    const child = 'console.log(process.pid); setInterval(() => {}, 1000)'
    const parent = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit', detached: true, windowsHide: true }).unref()`
    // Aynı adlı ama bizim olmayan süreç durur.
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true })
    const stop = new AbortController()
    let pid = 0
    await run(process.execPath, ['-e', parent], {
      signal: stop.signal,
      onStdout: (line) => {
        pid = Number(line)
        setTimeout(() => stop.abort(), 300)
      }
    })
    expect(pid).toBeGreaterThan(0)
    expect(alive(pid)).toBe(false)
    expect(alive(other.pid!)).toBe(true)
    other.kill()
  }, 40_000)
})

it('SoundCloud parçaları tek sitede toplanır', () => {
  expect(siteOf('https://api-v2.soundcloud.com/tracks/1')).toBe('soundcloud.com')
  expect(siteOf('https://m.soundcloud.com/a/b')).toBe('soundcloud.com')
})
