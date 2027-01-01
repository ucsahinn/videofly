import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AfterQueueRunner } from '../../src/main/after-queue'
import { uniqueSrt, without } from '../../src/main/engine/edit'
import type { RawInfo } from '../../src/main/engine/info'
import { History } from '../../src/main/history'
import { extractUrls } from '../../src/main/lib/urls'
import { Research } from '../../src/main/research'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { fetchComparison, fetchInterest, type WebRequest } from '../../src/main/trends'
import { parseEditRequest, parseSteps } from '../../src/main/edits'
import { tempDir } from './helpers'

const DAY = 86_400_000
const now = Date.parse('2026-06-01T00:00:00Z')
const vid = (n: number) => `video${String(n).padStart(6, '0')}`

function make(query: (target: string) => RawInfo, fetchText: (url: string) => Promise<string> = async () => '<feed></feed>') {
  const dir = tempDir()
  const targets: string[] = []
  const research = new Research({
    store: new Store(join(dir, 's.json'), defaultSettings(dir, 'tr'), 60_000), engines: {} as never, emit: () => undefined,
    thumbs: { register: (u) => u }, cookies: async () => ({ args: [], done: async () => undefined }), fetchText,
    file: join(dir, 'r.json'), temp: dir, onBreakout: () => undefined, log: () => undefined, now: () => now,
    pacing: { gapMs: 0, suggestMs: 0 },
    query: async (_e, o) => {
      targets.push(o.target)
      return query(o.target)
    }
  })
  return { research, targets }
}

describe('TikTok hesabı', () => {
  it('sayıları, sesi ve tarihe göre sırayı verir; tek TikTok videosunu reddeder', async () => {
    const entry = (n: number, views: number, day: number) => ({
      id: `77245306280199488${n}`, title: `v${n} #uzay`, channel: 'NASA', view_count: views, like_count: 5, comment_count: 4, repost_count: 3, save_count: 2,
      track: 'özgün ses', timestamp: (now - day * DAY) / 1000, thumbnails: [{ url: 'https://p16.tiktokcdn.com/a.jpg' }]
    })
    const { research, targets } = make(() => ({ entries: [entry(1, 900, 30), entry(2, 100, 1), entry(3, 100, 2), { id: '../x' }] }) as unknown as RawInfo)
    const result = await research.research('https://www.tiktok.com/@nasa?lang=tr')
    expect(targets).toEqual(['https://www.tiktok.com/@nasa'])
    expect(result).toMatchObject({ ok: true, value: { type: 'channel', site: 'tiktok', title: 'NASA', shorts: [] } })
    const videos = result.ok && result.value.type === 'channel' ? result.value.videos : []
    expect(videos.map((v) => v.views)).toEqual([100, 100, 900])
    expect(videos[0]).toMatchObject({ likes: 5, comments: 4, shares: 3, saves: 2, sound: 'özgün ses', url: 'https://www.tiktok.com/@nasa/video/772453062801994882' })
    expect(await research.research('https://www.tiktok.com/@nasa/video/7724530628019948814')).toMatchObject({ ok: false, error: { code: 'unsupported' } })
  })
})

describe('niş genelinde patlayanlar ve video ayrıntıları', () => {
  const channel = (title: string) => ({
    channel: title,
    entries: Array.from({ length: 9 }, (_, i) => ({ id: vid(i), title: `${title} ${i}`, view_count: i === 4 ? 1000 : 100, timestamp: (now - (i + 1) * 7 * DAY) / 1000 }))
  }) as unknown as RawInfo

  it('her video kendi kanalının ortancasına göre; okunamayan kanal partial yapar', async () => {
    const { research, targets } = make((t) => {
      if (t.includes('@kapali')) throw new Error('ERROR: bozuk')
      return channel('A')
    })
    const result = await research.nicheOutliers(['https://www.youtube.com/@a', 'https://www.youtube.com/@a/videos', 'https://www.youtube.com/@kapali', 'https://ornek.com'])
    expect(targets).toHaveLength(2)
    expect(result).toMatchObject({ ok: true, value: { partial: true, channels: [{ title: 'A', medianViews: 100 }], videos: [{ title: 'A 4', multiple: 10 }] } })
    expect(result.ok && result.value.channels[0]!.perWeek).toBeCloseTo(9 / (90 / 7), 1)
    expect(await research.nicheOutliers(['https://ornek.com'])).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(await research.nicheOutliers([])).toMatchObject({ ok: false, error: { detail: 'aborted' } })
  })

  it('etiket ve açıklama; bot denetiminde kalanlar denenmez', async () => {
    const { research, targets } = make((t) => {
      if (t.includes(vid(2))) throw new Error("ERROR: Sign in to confirm you're not a bot")
      return { title: 'x', tags: ['a', 5], description: 'd' } as unknown as RawInfo
    })
    const url = (n: number) => `https://www.youtube.com/watch?v=${vid(n)}`
    expect(await research.videoDetails([url(1), url(2), url(3)])).toMatchObject({ ok: true, value: { partial: true, videos: [{ url: url(1), tags: ['a'], description: 'd' }] } })
    expect(targets).toHaveLength(2)
  })

  it('öneri ucu hep reddederse boş sonuç değil hata döner ve üç istekte durur', async () => {
    let asked = 0
    const { research } = make(() => ({}) as RawInfo, async () => {
      asked++
      throw new Error('HTTP Error 429')
    })
    expect(await research.expandKeyword('kulübe')).toMatchObject({ ok: false, error: { code: 'rate_limited' } })
    expect(asked).toBe(3)
  })
})

