import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CollectionAnalysis, CollectionEntry, Section } from '@shared/types'
import { listChannel } from '../../src/main/engine/channel'
import { albumArgs, shlexQuote } from '../../src/main/engine/args'
import { EngineError, mapError } from '../../src/main/engine/errors'
import { parseInfo, type RawInfo } from '../../src/main/engine/info'
import { albumArtist, albumTitle, numberPrefix, selectEntries } from '../../src/main/lib/lists'
import { writeM3u8 } from '../../src/main/lib/m3u8'
import { channelRoot, normalizeUrl } from '../../src/main/lib/urls'
import { tempDir } from './helpers'

describe('bot denetimi', () => {
  it.each([
    "ERROR: [youtube] X: Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies",
    'ERROR: [youtube] X: Sign in to confirm you’re not a bot. Use --cookies',
    'ERROR: [generic] Got HTTP Error 403 caused by Cloudflare anti-bot challenge',
    'ERROR: [x] Please complete the CAPTCHA to continue'
  ])('%s', (line) => expect(mapError(line).code).toBe('bot_check'))

  it('yaş doğrulaması giriş ister', () => {
    expect(mapError('ERROR: [youtube] X: Sign in to confirm your age. This video may be inappropriate').code).toBe('login_required')
  })
})

describe('kanal adresi', () => {
  it.each([
    ['https://www.youtube.com/@NASA', 'https://www.youtube.com/@NASA', undefined],
    ['https://www.youtube.com/@NASA/featured', 'https://www.youtube.com/@NASA', undefined],
    ['https://www.youtube.com/c/x/', 'https://www.youtube.com/c/x', undefined],
    ['https://www.youtube.com/channel/UC1/shorts', 'https://www.youtube.com/channel/UC1', 'shorts'],
    ['https://www.youtube.com/user/a/playlists', 'https://www.youtube.com/user/a', 'playlists'],
    ['https://www.youtube.com/@a/streams', 'https://www.youtube.com/@a', 'streams']
  ])('%s', (url, base, tab) => expect(channelRoot(url)).toEqual({ base, tab }))

  it('kanal olmayanlar', () => {
    for (const url of ['https://www.youtube.com/watch?v=abcdefg', 'https://www.youtube.com/@a/live', 'https://vimeo.com/@a', 'https://www.youtube.com/playlist?list=PL1']) {
      expect(channelRoot(url)).toBeNull()
    }
  })

  it('kök sekmeye indirilmez', () => {
    expect(normalizeUrl('https://www.youtube.com/@NASA/featured?si=1').url).toBe('https://www.youtube.com/@NASA')
    expect(normalizeUrl('https://www.youtube.com/@NASA/shorts').url).toBe('https://www.youtube.com/@NASA/shorts')
  })
})

const BASE = 'https://www.youtube.com/@a'
const raw = (id: string, extra: RawInfo = {}): RawInfo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...extra })
const tabs: Partial<Record<Section, RawInfo[] | Error>> = {
  videos: [raw('vid0001', { view_count: 5, timestamp: 100 })],
  shorts: new EngineError('unknown', 'ERROR: [youtube:tab] @a: This channel does not have a shorts tab'),
  streams: new EngineError('network', 'timed out'),
  playlists: [{ id: 'PL9', url: 'https://www.youtube.com/playlist?list=PL9', title: 'Liste', channel: 'Playlist', playlist_count: 7 }]
}
const fetchTab = async (url: string) => {
  const found = tabs[url.slice(BASE.length + 1) as Section]!
  if (found instanceof Error) throw found
  return parseInfo({ _type: 'playlist', title: 'A - Tab', channel: 'A', entries: found }, url, (u) => u)
}

describe('kanal sekmeleri', () => {
  it('bölümler etiketlenir; olmayan ve hata veren sekme kanalı düşürmez', async () => {
    const parsed = await listChannel(fetchTab, BASE, ['videos', 'shorts', 'streams', 'playlists'])
    const analysis = parsed.analysis as CollectionAnalysis
    expect(analysis).toMatchObject({ url: BASE, title: 'A', kind: 'channel', sections: ['videos', 'playlists'] })
    expect(analysis.entries).toMatchObject([
      { id: 'vid0001', section: 'videos', views: 5, publishedAt: 100_000 },
      { id: 'PL9', section: 'playlists', count: 7 }
    ])
    expect(analysis.entries[1]!.author).toBeUndefined()
    expect(analysis.failedSections).toEqual(['streams'])
  })

  it('hepsi hata verirse ilk hata döner', async () => {
    await expect(listChannel(fetchTab, BASE, ['streams'])).rejects.toMatchObject({ code: 'network' })
  })
})

