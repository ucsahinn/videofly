import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Download } from '@shared/types'
import { fileActions } from '../../src/main/files'
import { isProfileUrl } from '../../src/main/lib/urls'
import { createFailureNotifier, createUpdateNotifier } from '../../src/main/notify'
import { createShortcuts, dropElectronLink } from '../../src/main/shortcuts'
import { Store } from '../../src/main/store'
import { Subscriptions } from '../../src/main/subscriptions'
import { defaultSettings } from '../../src/main/settings'
import { record, setup, tempDir } from './helpers'

const engine = vi.hoisted(() => ({ queries: [] as string[] }))
vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_e: unknown, o: { target: string }) => (engine.queries.push(o.target), { id: 'v', title: 'Tek video', formats: [] })
}))
vi.mock('../../src/main/engine/download', () => ({ download: () => new Promise(() => undefined), removeWorkDir: async () => undefined }))
const shown = vi.hoisted(() => [] as { title: string; click: () => void }[])
vi.mock('electron', () => ({
  shell: {},
  Notification: class {
    static isSupported = () => true
    private click = () => undefined
    constructor(private options: { title: string }) {}
    on(event: string, listener: () => undefined) {
      if (event === 'click') this.click = listener
    }
    show() { shown.push({ title: this.options.title, click: this.click }) }
  }
}))

const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 2000 })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
beforeEach(() => {
  engine.queries.length = 0
  shown.length = 0
})

/** Diskte dosyası olan bitmiş kayıt. */
function finished(dir: string, id: string, url = `https://vimeo.com/${id}`) {
  const filePath = join(dir, 'out', `${id}.mp4`)
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, 'x')
  return record({ id, url, site: 'vimeo', filePath, files: [filePath] })
}

describe('profil bağlantısı', () => {
  it.each([
    'https://x.com/nasa', 'https://twitter.com/nasa/media', 'https://x.com/nasa/with_replies?hl=tr', 'https://x.com/nasa/highlights',
    'https://www.instagram.com/nasa', 'https://instagram.com/nasa/?hl=tr', 'https://www.instagram.com/nasa.gov/reels/', 'https://www.instagram.com/nasa/tagged',
    'https://www.facebook.com/NASA', 'https://m.facebook.com/NASA/reels', 'https://www.facebook.com/profile.php?id=100', 'https://www.facebook.com/people/Ad-Soyad/100', 'https://fb.com/NASA/videos/',
    'https://www.reddit.com/user/birisi', 'https://reddit.com/u/birisi/submitted'
  ])('profil: %s', (url) => expect(isProfileUrl(url)).toBe(true))
  it.each([
    'https://x.com/nasa/status/1', 'https://x.com/i/status/1', 'https://x.com/i/broadcasts/1', 'https://x.com/home',
    'https://www.instagram.com/p/Cx1/', 'https://www.instagram.com/reel/Cx1/', 'https://www.instagram.com/reels/Cx1/', 'https://www.instagram.com/nasa/reel/Cx1/', 'https://www.instagram.com/nasa/p/Cx1/',
    'https://www.instagram.com/stories/nasa/123', 'https://www.instagram.com/stories/highlights/123', 'https://www.instagram.com/tv/Cx1',
    'https://www.facebook.com/watch/?v=1', 'https://www.facebook.com/reel/1', 'https://www.facebook.com/NASA/videos/123', 'https://www.facebook.com/NASA/posts/abc', 'https://www.facebook.com/video.php?v=1', 'https://www.facebook.com/share/v/abc', 'https://fb.watch/abc', 'https://www.facebook.com/story.php?story_fbid=1',
    'https://www.tiktok.com/@nasa', 'https://www.youtube.com/@nasa', 'https://vimeo.com/nasa', 'https://www.twitch.tv/nasa', 'https://www.reddit.com/r/a/comments/1/b', 'https://www.reddit.com/user/a/comments/1/b'
  ])('profil değil: %s', (url) => expect(isProfileUrl(url)).toBe(false))

  it('motor çalışmadan hemen profile hatası; inceleme ve takip de aynı', async () => {
    const ctx = setup()
    const { added } = ctx.queue.add({ text: 'https://x.com/nasa' })
    expect(ctx.store.state.downloads.find((d) => d.id === added[0])).toMatchObject({ status: 'error', error: { code: 'profile' } })
    const analysis = await ctx.queue.analyze('https://www.instagram.com/nasa/reels')
    expect(analysis).toMatchObject({ ok: false, error: { code: 'profile' } })
    const subs = new Subscriptions(ctx.store, ctx.queue, () => undefined, () => undefined)
    expect(await subs.subscribe({ url: 'https://www.facebook.com/NASA', downloadLatest: 0 })).toMatchObject({ ok: false, error: { code: 'profile' } })
    // Yeniden deneme de motora gitmez.
    ctx.queue.retry(added)
    await until(() => ctx.store.state.downloads[0]!.status === 'error')
    expect(engine.queries).toEqual([])
  })

  it('takibe tek video verilince not_a_list', async () => {
    const ctx = setup()
    const subs = new Subscriptions(ctx.store, ctx.queue, () => undefined, () => undefined)
    expect(await subs.subscribe({ url: 'https://vimeo.com/1', downloadLatest: 0 })).toMatchObject({ ok: false, error: { code: 'not_a_list' } })
  })
})

