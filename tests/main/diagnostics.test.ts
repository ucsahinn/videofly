import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Diagnostic, EngineStatus } from '@shared/types'
import { exportData, importData } from '../../src/main/data'
import { createDiagnostics, type DiagnosticsDeps } from '../../src/main/diagnostics'
import { scrub } from '../../src/main/lib/scrub'
import { clearLogs, createLogger, readLogs } from '../../src/main/log'
import { buildReport, LOG_LINES, reportName } from '../../src/main/report'
import { applySettings, defaultSettings } from '../../src/main/settings'
import { record, setup, tempDir } from './helpers'

const engine: EngineStatus = { ready: true, updating: false, ytdlp: '2026.12.12', ffmpeg: '9.1', deno: '2.9.10' }
const gb = 1024 ** 3

function run(patch: Partial<DiagnosticsDeps> = {}) {
  const folder = tempDir()
  const emitted: Diagnostic[] = []
  const urls: string[] = []
  const diagnose = createDiagnostics({
    engine: async () => engine, ffprobe: async () => undefined, folder: () => folder, language: () => 'tr', proxy: () => '',
    head: async (url) => (urls.push(url), 204), newer: async () => undefined, version: '1.0.0',
    emit: (d) => emitted.push(d), freeBytes: async () => 212 * gb, ...patch
  })
  return { diagnose, folder, emitted, urls }
}
const by = (results: Diagnostic[]) => Object.fromEntries(results.map((d) => [d.id, d]))

