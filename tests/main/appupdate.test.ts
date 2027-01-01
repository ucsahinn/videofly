import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppUpdate } from '@shared/types'
import { tempDir } from './helpers'

vi.mock('electron', async () => ({ net: { request: (await import('./fakenet')).fakeNetRequest } }))
const { AppUpdater, INSTALL_ARGS, latestRelease, newerThan } = await import('../../src/main/app-update')
const { githubUrl } = await import('../../src/main/lib/github')

const installer = randomBytes(300_000)
const digest = (data: Buffer) => `sha256:${createHash('sha256').update(data).digest('hex')}`
const servers: Server[] = []
const updaters: InstanceType<typeof AppUpdater>[] = []
afterEach(() => {
  updaters.splice(0).forEach((u) => u.stop())
  servers.splice(0).forEach((s) => {
    s.closeAllConnections()
    s.close()
  })
})

interface Options {
  version?: string
  release?: Record<string, unknown>
  asset?: Record<string, unknown>
  status?: number
  /** İndirme adresinin davranışı. */
  download?: 'ok' | 'tampered' | 'truncated' | 'foreign'
  auto?: boolean
  editing?: () => boolean
  launch?: (file: string, args: string[]) => Promise<void>
}

async function setup(options: Options = {}) {
  const version = options.version ?? '1.1.0'
  const seen: { url: string; headers: IncomingHttpHeaders }[] = []
  let base = ''
  const server = createServer((req, res) => {
    seen.push({ url: req.url!, headers: req.headers })
    if (req.url === '/latest') {
      res.writeHead(options.status ?? 200)
      return void res.end(JSON.stringify({
        tag_name: `v${version}`, draft: false, prerelease: false, body: '## Yenilikler\n**Hızlı** [ayrıntı](https://example.com)',
        assets: [{ name: `Videofly-Kurulum-${version}.exe`, size: installer.length, digest: digest(installer), browser_download_url: `${base}/asset`, ...options.asset }],
        ...options.release
      }))
    }
    if (req.url === '/asset') {
      const location = options.download === 'foreign' ? 'http://evil.invalid/x.exe' : `${base}/file`
      res.writeHead(302, { location })
      return void res.end()
    }
    if (options.download === 'truncated') {
      res.writeHead(200, { 'content-length': installer.length })
      res.write(installer.subarray(0, 1000))
      return void setTimeout(() => res.destroy(), 20)
    }
    const body = Buffer.from(installer)
    if (options.download === 'tampered') body[0] = body[0]! ^ 1
    res.writeHead(200)
    res.end(body)
  })
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = join(tempDir(), 'updates')
  const events: AppUpdate[] = []
  const calls: string[] = []
  const updater = new AppUpdater({
    current: '1.0.0', dir, releaseUrl: `${base}/latest`, allow: (url) => url.startsWith(`${base}/`),
    auto: () => options.auto ?? true, emit: (u) => events.push(u), log: () => undefined,
    flush: () => calls.push('flush'), quit: () => calls.push('quit'),
    editing: options.editing,
    launch: options.launch ?? (async (file, args) => void calls.push(`launch ${file} ${args.join(' ')}`))
  })
  updaters.push(updater)
  return { updater, dir, events, calls, seen, base }
}

const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : [])