describe('silinmiş dosya', () => {
  function fixture() {
    const ctx = setup()
    ctx.store.state.settings.concurrent = 0
    const item = finished(ctx.dir, 'a')
    ctx.store.state.downloads = [item]
    const opened: string[] = []
    const actions = fileActions(ctx.queue, { openPath: async (p) => (opened.push(p), ''), showItemInFolder: (p) => opened.push(`show ${p}`) })
    const events = () => ctx.events.filter((e) => e.type === 'download').map((e) => (e as { item: Download }).item.missing)
    return { ctx, item, opened, actions, events }
  }

  it('aç/göster/sürükle: file_missing, missing ve olay; klasör duruyorsa açılır', async () => {
    const { item, opened, actions, events } = fixture()
    expect(await actions.open('a')).toEqual({ ok: true, value: null })
    expect(actions.dragPath('a')).toBe(item.filePath)
    rmSync(item.filePath!)
    opened.length = 0
    expect(await actions.open('a')).toMatchObject({ ok: false, error: { code: 'file_missing' } })
    expect(item.missing).toBe(true)
    expect(events()).toEqual([true])
    expect(await actions.show('a')).toMatchObject({ ok: false, error: { code: 'file_missing' } })
    expect(opened).toEqual([dirname(item.filePath!)])
    expect(actions.dragPath('a')).toBeUndefined()
    rmSync(dirname(item.filePath!), { recursive: true })
    opened.length = 0
    await actions.show('a')
    expect(opened).toEqual([])
  })

  it('odakta yenileme yalnız değişenleri yayınlar, binlerce satırda da', async () => {
    const { ctx, item, events } = fixture()
    const rows = Array.from({ length: 3000 }, (_, i) => record({ id: `r${i}`, filePath: i % 1000 ? item.filePath : join(ctx.dir, `yok${i}`) }))
    ctx.store.state.downloads = rows
    const running = ctx.queue.refreshMissing()
    expect(ctx.queue.refreshMissing()).toBe(running)
    expect(events()).toEqual([])
    await running
    expect(events()).toEqual([true, true, true])
    writeFileSync(join(ctx.dir, 'yok0'), 'x')
    await ctx.queue.refreshMissing()
    expect(events()).toEqual([true, true, true, false])
  })

  it('dosyası gitmiş bağlantı kopya sayılmaz; eski satır kalkar', () => {
    const { ctx, item } = fixture()
    expect(ctx.queue.add({ text: item.url }).duplicates).toEqual([{ url: item.url, existingId: 'a' }])
    rmSync(item.filePath!)
    const result = ctx.queue.add({ text: item.url })
    expect(result.duplicates).toEqual([])
    expect(ctx.store.state.downloads.map((d) => d.id)).toEqual(result.added)
  })

  it('toplu eklemede her kopya existingId ile döner, gitmiş dosya yeniden iner', () => {
    const { ctx } = fixture()
    ctx.store.state.downloads = ['a', 'b', 'c'].map((id) => finished(ctx.dir, id))
    rmSync(ctx.store.state.downloads[1]!.filePath!)
    const entries = ['a', 'b', 'c'].map((id) => ({ id, url: `https://vimeo.com/${id}`, title: id, alreadyDownloaded: false }))
    const result = ctx.queue.addEntries(entries, { preset: ctx.store.state.settings.preset, folder: ctx.dir })
    expect(result.duplicates.map((d) => d.existingId)).toEqual(['a', 'c'])
    expect(result.added).toHaveLength(1)
    expect(ctx.store.state.downloads.map((d) => d.id)).toEqual(['a', 'c', ...result.added])
    const text = ctx.queue.add({ text: 'https://vimeo.com/a https://vimeo.com/c' })
    expect(text.duplicates.map((d) => d.existingId)).toEqual(['a', 'c'])
  })

  it('çok kimlikle yeniden indirme', () => {
    const { ctx } = fixture()
    ctx.store.state.downloads = Array.from({ length: 200 }, (_, i) => finished(ctx.dir, `m${i}`))
    for (const d of ctx.store.state.downloads) rmSync(d.filePath!)
    ctx.queue.retry(ctx.store.state.downloads.map((d) => d.id))
    expect(ctx.store.state.downloads.every((d) => d.status === 'queued' && !d.filePath && !d.missing)).toBe(true)
  })
})

