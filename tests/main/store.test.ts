import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultSettings } from '../../src/main/settings'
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
