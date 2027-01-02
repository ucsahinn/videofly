import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EngineError } from '../../src/main/engine/errors'
import type { RawInfo } from '../../src/main/engine/info'
import { Research, type ResearchDeps } from '../../src/main/research'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { tempDir } from './helpers'

const CHANNEL = 'UC' + 'a'.repeat(22)
const id = (n: number) => `video${String(n).padStart(6, '0')}`
const url = (n: number) => `https://www.youtube.com/watch?v=${id(n)}`
const now = Date.parse('2026-06-01T00:00:00Z')
const listing = (count: number) => ({
  channel_id: CHANNEL, channel: 'Kanal',
  entries: Array.from({ length: count }, (_, i) => ({ id: id(i), title: `v${i}`, view_count: 100, timestamp: now / 1000 - (i + 20) * 86_400 }))
}) as unknown as RawInfo
const page = (extra = {}) => ({ id: id(3), title: 'v', like_count: 5, channel_id: CHANNEL, view_count: 500, timestamp: now / 1000 - 23 * 86_400, language: 'tr', ...extra }) as unknown as RawInfo

interface Ask { target: string; limit?: number; lean: boolean }
function make(query: (ask: Ask) => Promise<RawInfo> | RawInfo, suggestions: string[] = []) {
  const dir = tempDir()
  const world = { now, suggesting: 0, most: 0 }
  const asks: Ask[] = []
  const subs: string[] = []
  const research = new Research({
    store: new Store(join(dir, 's.json'), defaultSettings(dir, 'tr'), 60_000), emit: () => undefined,
    engines: { paths: () => ({ ytdlp: 'y', ffmpeg: join(dir, 'f'), ffprobe: '', deno: '' }), env: () => ({}) } as unknown as ResearchDeps['engines'],
    thumbs: { register: (u) => u }, cookies: async () => ({ args: [], done: async () => undefined }),
    fetchText: async (u) => {
      if (!u.includes('suggestqueries')) return '<feed></feed>'
      world.most = Math.max(world.most, ++world.suggesting)
      await new Promise((r) => setTimeout(r, 1))
      world.suggesting--
      return JSON.stringify(['q', suggestions])
    },
    file: join(dir, 'r.json'), temp: dir, onBreakout: () => undefined, log: () => undefined, now: () => world.now,
    pacing: { gapMs: 0, suggestMs: 0 },
    run: async (_f, args) => {
      subs.push(args[args.indexOf('--sub-langs') + 1]!)
      return { code: 0, stdout: '', stderr: '' }
    },
    query: async (_e, o) => {
      const ask = { target: o.target, limit: o.limit, lean: !!o.extra?.join(' ').includes('player_skip=js') }
      asks.push(ask)
      return query(ask)
    }
  })
  return { research, asks, subs, world }
}