describe('başarısızlık bildirimi', () => {
  it('yalnız pencere odakta değilken, tek toplu bildirim; tıklayınca pencere', async () => {
    vi.useFakeTimers()
    let focused = false
    const show = vi.fn()
    const settings = defaultSettings('C:\\v', 'tr')
    const notify = createFailureNotifier(() => settings, 'i.png', () => focused, show)
    for (let i = 0; i < 3; i++) notify(record({ status: 'error' }))
    vi.advanceTimersByTime(3000)
    expect(shown.map((n) => n.title)).toEqual(['3 indirme tamamlanamadı'])
    shown[0]!.click()
    expect(show).toHaveBeenCalledOnce()
    focused = true
    notify(record())
    vi.advanceTimersByTime(3000)
    focused = false
    settings.notifications = false
    notify(record())
    vi.advanceTimersByTime(3000)
    expect(shown).toHaveLength(1)
    vi.useRealTimers()
  })

  it('kuyruk kalıcı hatayı bildirir', () => {
    const onFailed = vi.fn()
    const ctx = setup({ onFailed })
    ctx.queue.add({ text: 'https://x.com/nasa' })
    expect(onFailed).toHaveBeenCalledOnce()
  })
})

describe('ağ geri gelince', () => {
  const broken = () => record({ id: 'n', status: 'error', error: { code: 'network', detail: '' }, progress: null })

  it('kopup gelen bağlantıda bir kez dener, döngü yok', async () => {
    let online = false
    const poll = vi.fn(() => online)
    const dir = tempDir()
    const store = new Store(join(dir, 's.json'), defaultSettings(dir, 'tr'), 60_000)
    store.state.settings.concurrent = 0
    store.state.downloads = [broken()]
    const ctx = setup({ store, online: poll, pacing: { netPollMs: 5 } })
    const item = store.state.downloads[0]!
    await wait(30)
    expect(item.status).toBe('error')
    online = true
    await until(() => item.status === 'queued')
    expect(item.netRetried).toBe(true)
    // İkinci kez ağ hatası: yeniden denenmez, yoklama da durur.
    item.status = 'error'
    item.error = { code: 'network', detail: '' }
    ctx.queue['watchNetwork']()
    await wait(30)
    const calls = poll.mock.calls.length
    online = false
    await wait(15)
    online = true
    await wait(30)
    expect(item.status).toBe('error')
    expect(poll.mock.calls.length).toBe(calls)
  })

  it('hiç kopmayan bağlantıda kendiliğinden denemez', async () => {
    const dir = tempDir()
    const store = new Store(join(dir, 's.json'), defaultSettings(dir, 'tr'), 60_000)
    store.state.downloads = [broken()]
    const { queue } = setup({ store, online: () => true, pacing: { netPollMs: 5 } })
    await wait(30)
    expect(store.state.downloads[0]!.status).toBe('error')
    // Denenmeyecek satır "işler bitince uyut"u bekletmez.
    expect(queue.busy()).toBe(false)
  })
})

