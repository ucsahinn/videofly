import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { CollectionEntry, Section } from '@shared/types'
import { exportData } from '../../src/main/data'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { Subscriptions } from '../../src/main/subscriptions'
import { record, setup, tempDir } from './helpers'

const disk = vi.hoisted(() => ({ full: false }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return {
    ...real,
    // Dolu disk: dosyanın başı yazılır, gerisi yazılamaz.
    writeFile: async (file: string, data: string, options?: BufferEncoding) => {
      if (!disk.full) return real.writeFile(file, data, options)
      await real.writeFile(file, data.slice(0, 10), options)
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
    }
  }
})
const releaseBody = vi.hoisted(() => ({ text: '' }))
vi.mock('../../src/main/lib/http', () => ({
  fetchBuffer: async () => ({
    status: 200,
    headers: {},
    data: Buffer.from(JSON.stringify({
      tag_name: 'v9.0.0', body: releaseBody.text,
      assets: [{ name: 'Videofly-Kurulum-9.0.0.exe', size: 10, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: 'https://github.com/a.exe' }]
    }))
  })
}))
const { latestRelease } = await import('../../src/main/app-update')

const defaults = defaultSettings('C:\\v', 'tr')

describe('sürüm notları', () => {
  it('4000 karakteri aşan notlar kesilmez', async () => {
    releaseBody.text = `${'Uzun bir madde satırı.\n'.repeat(250)}SON SATIR`
    expect((await latestRelease({ current: '1.0.0' }))?.notes).toContain('SON SATIR')
  })
})

describe('durum dosyası', () => {
  it('bozuk kopya alınamazsa uygulama yine açılır', () => {
    const file = join(tempDir(), 'state.json')
    writeFileSync(file, '{bozuk')
    mkdirSync(`${file}.corrupt`)
    expect(() => new Store(file, defaults)).not.toThrow()
  })

  it('yedek alınamazsa durum yine yazılır', () => {
    const file = join(tempDir(), 'state.json')
    const store = new Store(file, defaults)
    store.flush()
    mkdirSync(`${file}.bak`)
    store.state.engineCheckedAt = 42
    store.flush()
    expect(JSON.parse(readFileSync(file, 'utf8')).engineCheckedAt).toBe(42)
  })
})

describe('dışa aktarma', () => {
  it('disk dolunca eski yedek yerinde kalır', async () => {
    const { store, dir } = setup()
    store.state.downloads.push(record())
    const file = join(dir, 'yedek.json')
    await exportData(store, 'backup', file)
    const before = readFileSync(file, 'utf8')
    disk.full = true
    try {
      await expect(exportData(store, 'backup', file)).rejects.toMatchObject({ code: 'ENOSPC' })
    } finally {
      disk.full = false
    }
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})

const entry = (id: string, section: Section): CollectionEntry =>
  ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, alreadyDownloaded: false, section })
const many = (prefix: string, count: number, section: Section) =>
  Array.from({ length: count }, (_, i) => entry(`${prefix}${String(i).padStart(6, '0')}`, section))

function channel() {
  const ctx = setup()
  const site = { videos: many('v', 45, 'videos'), shorts: many('s', 5, 'shorts'), failed: [] as Section[] }
  const queued: string[] = []
  const queue = {
    lookup: async (_url: string, limit = 30, sections: Section[] = ['videos']) => {
      const entries = sections.flatMap((s) => (site.failed.includes(s) || (s !== 'videos' && s !== 'shorts') ? [] : site[s].slice(0, limit)))
      return {
        analysis: {
          type: 'collection' as const, url: _url, site: 'youtube', title: 'Kanal', kind: 'channel' as const, entries,
          ...(site.failed.length && { failedSections: site.failed })
        },
        upcoming: false
      }
    },
    addEntries: (entries: CollectionEntry[]) => queued.push(...entries.map((e) => e.id))
  }
  const subscriptions = new Subscriptions(ctx.store, queue as never, () => undefined, () => undefined)
  return { ...ctx, site, queued, subscriptions }
}

describe('takip', () => {
  it('kanaldan video silinince eski video yeni sanılıp inmez', async () => {
    const { subscriptions, site, queued } = channel()
    await subscriptions.subscribe({ url: 'https://www.youtube.com/@kanal', downloadLatest: 0 })
    site.videos.splice(3, 2)
    await subscriptions.check()
    expect(queued).toEqual([])
  })

  it('yedekten gelen takipte ilk denetimde alınamayan sekme sonradan toplu inmez', async () => {
    const { subscriptions, site, queued, store } = channel()
    await subscriptions.subscribe({ url: 'https://www.youtube.com/@kanal', downloadLatest: 0, sections: ['videos', 'shorts'] })
    const sub = store.state.subscriptions[0]!
    sub.seen = []
    sub.primeAll = true
    site.failed = ['shorts']
    await subscriptions.check()
    site.failed = []
    await subscriptions.check()
    expect(queued).toEqual([])
    // İşaretlendikten sonra gelen yeni video iner.
    site.shorts.unshift(entry('snew001', 'shorts'))
    await subscriptions.check()
    expect(queued).toEqual(['snew001'])
  })
})