describe('araştırma hızı', () => {
  it('video sayfası akış adresleri çözdürülmeden istenir; adres bulunamazsa tam sorgu denenir', async () => {
    const { research, asks } = make((a) => {
      if (a.target.endsWith('/videos')) return listing(9)
      if (a.lean) throw new EngineError('unknown', 'Requested format is not available')
      return page()
    })
    expect(await research.research(url(3))).toMatchObject({ ok: true, value: { likes: 5 } })
    expect(asks.filter((a) => a.target === url(3)).map((a) => a.lean)).toEqual([true, false])
  })

  it('YouTube doğrulama isterse ya da video gizliyse ikinci sorgu gitmez', async () => {
    for (const code of ['bot_check', 'private'] as const) {
      const { research, asks } = make(() => { throw new EngineError(code, 'x') })
      expect(await research.research(url(3))).toMatchObject({ ok: false, error: { code } })
      expect(asks).toHaveLength(1)
    }
  })

  it('@ad ile açılan kanaldan videosuna geçince liste yeniden istenmez; süre dolunca istenir', async () => {
    const { research, asks, world } = make((a) => (a.target.endsWith('/videos') ? listing(60) : page()))
    await research.research('https://www.youtube.com/@ornek')
    const first = await research.research(url(3))
    expect(first).toMatchObject({ ok: true, value: { multiple: 5 } })
    expect(asks.map((a) => a.target)).toEqual(['https://www.youtube.com/@ornek/videos', url(3)])
    await research.research(url(3))
    expect(asks).toHaveLength(2)
    world.now += 6 * 60_000
    await research.research(url(3))
    expect(asks).toHaveLength(4)
  })

  it('hesap ya da vekil değişince saklanan sonuç kullanılmaz', async () => {
    const { research, asks } = make(() => listing(2))
    await research.research('ekmek')
    await research.research('ekmek')
    expect(asks).toHaveLength(1)
    research.forget()
    await research.research('ekmek')
    expect(asks).toHaveLength(2)
  })

  it('hesap değişirken süren aramanın yanıtı saklanmaz', async () => {
    const held = make(() => { held.research.forget(); return listing(2) })
    await held.research.research('ekmek')
    await held.research.research('ekmek')
    expect(held.asks).toHaveLength(2)
  })

  it('yalın sorguda akış bulunamayan videonun yorumları tam sorguyla gelir; doğrulamada yinelenmez', async () => {
    const live = make((a) => {
      if (a.lean) throw new EngineError('no_video', 'x')
      return page({ comments: [{ text: 'iyi', like_count: 1 }] })
    })
    expect(await live.research.comments(url(3))).toMatchObject({ ok: true, value: [{ text: 'iyi' }] })
    const bot = make(() => { throw new EngineError('bot_check', 'x') })
    expect(await bot.research.comments(url(3))).toMatchObject({ ok: false, error: { code: 'bot_check' } })
    expect(bot.asks).toHaveLength(1)
  })

  it('kısa liste uzun listenin yerine geçmez; eksik sayfa saklanmaz', async () => {
    const { research, asks } = make((a) => (a.target.endsWith('/videos') ? listing(30) : page({ like_count: undefined })))
    await research.research(url(3))
    await research.research(`https://www.youtube.com/channel/${CHANNEL}`)
    expect(asks.map((a) => a.limit)).toEqual([undefined, 30, 60])
    await research.research(url(3))
    expect(asks.filter((a) => a.target === url(3))).toHaveLength(2)
  })

  it('yalın sayfada altyazı yoksa tam sayfaya bakılmadan "yok" denmez', async () => {
    const { research, asks, subs } = make((a) => page(a.lean ? {} : { automatic_captions: { 'tr-orig': [], en: [] } }))
    await research.transcript(url(3))
    expect(asks.map((a) => a.lean)).toEqual([true, false])
    expect(subs).toEqual(['tr-orig'])
  })

  it('niş dalları yan yana aranır, en çok üçü; sonuçlar istenen sırada kalır', async () => {
    let active = 0, most = 0
    const { research } = make(async ({ target }) => {
      most = Math.max(most, ++active)
      await new Promise((r) => setTimeout(r, target.endsWith(':bir') ? 30 : 2))
      active--
      return listing(2)
    }, ['bir', 'iki', 'üç', 'dört', 'beş'])
    const result = await research.researchNiche('a')
    expect(most).toBe(3)
    expect(result.ok && result.value.branches.map((b) => b.term)).toEqual(['a', 'bir', 'iki', 'üç', 'dört', 'beş'])
  })

  it('sözcük dalları yan yana sorulur', async () => {
    const { research, world } = make(() => listing(0), ['a nasıl'])
    expect(await research.expandKeyword('a')).toMatchObject({ ok: true, value: [{ group: 'question' }] })
    expect(world.most).toBe(5)
  })

  it('video sayfaları yan yana istenmez', async () => {
    let active = 0, most = 0
    const { research } = make(async () => {
      most = Math.max(most, ++active)
      await new Promise((r) => setTimeout(r, 1))
      active--
      return page()
    })
    await Promise.all([research.videoDetails([url(1), url(2), url(3)]), research.comments(url(4))])
    expect(most).toBe(1)
  })
})