describe('Google Trends kıyası', () => {
  const request = (values: number[], ask: string[] = []): WebRequest => async (url) => {
    ask.push(decodeURIComponent(url))
    const body = url.includes('/explore') ? { widgets: [{ id: 'TIMESERIES', token: 't', request: {} }, { id: 'RELATED_QUERIES', token: 'r', request: {} }] }
      : url.includes('/multiline') ? { default: { timelineData: [{ time: '1780000000', value: values }] } }
        : { default: { rankedList: [{ rankedKeyword: [{ query: 'çok' }] }, { rankedKeyword: [{ query: 'yükselen' }] }] } }
    return { status: 200, headers: {}, body: `)]}'\n${JSON.stringify(body)}` }
  }
  const ask = { geo: 'TR', period: '7d', language: 'tr', signal: new AbortController().signal } as const

  it('sözcük sayısı kadar değer ister, süreyi gönderir; eksik değer null', async () => {
    const urls: string[] = []
    expect(await fetchComparison(request([10, 90], urls), ['a', 'b'], ask)).toEqual([{ at: 1780000000000, values: [10, 90] }])
    expect(urls[0]).toContain('now')
    expect(urls[0]).toContain('"keyword":"b"')
    expect(await fetchComparison(request([10]), ['a', 'b'], ask)).toBeNull()
    expect(await fetchInterest(request([7]), 'a', ask)).toMatchObject({ value: { points: [{ value: 7 }], related: ['çok', 'yükselen'], rising: ['yükselen'] } })
  })
})

describe('bölüm çıkarma', () => {
  it('aralıkları böler, kırıntı bırakmaz; indirme sonrası adımda taşınmaz', () => {
    expect(without([{ start: 0, end: 10 }], [{ start: 2, end: 4 }, { start: 9.98, end: 12 }])).toEqual([{ start: 0, end: 2 }, { start: 4, end: 9.98 }])
    expect(without([{ start: 0, end: 10 }], [{ start: -1, end: 11 }])).toEqual([])
    const drop = [{ start: 5, end: 6 }, { start: 1, end: 2 }]
    expect(parseEditRequest({ id: 'a', output: 'mp4', drop }).drop).toEqual([drop[1], drop[0]])
    expect(() => parseEditRequest({ id: 'a', output: 'mp4', drop: [{ start: 2, end: 1 }] })).toThrow()
    expect(parseSteps({ output: 'mp4', drop })).not.toHaveProperty('drop')
  })
})

describe('kötü niyetli ya da bozuk girdi', () => {
  it('uzun rakam ve parantez dizileri uygulamayı dondurmaz', () => {
    const start = performance.now()
    expect(uniqueSrt(`1\n00:00:01,000 --> 00:00:02,000\na\n\n${'9'.repeat(300_000)}`)).toContain('a')
    expect(extractUrls(`https://a.b/${')'.repeat(300_000)}`)).toEqual({ urls: [], invalid: 1 })
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('parola taşıyan bağlantı geçmişe yazılmaz', () => {
    const history = new History({ file: join(tempDir(), 'h.json'), log: () => undefined, delayMs: 0 })
    history.remember('https://ad:parola@ornek.com/a.mp4', 'a', 'video')
    expect(history.size).toBe(0)
  })

  it('kullanıcı her şeyi duraklatınca kapatma seçimi kalkar', async () => {
    let busy = true
    const ran: string[] = []
    const runner = new AfterQueueRunner({ busy: () => busy, run: (a) => void ran.push(a), emit: () => undefined, log: () => undefined })
    runner.set('shutdown')
    await runner.paused(() => {
      busy = false
      runner.update()
    })
    expect(runner.get()).toEqual({ action: 'none' })
    expect(ran).toEqual([])
  })
})
