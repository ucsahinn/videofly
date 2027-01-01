import { describe, expect, it, vi } from 'vitest'
import { instagramProfile, listProfile, REQUEST_LIMITS, type ProfileSource, type Reply } from '../../src/main/instagram'
import { setup } from './helpers'

const engine = vi.hoisted(() => ({ queries: [] as string[] }))
vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_e: unknown, o: { target: string }) => (engine.queries.push(o.target), { id: 'v', title: 'Tek video', formats: [] })
}))
const downloads = vi.hoisted(() => [] as string[])
vi.mock('../../src/main/engine/download', () => ({
  download: (_e: unknown, o: { url: string }) => (downloads.push(o.url), new Promise(() => undefined)),
  removeWorkDir: async () => undefined
}))

const PROFILE = 'https://www.instagram.com/atolye'
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { timeout: 2000 })
const ok = (value: unknown): Reply => ({ status: 200, body: JSON.stringify(value) })
const user = (patch: object = {}) => ok({ data: { user: { id: '77', username: 'atolye', full_name: 'Atölye', is_private: false, ...patch } }, status: 'ok' })
const video = (code: string, patch: object = {}) => ({ code, media_type: 2, product_type: 'feed', ...patch })
const feed = (items: unknown, next?: string) => ok({ items, more_available: !!next, next_max_id: next, status: 'ok' })

/** İlk istek profil, sonrakiler sırayla akış sayfaları. */
function fake(pages: (Reply | Error)[], info: Reply = user()) {
  const urls: string[] = []
  const waits: number[] = []
  const queue = [info, ...pages]
  const source: ProfileSource = {
    signedIn: () => true,
    request: async (url) => {
      urls.push(url)
      const reply = queue.shift() ?? new Error('beklenmeyen istek')
      if (reply instanceof Error) throw reply
      return reply
    },
    pause: async (ms) => void waits.push(ms)
  }
  return { source, urls, waits }
}

const list = async (source: ProfileSource, url = PROFILE, signal = new AbortController().signal) => {
  const parsed = await listProfile(source, url, (thumb) => `vf:${thumb}`, signal)
  if (parsed.analysis.type !== 'collection') throw new Error('liste değil')
  return parsed.analysis
}

describe('instagram profil bağlantısı', () => {
  it.each([PROFILE, 'https://instagram.com/Atolye/', 'https://m.instagram.com/atolye/reels/?hl=tr'])('listelenir: %s', (url) =>
    expect(instagramProfile(url)?.username).toBe('atolye'))

  it.each([
    'https://www.instagram.com/atolye/tagged', 'https://www.instagram.com/atolye/saved', 'https://www.instagram.com/atolye/reposts',
    'https://www.instagram.com/p/Cx1/', 'https://help.instagram.com/atolye', 'https://x.com/atolye', 'https://www.facebook.com/atolye'
  ])('listelenmez: %s', (url) => expect(instagramProfile(url)).toBeNull())
})

