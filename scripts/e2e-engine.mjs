// Derlenmiş uygulamayı gerçek ağla uçtan uca sınar. Geçici profil ve klasör kullanır, sonunda siler.
// Önce: npm run engines && npm run build
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const bin = join(root, 'resources', 'bin')
const base = await mkdtemp(join(tmpdir(), 'videofly-e2e-'))
const userData = join(base, 'profil')
const folder = join(base, 'indirilen')
await mkdir(userData)
await writeFile(join(userData, 'state.json'), JSON.stringify({
  version: 1,
  settings: { language: 'tr', folder, autoUpdateEngine: false, notifications: false, subfolderPerCollection: true }
}))

const YT = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const X = 'https://x.com/NASA/status/1902118174591521056'
const INSTA = 'https://www.instagram.com/reel/C8qKqMbOEpS/'
const LIST = 'https://www.youtube.com/playlist?list=PLbpi6ZahtOH6Blw3RGYpWkSByi_T7Rygb'

let app
let page
const consoleErrors = []
const results = []

async function launch() {
  app = await _electron.launch({ args: [root], env: { ...process.env, VIDEOFLY_USER_DATA: userData } })
  page = await app.firstWindow()
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
  await page.waitForFunction(() => !!window.videofly)
  await until(async () => (await snapshot()).engine.ready, 60_000, 'motor hazır değil')
}

const api = (name, ...args) => page.evaluate(([n, a]) => window.videofly[n](...a), [name, args])
const snapshot = () => api('snapshot')
const item = async (id) => (await snapshot()).downloads.find((d) => d.id === id)

async function until(check, timeout, label) {
  const end = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`zaman aşımı: ${label}`)
    await sleep(250)
  }
}

async function finished(id, timeout = 420_000, wanted = 'done') {
  const d = await until(async () => {
    const d = await item(id)
    return d && ['done', 'error', wanted].includes(d.status) ? d : null
  }, timeout, `${id} -> ${wanted}`)
  if (d.status !== wanted) throw new Error(`beklenen ${wanted}, gelen ${d.status} ${JSON.stringify(d.error)}`)
  return d
}

const preset = async (patch = {}) => ({ ...(await snapshot()).settings.preset, ...patch })

async function addOne(req) {
  const r = await api('add', req)
  if (r.added.length !== 1) throw new Error(`add: ${JSON.stringify(r)}`)
  return r.added[0]
}

function ffprobe(file) {
  const out = execFileSync(join(bin, 'ffprobe.exe'), ['-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,width,height,avg_frame_rate:stream_disposition=attached_pic:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  const data = JSON.parse(out)
  const v = data.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = data.streams.find((s) => s.codec_type === 'audio')
  const [n, den] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number)
  return { width: v?.width, height: v?.height, fps: v ? Math.round(n / den) : undefined, vcodec: v?.codec_name, acodec: a?.codec_name, duration: Number(data.format.duration), ext: extname(file) }
}

const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}

/** Yalnız bu projenin motor klasöründen başlamış süreçler. */
function engineProcesses() {
  const script = `Get-Process yt-dlp,ffmpeg,ffprobe,deno -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${bin}\\*' } | ForEach-Object { $_.Id }; exit 0`
  return execFileSync('pwsh', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).split(/\s+/).filter(Boolean)
}

const only = process.argv.slice(2)
async function test(name, fn) {
  if (only.length && !only.includes(name)) return
  const start = Date.now()
  try {
    const detail = await fn()
    results.push([name, true])
    console.log(`GEÇTİ  ${name} (${Math.round((Date.now() - start) / 1000)}s) ${JSON.stringify(detail ?? {})}`)
  } catch (e) {
    results.push([name, false])
    console.log(`KALDI  ${name} (${Math.round((Date.now() - start) / 1000)}s) ${e.message}`)
  }
}

