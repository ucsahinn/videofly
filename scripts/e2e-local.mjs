// Derlenmiş uygulamayı internetsiz, yerel bir sunucudan gerçek dosya indirerek sınar: ad kalıbı, FLAC, MKV, geçmiş,
// sıra, iş bitince geri sayımı ve düzeltilmiş altyazıyla düzenleme. Önce: npm run engines && npm run build
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createReadStream, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const ffmpeg = join(root, 'resources', 'bin', 'ffmpeg.exe')
const base = await mkdtemp(join(tmpdir(), 'videofly-local-'))
const userData = join(base, 'profil')
const folder = join(base, 'indirilen')
await mkdir(userData)
await writeFile(join(userData, 'state.json'), JSON.stringify({
  version: 1,
  settings: { language: 'tr', folder, autoUpdateEngine: false, autoUpdateApp: false, notifications: false, fileName: 'date', concurrent: 1 }
}))

// Mono ve sessiz başlangıç: düzenleme bu kaynakta takılıyordu.
const clip = join(base, 'kaynak.mp4')
execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6',
  '-af', "volume=0:enable='lt(t,2)'", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip])
/** Kapalıyken "bekle" ile başlayan dosyaların yalnız başı gönderilir: incelenir ama inmez. */
let open = false
const server = http.createServer(async (req, res) => {
  res.setHeader('content-type', 'video/mp4')
  res.setHeader('content-length', statSync(clip).size)
  res.setHeader('last-modified', 'Sun, 31 May 2026 12:00:00 GMT')
  if (req.method === 'HEAD') return res.end()
  if (req.url.startsWith('/bekle') && !open) {
    for await (const part of createReadStream(clip, { end: 65_535 })) res.write(part)
    while (!open && !res.destroyed) await sleep(50)
    return createReadStream(clip, { start: 65_536 }).pipe(res)
  }
  createReadStream(clip).pipe(res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const host = `http://127.0.0.1:${server.address().port}`

const app = await _electron.launch(process.env.APP
  ? { executablePath: resolve(process.env.APP), env: { ...process.env, VIDEOFLY_USER_DATA: userData } }
  : { args: [root], env: { ...process.env, VIDEOFLY_USER_DATA: userData } })
let failed = false
try {
  const page = await app.firstWindow()
  await page.waitForFunction(() => !!window.videofly)
  await page.evaluate(() => {
    window.olaylar = []
    window.videofly.onEvent((e) => window.olaylar.push(e))
  })
  const api = (name, ...args) => page.evaluate(([n, a]) => window.videofly[n](...a), [name, args])
  const snapshot = () => api('snapshot')
  const item = async (id) => (await snapshot()).downloads.find((d) => d.id === id)
  const until = async (what, done, ms = 60_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const value = await done()
      if (value) return value
    }
    throw new Error(`zaman doldu: ${what}`)
  }
  const finished = (id) => until(`indirme ${id}`, async () => {
    const d = await item(id)
    assert.notEqual(d?.status, 'error', JSON.stringify(d?.error))
    return d?.status === 'done' && d
  })
  const probe = (file) => spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr
  const ok = (text) => console.log(`tamam  ${text}`)
  await until('motor', async () => (await snapshot()).engine.ready)
  const { preset } = (await snapshot()).settings

  const add = async (path, extra = {}) => (await api('add', { text: `${host}/${path}`, ...extra })).added[0]
  const mkv = await finished(await add('film.mp4', { preset: { ...preset, compat: 'max', container: 'mkv' } }))
  assert.match(basename(mkv.filePath), /^2026-05-31 film.*\.mkv$/)
  assert.match(probe(mkv.filePath), /matroska[\s\S]*h264[\s\S]*aac/)
  ok(`MKV ve tarihli ad: ${basename(mkv.filePath)}`)

  const flac = await finished(await add('ses.mp4', { preset: { ...preset, kind: 'audio', audioFormat: 'flac' } }))
  assert.match(flac.filePath, /\.flac$/)
  assert.match(probe(flac.filePath), /Audio: flac/)
  ok('FLAC')

  await api('remove', [flac.id], false)
  await api('remove', [mkv.id], false)
  const again = await api('add', { text: `${host}/film.mp4` })
  assert.equal(again.added.length, 0)
  assert.equal(again.seen?.length, 1)
  ok('listeden kalkan video hatırlanıyor')
  const copy = await finished(await add('film.mp4', { allowDuplicate: true, preset: { ...preset, compat: 'universal' } }))
  ok('yine de indir')

  const words = [{ start: 0.5, end: 1.4, text: 'Düzeltilmiş' }, { start: 1.5, end: 2.4, text: 'altyazı' }]
  const edit = await api('edit', { id: copy.id, vertical: { mode: 'crop', position: 0.5, shape: '1:1' }, burnSubtitles: true, words, headline: 'Açılış', output: 'mp4' })
  assert.ok(edit.ok, JSON.stringify(edit))
  const job = await until('düzenleme', () => page.evaluate((id) => window.olaylar.findLast((e) => e.type === 'edit' && e.job.id === id && e.job.status !== 'running')?.job, edit.value.id))
  assert.equal(job.status, 'done', JSON.stringify(job.error))
  assert.match(probe(job.filePath), /1080x1080/)
  ok(`1:1 düzenleme, düzeltilmiş altyazı ve açılış yazısı: ${basename(job.filePath)}`)

  // Boş işte seçilemez.
  assert.equal((await api('setAfterQueue', 'sleep')).ok, false)
  const first = await add('bekle1.mp4')
  await until('ilk indirme', async () => (await item(first)).status === 'downloading')
  const [second, third] = [await add('bekle2.mp4'), await add('bekle3.mp4')]
  await until('bekleyenler', async () => (await item(second)).status === 'queued' && (await item(third)).status === 'queued')
  await api('reorder', [third], second)
  const order = (await snapshot()).downloads.map((d) => d.id).filter((id) => [first, second, third].includes(id))
  const systemRoot = await app.evaluate(() => process.env.SystemRoot)
  assert.ok((await api('setAfterQueue', 'sleep')).ok)
  open = true
  for (const id of [first, second, third]) await finished(id)
  const done = (await snapshot()).downloads.filter((d) => [first, second, third].includes(d.id)).sort((a, b) => a.finishedAt - b.finishedAt).map((d) => d.id)
  console.log('       liste', order.map((id) => [first, second, third].indexOf(id) + 1).join(','), '- bitiş', done.map((id) => [first, second, third].indexOf(id) + 1).join(','))
  assert.ok(done.indexOf(third) < done.indexOf(second), 'öne alınan önce inmedi')
  ok('sıra değişti')
  // Bir şey ters giderse bile bilgisayar uyumasın: komutun yolu bundan sonra yoktur.
  await app.evaluate(() => void (process.env.SystemRoot = 'C:\\yok'))
  await until('geri sayım', () => page.evaluate(() => window.olaylar.some((e) => e.type === 'after-queue' && e.after.at)), 10_000)
  assert.deepEqual((await api('setAfterQueue', 'none')).value, { action: 'none' })
  await app.evaluate((_e, value) => void (process.env.SystemRoot = value), systemRoot)
  ok('geri sayım başladı ve durduruldu')
  assert.ok((await api('clearHistory')) > 0)
  ok('geçmiş temizlendi')
} catch (e) {
  failed = true
  console.error(e)
} finally {
  await app.close().catch(() => undefined)
  server.close()
  server.closeAllConnections()
  await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => undefined)
}
console.log(failed ? 'BAŞARISIZ' : 'HEPSİ TAMAM')
process.exit(failed ? 1 : 0)
