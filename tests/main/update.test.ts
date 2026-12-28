import { createHash } from 'node:crypto'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Engines } from '../../src/main/engine/paths'
import { tempDir } from './helpers'

const asked: string[] = []
const binary = Buffer.from('yeni')
const release = (tag: string, days: number) => ({ tag_name: tag, published_at: new Date(Date.now() - days * 86_400_000).toISOString() })
vi.mock('../../src/main/lib/http', () => ({
  fetchBuffer: async (url: string, options: { allowRedirect?: (next: string) => boolean }) => {
    asked.push(url)
    // GitHub sürüm dosyaları başka sunucuya yönlenir; izin verilmezse gerçek fetchBuffer isteği keser.
    if (url.includes('/download/') || url.endsWith('/latest/download')) {
      if (!options.allowRedirect?.('https://release-assets.githubusercontent.com/github-production-release-asset/1')) throw new Error('redirect refused')
      if (options.allowRedirect('https://kotu.example/yt-dlp.exe')) throw new Error('yabancı sunucuya izin verildi')
    }
    const body = url.startsWith('https://api.github.com/')
      ? JSON.stringify([release('2026.12.25', 0), release('2026.12.12', 14)])
      : url.endsWith('SHA2-256SUMS')
        ? `${createHash('sha256').update(binary).digest('hex')}  yt-dlp.exe\n`
        : binary
    return { status: 200, data: Buffer.from(body) }
  }
}))
let installed = '2026.12.25'
vi.mock('../../src/main/engine/run', () => ({
  run: async () => ({ code: 0, stdout: `${installed}\n`, stderr: '' }),
  engineBusy: () => false,
  onEngineIdle: () => undefined
}))
const { EngineUpdater } = await import('../../src/main/engine/update')

async function updater(dir = tempDir()) {
  for (const name of ['yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe']) writeFileSync(join(dir, name), 'eski')
  const engine = new EngineUpdater(
    new Engines({ user: dir, bundled: dir, temp: dir }),
    { get: () => 0, set: () => undefined }, () => undefined, () => undefined
  )
  await engine.refresh()
  return engine
}

describe('motor güncelleme', () => {
  beforeEach(() => asked.splice(0))

  it('otomatik güncelleme elle alınmış yeni sürümü geri düşürmez', async () => {
    installed = '2026.12.25'
    await (await updater()).updateIfDue()
    expect(asked).toEqual([expect.stringContaining('api.github.com')])
  })

  it('otomatik güncelleme olgunlaşmış sürümün kendi adresinden indirir', async () => {
    installed = '2026.11.23'
    await (await updater()).updateIfDue()
    expect(asked.slice(1)).toEqual([
      'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/SHA2-256SUMS',
      'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe'
    ])
  })

  it('elle güncelleme en son sürümü alır', async () => {
    const result = await (await updater()).update()
    expect(result.ok).toBe(true)
    expect(asked[0]).toBe('https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS')
  })

  it('silinmiş (karantinaya alınmış) yt-dlp geri kurulur', async () => {
    const dir = tempDir()
    const engine = await updater(dir)
    rmSync(join(dir, 'yt-dlp.exe'))
    expect((await engine.update()).ok).toBe(true)
    expect(existsSync(join(dir, 'yt-dlp.exe'))).toBe(true)
  })
})