const entry = (id: string, section?: Section): CollectionEntry => ({ id, url: `https://e.com/${id}`, title: id, alreadyDownloaded: false, section })
const channel: CollectionAnalysis = {
  type: 'collection', url: BASE, site: 'youtube', title: 'A', kind: 'channel',
  entries: [entry('v1', 'videos'), entry('v2', 'videos'), entry('s1', 'shorts'), entry('p1', 'playlists')]
}
const chosen = (a: CollectionAnalysis, ids: string[] | null, sections?: Section[]) =>
  selectEntries(a, { entryIds: ids, sections }).map((s) => `${s.entry.id}:${s.position}/${s.size}`)

describe('seçim', () => {
  it('kanalda kimlik ve sekme yoksa yalnız videolar, videolar yoksa ilk sekme', () => {
    expect(chosen(channel, null)).toEqual(['v1:1/2', 'v2:2/2'])
    expect(chosen({ ...channel, entries: channel.entries.slice(2) }, null)).toEqual(['s1:1/1'])
  })

  it('sekmeler, kimlikler ve asıl sıra', () => {
    expect(chosen(channel, null, ['shorts', 'videos'])).toEqual(['v1:1/3', 'v2:2/3', 's1:3/3'])
    expect(chosen(channel, ['s1', 'v2'])).toEqual(['v2:2/3', 's1:3/3'])
    expect(chosen(channel, ['p1'])).toEqual(['p1:1/1'])
    expect(chosen({ ...channel, kind: 'playlist' }, null)).toHaveLength(4)
  })

  it('numara liste boyuna göre sıfırla dolar', () => {
    expect([numberPrefix(1, 5), numberPrefix(7, 120), numberPrefix(1200, 5000)]).toEqual(['01', '007', '1200'])
  })
})

describe('albüm', () => {
  it('ad ve albüm sanatçısı', () => {
    expect(albumTitle('Album - Abbey Road')).toBe('Abbey Road')
    expect(albumArtist(['Queen - Topic', 'Queen'])).toBe('Queen')
    expect(albumArtist(['A', 'B'])).toBe('Various Artists')
    expect(albumArtist([undefined], 'Liste Sahibi')).toBe('Liste Sahibi')
  })

  it('yt-dlp ppa tırnaklaması', () => {
    expect(shlexQuote(`O'Brien "x"`)).toBe(`'O'"'"'Brien "x"'`)
    const args = albumArgs({ title: "Rock 'n' Roll", track: 3, total: 12, artist: 'A' }, true)
    expect(args.join('\n')).toContain("-metadata 'track=3/12'")
    expect(args.join('\n')).toContain("crop=")
    expect(albumArgs({ title: 'x', track: 1, total: 1 }, false).join(' ')).not.toContain('crop')
  })

  it('m3u8 liste sırasıyla, göreli yollarla yazılır; yabancı dosya ezilmez', () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'Albüm.m3u8'), '#EXTM3U\nbenim.mp3\n')
    const tracks = [
      { order: 1, file: join(dir, '#1 şarkı.mp3'), duration: 61.4, title: 'A - #1\nşarkı' },
      { order: 2, file: join(dir, '02 iki.mp3'), title: 'iki' }
    ]
    const path = writeM3u8(dir, 'Albüm', 'g1', tracks)!
    expect(path).toBe(join(dir, 'Albüm (2).m3u8'))
    expect(readFileSync(path, 'utf8')).toBe('#EXTM3U\n#VIDEOFLY:g1\n#VFTRACK:1\n#EXTINF:61,A - #1 şarkı\n./#1 şarkı.mp3\n#VFTRACK:2\n#EXTINF:-1,iki\n02 iki.mp3\n')
    expect(writeM3u8(dir, 'Albüm', 'g1', tracks.slice(1))).toBe(path)
    // Listeden kaldırılan ama dosyası duran parça kalır.
    writeFileSync(tracks[0]!.file, 'x')
    writeM3u8(dir, 'Albüm', 'g1', tracks)
    writeM3u8(dir, 'Albüm', 'g1', tracks.slice(1))
    expect(readFileSync(path, 'utf8')).toContain('./#1 şarkı.mp3')
    rmSync(tracks[0]!.file)
    expect(readFileSync(join(dir, 'Albüm.m3u8'), 'utf8')).toBe('#EXTM3U\nbenim.mp3\n')
    expect(writeM3u8(dir, 'Albüm', 'g1', [])).toBeNull()
    expect(() => readFileSync(path)).toThrow()
  })
})