describe('uygulama güncellemesi', () => {
  it('hazır dosya silinince yeniden denetim kurulum denemeden kurtarır', async () => {
    const { updater, dir, seen } = await setup()
    await updater.check()
    await updater.settled()
    rmSync(join(dir, 'Videofly-Kurulum-1.1.0.exe'))
    await updater.check()
    await updater.settled()
    expect(seen.filter((s) => s.url === '/file')).toHaveLength(2)
    expect(updater.get().state).toBe('ready')
  })

  it('denetim sürerken geri çekilen sürüm kurulum yarışını kazanamaz', async () => {
    const options: Options = {}
    const { updater, calls } = await setup(options)
    await updater.check()
    await updater.settled()
    options.status = 404
    const checking = updater.check()
    expect(await updater.install()).toMatchObject({ ok: false })
    await checking
    expect(calls).toEqual([])
  })

  it('indirilen dosya silindiyse hazırda takılmaz, yeniden indirilebilir', async () => {
    const { updater, dir, calls } = await setup()
    await updater.check()
    await updater.settled()
    rmSync(join(dir, 'Videofly-Kurulum-1.1.0.exe'))
    expect(await updater.install()).toMatchObject({ ok: false })
    expect(updater.get().state).toBe('error')
    expect(calls).toEqual([])
    await updater.check()
    await updater.settled()
    expect(updater.get().state).toBe('ready')
  })

  it('doğrulama sırasında başlayan düzenleme kurulumla kesilmez', async () => {
    let editing = true
    const { updater, calls } = await setup({ editing: () => editing })
    await updater.check()
    await updater.settled()
    expect(await updater.install()).toMatchObject({ ok: false })
    expect(calls).toEqual([])
    expect(updater.get().state).toBe('ready')
    editing = false
    expect(await updater.install()).toMatchObject({ ok: true })
  })

  it('yeni sürümü indirir, doğrular ve sessiz kurulumu başlatıp kapanır', async () => {
    const { updater, dir, events, calls, seen } = await setup()
    const result = await updater.check()
    expect(result).toMatchObject({ ok: true, value: { state: 'downloading', version: '1.1.0', notes: 'Yenilikler\nHızlı ayrıntı' } })
    await updater.settled()
    expect(updater.get()).toMatchObject({ state: 'ready', version: '1.1.0' })
    expect(events.some((e) => e.state === 'downloading' && e.progress === 1)).toBe(true)
    const file = join(dir, 'Videofly-Kurulum-1.1.0.exe')
    expect(files(dir)).toEqual(['Videofly-Kurulum-1.1.0.exe'])
    expect(await updater.install()).toEqual({ ok: true, value: null })
    expect(calls).toEqual(['flush', `launch ${file} ${INSTALL_ARGS.join(' ')}`, 'quit'])
    for (const { headers } of seen) {
      expect(headers['user-agent']).toBe('Videofly')
      expect(headers.cookie).toBeUndefined()
      expect(headers.authorization).toBeUndefined()
    }
  })

  it.each([['1.0.0'], ['0.9.9']])('aynı ya da eski sürüm (%s) güncel sayılır', async (version) => {
    const { updater, seen } = await setup({ version })
    expect(await updater.check()).toMatchObject({ ok: true, value: { state: 'idle' } })
    expect(seen).toHaveLength(1)
  })

  it.each([[{ prerelease: true }], [{ draft: true }], [{ tag_name: 'v1.1.0-beta' }]])('%o kurulmaz', async (release) => {
    const { updater } = await setup({ release })
    expect(await updater.check()).toMatchObject({ ok: true, value: { state: 'idle' } })
  })

  it('yayımlanmış sürüm yoksa (404) hata değil', async () => {
    const { updater } = await setup({ status: 404 })
    expect(await updater.check()).toMatchObject({ ok: true, value: { state: 'idle' } })
    expect(await updater.install()).toMatchObject({ ok: false })
  })

  it.each([
    ['özet yok', { digest: undefined }],
    ['özet biçimi bozuk', { digest: 'md5:abc' }],
    ['boyut sınırın üstünde', { size: 10 ** 10 }],
    ['ad farklı', { name: 'Videofly-Setup.exe' }],
    ['yabancı sunucu', { browser_download_url: 'https://evil.invalid/Videofly-Kurulum-1.1.0.exe' }]
  ])('%s: indirme yapılmaz', async (_name, asset) => {
    const { updater, seen, dir } = await setup({ asset })
    expect(await updater.check()).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(updater.get().state).toBe('error')
    expect(seen).toHaveLength(1)
    expect(files(dir)).toEqual([])
  })

  it.each([['tampered', 'unknown'], ['truncated', 'network'], ['foreign', 'network']] as const)(
    '%s indirme kurulmaz ve diskte kalmaz', async (download, code) => {
      const { updater, dir, calls } = await setup({ download })
      await updater.check()
      await updater.settled()
      expect(updater.get()).toMatchObject({ state: 'error', error: code })
      expect(files(dir)).toEqual([])
      expect(await updater.install()).toMatchObject({ ok: false })
      expect(calls).toEqual([])
    })

  it('indirmeden sonra değiştirilen dosya çalıştırılmaz', async () => {
    const { updater, dir, calls } = await setup()
    await updater.check()
    await updater.settled()
    appendFileSync(join(dir, 'Videofly-Kurulum-1.1.0.exe'), 'x')
    expect(await updater.install()).toMatchObject({ ok: false })
    expect(calls).toEqual([])
    expect(updater.get()).toMatchObject({ state: 'error' })
    expect(files(dir)).toEqual([])
  })

  it('kurulum başlamazsa uygulama açık kalır ve yeniden denenebilir', async () => {
    const { updater, calls } = await setup({ launch: () => Promise.reject(new Error('spawn EPERM')) })
    await updater.check()
    await updater.settled()
    expect(await updater.install()).toMatchObject({ ok: false })
    expect(calls).toEqual(['flush'])
    expect(updater.get()).toMatchObject({ state: 'ready', version: '1.1.0' })
    expect(updater.get().error).toBeDefined()
  })

  it('indirilmiş dosya yeniden indirilmez, eski kurulumlar silinir', async () => {
    const { updater, dir, seen } = await setup()
    const { mkdirSync } = await import('node:fs')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'Videofly-Kurulum-1.1.0.exe'), installer)
    for (const name of ['Videofly-Kurulum-1.0.0.exe', 'Videofly-Kurulum-0.9.0.exe', 'Videofly-Kurulum-1.2.0.exe.part', 'baska.txt']) writeFileSync(join(dir, name), 'x')
    await updater.sweep()
    expect(files(dir).sort()).toEqual(['Videofly-Kurulum-1.1.0.exe', 'baska.txt'])
    expect(await updater.check()).toMatchObject({ value: { state: 'ready' } })
    expect(seen.map((s) => s.url)).toEqual(['/latest'])
  })

  it('geri çekilen sürüm indirilmiş olsa da kurulmaz', async () => {
    const options: Options = {}
    const { updater, calls } = await setup(options)
    await updater.check()
    await updater.settled()
    options.status = 404
    expect(await updater.check()).toMatchObject({ value: { state: 'idle' } })
    expect(await updater.install()).toMatchObject({ ok: false })
    expect(calls).toEqual([])
  })

  it('ayar kapalıyken yalnız haber verir, onaysız indirmez; açıkken açılıştan sonra indirir', async () => {
    const off = await setup({ auto: false })
    off.updater.start(5)
    const on = await setup()
    on.updater.start(5)
    await vi.waitFor(() => expect(on.updater.get().state).toBe('ready'))
    await vi.waitFor(() => expect(off.updater.get().state).toBe('available'))
    expect(files(off.dir)).toEqual([])
    // Kullanıcı isteyince iner.
    await off.updater.check()
    await off.updater.settled()
    expect(off.updater.get().state).toBe('ready')
  })

  it('uyanınca ya da pencereye dönünce denetler, art arda gelen dönüşlerde yinelemez', async () => {
    const { updater, seen } = await setup({ auto: false })
    updater.nudge()
    await vi.waitFor(() => expect(updater.get().state).toBe('available'))
    updater.nudge()
    await updater.check(false)
    expect(seen).toHaveLength(2)
    updater.nudge(Date.now() + 11 * 60_000)
    await vi.waitFor(() => expect(seen).toHaveLength(3))
  })

  it('duyurulan sürüm arka plandaki hatayla kaybolmaz ve yanıp sönmez', async () => {
    const options: Options = { auto: false }
    const { updater, events } = await setup(options)
    await updater.check(false)
    events.length = 0
    options.status = 500
    await updater.check(false)
    expect(events.map((e) => e.state)).toEqual(['available'])
    await updater.check()
    expect(updater.get().state).toBe('error')
  })

  it('inemeyen sürüm arka planda yeniden indirilmez, yalnız duyurulur', async () => {
    const options: Options = { download: 'tampered' }
    const { updater, seen } = await setup(options)
    await updater.check(false)
    await updater.settled()
    expect(updater.get().state).toBe('error')
    await updater.check(false)
    await updater.settled()
    expect(updater.get().state).toBe('available')
    expect(seen.filter((s) => s.url === '/file')).toHaveLength(1)
    options.download = 'ok'
    await updater.check()
    await updater.settled()
    expect(updater.get().state).toBe('ready')
  })

  it('kullanıcının isteği arka plandaki denetime takılıp kaybolmaz', async () => {
    const { updater } = await setup({ auto: false })
    void updater.check(false)
    await updater.check()
    await updater.settled()
    expect(updater.get().state).toBe('ready')
  })

  it('silinen kurulum dosyası arka planda yeniden indirilmez', async () => {
    const { updater, dir, seen } = await setup()
    await updater.check()
    await updater.settled()
    rmSync(join(dir, 'Videofly-Kurulum-1.1.0.exe'))
    await updater.check(false)
    await updater.settled()
    expect(updater.get().state).toBe('available')
    expect(seen.filter((s) => s.url === '/file')).toHaveLength(1)
  })

  it('kapanışta indirme kesilir, yeni denetim yapılmaz', async () => {
    const { updater, dir, seen } = await setup()
    await updater.check()
    updater.stop()
    await updater.settled()
    const count = seen.length
    await updater.check()
    expect(seen).toHaveLength(count)
    expect(files(dir)).toEqual([])
  })

  it('yalnız https GitHub adreslerine izin verilir', async () => {
    expect(githubUrl('https://github.com/ucsahinn/videofly/releases/download/v1/a.exe')).toBe(true)
    expect(githubUrl('https://release-assets.githubusercontent.com/x')).toBe(true)
    for (const url of ['http://github.com/a', 'https://github.com.evil.invalid/a', 'https://evil.invalid/a', 'https://u:p@github.com/a', 'https://github.com:8443/a', 'file:///c:/a.exe']) {
      expect(githubUrl(url)).toBe(false)
    }
    await expect(latestRelease({ current: '1.0.0', releaseUrl: 'http://127.0.0.1:1/latest' })).rejects.toThrow()
    expect(newerThan('1.10.0', '1.9.9')).toBe(true)
    expect(newerThan('2.0.0', '10.0.0')).toBe(false)
  })
})
