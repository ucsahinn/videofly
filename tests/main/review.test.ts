import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import type { QueryOptions } from '../../src/main/engine/ytdlp'
import { EngineError } from '../../src/main/engine/errors'
import type { ParsedInfo } from '../../src/main/engine/info'
import { listChannel } from '../../src/main/engine/channel'
import { Subscriptions } from '../../src/main/subscriptions'
import { record, setup } from './helpers'

let answer: (o: QueryOptions) => Promise<unknown>
vi.mock('../../src/main/engine/ytdlp', () => ({ query: (_e: unknown, o: QueryOptions) => answer(o) }))

const video = (id: string) => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id })
const tab = (id: string): ParsedInfo => ({
  analysis: { type: 'collection', url: '', site: 'youtube', title: 'A', kind: 'channel', entries: [{ ...video(id), alreadyDownloaded: false }] },
  upcoming: false, entryCount: 1
})
const BASE = 'https://www.youtube.com/@a'

describe('kanal sekmesi hata verince', () => {
  const failing = (name: string, times: number, calls: string[] = []) => async (url: string): Promise<ParsedInfo> => {
    const section = url.split('/').at(-1)!
    calls.push(section)
    if (section === name && calls.filter((c) => c === name).length <= times) throw new EngineError('network', 'koptu')
    return tab(`${section}1`)
  }

  it('doğrulama isteyen siteye hemen ikinci istek gitmez', async () => {
    let calls = 0
    const fetch = async (): Promise<never> => { calls++; throw new EngineError('bot_check', 'not a bot') }
    await expect(listChannel(fetch, 'https://www.youtube.com/@a', ['videos'])).rejects.toMatchObject({ code: 'bot_check' })
    expect(calls).toBe(1)
  })

  it('bir kez daha denenir', async () => {
    const { analysis } = await listChannel(failing('videos', 1), BASE, ['videos', 'shorts'])
    expect(analysis.type === 'collection' && [analysis.entries.length, analysis.failedSections]).toEqual([2, undefined])
  })

  it('videolar yine alınamazsa inceleme hata verir, takip kalanlarla sürer', async () => {
    const calls: string[] = []
    await expect(listChannel(failing('videos', 9, calls), BASE, ['videos', 'shorts'])).rejects.toMatchObject({ code: 'network' })
    expect(calls.filter((c) => c === 'videos')).toHaveLength(2)
    const { analysis } = await listChannel(failing('videos', 9), BASE, ['videos', 'shorts'], BASE, true)
    expect(analysis.type === 'collection' && [analysis.entries.map((e) => e.id), analysis.failedSections]).toEqual([['shorts1'], ['videos']])
  })

  it('yeniden dene yalnız alınamayan sekmeyi sorgular ve listeye ekler', async () => {
    const ctx = setup()
    const asked: string[] = []
    let shortsDown = true
    answer = async (o) => {
      const section = o.target.split('/').at(-1)!
      asked.push(section)
      if (section === 'shorts' && shortsDown) throw new EngineError('network', 'koptu')
      if (section === 'shorts' || section === 'videos') return { _type: 'playlist', channel: 'A', entries: [video(section === 'videos' ? 'vvvvvvvvvvv' : 'sssssssssss')] }
      throw new EngineError('unavailable', `This channel does not have a ${section} tab`)
    }
    ctx.queue.add({ text: BASE })
    await vi.waitFor(() => expect(ctx.store.state.downloads[0]?.status).toBe('choose'))
    const id = ctx.store.state.downloads[0]!.id
    expect(ctx.store.list(id)?.failedSections).toEqual(['shorts'])

    shortsDown = false
    asked.length = 0
    const result = await ctx.queue.retrySections(id)
    expect(asked).toEqual(['shorts'])
    expect(result.ok && [result.value.sections, result.value.failedSections, result.value.entries.length]).toEqual([['videos', 'shorts'], undefined, 2])
    expect(ctx.store.state.downloads[0]!.collection?.count).toBe(2)
  })

  it('takip, alınamayan sekmeyi görülmüş saymaz ve sonra indirmeden işaretler', async () => {
    const ctx = setup()
    const subs = new Subscriptions(ctx.store, ctx.queue, () => undefined, () => undefined)
    let videosDown = true
    answer = async (o) => {
      const section = o.target.split('/').at(-1)!
      if (section === 'videos' && videosDown) throw new EngineError('network', 'koptu')
      return { _type: 'playlist', channel: 'A', entries: [video(section === 'videos' ? 'vvvvvvvvvvv' : 'sssssssssss')] }
    }
    await subs.subscribe({ url: BASE, downloadLatest: 0, sections: ['videos', 'shorts'] })
    const [sub] = ctx.store.state.subscriptions
    expect(sub).toMatchObject({ seen: ['sssssssssss'], unprimed: ['videos'] })
    videosDown = false
    await subs.check(sub!.id)
    expect(sub!.unprimed).toBeUndefined()
    expect(sub!.seen).toContain('vvvvvvvvvvv')
    expect(ctx.store.state.downloads).toHaveLength(0)
  })
})

describe('tümünü kaldır / duraklat', () => {
  beforeEach(() => {
    answer = (o) => new Promise((resolve, reject) => {
      // İlk satır iptale geç uyar; liste satırı bu sırada çözülmüş olur.
      if (o.target.includes('yavas')) o.signal!.addEventListener('abort', () => setTimeout(() => reject(new Error('aborted')), 60))
      else setTimeout(() => resolve({ _type: 'playlist', title: 'L', entries: [video('aaaaaaaaaaa'), video('bbbbbbbbbbb')] }), 20)
    })
  })

  for (const action of ['remove', 'pause'] as const) {
    it(`${action}: bekleyen liste açılımı sonradan video eklemez`, async () => {
      const ctx = setup()
      const preset = ctx.store.state.settings.preset
      const slow = ctx.queue.add({ text: 'https://example.com/yavas' }).added
      const list = ctx.queue.addEntries(
        [{ id: 'PL1', url: 'https://www.youtube.com/playlist?list=PL1', title: 'L', section: 'playlists', alreadyDownloaded: false }],
        { preset, folder: ctx.dir }
      ).added
      await new Promise((done) => setTimeout(done, 5))
      if (action === 'remove') await ctx.queue.remove([...slow, ...list], false)
      else await ctx.queue.pause([...slow, ...list])
      expect(ctx.store.state.downloads.map((d) => d.status)).toEqual(action === 'remove' ? [] : ['paused', 'paused'])
    })
  }
})

describe('albüm çalma listesi', () => {
  it('her parçada değil, gecikmeli ve kapanışta yazılır', async () => {
    const ctx = setup()
    const folder = join(ctx.dir, 'album')
    mkdirSync(folder)
    const group = { id: 'g1', title: 'A', kind: 'playlist' as const, url: BASE, folder, total: 1 }
    const file = join(folder, '01.mp3')
    writeFileSync(file, 'x')
    const item = record({ id: 'abcdefabcd', folder, group, filePath: file, files: [file], preset: { ...DEFAULT_PRESET, kind: 'audio' }, naming: { album: { title: 'A', track: 1, total: 1 } } })
    ctx.store.state.downloads.push(item)
    const write = (ctx.queue as unknown as { writePlaylist: (i: typeof item) => void }).writePlaylist.bind(ctx.queue)
    write(item)
    write(item)
    const { existsSync } = await import('node:fs')
    expect(existsSync(join(folder, 'A.m3u8'))).toBe(false)
    ctx.queue.shutdown()
    expect(existsSync(join(folder, 'A.m3u8'))).toBe(true)
  })
})