describe('kısayollar', () => {
  const make = (packaged: boolean, testDir?: string) => {
    const root = tempDir()
    const written: { path: string; operation: string; options: object }[] = []
    const service = createShortcuts({
      packaged, exe: join(root, 'app', 'Videofly.exe'), icon: join(root, 'icon.ico'), testDir,
      startMenuDir: join(root, 'menu'), desktopDir: join(root, 'desktop'), sharedDirs: { desktop: join(root, 'public') },
      write: (path, operation, options) => {
        written.push({ path, operation, options })
        writeFileSync(path, 'lnk')
        return true
      }
    })
    return { root, written, service }
  }

  it('paketli değilken null ve yazmaz', () => {
    const { service, written } = make(false)
    expect(service.status()).toBeNull()
    expect(service.create('desktop')).toMatchObject({ ok: false })
    expect(written).toEqual([])
  })

  it('hedef, simge, kimlik ve çalışma klasörü; var olan yenilenir ve algılanır', () => {
    const { root, service, written } = make(true)
    expect(service.status()).toEqual({ startMenu: false, desktop: false })
    expect(service.create('startMenu')).toEqual({ ok: true, value: null })
    service.create('startMenu')
    expect(written.map((w) => [w.path, w.operation])).toEqual([[join(root, 'menu', 'Videofly.lnk'), 'create'], [join(root, 'menu', 'Videofly.lnk'), 'replace']])
    expect(written[0]!.options).toEqual({ target: join(root, 'app', 'Videofly.exe'), cwd: join(root, 'app'), icon: join(root, 'icon.ico'), iconIndex: 0, appUserModelId: 'com.videofly.app' })
    mkdirSync(join(root, 'public'))
    writeFileSync(join(root, 'public', 'Videofly.lnk'), 'x')
    expect(service.status()).toEqual({ startMenu: true, desktop: true })
  })

  it('test verisi klasöründe yalnız oraya yazar', () => {
    const dir = tempDir()
    const { root, service, written } = make(true, dir)
    service.create('desktop')
    service.create('startMenu')
    expect(written.every((w) => w.path.startsWith(join(dir, 'shortcuts')))).toBe(true)
    expect(existsSync(join(root, 'desktop'))).toBe(false)
    expect(service.status()).toEqual({ startMenu: true, desktop: true })
  })
})


describe('güncelleme bildirimi', () => {
  it('pencereye bakılmıyorsa sürüm başına bir kez; tıklayınca pencere', () => {
    shown.splice(0)
    let focused = false
    const show = vi.fn()
    const tell = createUpdateNotifier(() => defaultSettings('C:\\v', 'tr'), 'i.png', () => focused, show)
    tell({ state: 'checking' })
    tell({ state: 'downloading', version: '2.0.0', progress: 0 })
    tell({ state: 'downloading', version: '2.0.0', progress: 0.5 })
    tell({ state: 'ready', version: '2.0.0' })
    expect(shown.map((n) => n.title)).toEqual(['Videofly 2.0.0 çıktı'])
    shown[0]!.click()
    expect(show).toHaveBeenCalledOnce()
    focused = true
    tell({ state: 'downloading', version: '3.0.0' })
    expect(shown).toHaveLength(1)
  })
})

describe('Electron kısayolu', () => {
  it('yalnız bizim kimliğimizi taşıyorsa silinir', () => {
    const dir = tempDir()
    const file = join(dir, 'Electron.lnk')
    const remove = (path: string) => rmSync(path)
    expect(dropElectronLink(dir, () => ({ appUserModelId: 'com.videofly.app' }), remove)).toBe(false)
    writeFileSync(file, 'x')
    // Kendi kısayolumuz yoksa bildirimler Electron'unkine muhtaçtır.
    expect(dropElectronLink(dir, () => ({ appUserModelId: 'com.videofly.app' }), remove)).toBe(false)
    writeFileSync(join(dir, 'Videofly.lnk'), 'x')
    expect(dropElectronLink(dir, () => ({ appUserModelId: 'baska.uygulama' }), remove)).toBe(false)
    expect(dropElectronLink(dir, () => { throw new Error('okunamadı') }, remove)).toBe(false)
    expect(existsSync(file)).toBe(true)
    expect(dropElectronLink(dir, () => ({ appUserModelId: 'com.videofly.app' }), remove)).toBe(true)
    expect(existsSync(file)).toBe(false)
  })
})
