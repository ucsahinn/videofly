import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { importData } from '../../src/main/data'
import { albumArgs, FORMATS, guardArgs } from '../../src/main/engine/args'
import { cutSrt, finishClip, SRT_LIMIT } from '../../src/main/engine/clip'
import { redact } from '../../src/main/engine/errors'
import { probe } from '../../src/main/engine/ffmpeg'
import { Throttle } from '../../src/main/engine/throttle'
import { stripTopic } from '../../src/main/lib/lists'
import { retireTemp } from '../../src/main/lib/sweep'
import { setup, tempDir } from './helpers'

const mock = vi.hoisted(() => ({
  fakeRun: false, runs: [] as string[][],
  queries: [] as string[], query: async (): Promise<unknown> => ({ id: 'v', title: 't', formats: [] }),
  details: [] as { urls: string[]; cookieArgs: string[] }[]
}))
vi.mock('../../src/main/engine/run', async (load) => {
  const real = await load<typeof import('../../src/main/engine/run')>()
  return {
    ...real,
    run: async (file: string, args: string[], options: object) => {
      mock.runs.push(args)
      return mock.fakeRun ? { code: 0, stdout: '{"format":{"duration":"5"}}', stderr: '' } : real.run(file, args, options)
    }
  }
})
vi.mock('../../src/main/engine/ytdlp', () => ({ query: (_e: unknown, o: { target: string }) => (mock.queries.push(o.target), mock.query()) }))
vi.mock('../../src/main/engine/entries', () => ({
  details: async (_e: unknown, o: { urls: string[]; cookieArgs: string[] }) => (mock.details.push(o), { found: new Map(), blocked: false })
}))

beforeEach(() => {
  mock.fakeRun = false
  mock.runs.length = mock.queries.length = mock.details.length = 0
  mock.query = async () => ({ id: 'v', title: 't', formats: [] })
})

const fast = (work: () => unknown) => {
  const start = performance.now()
  work()
  expect(performance.now() - start).toBeLessThan(1000)
}

describe('site denetimindeki metinde doğrusal süre', () => {
  it('redact: 1 MB girdi ve eski durumlar', () => {
    for (const unit of ['sid-', 'token', 'a.', 'http://', 'a-']) fast(() => redact(`https://x/${unit.repeat(1_000_000 / unit.length)}`))
    expect(redact('sessionid=abc auth_token: def; c_user=1&my-sid-x = 2')).toBe('sessionid=[gizli] auth_token=[gizli]; c_user=[gizli]&my-sid-x=[gizli]')
    expect(redact('socks5://ad:pa@rola@1.2.3.4:1080')).toBe('socks5://[gizli]@1.2.3.4:1080')
  })

  it('Topic eki ve altyazı zaman satırı', () => {
    fast(() => stripTopic(`a${' '.repeat(1_000_000)}b`))
    expect(stripTopic('Ad   -   Topic')).toBe('Ad')
    fast(() => cutSrt('1'.repeat(1_000_000), 0, 10))
    expect(cutSrt('1\n00:00:01,000 --> 00:00:02,000\nmerhaba\n', 0, 10)).toContain('merhaba')
  })

  it('20 MB üstü altyazı okunmadan atılır', async () => {
    mock.fakeRun = true
    const dir = tempDir()
    const srt = join(dir, 'v.tr.srt')
    writeFileSync(srt, `1\n00:00:01,000 --> 00:00:02,000\n${'a'.repeat(SRT_LIMIT)}\n`)
    const paths = { ytdlp: '', ffmpeg: '', ffprobe: '', deno: '' }
    await finishClip(paths, join(dir, 'v.mp4'), { start: 0, end: 5 }, { ...DEFAULT_PRESET, subtitles: { enabled: true, auto: false, embed: true, langs: ['tr'] } }, new AbortController().signal)
    expect(existsSync(srt)).toBe(false)
  })
})

