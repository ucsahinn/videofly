import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Settings } from '@shared/types'
import { applySettings, defaultSettings } from '../../src/main/settings'
import { Store, type StoredDownload } from '../../src/main/store'

const dirs: string[] = []
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vf-store-'))
  dirs.push(dir)
  return join(dir, 'state.json')
}
const defaults = defaultSettings('C:\\v', 'tr')
const item = (id: string, status: StoredDownload['status']): StoredDownload =>
  ({ id, url: 'https://a.com', site: 'a.com', title: 't', status, preset: defaults.preset, progress: 0, folder: 'C:\\v', createdAt: 1 })

afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('saklama', () => {
  it('yazar, okur; yarım kalan işler sıraya döner', () => {
    const file = fresh()
    const store = new Store(file, defaults)
    store.state.downloads.push(item('1', 'downloading'), item('2', 'paused'), item('3', 'processing'), item('4', 'analyzing'))
    store.flush()
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(1)
    expect(new Store(file, defaults).state.downloads.map((d) => d.status)).toEqual(['queued', 'paused', 'queued', 'analyzing'])
    store.state.downloads.push({ ...item('5', 'analyzing'), subscriptionId: 's' })
    store.flush()
    expect(new Store(file, defaults).state.downloads.at(-1)!.status).toBe('queued')
    // Klasör adı olan kimlik biçimi denetlenir.
    store.state.downloads.push(item('..', 'queued'))
    store.flush()
    expect(new Store(file, defaults).state.downloads.map((d) => d.id)).not.toContain('..')
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })
  it('her ayar kaydedilir ve yeniden açılınca aynı döner', () => {
    const changed: Settings = {
      language: 'en', theme: 'light', folder: 'D:\\Videolarım', subfolderPerSite: true, subfolderPerCollection: false, fileName: 'date-channel', keepHistory: false,
      preset: {
        kind: 'audio', quality: 720, compat: 'universal', audioFormat: 'opus',
        subtitles: { enabled: true, langs: ['de'], auto: true, embed: false }, audioLangs: ['en'],
        embedMetadata: false, embedThumbnail: false, saveThumbnail: true, sponsorBlock: true
      },
      concurrent: 5, speedLimitKBps: 750, proxy: 'http://127.0.0.1:8080', watchClipboard: true, autoDownloadClipboard: true,
      notifications: false, closeToTray: true, launchAtLogin: true, preventSleep: false, subscriptionIntervalMin: 120,
      autoUpdateEngine: false, autoUpdateApp: false, watchAlert: { multiple: 4.5, perHour: 200, words: 'kamp, orman' }, cookieSource: 'firefox', cookieFile: 'D:\\cerez.txt'
    }
    // Yeni eklenen bir ayar bu testte unutulmasın.
    expect(Object.keys(changed).sort()).toEqual(Object.keys(defaults).sort())
    for (const key of Object.keys(changed) as (keyof Settings)[]) expect(changed[key], key).not.toEqual(defaults[key])
    const file = fresh()
    const store = new Store(file, defaults)
    store.state.settings = applySettings(defaults, changed)
    store.flush()
    expect(new Store(file, defaults).state.settings).toEqual(changed)
  })
  it('bozuk dosyada yedekten döner ve bozuk kopyayı saklar', () => {
    const file = fresh()
    const store = new Store(file, defaults)
    store.state.downloads.push(item('1', 'done'))
    store.flush()
    store.flush()
    writeFileSync(file, '{yarım')
    const recovered = new Store(file, defaults)
    expect(recovered.state.downloads).toHaveLength(1)
    expect(existsSync(`${file}.corrupt`)).toBe(true)
  })
  it('yedek de yoksa varsayılanlarla açılır; eksik ayarlar tamamlanır', () => {
    const file = fresh()
    writeFileSync(file, 'xx')
    expect(new Store(file, defaults).state.settings).toEqual(defaults)
    writeFileSync(file, JSON.stringify({ version: 1, settings: { concurrent: 5 } }))
    expect(new Store(file, defaults).state.settings).toEqual({ ...defaults, concurrent: 5 })
  })
})
