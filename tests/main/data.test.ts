import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportData, importData } from '../../src/main/data'
import { applySettings } from '../../src/main/settings'
import { record, setup } from './helpers'

function target() {
  const ctx = setup()
  ctx.store.state.settings.concurrent = 0
  const updateSettings = (patch: unknown) => (ctx.store.state.settings = applySettings(ctx.store.state.settings, patch))
  const run = (file: string) => importData({ store: ctx.store, queue: ctx.queue, emit: ctx.deps.emit, updateSettings }, file)
  return { ...ctx, run }
}

describe('yedek', () => {
  it('Videofly yedeği olmayan ya da bozuk JSON indirme başlatmaz; .txt bağlantı listesidir', async () => {
    const to = target()
    for (const text of ['{"url":"https://example.com/a"}', '{"videofly":1, https://example.com/b']) {
      const file = join(to.dir, 'gelen.json')
      writeFileSync(file, text)
      await expect(to.run(file)).rejects.toMatchObject({ code: 'unsupported' })
    }
    expect(to.store.state.downloads).toHaveLength(0)
    const list = join(to.dir, 'liste.txt')
    writeFileSync(list, 'https://example.com/a')
    expect((await to.run(list)).added).toHaveLength(1)
  })

  it('600 yarım kayıt klasör, ön ayar ve kesitle duraklatılmış döner; hiçbiri düşmez', async () => {
    const source = setup()
    for (let i = 0; i < 600; i++) {
      source.store.state.downloads.push(record({
        id: `i${i}`, url: `https://example.com/v/${i}`, site: 'example.com', status: i % 2 ? 'paused' : 'queued',
        folder: 'D:\\ozel', preset: { ...source.store.state.settings.preset, quality: 576 }, clip: { start: 1, end: 3 }
      }))
    }
    const file = join(source.dir, 'yedek.json')
    await exportData(source.store, 'backup', file)
    const to = target()
    const result = await to.run(file)
    expect(result.added).toHaveLength(600)
    expect(to.store.state.downloads).toHaveLength(600)
    expect(to.store.state.downloads[0]).toMatchObject({ status: 'paused', folder: 'D:\\ozel', clip: { start: 1, end: 3 }, preset: { quality: 576 } })
    expect(to.events.filter((e) => e.type === 'download')).toHaveLength(600)
    expect((await to.run(file)).duplicates).toHaveLength(600)
  })

  it('hassas ayarları değiştirmez, diğerlerini uygular, takip olayı yayar', async () => {
    const to = target()
    const before = to.store.state.settings
    const file = join(to.dir, 'yedek.json')
    writeFileSync(file, JSON.stringify({
      videofly: 1,
      settings: { theme: 'dark', proxy: 'http://kotu:1', folder: 'D:\\baska', cookieSource: 'file', cookieFile: 'C:\\c.txt', launchAtLogin: true },
      subscriptions: [{ id: 'eski', url: 'https://www.youtube.com/playlist?list=PL1', title: 'L', seen: Array.from({ length: 3000 }, (_, i) => `v${i}`) }],
      downloads: [{ url: 'https://example.com/1', status: 'done', folder: 'D:\\x', subscriptionId: 'eski' }]
    }))
    await to.run(file)
    const after = to.store.state.settings
    expect(after.theme).toBe('dark')
    expect(after).toMatchObject({ proxy: before.proxy, folder: before.folder, cookieSource: 'none', cookieFile: '', launchAtLogin: false })
    expect(to.events.some((e) => e.type === 'subscription')).toBe(true)
    expect(to.store.state.subscriptions[0]!.seen).toHaveLength(3000)
    expect(to.store.state.downloads[0]!.subscriptionId).toBe(to.store.state.subscriptions[0]!.id)
    // Dosyası bu bilgisayarda yok: "Yeniden indir" sunulur.
    expect(to.store.state.downloads[0]!.missing).toBe(true)
  })

  it('vekil parolası dışa aktarılmaz', async () => {
    const { store, dir } = setup()
    store.state.settings.proxy = 'http://ali:gizli-parola@vekil:8080'
    const file = join(dir, 'yedek.json')
    await exportData(store, 'backup', file)
    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('gizli-parola')
    expect(text).toContain('vekil:8080')
  })
})