try {
  await launch()

  await test('motor', async () => {
    const { engine } = await snapshot()
    const update = await api('updateEngine')
    expect(update.ok, JSON.stringify(update))
    return { ytdlp: engine.ytdlp, ffmpeg: engine.ffmpeg, deno: engine.deno, guncellemeDenetimi: update.ok }
  })

  await test('analiz', async () => {
    const r = await api('analyze', `${YT}&list=PLbpi6ZahtOH6Blw3RGYpWkSByi_T7Rygb`)
    expect(r.ok && r.value.type === 'video', JSON.stringify(r).slice(0, 300))
    const top = r.value.videoOptions[0]
    expect(top.height === 2160 && top.fps === 60, JSON.stringify(top))
    expect(r.value.listUrl?.includes('playlist?list='), 'listUrl yok')
    const loaded = await page.evaluate((src) => new Promise((done) => {
      const img = new Image()
      img.onload = () => done(img.naturalWidth)
      img.onerror = () => done(0)
      img.src = src
    }), r.value.thumb)
    expect(loaded > 0, 'vf-thumb görseli yüklenmedi')
    return { top, thumbGenislik: loaded }
  })

  await test('youtube-best', async () => {
    await page.evaluate(() => {
      window.__events = []
      window.videofly.onEvent((e) => e.type === 'download' && window.__events.push([e.item.id, e.item.status, e.item.progress, Date.now()]))
    })
    const id = await addOne({ text: YT, clip: { start: 0, end: 6 }, preset: await preset({ quality: 'best', compat: 'max' }) })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(probe.height === 2160 && probe.width === 3840 && probe.fps === 60, JSON.stringify(probe))
    expect(Math.abs(probe.duration - 6) < 0.5, `süre ${probe.duration}`)
    const events = (await page.evaluate(() => window.__events)).filter((e) => e[0] === id)
    const progress = events.map((e) => e[2]).filter((p) => p !== null)
    expect(progress.every((p, i) => i === 0 || p >= progress[i - 1]), 'ilerleme geri gitti')
    expect(d.media.height === 2160, 'media boş')
    return { ...probe, media: d.media, dosya: d.filePath.slice(folder.length + 1), olay: events.length }
  })

  await test('youtube-universal', async () => {
    const id = await addOne({ text: YT, clip: { start: 0, end: 6 }, preset: await preset({ compat: 'universal' }) })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(probe.vcodec === 'h264' && probe.acodec === 'aac' && probe.ext === '.mp4', JSON.stringify(probe))
    return { ...probe, dosya: d.filePath.slice(folder.length + 1) }
  })

  await test('x', async () => {
    const id = await addOne({ text: X })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(probe.width === 1280 && probe.height === 720 && probe.ext === '.mp4', JSON.stringify(probe))
    expect(!/https?:|t\.co/.test(d.title), `başlık: ${d.title}`)
    const again = await api('add', { text: X })
    expect(again.duplicates.length === 1, 'kopya uyarısı yok')
    return { ...probe, title: d.title, dosya: d.filePath.slice(folder.length + 1) }
  })

  await test('ses-mp3', async () => {
    const id = await addOne({ text: X, preset: await preset({ kind: 'audio', audioFormat: 'mp3' }) })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(probe.acodec === 'mp3' && probe.ext === '.mp3' && !probe.width, JSON.stringify(probe))
    return probe
  })

  await test('ses-ozgun', async () => {
    const id = await addOne({ text: YT, clip: { start: 0, end: 6 }, preset: await preset({ kind: 'audio', audioFormat: 'original' }) })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(['opus', 'aac'].includes(probe.acodec) && !probe.width, JSON.stringify(probe))
    return probe
  })

  await test('playlist-secim', async () => {
    const id = await addOne({ text: LIST, preset: await preset({ quality: 360 }) })
    const choose = await finished(id, 120_000, 'choose')
    const collection = await api('collection', id)
    expect(collection.ok && collection.value.entries.length === choose.collection.count, 'liste')
    const shortest = [...collection.value.entries].filter((e) => e.duration).sort((a, b) => a.duration - b.duration)[0]
    const chosen = await api('chooseEntries', id, [shortest.id])
    expect(chosen.ok && chosen.value.added.length === 1, JSON.stringify(chosen))
    expect(!(await item(id)), 'choose satırı kalmış')
    const d = await finished(chosen.value.added[0])
    return { count: choose.collection.count, secilen: shortest.duration, ...ffprobe(d.filePath), dosya: d.filePath.slice(folder.length + 1) }
  })

  await test('altyazi-gorsel', async () => {
    const subtitles = { enabled: true, langs: ['en'], auto: false, embed: false }
    const id = await addOne({ text: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', preset: await preset({ subtitles, saveThumbnail: true }) })
    const d = await finished(id)
    const stem = d.filePath.slice(0, -extname(d.filePath).length)
    const sidecars = (await readdir(folder)).filter((f) => join(folder, f).startsWith(`${stem}.`))
    expect(sidecars.some((f) => f.endsWith('.srt')) && sidecars.some((f) => f.endsWith('.jpg')), JSON.stringify(sidecars))
    await api('remove', [id], true)
    expect((await readdir(folder)).every((f) => !join(folder, f).startsWith(`${stem}.`)), 'deleteFiles yan dosya bıraktı')
    const embedded = await finished(await addOne({ text: d.url, preset: await preset({ subtitles: { ...subtitles, embed: true } }) }))
    const streams = execFileSync(join(bin, 'ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', embedded.filePath], { encoding: 'utf8' })
    expect(streams.includes('subtitle'), streams)
    return { yanDosyalar: sidecars, gomuluAkislar: streams.split(/\s+/).filter(Boolean) }
  })

  await test('duraklat-surdur', async () => {
    await api('updateSettings', { speedLimitKBps: 1200 })
    const id = await addOne({ text: YT, allowDuplicate: true, preset: await preset({ quality: 360, compat: 'universal' }) })
    await until(async () => (await item(id))?.progress > 0.15, 120_000, 'ilerleme')
    await api('pause', [id])
    const paused = await item(id)
    expect(paused.status === 'paused', paused.status)
    await sleep(1500)
    expect(engineProcesses().length === 0, `duraklatınca süreç kaldı: ${engineProcesses()}`)
    const work = join(folder, '.videofly-temp', id)
    const parts = (await readdir(work)).filter((f) => f.includes('.part'))
    expect(parts.length > 0, 'part dosyası yok')
    const partBytes = (await stat(join(work, parts[0]))).size

    await app.close()
    await launch()
    const restored = await item(id)
    expect(restored.status === 'paused', `yeniden açılışta ${restored.status}`)
    expect((await stat(join(work, parts[0]))).size === partBytes, 'part değişmiş')
    await api('resume', [id])
    const first = await until(async () => {
      const d = await item(id)
      return d.bytesDone > restored.bytesDone ? d : null
    }, 120_000, 'sürdürme')
    await api('updateSettings', { speedLimitKBps: 0 })
    const d = await finished(id)
    const probe = ffprobe(d.filePath)
    expect(probe.duration > 600 && probe.vcodec === 'h264', JSON.stringify(probe))
    expect(!existsSync(work), 'geçici klasör kaldı')
    return { duraklatma: paused.progress, partBytes, surdurunce: first.progress, ...probe }
  })

  await test('kaldirma', async () => {
    await api('updateSettings', { speedLimitKBps: 500 })
    const id = await addOne({ text: YT, allowDuplicate: true, preset: await preset({ quality: 480 }) })
    await until(async () => (await item(id))?.status === 'downloading', 120_000, 'indiriyor')
    await api('remove', [id], true)
    await api('updateSettings', { speedLimitKBps: 0 })
    await sleep(1500)
    expect(!(await item(id)), 'satır kaldı')
    expect(!existsSync(join(folder, '.videofly-temp', id)), 'geçici klasör kaldı')
    expect(engineProcesses().length === 0, 'süreç kaldı')
    return { silindi: true }
  })

  await test('instagram-girissiz', async () => {
    const id = await addOne({ text: INSTA })
    const d = await finished(id, 120_000, 'error')
    expect(d.error.code === 'login_required', JSON.stringify(d.error))
    return d.error
  })

  await test('arama-takip', async () => {
    const search = await api('search', 'big buck bunny')
    expect(search.ok && search.value.length > 3, JSON.stringify(search).slice(0, 200))
    const sub = await api('subscribe', { url: LIST, downloadLatest: 0 })
    expect(sub.ok, JSON.stringify(sub))
    await api('checkSubscriptions', sub.value.id)
    const s = (await snapshot()).subscriptions[0]
    expect(!s.error && !s.checking, JSON.stringify(s.error))
    await api('unsubscribe', sub.value.id)
    return { arama: search.value.length, takip: s.title }
  })

  await test('guvenlik-site-penceresi', async () => {
    const info = await page.evaluate(() => ({ url: location.href, node: typeof window.require + typeof window.process }))
    expect(info.url.startsWith('vf-app://'), info.url)
    expect(info.node === 'undefinedundefined', info.node)
    const bad = await api('updateSettings', { concurrent: 500, folder: 'goreli', proxy: 'file:///c:' })
    expect(bad.concurrent === 8 && bad.folder === folder && bad.proxy === '', JSON.stringify(bad))
    await api('openSite', 'vimeo')
    const agent = await app.evaluate(({ session }) => session.fromPartition('persist:accounts').getUserAgent())
    expect(/Chrome\//.test(agent) && !/Electron|videofly/i.test(agent), agent)
    const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({
      url: w.webContents.getURL().slice(0, 20), views: w.contentView.children.length
    })))
    const open = await windows()
    expect(open.length === 2, JSON.stringify(open))
    // Araç çubuğundaki adres alanı ve indirme düğmesi.
    await app.evaluate(async ({ BrowserWindow }) => {
      const site = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('data:'))
      await site.webContents.executeJavaScript(`document.querySelector('input').value='example.com';document.querySelector('form').requestSubmit()`)
    })
    const bar = (code) => app.evaluate(({ BrowserWindow }, js) =>
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('data:')).webContents.executeJavaScript(js), code)
    await until(async () => (await bar(`document.querySelector('input').value`)) === 'https://example.com/', 30_000, 'adres çubuğu')
    await bar(`document.getElementById('download').click()`)
    const added = await until(async () => (await snapshot()).downloads.find((d) => d.url === 'https://example.com/'), 30_000, 'indir düğmesi')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith('data:')).close())
    await api('remove', [added.id], false)
    const { accounts } = await snapshot()
    expect(accounts.every((a) => !a.connected), 'hesap bağlı görünüyor')
    return { pencereler: open }
  })
} finally {
  await app?.close().catch(() => undefined)
  await sleep(1500)
  const left = engineProcesses()
  results.push(['temizlik', left.length === 0])
  console.log(`${left.length ? 'KALDI' : 'GEÇTİ'}  temizlik (kalan süreç: ${left.length})`)
  console.log(`geçici çerez/PyInstaller dosyaları: ${await readdir(join(userData, 'tmp')).then((l) => l.length, () => 0)}`)
  console.log(`arayüz konsol hataları: ${consoleErrors.length} ${consoleErrors.slice(0, 5).join(' | ')}`)
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  console.log(`geçici veri silindi: ${!existsSync(base)}`)
}

const failed = results.filter(([, ok]) => !ok)
console.log(`SONUÇ ${results.length - failed.length}/${results.length}`)
process.exit(failed.length ? 1 : 0)