describe('hız vekili bozuk girdiyle düşmez', () => {
  const throttle = new Throttle()
  const servers: net.Server[] = []
  const listen = async (server: net.Server) => {
    servers.push(server)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    return (server.address() as AddressInfo).port
  }
  afterAll(() => {
    throttle.close()
    for (const s of servers) s.close()
  })
  const send = async (upstream: string, path: string, method = 'GET') => {
    const via = new URL((await throttle.route(upstream))!)
    const headers = { 'proxy-authorization': `Basic ${Buffer.from(`${via.username}:${via.password}`).toString('base64')}` }
    return new Promise<number>((resolve, reject) => {
      const request = http.request({ host: via.hostname, port: via.port, method, path, headers, agent: false })
      request.on('response', (r) => (r.resume(), resolve(r.statusCode!)))
      request.on('connect', (r, socket) => (socket.destroy(), resolve(r.statusCode!)))
      request.on('error', reject)
      request.end()
    })
  }

  it('200-599 dışı durum 502 olur', async () => {
    const origin = await listen(net.createServer((s) => s.once('data', () => s.end('HTTP/1.1 999 Yok\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'))))
    expect(await send('', `http://127.0.0.1:${origin}/`)).toBe(502)
  })

  it('vekil parolasında bozuk % ve 255 baytı aşan ana makine adı', async () => {
    const proxy = await listen(http.createServer((q, r) => r.end(q.headers['proxy-authorization'])))
    expect(await send(`http://u%zz:p%@127.0.0.1:${proxy}`, 'http://example.invalid/')).toBe(200)
    let received = 0
    const socks = await listen(net.createServer((s) => s.on('data', (d) => {
      received += d.length
      if (received === d.length) s.write(Buffer.from([5, 0]))
    }).on('error', () => undefined)))
    expect(await send(`socks5h://127.0.0.1:${socks}`, `${'a.'.repeat(140)}invalid:443`, 'CONNECT')).toBe(502)
    expect(received).toBeLessThan(10)
  })
})

describe('kapanış yarışı', () => {
  it('çerez alınırken kapanırsa motor başlamaz, çerez dosyası silinir', async () => {
    let give!: () => void
    const done = vi.fn(async () => undefined)
    const ctx = setup({ cookies: () => new Promise((resolve) => (give = () => resolve({ args: [], done }))) })
    const running = ctx.queue.analyze('https://vimeo.com/1')
    await vi.waitFor(() => expect(give).toBeDefined())
    ctx.queue.shutdown()
    give()
    expect((await running).ok).toBe(false)
    expect(done).toHaveBeenCalledOnce()
    expect(mock.queries).toEqual([])
  })

  it('kanal sekmesinin yeniden denemesi kapanıştan sonra süreç açmaz', async () => {
    const cookies = vi.fn(async () => ({ args: [], done: async () => undefined }))
    const ctx = setup({ cookies })
    mock.query = async () => {
      ctx.queue.shutdown()
      throw new Error('öldürüldü')
    }
    await ctx.queue.analyze('https://www.youtube.com/@kanal')
    expect(mock.queries.length).toBeLessThanOrEqual(2)
    const after = cookies.mock.calls.length
    expect((await ctx.queue.analyze('https://vimeo.com/2')).ok).toBe(false)
    expect(cookies.mock.calls.length).toBe(after)
  })
})

it('ayrıntı sorguları site başına ayrı süreç ve çerez; tanınmayan siteye çerez yok', async () => {
  const leased: string[] = []
  const ctx = setup({ cookies: async (url) => (leased.push(url), { args: ['--cookies', url], done: async () => undefined }) })
  const urls = ['https://soundcloud.com/a', 'https://vimeo.com/1', 'https://example.org/x', 'https://vimeo.com/2']
  await ctx.queue['fillBatches']('https://vimeo.com/list', urls.map((url, i) => ({ id: String(i), url, title: '', alreadyDownloaded: false })), new AbortController().signal)
  expect(mock.details.map((d) => d.urls)).toEqual([['https://soundcloud.com/a'], ['https://vimeo.com/1', 'https://vimeo.com/2'], ['https://example.org/x']])
  expect(leased).toEqual(['https://vimeo.com/1'])
  expect(mock.details.map((d) => d.cookieArgs.length)).toEqual([0, 2, 0])
})

