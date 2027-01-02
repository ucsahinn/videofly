import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAds } from '../../src/main/ads'
import { EngineError } from '../../src/main/engine/errors'
import type { RawInfo } from '../../src/main/engine/info'
import { Engines } from '../../src/main/engine/paths'
import { grabFrame, parseImage } from '../../src/main/frames'
import { branchTerms } from '../../src/main/niche'
import { Research, type ResearchDeps } from '../../src/main/research'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { parseExplore, parseRelated, parseTimeline, type WebRequest } from '../../src/main/trends'
import { record, tempDir } from './helpers'

const HOUR = 3_600_000
const CHANNEL = 'UC' + 'a'.repeat(22)
const id = (n: number) => `video${String(n).padStart(6, '0')}`
const watchUrl = (n: number) => `https://www.youtube.com/watch?v=${id(n)}`
const channelUrl = `https://www.youtube.com/channel/${CHANNEL}`
const now = Date.parse('2026-06-01T00:00:00Z')
const aborted = { ok: false, error: { code: 'unknown', detail: 'aborted' } }

const entry = (n: number, extra: Record<string, unknown> = {}) =>
  ({ id: id(n), title: `v${n}`, view_count: n * 100, channel: 'Kanal', channel_url: channelUrl, timestamp: now / 1000 - 86_400, ...extra })
const found = (...entries: unknown[]) => ({ entries }) as unknown as RawInfo

type Query = (target: string, signal: AbortSignal) => Promise<RawInfo>
function make(options: { query?: Query; request?: WebRequest; suggestions?: string[] } = {}) {
  const dir = tempDir()
  const store = new Store(join(dir, 'state.json'), defaultSettings(join(dir, 'indirilen'), 'tr'), 60_000)
  const world = { now, videos: [1, 2, 3, 4, 5], views: 10 }
  const targets: string[] = []
  const logs: string[] = []
  const feed = () => `<feed><author><name>Kanal</name></author>${world.videos.map((n) => `
    <entry><yt:videoId>${id(n)}</yt:videoId><title>v${n}</title><published>${new Date(now - n * HOUR).toISOString()}</published>
    <media:statistics views="${world.views}"/></entry>`).join('')}</feed>`
  const deps: ResearchDeps = {
    store,
    engines: {} as ResearchDeps['engines'],
    emit: () => undefined,
    thumbs: { register: (u) => u },
    cookies: async () => ({ args: [], done: async () => undefined }),
    fetchText: async (url) => url.includes('suggestqueries') ? JSON.stringify(['q', options.suggestions ?? []])
      : url.includes('UULF') ? feed() : '<feed></feed>',
    request: options.request,
    file: join(dir, 'research.json'),
    temp: join(dir, 'tmp'),
    onBreakout: () => undefined,
    log: (m) => logs.push(m),
    now: () => world.now,
    pacing: { gapMs: 0, suggestMs: 0 },
    query: async (_engines, o) => {
      targets.push(o.target)
      return (options.query ?? (async () => ({ channel_id: CHANNEL, entries: [] }) as unknown as RawInfo))(o.target, o.signal!)
    }
  }
  return { dir, store, deps, world, targets, logs, research: new Research(deps) }
}

/** İptal edilene kadar bekleyen sorgu. */
const hang: Query = (_t, signal) => new Promise((_done, fail) => signal.addEventListener('abort', () => fail(new Error('aborted'))))
const until = async (done: () => boolean) => {
  while (!done()) await new Promise((r) => setTimeout(r, 1))
}

describe('sözcük dalları', () => {
  it('yinelenenleri ve sözcüğün kendisini atar, soruda çıkan soru kalır; yeni istek öncekini durdurur', async () => {
    const { research } = make({ suggestions: ['Kulübe', 'kulübe nasıl yapılır', 'KULÜBE nasıl yapılır'] })
    expect(await research.expandKeyword('kulübe')).toEqual({ ok: true, value: [{ term: 'kulübe nasıl yapılır', group: 'question' }] })
    const first = research.expandKeyword('kulübe')
    expect(await research.expandKeyword('')).toEqual(aborted)
    expect(await first).toEqual(aborted)
  })
})

