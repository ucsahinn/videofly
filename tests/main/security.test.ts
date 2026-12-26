import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { netscapeForUrl } from '../../src/main/accounts/netscape'
import { moveOutputs } from '../../src/main/engine/download'
import { parseInfo } from '../../src/main/engine/info'
import { Engines } from '../../src/main/engine/paths'
import { isNewer, matureTag } from '../../src/main/engine/release'
import { PathGate } from '../../src/main/lib/folders'
import { sweep } from '../../src/main/lib/sweep'
import { isAuthDomain, isLocalHost, remoteAllowed } from '../../src/main/lib/urls'
import { defaultSettings } from '../../src/main/settings'
import { tempDir } from './helpers'

const jar: { domain: string; name: string; value: string }[] = []
const get = vi.fn(async (_filter: { url?: string }) => jar)
vi.mock('electron', () => ({ session: { fromPartition: () => ({ cookies: { get } }) } }))
const { Accounts } = await import('../../src/main/accounts/accounts')

const line = (domain: string, sub: string, secure = 'FALSE') => [domain, sub, '/', secure, '0', 'n', domain].join('\t')

describe('güvenlik denetimi', () => {
  it('YouTube bağlantısı kesilirken Google alan adları da sayılır', () => {
    for (const host of ['google.com', 'accounts.google.com', 'google.com.tr', 'google.de', 'google.co.uk', 'youtube.com']) {
      expect(isAuthDomain('youtube', host), host).toBe(true)
    }
    for (const host of ['notgoogle.com', 'google.com.evil.net', 'x.com']) expect(isAuthDomain('youtube', host), host).toBe(false)
    expect(isAuthDomain('x', 'api.twitter.com')).toBe(true)
    expect(isAuthDomain('facebook', 'messenger.com')).toBe(true)
    expect(isAuthDomain('vimeo', 'google.com')).toBe(false)
  })

  it('tanınmayan sitede çıplak son ek eşleşmez', () => {
    const file = [line('.example.com', 'TRUE'), line('a.github.io', 'FALSE'), line('.com', 'TRUE'), line('b.com', 'FALSE', 'TRUE')].join('\n')
    expect(netscapeForUrl(file, 'http://com/')).not.toContain('example.com')
    expect(netscapeForUrl(file, 'http://github.io/')).toBeNull()
    expect(netscapeForUrl(file, 'https://cdn.example.com/x')).toContain('.example.com')
    expect(netscapeForUrl(file, 'http://b.com/')).toBeNull()
    expect(netscapeForUrl(file, 'https://other.com/')).toBeNull()
  })

  it('tanınmayan sitede çerez cookies.get({url}) ile seçilir, Firefox yalnız tanınan sitede', async () => {
    const settings = { ...defaultSettings('C:\\v', 'tr'), cookieSource: 'firefox' as const }
    const accounts = new Accounts(tempDir(), () => settings, () => undefined)
    expect((await accounts.lease('https://blog.example.net/v')).args).toEqual([])
    expect(get).toHaveBeenLastCalledWith({ url: 'https://blog.example.net/v' })
    expect((await accounts.lease('https://vimeo.com/1')).args).toEqual(['--cookies-from-browser', 'firefox'])
  })

  it('uzak veriden gelen yerel adresler reddedilir', () => {
    for (const host of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.1.1', '[::1]', '[fe80::1]', '[fd00::1]', '[::ffff:7f00:1]', 'localhost', 'router', 'nas.local']) {
      expect(isLocalHost(host), host).toBe(true)
    }
    for (const host of ['8.8.8.8', 'youtube.com', '[2606:4700::1111]']) expect(isLocalHost(host), host).toBe(false)
    expect(remoteAllowed('http://2130706433/a', 'https://example.com/')).toBe(false)
    expect(remoteAllowed('http://192.168.1.5/a.mp4', 'http://192.168.1.5/feed')).toBe(true)
    const { analysis } = parseInfo(
      { _type: 'playlist', title: 'l', entries: [{ id: '1', url: 'http://127.0.0.1/a' }, { id: '2', url: 'https://example.org/b' }] },
      'https://example.com/list', (u) => u
    )
    expect(analysis.type === 'collection' && analysis.entries.map((e) => e.id)).toEqual(['2'])
  })

  it('arayüzden gelen yol: yalnız bilinen ya da seçilmiş', () => {
    const gate = new PathGate(() => ['C:\\Videolar', '\\\\nas\\kayitli'])
    expect(gate.allows('c:\\videolar')).toBe(true)
    expect(gate.allows('\\\\nas\\kayitli')).toBe(true)
    expect(gate.allows('\\\\kotu\\pay')).toBe(false)
    expect(gate.allows('C:\\Windows')).toBe(false)
    expect(gate.strip({ folder: 'C:\\Windows', theme: 'dark' }, 'folder')).toEqual({ theme: 'dark' })
    gate.pick('\\\\nas\\secilen')
    expect(gate.allows('\\\\nas\\secilen')).toBe(true)
  })

  it('izinli olmayan uzantı kullanıcı klasörüne taşınmaz', () => {
    const dir = tempDir()
    const folder = tempDir()
    const files = [join(dir, '1.mp4'), join(dir, '2.exe')]
    for (const f of files) writeFileSync(f, 'x')
    expect(() => moveOutputs({ title: 't', preset: defaultSettings(folder, 'tr').preset, folder }, dir, [...files])).toThrow(/uzantı|dosya türü/)
    expect(existsSync(join(folder, 't (1).mp4'))).toBe(false)
  })

  it('süpürmede kilitli öğe diğerlerini durdurmaz', () => {
    const dir = tempDir()
    for (const name of ['a', 'b', 'c']) writeFileSync(join(dir, name), 'x')
    const tried: string[] = []
    sweep(dir, (path) => {
      tried.push(path)
      if (path.endsWith('a')) throw new Error('EBUSY')
    })
    expect(tried).toHaveLength(3)
  })

  it('birleşik akıştaki dil dublaj olarak sunulmaz', () => {
    const { analysis, originalLang } = parseInfo({
      id: 'v', title: 't', formats: [
        { format_id: '251', vcodec: 'none', acodec: 'opus', language: 'ru', language_preference: 10 },
        { format_id: '18', vcodec: 'avc1', acodec: 'mp4a', height: 360, language: 'en-US', language_preference: -1 }
      ]
    }, 'https://www.youtube.com/watch?v=aaaaaaa', (u) => u)
    expect(originalLang).toBe('ru')
    expect(analysis.type === 'video' && analysis.audioTracks).toEqual([])
  })

  it('motor ortamında eklentiler kapalı', () => {
    expect(new Engines({ user: 'u', bundled: 'b', temp: 't' }).env().YTDLP_NO_PLUGINS).toBe('1')
  })

  it('otomatik güncelleme iki günlük sürümü alır', () => {
    const now = Date.parse('2026-12-26T00:00:00Z')
    const list = [
      { tag_name: '2026.12.25', published_at: '2026-12-25T00:00:00Z' },
      { tag_name: '2026.12.20', published_at: '2026-12-20T00:00:00Z', prerelease: true },
      { tag_name: '2026.12.12', published_at: '2026-12-12T00:00:00Z' },
      { tag_name: '../x', published_at: '2020-01-01T00:00:00Z' }
    ]
    expect(matureTag(list, now)).toBe('2026.12.12')
    expect(isNewer('2026.12.12', '2026.12.25')).toBe(false)
    expect(isNewer('2026.12.12.1', '2026.12.12')).toBe(true)
  })
})