it('yabancı yedek pano izlemeyi açamaz, yerel ağ adreslerini getiremez', async () => {
  const ctx = setup()
  const file = join(ctx.dir, 'b.json')
  const download = (url: string) => ({ url, status: 'paused' })
  writeFileSync(file, JSON.stringify({
    videofly: 1,
    settings: { watchClipboard: true, autoDownloadClipboard: true, autoUpdateEngine: false, concurrent: 2 },
    subscriptions: [{ id: 's', url: 'http://192.168.1.1/list' }],
    downloads: [download('http://127.0.0.1/a'), download('http://router/b'), { ...download('https://vimeo.com/5'), group: { id: 'g', url: 'http://10.0.0.1/', title: 'g' } }]
  }))
  let patch: object = {}
  const result = await importData({ store: ctx.store, queue: ctx.queue, emit: () => undefined, updateSettings: (p) => (patch = p as object) }, file)
  expect(patch).toEqual({ concurrent: 2 })
  expect(result).toMatchObject({ invalid: 2 })
  expect(ctx.store.state.subscriptions).toEqual([])
  expect(ctx.store.state.downloads.map((d) => [d.url, d.group])).toEqual([['https://vimeo.com/5', undefined]])
})

describe('medya kılığındaki liste dosyaları', () => {
  const bin = join(import.meta.dirname, '../../resources/bin')
  const paths = { ytdlp: '', ffmpeg: join(bin, 'ffmpeg.exe'), ffprobe: join(bin, 'ffprobe.exe'), deno: '' }

  it('yt-dlp son işlemleri de aynı biçim sınırını alır', () => {
    const args = guardArgs()
    // Standart girdi açık, yerel dosya kapalı.
    const protocols = args.find((x) => x.startsWith('ffmpeg_i:-protocol_whitelist '))!.split(' ')[1]!.split(',')
    expect(protocols).toEqual(expect.arrayContaining(['pipe', 'fd', 'https']))
    expect(protocols).not.toContain('file')
    expect(args).toContain(`ExtractAudio+ffmpeg_i:-format_whitelist ${FORMATS}`)
    expect(args).toContain(`ModifyChapters+ffmpeg_i:-format_whitelist concat,${FORMATS}`)
    expect(FORMATS).not.toMatch(/dash|hls|concat/)
    expect(albumArgs({ title: 'a', track: 1, total: 1 }, false)).toContain('(?<!\\s)\\s+-\\s+Topic$')
  })

  it.skipIf(!existsSync(paths.ffprobe))('yerel dosyaya başvuran MPD ve concat açılmaz (gerçek ffprobe)', async () => {
    const dir = tempDir()
    const target = join(dir, 'secret.ts')
    writeFileSync(target, 'x')
    const mpd = `<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT2S"><Period><AdaptationSet mimeType="video/mp2t"><Representation id="1" bandwidth="1"><BaseURL>file:${target}</BaseURL></Representation></AdaptationSet></Period></MPD>`
    for (const [name, content] of [['a.mp4', mpd], ['b.mp4', "ffconcat version 1.0\nfile 'secret.ts'\n"]] as const) {
      writeFileSync(join(dir, name), content)
      await expect(probe(paths, join(dir, name))).rejects.toThrow(/whitelist|Invalid/i)
    }
  })
})

it('eski geçici klasör bir kez temizlenip kaldırılır; aynı klasöre dokunulmaz', () => {
  const root = tempDir()
  const old = join(root, 'tmp')
  mkdirSync(old)
  writeFileSync(join(old, 'cookies-x.txt'), 'x')
  retireTemp(old, old)
  expect(existsSync(join(old, 'cookies-x.txt'))).toBe(true)
  retireTemp(old, join(root, 'yeni'))
  expect(existsSync(old)).toBe(false)
})

it('motor sürümleri ve özetleri kilitli', () => {
  const root = join(import.meta.dirname, '../..')
  const lock = JSON.parse(readFileSync(join(root, 'scripts/engines.lock.json'), 'utf8')) as { engines: Record<string, { url: string; sha256: string; version: string }>; files: Record<string, string> }
  for (const engine of Object.values(lock.engines)) {
    expect(engine.url).toContain(engine.version)
    expect(engine.url).not.toMatch(/latest|release-essentials\.zip/)
    expect(engine.sha256).toMatch(/^[a-f0-9]{64}$/)
  }
  // deno, ffmpeg, ffprobe; whisper: cli, 3 + 9 DLL, 4 çalışma zamanı, model. yt-dlp klasör olarak ayrıca.
  const names = Object.keys(lock.files)
  expect(names.filter((n) => !n.startsWith('yt-dlp/'))).toHaveLength(21)
  expect(names).toEqual(expect.arrayContaining(['yt-dlp/yt-dlp.exe', 'yt-dlp/kaynak.sha256']))
  expect(readFileSync(join(root, 'scripts/fetch-engines.mjs'), 'utf8')).not.toContain('releases/latest/download')
})

