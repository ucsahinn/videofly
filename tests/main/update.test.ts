import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
        ? `${createHash('sha256').update(binary).digest('hex')}  yt-dlp_win.zip\n`
        : binary
    return { status: 200, data: Buffer.from(body) }
  }
}))
let installed = '2026.12.25'
/** Dosya içeriğine göre sürüm; yoksa installed. */
const versions = new Map<string, string>()
vi.mock('../../src/main/engine/run', () => ({
  run: async (file: string, args: string[], options: { cwd?: string } = {}) => {
    // Arşivi açan tar: klasörde çalışan motor belirir.
    if (args[0] === '-xf') writeFileSync(join(options.cwd!, 'yt-dlp.exe'), readFileSync(join(options.cwd!, args[1]!)))
    const own = existsSync(file) ? versions.get(readFileSync(file, 'utf8')) : undefined
    if (own === 'bozuk') return { code: 1, stdout: '', stderr: 'dll yok' }
    return { code: 0, stdout: `${own ?? installed}\n`, stderr: '' }
  },
  engineBusy: () => false,
  onEngineIdle: () => undefined
}))
const { EngineUpdater } = await import('../../src/main/engine/update')

async function updater(dir = tempDir(), bundled = dir, checkedAt = 0) {
  mkdirSync(join(bundled, 'yt-dlp'), { recursive: true })
  for (const name of ['yt-dlp/yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe', 'deno.exe']) writeFileSync(join(bundled, name), 'eski')
  const engine = new EngineUpdater(
    new Engines({ user: dir, bundled, temp: dir }),
    { get: () => checkedAt, set: () => undefined }, () => undefined, () => undefined
  )
  await engine.refresh()
  return engine
}

describe('motor güncelleme', () => {
  beforeEach(() => { asked.splice(0); versions.clear() })

  it('otomatik güncelleme elle alınmış yeni sürümü geri düşürmez', async () => {
    installed = '2026.12.25'
    await (await updater()).updateIfDue()
    expect(asked).toEqual([expect.stringContaining('api.github.com')])
  })

  it('saat geri alındıktan sonra da denetler', async () => {
    await (await updater(undefined, undefined, Date.now() + 90 * 86_400_000)).updateIfDue()
    expect(asked).toHaveLength(1)
  })

  it('otomatik güncelleme olgunlaşmış sürümün kendi adresinden indirir', async () => {
    installed = '2026.11.23'
    await (await updater()).updateIfDue()
    expect(asked.slice(1)).toEqual([
      'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/SHA2-256SUMS',
      'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_win.zip'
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
    rmSync(join(dir, 'yt-dlp/yt-dlp.exe'))
    expect((await engine.update()).ok).toBe(true)
    expect(readFileSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'utf8')).toBe('yeni')
    expect(['yt-dlp.new', 'yt-dlp.new.zip'].filter((n) => existsSync(join(dir, n)))).toEqual([])
  })

  it('eski tek dosya paketteki motordan yeniyse onun sürümü klasör olarak indirilir', async () => {
    const dir = tempDir()
    versions.set('eski', '2026.12.12').set('tek', '2026.12.20').set('yeni', '2026.12.20')
    writeFileSync(join(dir, 'yt-dlp.exe'), 'tek')
    const engine = await updater(dir, tempDir())
    // Güncelleme kapalıyken ya da ağ yokken de yeni olan çalışır.
    expect(engine.get().ytdlp).toBe('2026.12.20')
    await engine.updateIfDue()
    expect(engine.get().ytdlp).toBe('2026.12.20')
    expect(asked[1]).toContain('/download/2026.12.20/')
    expect(existsSync(join(dir, 'yt-dlp.exe'))).toBe(false)
    expect(readFileSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'utf8')).toBe('yeni')
  })

  it('oturum içinde bozulan motor özet tutsa da yeniden kurulur', async () => {
    const dir = tempDir()
    const engine = await updater(dir)
    await engine.update()
    asked.splice(0)
    versions.set('yeni', 'bozuk')
    await engine.update()
    expect(asked.some((url) => url.endsWith('.zip'))).toBe(true)
  })

  it('yarım kalan indirme açılışta silinir', async () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'yt-dlp.new'), { recursive: true })
    writeFileSync(join(dir, 'yt-dlp.new.zip'), 'x')
    await updater(dir)
    await vi.waitFor(() => expect([existsSync(join(dir, 'yt-dlp.new')), existsSync(join(dir, 'yt-dlp.new.zip'))]).toEqual([false, false]))
  })

  it('yarım kalan değişimde önceki motor yerine konur', async () => {
    const dir = tempDir()
    const engine = await updater(dir)
    renameSync(join(dir, 'yt-dlp'), join(dir, 'yt-dlp.old'))
    expect((await engine.refresh()).ready).toBe(true)
    expect(readFileSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'utf8')).toBe('eski')
  })

  it('motor kilitliyse "güncel" denmez, eskisi çalışır kalır', async () => {
    const dir = tempDir()
    const engine = await updater(dir)
    // Açık dosya klasörün adının değişmesini engeller (antivirüs gibi).
    const held = openSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'r')
    try {
      expect(await engine.update()).toMatchObject({ ok: false, error: { code: 'file_access' } })
      expect(readFileSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'utf8')).toBe('eski')
    } finally {
      closeSync(held)
    }
    expect((await engine.update()).ok).toBe(true)
    expect(readFileSync(join(dir, 'yt-dlp/yt-dlp.exe'), 'utf8')).toBe('yeni')
  })

  it('aynı arşiv ikinci kez indirilmez', async () => {
    const engine = await updater()
    await engine.update()
    asked.splice(0)
    await engine.update()
    expect(asked).toEqual([expect.stringContaining('SHA2-256SUMS')])
  })

  it('1.4.0 ve öncesinin tek dosyası paketteki klasörün önüne geçmez, denetimden sonra silinir', async () => {
    installed = '2026.12.12'
    const dir = tempDir(), bundled = tempDir()
    writeFileSync(join(dir, 'yt-dlp.exe'), 'eski tek dosya')
    const engines = new Engines({ user: dir, bundled, temp: dir })
    expect(engines.ytdlp()).toBe(join(dir, 'yt-dlp.exe'))
    const engine = await updater(dir, bundled, Date.now())
    expect(engines.ytdlp()).toBe(join(bundled, 'yt-dlp', 'yt-dlp.exe'))
    await engine.updateIfDue()
    expect(asked).toEqual([expect.stringContaining('api.github.com')])
    expect(existsSync(join(dir, 'yt-dlp.exe'))).toBe(false)
  })
})