describe('instagram listesi', () => {
  it('sayfaları sırayla ve bekleyerek alır, alanları girdiye yazar', async () => {
    const first = video('A1', {
      caption: { text: '\n  Gün   batımı  \n#x' }, taken_at: 1_700_000_000, video_duration: 12.5, play_count: 40,
      image_versions2: { candidates: [{ url: 'https://cdn/b.jpg', width: 1080 }, { url: 'https://cdn/s.jpg', width: 320 }] }
    })
    const { source, urls, waits } = fake([feed([first], 'c 1&x'), feed([video('B2', { product_type: 'clips', taken_at: 1_700_000_000 }), first])])
    const result = await list(source)
    expect(result).toMatchObject({ url: PROFILE, site: 'instagram', title: 'Atölye', author: 'atolye', kind: 'channel' })
    expect(result.partial).toBeUndefined()
    expect(result.entries).toHaveLength(2)
    expect(result.entries[0]).toEqual({
      id: 'A1', url: 'https://www.instagram.com/p/A1/', title: 'Gün batımı', duration: 12.5, thumb: 'vf:https://cdn/s.jpg',
      author: 'atolye', views: 40, publishedAt: 1_700_000_000_000, alreadyDownloaded: false, section: 'videos'
    })
    expect(result.entries[1]).toMatchObject({ url: 'https://www.instagram.com/reel/B2/', title: 'atolye - 2023-11-14' })
    expect(urls).toEqual([
      'https://www.instagram.com/api/v1/users/web_profile_info/?username=atolye',
      'https://www.instagram.com/api/v1/feed/user/77/?count=33',
      'https://www.instagram.com/api/v1/feed/user/77/?count=33&max_id=c+1%26x'
    ])
    expect(waits).toHaveLength(1)
    expect(waits[0]).toBeGreaterThanOrEqual(1500)
    expect(waits[0]).toBeLessThanOrEqual(3000)
    expect(REQUEST_LIMITS.allowRedirect()).toBe(false)
  })

  it('yalnız video içeren gönderiler girer; çoklu gönderide tek video yeter', async () => {
    const { source } = fake([feed([
      { code: 'foto', media_type: 1 },
      { code: 'albumFoto', media_type: 8, carousel_media: [{ media_type: 1 }] },
      { code: 'albumVideo', media_type: 8, carousel_media: [{ media_type: 1, image_versions2: { candidates: [{ url: 'https://cdn/c.jpg' }] } }, { media_type: 2, video_duration: 7 }] },
      video('tek')
    ])])
    const { entries } = await list(source)
    expect(entries.map((e) => e.id)).toEqual(['albumVideo', 'tek'])
    expect(entries[0]).toMatchObject({ duration: 7, thumb: 'vf:https://cdn/c.jpg' })
  })

  it('/reels bağlantısında yalnız clips', async () => {
    const { source } = fake([feed([video('a'), video('b', { product_type: 'clips' })])])
    expect((await list(source, `${PROFILE}/reels`)).entries.map((e) => e.id)).toEqual(['b'])
  })

  it('eksik ve yanlış türde alanlar listeyi düşürmez', async () => {
    const { source } = fake([feed([
      null, 5, { media_type: 2 }, { code: '../x', media_type: 2 },
      video('a', { caption: 'metin', taken_at: 'dün', video_duration: '3', play_count: null, view_count: 9, image_versions2: { candidates: 'yok' }, carousel_media: {} }),
      video('b', { taken_at: 1e20, caption: { text: 'u'.repeat(200) } })
    ])])
    const { entries } = await list(source)
    expect(entries[0]).toMatchObject({ title: 'atolye - a', views: 9, duration: undefined, publishedAt: undefined, thumb: undefined })
    expect(entries[1]!.title).toHaveLength(80)
    expect(entries[1]!.publishedAt).toBeUndefined()
  })

  it('1000 gönderide durur ve yarım olduğunu bildirir', async () => {
    const pages = Array.from({ length: 40 }, (_, p) => feed(Array.from({ length: 33 }, (_, i) => video(`v${p}_${i}`)), `c${p}`))
    const { source, urls } = fake(pages)
    const result = await list(source)
    expect(result.partial).toBe(true)
    expect(urls).toHaveLength(1 + 31)
  })

  it('giriş yoksa hiç istek atılmaz', async () => {
    const { source, urls } = fake([])
    await expect(list({ ...source, signedIn: () => false })).rejects.toMatchObject({ code: 'login_required' })
    expect(urls).toEqual([])
  })

  it.each([
    ['yönlendirme', new Error('redirect refused'), 'login_required'],
    ['401', { status: 401, body: '{"message":"x","require_login":true}' }, 'login_required'],
    ['doğrulama', { status: 400, body: '{"message":"checkpoint_required","status":"fail"}' }, 'login_required'],
    ['giriş sayfası', { status: 200, body: '<a href="/accounts/login/">' }, 'login_required'],
    ['429', { status: 429, body: '' }, 'rate_limited'],
    ['bekle iletisi', { status: 401, body: '{"message":"Please wait a few minutes before you try again.","require_login":true}' }, 'rate_limited'],
    ['hesap yok', { status: 404, body: '' }, 'unavailable'],
    ['kullanıcı boş', ok({ data: { user: null } }), 'unavailable'],
    ['ağ', new Error('net::ERR_CONNECTION_RESET'), 'network'],
    ['5xx', { status: 502, body: '' }, 'network'],
    ['büyük yanıt', new Error('request aborted (size limit)'), 'unknown'],
    ['tanınmayan', ok({ baska: 1 }), 'unknown'],
    ['bozuk', { status: 200, body: '{"data":' }, 'unknown']
  ] as const)('profil isteği: %s', async (_name, reply, code) => {
    const source: ProfileSource = { signedIn: () => true, request: async () => { if (reply instanceof Error) throw reply; return reply } }
    await expect(list(source)).rejects.toMatchObject({ code })
  })

  it('hata ayrıntısına yanıt ya da adres girmez', async () => {
    const { source } = fake([{ status: 400, body: '{"message":"gizli-jeton"}' }])
    const error = await list(source).catch((e: { detail: string }) => e)
    expect((error as { detail: string }).detail).toBe('Instagram HTTP 400')
  })

  it.each([
    ['items yok', feed(undefined)],
    ['hiçbir gönderi tanınmıyor', feed([{ shortcode: 'a' }])]
  ])('bozuk akış açık hata verir: %s', async (_name, page) => {
    await expect(list(fake([page]).source)).rejects.toMatchObject({ code: 'unknown', detail: 'Instagram yanıtı tanınmadı' })
  })

  it('özel hesap: takip edilmiyorsa private, takip ediliyorsa liste gelir', async () => {
    const closed = user({ is_private: true, followed_by_viewer: false })
    await expect(list(fake([feed([])], closed).source)).rejects.toMatchObject({ code: 'private' })
    await expect(list(fake([{ status: 401, body: '' }], closed).source)).rejects.toMatchObject({ code: 'private' })
    // Kendi özel hesabı.
    expect((await list(fake([feed([video('a')])], closed).source)).entries).toHaveLength(1)
    expect((await list(fake([feed([video('a')])], user({ is_private: true, followed_by_viewer: true })).source)).entries).toHaveLength(1)
  })

  it('video yoksa no_video', async () => {
    await expect(list(fake([feed([{ code: 'f', media_type: 1 }])]).source)).rejects.toMatchObject({ code: 'no_video' })
  })

  it.each([[{ status: 429, body: '' }], [new Error('net::ERR_TIMED_OUT')]])('sonraki sayfada 429 ya da ağ hatası: gelenler kalır (%#)', async (reply) => {
    const result = await list(fake([feed([video('a')], 'c1'), reply]).source)
    expect(result).toMatchObject({ partial: true })
    expect(result.entries).toHaveLength(1)
  })

  it('ilk akış sayfasında 429 hata verir; sonraki sayfada video yoksa da', async () => {
    await expect(list(fake([{ status: 429, body: '' }]).source)).rejects.toMatchObject({ code: 'rate_limited' })
    await expect(list(fake([feed([{ code: 'f', media_type: 1 }], 'c1'), { status: 429, body: '' }]).source)).rejects.toMatchObject({ code: 'rate_limited' })
  })

  it('iptal, sayfa arasındaki beklemeyi keser; yarım liste dönmez', async () => {
    const controller = new AbortController()
    const { source, urls } = fake([feed([video('a')], 'c1'), feed([video('b')])])
    // Gerçek bekleme.
    delete source.pause
    const running = list(source, PROFILE, controller.signal)
    const failed = expect(running).rejects.toMatchObject({ detail: 'aborted' })
    await until(() => urls.length === 2)
    controller.abort()
    await failed
    expect(urls).toHaveLength(2)
  })
})