describe('niş', () => {
  it('dallar yinelenmez ve en çok 6 öneri alınır', () => {
    expect(branchTerms('Ahşap', ['ahşap', ' AHŞAP ', '', 'a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['Ahşap', 'a', 'b', 'c', 'd', 'e', 'f'])
  })

  it('kanala göre gruplar; aynı video bir kez sayılır; bozuk dal partial yapar', async () => {
    const { research, targets, logs } = make({
      suggestions: ['bir', 'iki'],
      query: async (target) => {
        if (target.endsWith(':iki')) throw new EngineError('network', 'x')
        return found(entry(1), entry(3, { timestamp: now / 1000 - 90 * 86_400 }), entry(9, { channel_url: undefined }), null)
      }
    })
    const result = await research.researchNiche('gizli konu')
    expect(targets).toEqual(['ytsearch20:gizli konu', 'ytsearch20:bir', 'ytsearch20:iki'])
    expect(result).toMatchObject({
      ok: true,
      value: {
        partial: true,
        branches: [{ term: 'gizli konu', results: 3, medianViews: 300, recent: 2 }, { term: 'bir' }],
        channels: [{ url: channelUrl, title: 'Kanal', medianViews: 200, videos: [{ id: id(3) }, { id: id(1) }] }]
      }
    })
    expect(logs.join()).not.toMatch(/gizli|iki/)
  })

  it('hepsi bozuksa hata; doğrulama istenince kalanlar denenmez', async () => {
    const down = make({ suggestions: ['bir'], query: async () => { throw new EngineError('network', 'x') } })
    expect(await down.research.researchNiche('a')).toMatchObject({ ok: false, error: { code: 'network' } })
    expect(down.targets).toHaveLength(2)

    const bot = make({ suggestions: ['bir', 'iki'], query: async () => { throw new EngineError('bot_check', 'x') } })
    expect(await bot.research.researchNiche('a')).toMatchObject({ ok: false, error: { code: 'bot_check' } })
    expect(bot.targets).toHaveLength(1)

    const later = make({
      suggestions: ['bir', 'iki', 'üç', 'dört', 'beş', 'altı'],
      query: async (target) => {
        if (!target.endsWith(':a')) throw new EngineError('rate_limited', 'x')
        return found(entry(1))
      }
    })
    expect(await later.research.researchNiche('a')).toMatchObject({ ok: true, value: { partial: true, branches: [{ term: 'a' }] } })
    // Yalnız o an yan yana süren üçü gitmiştir.
    expect(later.targets).toHaveLength(4)
  })

  it('yeni istek ve boş metin öncekini iptal eder', async () => {
    const { research, targets } = make({ query: async (t, s) => (t.endsWith(':yavas') ? hang(t, s) : found()) })
    const first = research.researchNiche('yavas')
    await until(() => targets.length === 1)
    expect(await research.researchNiche('hizli')).toMatchObject({ ok: true, value: { channels: [], partial: false } })
    expect(await first).toEqual(aborted)
    const third = research.researchNiche('yavas')
    await until(() => targets.length === 3)
    expect(await research.researchNiche('  ')).toEqual(aborted)
    expect(await third).toEqual(aborted)
  })
})

const explore = `)]}'\n${JSON.stringify({ widgets: [
  { id: 'TIMESERIES', token: 't-1', request: { a: 1 } }, { id: 'RELATED_QUERIES', token: 't-2', request: { b: 1 } }
] })}`
const timeline = `)]}',\n${JSON.stringify({ default: { timelineData: [{ time: '1700000000', value: [42] }] } })}`
const related = `)]}',\n${JSON.stringify({ default: { rankedList: [{ rankedKeyword: [{ query: 'a' }] }, { rankedKeyword: [{ query: 'a' }, { query: 'b' }] }] } })}`

function google(override: (url: URL, cookie: string | undefined) => { status: number; body?: string } | undefined = () => undefined) {
  const calls: { url: URL; cookie?: string }[] = []
  const request: WebRequest = async (value, options) => {
    const url = new URL(value)
    const cookie = options.headers?.Cookie
    calls.push({ url, cookie })
    const { status, body = '' } = override(url, cookie) ??
      { status: 200, body: url.pathname.endsWith('explore') ? explore : url.pathname.endsWith('multiline') ? timeline : related }
    return { status, headers: { 'set-cookie': ['NID=abc; path=/', 'OTHER=1'] }, body }
  }
  return { calls, request }
}

describe('ilgi', () => {
  const value = { geo: 'TR', points: [{ at: 1_700_000_000_000, value: 42 }], related: ['a', 'b'], rising: ['a', 'b'] }

  it('veriyi ayrıştırır, yalnız NID çerezini kullanır, oturum boyunca saklar', async () => {
    const { calls, request } = google((_url, cookie) => (cookie ? undefined : { status: 429 }))
    const { research } = make({ request })
    expect(await research.keywordInterest(' ahşap ', 'tr')).toEqual({ ok: true, value })
    expect(await research.keywordInterest('Ahşap', 'TR')).toEqual({ ok: true, value })
    expect(calls.map((c) => c.cookie)).toEqual([undefined, 'NID=abc', 'NID=abc', 'NID=abc'])
    expect(calls.every((c) => c.url.hostname === 'trends.google.com' && c.url.protocol === 'https:')).toBe(true)
    expect(JSON.parse(calls[0]!.url.searchParams.get('req')!)).toMatchObject({ property: 'youtube', comparisonItem: [{ keyword: 'ahşap', geo: 'TR', time: 'today 12-m' }] })
  })

  it('429 ve biçim değişikliği null (saklanmaz), ağ hatası hata', async () => {
    let answer = { status: 429, body: '' }
    const { calls, request } = google(() => answer)
    const { research } = make({ request })
    expect(await research.keywordInterest('a', '')).toEqual({ ok: true, value: null })
    answer = { status: 200, body: '<html>' }
    expect(await research.keywordInterest('a', '')).toEqual({ ok: true, value: null })
    expect(calls.length).toBe(3)
    const down = make({ request: async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED') } })
    expect(await down.research.keywordInterest('a', '')).toMatchObject({ ok: false, error: { code: 'network' } })
  })

  it('ilgili aramalar alınamazsa grafik verilir ve sonuç saklanmaz', async () => {
    const { calls, request } = google((url) => (url.pathname.endsWith('relatedsearches') ? { status: 429 } : undefined))
    const { research } = make({ request })
    expect(await research.keywordInterest('a', 'TR')).toEqual({ ok: true, value: { ...value, related: [], rising: undefined } })
    await research.keywordInterest('a', 'TR')
    expect(calls).toHaveLength(6)
  })

  it('bozuk girdi istek atmaz; bozuk cevap null', async () => {
    const { calls, request } = google()
    const { research } = make({ request })
    for (const [term, geo] of [['', 'TR'], ['a'.repeat(101), ''], ['a', 'TUR'], ['a', 'T1']]) {
      expect(await research.keywordInterest(term!, geo!)).toMatchObject({ ok: false })
    }
    expect(calls).toEqual([])
    expect(parseExplore('x{"widgets":[]}')).toBeNull()
    expect(parseTimeline(`{"default":{"timelineData":[{"time":"1","value":[101]}]}}`)).toBeNull()
    expect(parseRelated('{"default":{}}')).toBeNull()
  })
})

describe('arama sırası', () => {
  it('sırayı bulur, en çok 5 sözcük, yoksa null, okunamayan listede yok', async () => {
    const { research, targets } = make({
      query: async (target) => {
        if (target.endsWith(':c')) throw new EngineError('network', 'x')
        return target.endsWith(':a') ? found({ id: CHANNEL }, entry(2), entry(1)) : found(entry(2))
      }
    })
    expect(await research.searchRank(watchUrl(1), ['a', 'b', 'c', 'a', ' ', 'd', 'e', 'f'])).toEqual({
      ok: true,
      value: [{ term: 'a', position: 2 }, { term: 'b', position: null }, { term: 'd', position: null }, { term: 'e', position: null }]
    })
    expect(targets).toEqual(['a', 'b', 'c', 'd', 'e'].map((t) => `ytsearch50:${t}`))
  })

  it('bozuk adres, doğrulama duruşu ve iptal', async () => {
    const bot = make({ query: async () => { throw new EngineError('bot_check', 'x') } })
    for (const url of ['x', 'https://vimeo.com/1', 'https://www.youtube.com/watch?v=abcdefg']) {
      expect(await bot.research.searchRank(url, ['a'])).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    }
    expect(bot.targets).toEqual([])
    expect(await bot.research.searchRank(watchUrl(1), ['a', 'b'])).toMatchObject({ ok: false, error: { code: 'bot_check' } })
    expect(bot.targets).toHaveLength(1)

    const slow = make({ query: hang })
    const pending = slow.research.searchRank(watchUrl(1), ['a'])
    await until(() => slow.targets.length === 1)
    slow.research.stop()
    expect(await pending).toEqual(aborted)
  })
})

const page = (videoId: string, flag: string | null, status = 'OK') =>
  `<script>var ytInitialPlayerResponse = ${JSON.stringify({
    responseContext: { serviceTrackingParams: [{ service: 'GFEEDBACK', params: flag === null ? [] : [{ key: 'yt_ad', value: flag }] }] },
    playabilityStatus: { status },
    videoDetails: { videoId, title: 'a } "{ \\' }
  })};</script>`

describe('reklam işareti', () => {
  it('yalnız istenen, oynatılabilen videonun açık işareti okunur', () => {
    expect(parseAds(page(id(1), '1'), id(1))).toBe(true)
    expect(parseAds(page(id(1), '0'), id(1))).toBe(false)
    for (const html of [page(id(2), '1'), page(id(1), '1', 'LOGIN_REQUIRED'), page(id(1), null), page(id(1), '2'), '<html>', 'var ytInitialPlayerResponse = {"a":']) {
      expect(parseAds(html, id(1))).toBeNull()
    }
  })

  it('yalnız kimlikten kurulan adrese gider; 200 dışı ve yönlendirme null, ağ hatası hata', async () => {
    const urls: string[] = []
    let answer: () => number = () => 200
    const { research } = make({
      request: async (url) => {
        urls.push(url)
        return { status: answer(), headers: {}, body: page(id(1), '1') }
      }
    })
    expect(await research.showsAds(`https://youtu.be/${id(1)}?x=1`)).toEqual({ ok: true, value: true })
    expect(urls).toEqual([watchUrl(1)])
    answer = () => 429
    expect(await research.showsAds(watchUrl(1))).toEqual({ ok: true, value: null })
    answer = () => { throw new Error('redirect refused') }
    expect(await research.showsAds(watchUrl(1))).toEqual({ ok: true, value: null })
    answer = () => { throw new Error('net::ERR_FAILED') }
    expect(await research.showsAds(watchUrl(1))).toMatchObject({ ok: false, error: { code: 'network' } })
    expect(await research.showsAds('https://evil.example/watch?v=abcdefghijk')).toMatchObject({ ok: false })
    expect(urls).toHaveLength(4)
  })
})

describe('izlenen kanal: geçmiş ve kapak', () => {
  it('ilk görüş değişiklik değil; değişen etiket kaydedilir ve yeniden açılışta durur', async () => {
    const tags = new Map<string, string>()
    const heads: string[] = []
    let status = 200
    const { research, world, deps, dir } = make({
      request: async (url, options) => {
        expect(options.method).toBe('HEAD')
        heads.push(url)
        return { status, headers: { etag: tags.get(url) ?? '"1"' }, body: '' }
      }
    })
    await research.watch(channelUrl)
    expect(heads).toEqual([1, 2, 3].map((n) => `https://i.ytimg.com/vi/${id(n)}/hqdefault.jpg`))
    const changes = (r: Research) => r.list()[0]!.videos.flatMap((v) => (v.coverChanges ? [[v.id, v.coverChanges]] : []))
    expect(changes(research)).toEqual([])
    tags.set(heads[1]!, '"2"')
    world.now += HOUR
    await research.checkWatched(CHANNEL)
    expect(changes(research)).toEqual([[id(2), [world.now]]])
    status = 500
    tags.set(heads[1]!, '"3"')
    world.now += HOUR
    await research.checkWatched(CHANNEL)
    expect(changes(new Research(deps))).toEqual([[id(2), [world.now - HOUR]]])
    // Kapak denemesi: eski kapağa dönüş yeni değişiklik sayılmaz.
    status = 200
    tags.set(heads[1]!, '"1"')
    world.now += HOUR
    await research.checkWatched(CHANNEL)
    expect(changes(research)).toEqual([[id(2), [world.now - 2 * HOUR]]])

    const saved = JSON.parse(readFileSync(join(dir, 'research.json'), 'utf8'))
    saved.channels[CHANNEL].covers[id(2)] = 5
    saved.channels[CHANNEL].coverChanges[id(2)] = ['x', 7]
    writeFileSync(join(dir, 'research.json'), JSON.stringify(saved))
    expect(changes(new Research(deps))).toEqual([[id(2), [7]]])
  })

  it('kayıtlı izlenmeler eskiden yeniye; bilinmeyen boş, bozuk kimlik hata', async () => {
    const { research, world } = make()
    await research.watch(channelUrl)
    world.now += HOUR
    world.views = 30
    await research.checkWatched(CHANNEL)
    expect(research.viewHistory(id(1))).toEqual({ ok: true, value: [{ at: now, views: 10 }, { at: now + HOUR, views: 30 }] })
    expect(research.viewHistory(id(99))).toEqual({ ok: true, value: [] })
    for (const bad of ['', '__proto__x', '../../etc/pa']) expect(research.viewHistory(bad)).toMatchObject({ ok: false })
  })
})

describe('kapak kaydı', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]).toString('base64')
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')

  it('yalnız içeriği türüne uyan PNG ve JPEG', () => {
    expect(parseImage('..\\kapak: ığ.exe', `data:image/png;base64,${png}`)).toMatchObject({ ext: 'png', name: expect.not.stringMatching(/[\\/:]/) })
    expect(parseImage('a.jpg', `data:image/jpeg;base64,${jpg}`)).toMatchObject({ name: 'a.jpg' })
    for (const bad of [
      `data:image/png;base64,${jpg}`, `data:image/jpeg;base64,${png}`, `data:image/svg+xml;base64,${png}`,
      `data:image/png;base64,${png}!!!!`, 'data:image/png;base64,', 'https://x/a.png', 5,
      `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20_000_000)]).toString('base64')}`
    ]) expect(parseImage('a', bad)).toBeNull()
  })
})

const bin = resolve('resources/bin')
describe('kare', () => {
  const engines = (dir: string) => new Engines({ user: join(dir, 'bin'), bundled: bin, temp: join(dir, 'tmp') })
  const run = (dir: string, item: Parameters<typeof grabFrame>[1], at = 0) =>
    grabFrame({ engines: engines(dir), temp: join(dir, 'tmp') }, item, at, new AbortController().signal)

  it('bitmemiş, silinmiş ve medya olmayan dosya reddedilir', async () => {
    const dir = tempDir()
    const text = join(dir, 'a.txt')
    writeFileSync(text, 'x')
    await expect(run(dir, undefined)).rejects.toMatchObject({ code: 'unavailable' })
    await expect(run(dir, record({ status: 'paused', filePath: text }))).rejects.toMatchObject({ code: 'unavailable' })
    await expect(run(dir, record({ filePath: join(dir, 'yok.mp4') }))).rejects.toMatchObject({ code: 'file_missing' })
    await expect(run(dir, record({ filePath: text }))).rejects.toMatchObject({ code: 'file_access' })
    const { research } = make()
    expect(await research.videoFrame('yok', Number.NaN)).toMatchObject({ ok: false, error: { code: 'unsupported' } })
  })

  it.runIf(existsSync(join(bin, 'ffmpeg.exe')))('Türkçe yoldan, sınırdan büyük videodan küçültülmüş kare; geçici dosya kalmaz', { timeout: 60_000 }, async () => {
    const dir = tempDir()
    const folder = join(dir, 'Çığlık şöleni')
    mkdirSync(folder)
    const file = join(folder, 'ığüşöç İ video.mp4')
    execFileSync(join(bin, 'ffmpeg.exe'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=2560x1440:rate=5:duration=2', '-pix_fmt', 'yuv420p', file])
    const url = await run(dir, record({ filePath: file }), 999)
    expect(url.startsWith('data:image/jpeg;base64,')).toBe(true)
    const data = Buffer.from(url.split(',')[1]!, 'base64')
    const sof = data.indexOf(Buffer.from([0xff, 0xc0]))
    expect([data.readUInt16BE(sof + 7), data.readUInt16BE(sof + 5)]).toEqual([1920, 1080])
    expect(readdirSync(join(dir, 'tmp'))).toEqual([])
  })
})