describe('tanılama', () => {
  it('her denetim sonuç verdikçe bildirilir; geçici dosya kalmaz; vekil yoksa satırı yok', async () => {
    const { diagnose, folder, emitted, urls } = run()
    const results = await diagnose()
    expect(results.map((d) => d.id)).toEqual(['engine', 'folder', 'disk', 'internet', 'youtube', 'update'])
    expect(results.every((d) => d.status === 'ok')).toBe(true)
    expect(emitted).toHaveLength(6)
    expect(by(results).disk!.detail).toBe('212 GB boş')
    expect(readdirSync(folder)).toEqual([])
    expect(urls).toContain('https://www.youtube.com/generate_204')
  })

  it('disk eşikleri, yazılamayan klasör, yeni sürüm ve ağ hatası', async () => {
    const file = join(tempDir(), 'dosya')
    writeFileSync(file, 'x')
    const bad = by(await run({ folder: () => file, freeBytes: async () => gb / 4, newer: async () => '1.1.0', head: async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED') } }).diagnose())
    expect(bad.folder).toMatchObject({ status: 'fail', code: 'file_access' })
    expect(bad.disk).toMatchObject({ status: 'fail', code: 'disk_full' })
    expect(bad.internet).toMatchObject({ status: 'fail', code: 'network' })
    expect(bad.youtube).toMatchObject({ status: 'fail', code: 'network' })
    expect(bad.update).toMatchObject({ status: 'warn', detail: '1.1.0' })
    expect(by(await run({ freeBytes: async () => 3 * gb }).diagnose()).disk!.status).toBe('warn')
  })

  it('yanıt vermeyen denetim süre sınırında biter; vekil adresi gösterilmez', async () => {
    const hang = () => new Promise<never>(() => undefined)
    const results = by(await run({ engine: hang, proxy: () => 'socks5://kullanici:gizli@10.1.2.3:1080', newer: hang, timeoutMs: 30 }).diagnose())
    expect(results.engine).toMatchObject({ status: 'warn', code: 'engine_missing' })
    expect(results.update).toMatchObject({ status: 'warn', code: 'network' })
    expect(results.proxy!.status).toBe('ok')
    expect(results.proxy!.detail).toMatch(/^socks5, \d+ ms$/)
  })
})

const HOSTILE = [
  "ERROR: unable to open 'C:\\Users\\Ayşe Yılmaz\\Videos\\Gizli Başlık's Videosu [dQw4w9WgXcQ].mp4'",
  'at main (C:\\Users\\Ayşe Yılmaz\\AppData\\Local\\Programs\\videofly\\resources\\app.asar\\out\\main\\index.js:12:3)',
  '[download] Destination: D:\\Arşiv\\Gizli Başlık.f137.mp4',
  'indirme https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123 başarısız',
  'https://www.instagram.com/gizlikisi/reel/AbC123/ olmadı; youtu.be/dQw4w9WgXcQ',
  'ERROR: [youtube] dQw4w9WgXcQ: Video unavailable',
  'ERROR: [twitter] 1234567890: NSFW tweet requires authentication',
  'vekil http://proxyuser:p@ss%3Aw0rd@proxy.sirket.local:8080 reddetti',
  "NewConnectionError: HTTPConnectionPool(host='proxy.sirket.local', port=8080) ECONNREFUSED 10.20.30.40:8080",
  'Cookie: SID=abcdef123; HSID=qwerty987',
  'Authorization: Bearer eyJhbGciOi.payload.sig',
  '{"access_token": "Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyMTIz"}',
  '.youtube.com\tTRUE\t/\tTRUE\t1999999999\t__Secure-3PSID\tsupersecretvalue',
  'kullanıcı AYSE-PC üzerinde ayse@example.com ve @gizlikanal',
  'dosya \\\\sunucu\\paylasim\\ayse\\video.mp4 ve /c/Users/Ayşe Yılmaz/x',
  'file:///C:/Users/Ay%C5%9Fe%20Y%C4%B1lmaz/AppData/x.html yüklenemedi',
  "https://site.example/it's-gizli-ad/video olmadı",
  'WARNING: skipping cookie file entry: .x.com\\tTRUE\\t/\\tTRUE\\t0\\tauth_token\\tkisacerez',
  'açılamadı \\\\Şirket\\ortakdizin\\a.mp4',
  'ERROR: [generic] kimlik:parca99: olmadı',
  'https://ayse.ornekblog.com/a reddedildi',
  "HTTPSConnection: Failed to resolve 'eski.vekilim.net' ([Errno 11001] getaddrinfo failed)"
]
const LEAKS = [
  'Ayşe', 'Yılmaz', 'Gizli Başlık', 'Videosu', 'Arşiv', 'dQw4w9WgXcQ', 'PL123', 'gizlikisi', 'AbC123', '1234567890',
  'proxyuser', 'w0rd', 'proxy.sirket', '10.20.30.40', 'abcdef123', 'qwerty987', 'eyJhbGci', 'Zm9vYmFy', 'supersecretvalue',
  'AYSE-PC', 'ayse@', 'gizlikanal', 'paylasim', 'Ay%C5%9Fe',
  'gizli-ad', 'kisacerez', 'ortakdizin', 'parca99', 'ornekblog', 'vekilim'
]

describe('rapor temizliği', () => {
  const report = (language: 'tr' | 'en' = 'tr') => {
    const { store } = setup()
    store.state.settings.language = language
    store.state.settings.proxy = 'http://proxyuser:p%40ss%3Aw0rd@proxy.sirket.local:8080'
    store.state.downloads = [
      record({ title: 'Gizli Başlık', author: 'Yılmaz Ailesi' }),
      record({ id: 'b', status: 'error', error: { code: 'network', detail: 'C:\\Users\\Ayşe Yılmaz' } })
    ]
    return buildReport({
      state: store.state, engine, accounts: 2, appVersion: '1.0.0', electron: '45.0.0', windows: '10.0.26300',
      diagnostics: [{ id: 'disk', status: 'ok', detail: '212 GB boş' }], logs: HOSTILE, defaultFolder: 'x',
      identity: ['C:\\Users\\Ayşe Yılmaz', 'Ayşe Yılmaz', 'AYSE-PC']
    })
  }

  it('düşmanca örneklerden hiçbir kişisel bilgi geçmez', () => {
    const text = report()
    for (const leak of LEAKS) expect(text, leak).not.toContain(leak)
  })

  it('uzun listede de çabuk hazırlanır', () => {
    const { store } = setup()
    store.state.downloads = Array.from({ length: 5000 }, (_, i) => record({ id: `d${i}`, title: `Uzunca bir video başlığı numara ${i}` }))
    const started = performance.now()
    buildReport({
      state: store.state, engine, accounts: 0, appVersion: '1.0.0', electron: '45.0.0', windows: '10.0.26300', diagnostics: [],
      logs: Array.from({ length: LOG_LINES }, () => 'youtube a1b2: network HTTP Error 403: Forbidden '.repeat(4)), defaultFolder: 'x', identity: []
    })
    const ms = performance.now() - started
    expect(ms).toBeLessThan(5000)
  })

  it('işe yarar bilgi kalır', () => {
    const text = report()
    expect(text).toContain('hiçbir yere kendiliğinden gönderilmez')
    expect(text).toContain('done=1, error=1')
    expect(text).toContain('network=1')
    expect(text).toContain('bağlı hesap: 2')
    expect(text).toContain('Windows: 10.0.26300')
    expect(text).toContain('disk: ok - 212 GB boş')
    expect(text).toContain('[youtube]')
    expect(text).toContain('[instagram]')
    expect(text).toContain('app:/out\\main\\index.js:12:3')
    expect(text).toContain('Video unavailable')
    expect(report('en')).toContain('never sent automatically')
    expect(reportName(new Date(2026, 0, 5))).toBe('videofly-tanilama-2026-01-05.txt')
  })
})

describe('günlük', () => {
  it('yazarken de bağlantı, yol ve çerez bırakmaz; döner, okunur, silinir', () => {
    const file = join(tempDir(), 'logs', 'main.log')
    const log = createLogger(file)
    log(HOSTILE.join('\n'))
    const written = readFileSync(file, 'utf8')
    for (const leak of ['dQw4w9WgXcQ', 'Gizli Başlık', 'Ayşe', 'abcdef123', 'w0rd', 'supersecretvalue', 'PL123']) expect(written, leak).not.toContain(leak)
    writeFileSync(file, 'eski satır\n'.repeat(100_000))
    log('yeni')
    expect(readdirSync(join(file, '..')).sort()).toEqual(['main.log', 'main.log.1'])
    const lines = readLogs(file, LOG_LINES)
    expect(lines).toHaveLength(LOG_LINES)
    expect(lines.at(-1)).toContain('yeni')
    clearLogs(file)
    expect(readLogs(file, LOG_LINES)).toEqual([])
    clearLogs(file)
  })

  it('sıradan iletiler olduğu gibi kalır', () => {
    for (const line of ['başladı: Videofly 1.0.0, Electron 45.8.2, Windows 10.0.26300', 'yt-dlp indirildi: 2026.12.12', 'youtube a1b2: network HTTP Error 403: Forbidden']) {
      expect(scrub(line)).toBe(line)
    }
  })
})

describe('autoUpdateApp', () => {
  it('varsayılan açık; yalnız mantıksal değer alır; yedekten değişmez', async () => {
    const defaults = defaultSettings('C:\\v', 'tr')
    expect(defaults.autoUpdateApp).toBe(true)
    expect(applySettings(defaults, { autoUpdateApp: 'no' }).autoUpdateApp).toBe(true)
    const { store, queue } = setup()
    store.state.settings.autoUpdateApp = false
    const file = join(tempDir(), 'yedek.json')
    await exportData(store, 'backup', file)
    store.state.settings.autoUpdateApp = true
    await importData({ store, queue, emit: () => undefined, updateSettings: (patch) => (store.state.settings = applySettings(store.state.settings, patch)) }, file)
    expect(store.state.settings.autoUpdateApp).toBe(true)
  })
})

describe('henüz oluşmamış indirme klasörü', () => {
  it('üst klasöre yazılabiliyorsa sorun sayılmaz', async () => {
    const missing = join(tempDir(), 'Videofly')
    const results = await run({ folder: () => missing }).diagnose()
    expect(results.find((d) => d.id === 'folder')).toMatchObject({ status: 'ok' })
  })
})