describe('kuyrukta instagram profili', () => {
  const items = [video('A1', { product_type: 'clips' }), video('B2'), video('C3')]

  it('satır seçim bekler; seçim ve toplu indirme tek gönderi yolundan yürür', async () => {
    const { source, urls } = fake([feed(items)])
    const { queue, store } = setup({ instagram: source })
    store.state.settings.concurrent = 0
    const [id] = queue.add({ text: PROFILE }).added
    await until(() => store.state.downloads[0]?.status === 'choose')
    expect(store.state.downloads[0]!.collection).toEqual({ title: 'Atölye', count: 3, kind: 'channel' })
    expect(queue.add({ text: PROFILE }).duplicates[0]?.existingId).toBe(id)

    const result = queue.chooseEntries(id!, { entryIds: ['A1', 'C3'] })
    expect(result.ok && result.value.added).toHaveLength(2)
    expect(store.state.downloads.map((d) => d.url)).toEqual(['https://www.instagram.com/reel/A1/', 'https://www.instagram.com/p/C3/'])
    expect(store.state.downloads[0]!.group).toMatchObject({ title: 'Atölye', total: 2, url: PROFILE })
    expect(store.state.downloads[0]!.folder).toContain('Atölye')
    // Liste ayrıntısı için ek istek yok.
    expect(urls).toHaveLength(2)
  })

  it('"tümü" seçimi bütün videoları indirir ve inmiş olanı atlar', async () => {
    const { source } = fake([feed(items), feed(items)])
    const { queue, store } = setup({ instagram: source })
    store.state.settings.concurrent = 0
    queue.add({ text: PROFILE })
    await until(() => store.state.downloads[0]?.status === 'choose')
    const all = queue.chooseEntries(store.state.downloads[0]!.id, { entryIds: null, sections: ['videos'] })
    expect(all.ok && all.value.added).toHaveLength(3)
  })

  it('önizlemeden eklenen satır listeyi yeniden çekmez', async () => {
    const { source, urls } = fake([feed(items)])
    const { queue, store } = setup({ instagram: source })
    expect(await queue.analyze(PROFILE)).toMatchObject({ ok: true, value: { type: 'collection', site: 'instagram' } })
    queue.add({ text: PROFILE })
    await until(() => store.state.downloads[0]?.status === 'choose')
    expect(urls).toHaveLength(2)
  })

  it('giriş yapılınca yeniden deneme listeyi getirir', async () => {
    let signedIn = false
    const { source } = fake([feed(items)])
    const { queue, store } = setup({ instagram: { ...source, signedIn: () => signedIn } })
    const [id] = queue.add({ text: PROFILE }).added
    await until(() => store.state.downloads[0]?.status === 'error')
    expect(store.state.downloads[0]!.error?.code).toBe('login_required')
    signedIn = true
    queue.retry([id!])
    await until(() => store.state.downloads[0]?.status === 'choose')
    expect(downloads).toEqual([])
  })

  it('toplu indirmede 429 siteyi bekletir', async () => {
    const { queue, store } = setup({ instagram: fake([]).source, pacing: { botRetryMs: 60_000 } })
    store.state.settings.concurrent = 0
    queue.addEntries([{ id: 'A1', url: 'https://www.instagram.com/p/A1/', title: 'a', alreadyDownloaded: false }], {
      preset: store.state.settings.preset, folder: store.state.settings.folder, group: { id: 'g', title: 'g', kind: 'channel', url: PROFILE }
    })
    const item = store.state.downloads[0]!
    ;(queue as unknown as { fail: (i: unknown, e: unknown) => void }).fail(item, new Error('HTTP Error 429: Too Many Requests'))
    expect(item.status).toBe('queued')
    expect(item.heldUntil).toBeGreaterThan(Date.now())
  })

  it('profiller tek tek listelenir; 429 sıradakini de bekletir', async () => {
    const urls: string[] = []
    let release = () => {}
    const gate = new Promise<void>((done) => (release = done))
    const request = async (url: string) => {
      urls.push(url)
      await gate
      return { status: 429, body: '' }
    }
    const { queue, store } = setup({ instagram: { request, signedIn: () => true }, pacing: { botRetryMs: 60_000, botDelayMs: 60_000 } })
    queue.add({ text: 'https://www.instagram.com/bir\nhttps://www.instagram.com/iki' })
    await until(() => urls.length === 1)
    await new Promise((done) => setTimeout(done, 30))
    expect(urls).toHaveLength(1)
    release()
    await until(() => store.state.downloads.some((d) => (d.heldUntil ?? 0) > Date.now()))
    await new Promise((done) => setTimeout(done, 30))
    expect(urls.length).toBeLessThanOrEqual(2)
    expect(store.state.downloads.every((d) => d.status === 'queued' || d.status === 'analyzing')).toBe(true)
  })

  it('takip ve diğer sekmeler profile hatasında kalır; istek atılmaz', async () => {
    const { source, urls } = fake([])
    const { queue, store } = setup({ instagram: source })
    await expect(queue.lookup(PROFILE)).rejects.toMatchObject({ code: 'profile' })
    queue.add({ text: `${PROFILE}/tagged` })
    expect(store.state.downloads[0]).toMatchObject({ status: 'error', error: { code: 'profile' } })
    expect(urls).toEqual([])
    expect(engine.queries).toEqual([])
  })
})
