// npm run build sonrasında, gerçek kullanıcı profiline girmeden pencere akışlarını denetle.
// SPEECH=<konuşma.wav> verilirse konuşmadan altyazı da gerçek whisper ile sınanır. APP=<Videofly.exe> paketlenmiş uygulamayı dener.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const dist = join(root, 'dist')
await mkdir(dist, { recursive: true })
const dir = await mkdtemp(join(dist, 'desktop-check-'))
const profile = join(dir, 'profile')
await mkdir(profile)
// Düzenle akışı için ağ gerektirmeyen, biten indirme gibi kaydedilmiş kısa video ve yanında altyazısı.
const bin = (name) => join(root, 'resources/bin', `${name}.exe`)
const downloads = join(dir, 'downloads')
await mkdir(downloads)
const source = join(downloads, 'Örnek ğşı.mp4')
const chapters = join(dir, 'chapters.txt')
await writeFile(chapters, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=3\ntitle=Giriş\n[CHAPTER]\nTIMEBASE=1/1\nSTART=3\nEND=6\ntitle=Son: bölüm?\n')
execFileSync(bin('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-i', chapters, '-map', '0:v', '-map', '1:a', '-map_metadata', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source])
await writeFile(join(downloads, 'Örnek ğşı.tr.srt'), '1\n00:00:00,000 --> 00:00:06,000\nÇığlık, şöför, İğde\n')
// Altyazısı olmayan konuşmalı video.
const spoken = join(downloads, 'Konuşma İş.mp4')
if (process.env.SPEECH) {
  execFileSync(bin('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30', '-i', process.env.SPEECH, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-shortest', spoken])
}
const preset = { kind: 'video', quality: '1080', compat: 'auto', audioFormat: 'mp3', subtitles: { enabled: false, langs: [], auto: false, embed: false }, audioLangs: [], embedMetadata: true, embedThumbnail: false, saveThumbnail: false, sponsorBlock: false }
await writeFile(join(profile, 'state.json'), JSON.stringify({
  version: 1,
  downloads: [{ id: 'ornek', url: 'https://vimeo.com/1', site: 'vimeo', title: 'Örnek ğşı', status: 'done', preset, progress: 1, filePath: source, folder: downloads, createdAt: 1, finishedAt: 2 },
    ...(process.env.SPEECH ? [{ id: 'konusma', url: 'https://vimeo.com/2', site: 'vimeo', title: 'Konuşma İş', status: 'done', preset, progress: 1, filePath: spoken, folder: downloads, createdAt: 0, finishedAt: 1 }] : [])],
  settings: {
    language: 'tr', theme: 'dark', folder: join(dir, 'downloads'), watchClipboard: false,
    autoUpdateEngine: false, autoUpdateApp: false, notifications: false, closeToTray: false
  }
}))
// "Dikey kes" zinciri gerçek indirme motoruyla, bu bilgisayardaki sunucudan sınanır.
const server = createServer((req, res) => {
  const { size } = statSync(source)
  const [, from = '0', to = ''] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '') ?? []
  const start = Number(from), end = to ? Math.min(Number(to), size - 1) : size - 1
  res.writeHead(req.headers.range ? 206 : 200, {
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(req.headers.range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
  })
  if (req.method === 'HEAD') res.end()
  else createReadStream(source, { start, end }).on('error', () => res.destroy()).pipe(res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const app = await _electron.launch({ ...(process.env.APP ? { executablePath: resolve(process.env.APP), args: [] } : { args: [root] }), env: { ...process.env, VIDEOFLY_USER_DATA: profile }, timeout: 35000 })
try {
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()) })
  const button = (name) => page.getByRole('button', { name, exact: true })
  // Sol menü: inen varken düğmenin adına sayı eklenir, başlığı değişmez.
  const menu = (name) => page.locator('.sidebar').getByTitle(name, { exact: true })
  const until = async (probe, what) => {
    for (let i = 0; i < 720; i++) {
      const value = await probe()
      if (value) return value
      await page.waitForTimeout(250)
    }
    assert.fail(what)
  }
  const shot = (name) => page.screenshot({ path: join(dir, name + '.png') })
  await button('Yapıştır ve indir').waitFor()
  await page.keyboard.press('Control+f')
  // Listede dosya varken Ctrl+F liste aramasını açar.
  await page.waitForSelector('.toolbar-search input:focus')
  await page.keyboard.press('Escape')
  await page.locator('#link-field').fill('https://vimeo.com/1234567')
  await button('İndir').waitFor()
  await page.locator('#link-field').press('Escape')
  await button('Yapıştır ve indir').waitFor()
  await shot('home')
  await button('Diğer işlemler').first().click()
  await page.getByRole('menuitem', { name: 'Düzenle', exact: true }).click()
  // Oynatıcı gerçek dosyayı vf-media üstünden çalar: süre ilerler, atlama yerini bulur.
  await page.waitForFunction(() => document.querySelector('.player video')?.readyState >= 2, undefined, { timeout: 20_000 })
  const clock = () => page.locator('.player video').evaluate((v) => v.currentTime)
  await page.locator('.player video').evaluate((v) => { v.currentTime = 4 })
  await page.waitForFunction(() => { const v = document.querySelector('.player video'); return !v.seeking && Math.abs(v.currentTime - 4) < 0.1 })
  const from = await clock()
  await page.locator('.player-play').click()
  await page.waitForFunction((t) => document.querySelector('.player video').currentTime > t + 0.3, from)
  await page.locator('.player-play').click()
  await page.locator('.tlx-strip:not([data-state])').waitFor({ timeout: 30_000 })
  await shot('player')
  // S çizginin olduğu yerden böler; kapatılan pencere parçaları unutmaz.
  await page.locator('#edit-tab-cut').focus()
  await page.keyboard.press('s')
  const cards = page.getByText(/^Parça [12]$/)
  await until(async () => (await cards.count()) === 2, 'parça kartları çıkmadı')
  await shot('parts')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await button('Diğer işlemler').first().click()
  await page.getByRole('menuitem', { name: 'Düzenle', exact: true }).click()
  await until(async () => (await cards.count()) === 2, 'parçalar saklanmadı')
  for (const left of [1, 0]) {
    await page.locator('.part-card').first().press('Delete')
    await until(async () => (await cards.count()) === left, 'parça silinmedi')
  }
  await page.locator('#edit-tab-shape').click()
  await page.getByLabel('Bulanık dolgu').check()
  await page.locator('#edit-tab-captions').click()
  await page.getByLabel('Altyazıyı görüntüye işle').check()
  await page.locator('#edit-tab-sound').click()
  await page.getByLabel('Ses düzeyini eşitle').check()
  await shot('edit')
  await button('Dosyayı oluştur').click()
  await page.getByText('Dosya hazır', { exact: true }).waitFor({ timeout: 60_000 })
  await shot('edit-done')
  const made = join(downloads, 'Örnek ğşı (dikey).mp4')
  assert.match(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', made], { encoding: 'utf8' }), /1080,1920/)
  execFileSync(bin('ffmpeg'), ['-v', 'error', '-ss', '3', '-i', made, '-frames:v', '1', '-vf', 'scale=360:-1', join(dir, 'kare.png')])

  // Yeni çağrılar gerçek ana süreçle.
  const call = (name, ...args) => page.evaluate(([n, a]) => window.videofly[n](...a), [name, args])
  const files = () => readdirSync(downloads, { recursive: true }).map(String)
  const hits = await call('searchSubtitles', 'IĞDE')
  assert.deepEqual(hits.value.map((h) => h.text), ['Çığlık, şöför, İğde'])
  assert.ok((await call('splitChapters', 'ornek', 'mp4')).ok)
  await until(() => files().some((f) => /bölümler\)[\\/]02 Son/.test(f)), 'bölümler oluşmadı')
  assert.ok((await call('saveIdea', { id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Örnek fikir' })).ok)
  await call('noteIdea', 'dQw4w9WgXcQ', 'Kısa giriş')
  assert.equal((await call('snapshot')).ideas[0].note, 'Kısa giriş')
  await call('add', {
    text: `http://127.0.0.1:${server.address().port}/klip.mp4`, clip: { start: 1, end: 4 },
    then: { output: 'mp4', vertical: { mode: 'blur', position: 0.5 }, burnSubtitles: true, loudness: true }
  })
  const clip = await until(async () => (await call('snapshot')).downloads.find((d) => !['ornek', 'konusma'].includes(d.id) && ['done', 'error'].includes(d.status) && !d.editPending), 'Dikey kes bitmedi')
  assert.equal(clip.status, 'done', JSON.stringify(clip.error))
  const vertical = files().find((f) => f.includes('klip') && f.includes('dikey'))
  assert.ok(vertical, files().join(', '))
  assert.match(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', join(downloads, vertical)], { encoding: 'utf8' }), /1080,1920/)
  // Parçalar verilen sırayla ayrı dosyalara, sonra kayıpsız tek dosyaya.
  const length = (f) => Number(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(downloads, f)], { encoding: 'utf8' }))
  const render = async (request, count) => {
    const before = new Set(files())
    const job = await call('edit', { id: 'ornek', output: 'mp4', ...request })
    assert.ok(job.ok, JSON.stringify(job))
    const fresh = () => files().filter((f) => !before.has(f) && f.endsWith('.mp4') && !f.includes('.vf-'))
    await until(() => fresh().length >= count && !files().some((f) => f.includes('.vf-')), 'parça dosyaları oluşmadı')
    return fresh().sort()
  }
  const parts = [{ start: 4, end: 6 }, { start: 0, end: 1 }]
  const apart = await render({ parts, separate: true }, 2)
  assert.deepEqual(apart.map((f) => Math.round(length(f))), [2, 1], apart.join(', '))
  const [whole] = await render({ parts, lossless: true }, 1)
  assert.ok(length(whole) > 2.5, `${whole}: ${length(whole)}`)
  // Saatli indirme saatinden önce başlamaz, saati gelince iner; verilen ad dosyaya yazılır.
  const startAt = Date.now() + 4000
  await call('add', { text: `http://127.0.0.1:${server.address().port}/saatli.mp4`, startAt, fileTitle: 'Gece videosu' })
  const timed = async () => (await call('snapshot')).downloads.find((d) => d.url.endsWith('/saatli.mp4'))
  await page.waitForTimeout(1500)
  // Ad ve süre önceden öğrenilir; indirme başlamaz.
  assert.ok(['queued', 'analyzing'].includes((await timed()).status), (await timed()).status)
  const late = await until(async () => { const d = await timed(); return ['done', 'error'].includes(d.status) && d }, 'saatli indirme bitmedi')
  assert.equal(late.status, 'done', JSON.stringify(late.error))
  assert.ok(late.finishedAt >= startAt && late.filePath.includes('Gece videosu'), JSON.stringify(late))
  await call('remove', [late.id], false)
  const frame = await call('videoFrame', 'ornek', 2)
  assert.match(frame.value ?? '', /^data:image\/jpeg;base64,/)
  await button('Diğer işlemler').first().click()
  await page.getByRole('menuitem', { name: 'Kapak yap', exact: true }).click()
  await page.getByRole('dialog').locator('canvas').waitFor()
  await page.waitForTimeout(1500)
  await shot('cover')
  // Windows'un kaydetme penceresi sürülemez: yalnız o adım yanıtlanır, dosyayı uygulama yazar.
  const jpeg = join(dir, 'kapak.jpg')
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, jpeg)
  await button('JPEG olarak kaydet').click()
  await until(() => existsSync(jpeg) && statSync(jpeg).size > 0, 'kapak kaydedilmedi')
  assert.ok(statSync(jpeg).size < 2_000_000)
  assert.match(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', jpeg], { encoding: 'utf8' }), /1280,720/)
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  if (process.env.SPEECH) {
    const job = await call('transcribe', 'konusma')
    assert.ok(job.ok, JSON.stringify(job))
    const srt = await until(() => files().find((f) => /^Konuşma İş\.[a-z]+\.srt$/.test(f)), 'konuşma yazıya çevrilmedi')
    console.log(readFileSync(join(downloads, srt), 'utf8').slice(0, 600))
    rmSync(join(downloads, srt))
    const edit = await call('edit', { id: 'konusma', output: 'mp4', vertical: { mode: 'blur', position: 0.5 }, burnSubtitles: true, transcribe: true, captionStyle: 'words' })
    assert.ok(edit.ok, JSON.stringify(edit))
    const captioned = await until(() => files().find((f) => f.startsWith('Konuşma İş (') && f.endsWith('.mp4')), 'altyazılı dikey video oluşmadı')
    execFileSync(bin('ffmpeg'), ['-v', 'error', '-ss', '6', '-i', join(downloads, captioned), '-frames:v', '1', '-vf', 'scale=540:-1', join(dir, 'konusma.png')])
    // Düzeltme akışı: döküm dosya yazmadan alınır, bir cümlenin yarısı videodan çıkarılır, kalanı düzeltilip işlenir.
    const draft = await call('captionDraft', 'konusma')
    assert.ok(draft.ok, JSON.stringify(draft))
    const words = await until(async () => {
      const got = await call('captionWords', draft.value.id)
      return got.ok && got.value
    }, 'düzeltilecek döküm gelmedi')
    const before = files().length
    const half = Math.floor(words.length / 2)
    const drop = [{ start: words[half].start, end: words.at(-1).end }]
    const fixed = await call('edit', {
      id: 'konusma', output: 'mp4', vertical: { mode: 'crop', position: 0.5, shape: '4:5' }, burnSubtitles: true, captionStyle: 'words', drop,
      words: words.slice(0, half).map((w, i) => (i ? w : { ...w, text: 'Düzeltildi' }))
    })
    assert.ok(fixed.ok, JSON.stringify(fixed))
    await until(() => files().filter((f) => !f.startsWith('.vf-')).length > before && !files().some((f) => f.startsWith('.vf-')), 'düzeltilmiş video oluşmadı')
    const newest = files().filter((f) => f.startsWith('Konuşma İş (')).sort((a, b) => statSync(join(downloads, b)).mtimeMs - statSync(join(downloads, a)).mtimeMs)[0]
    const seconds = (f) => Number(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(downloads, f)], { encoding: 'utf8' }))
    const removed = seconds('Konuşma İş.mp4') - seconds(newest)
    assert.ok(Math.abs(removed - (drop[0].end - drop[0].start)) < 0.3, `çıkan süre ${removed}, istenen ${drop[0].end - drop[0].start}`)
    console.log(`${words.length} sözcük düzeltmeye geldi, ${removed.toFixed(1)} saniye çıkarıldı: ${newest}`)
  }
  await menu('Kaydedilenler').click()
  await page.locator('.saved-page').getByText('Örnek fikir').waitFor()
  await shot('research')
  await menu('İndirilenler').click()
  await shot('list')
  await call('remove', [clip.id], false)
  for (let left = await button('Listeden kaldır').count(); left > 0; left--) await button('Listeden kaldır').first().click()
  assert.equal(await page.locator('.edits').count(), 0)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 560))
  await menu('Ayarlar').click()
  await page.locator('#set-download summary').press('Enter')
  await page.locator('#set-download details[open]').waitFor()
  await shot('settings')
  const links = page.locator('.settings-nav button')
  assert.equal(await links.count(), 8)
  for (const link of await links.all()) {
    await link.click()
    const panel = page.locator('.settings-section')
    assert.equal(await panel.count(), 1)
    assert.equal(await panel.locator('h2').innerText(), await link.innerText())
    assert.ok(await page.locator('.scroller').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  }
  await button('Biçim ve kalite').click()
  await page.locator('#set-quality .select').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.getByText('Ses biçimi', { exact: true }).waitFor()
  await button('Uygulama').click()
  await page.locator('#set-app .select').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.waitForSelector('html[data-theme=light]')
  await shot('light')
  await page.keyboard.press('Escape')
  await menu('Takip').click()
  await page.locator('.follow-form').waitFor()
  await shot('follow')
  assert.deepEqual(errors, [])
  console.log('Desktop smoke OK', dir)
} catch (e) {
  // Düşen adımda ekranda ne olduğu görünsün.
  const page = app.windows()[0]
  await page?.screenshot({ path: join(dir, 'hata.png') }).catch(() => undefined)
  console.error(`ekran: ${join(dir, 'hata.png')}`)
  throw e
} finally {
  await app.close()
  server.close()
}
