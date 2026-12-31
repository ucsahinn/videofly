// npm run build sonrasında, gerçek kullanıcı profiline girmeden pencere akışlarını denetle.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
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
execFileSync(bin('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source])
await writeFile(join(downloads, 'Örnek ğşı.tr.srt'), '1\n00:00:00,000 --> 00:00:06,000\nÇığlık, şöför, İğde\n')
const preset = { kind: 'video', quality: '1080', compat: 'auto', audioFormat: 'mp3', subtitles: { enabled: false, langs: [], auto: false, embed: false }, audioLangs: [], embedMetadata: true, embedThumbnail: false, saveThumbnail: false, sponsorBlock: false }
await writeFile(join(profile, 'state.json'), JSON.stringify({
  version: 1,
  downloads: [{ id: 'ornek', url: 'https://vimeo.com/1', site: 'vimeo', title: 'Örnek ğşı', status: 'done', preset, progress: 1, filePath: source, folder: downloads, createdAt: 1, finishedAt: 2 }],
  settings: {
    language: 'tr', theme: 'dark', folder: join(dir, 'downloads'), watchClipboard: false,
    autoUpdateEngine: false, autoUpdateApp: false, notifications: false, closeToTray: false
  }
}))
const app = await _electron.launch({ args: [root], env: { ...process.env, VIDEOFLY_USER_DATA: profile }, timeout: 35000 })
try {
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()) })
  const button = (name) => page.getByRole('button', { name, exact: true })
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
  await page.getByLabel('Bulanık dolgu').check()
  await page.getByLabel('Altyazıyı görüntüye işle').check()
  await page.getByLabel('Ses düzeyini eşitle').check()
  await shot('edit')
  await button('Dosyayı oluştur').click()
  await page.getByText('Dosya hazır', { exact: true }).waitFor({ timeout: 60_000 })
  await shot('edit-done')
  const made = join(downloads, 'Örnek ğşı (dikey).mp4')
  assert.match(execFileSync(bin('ffprobe'), ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', made], { encoding: 'utf8' }), /1080,1920/)
  execFileSync(bin('ffmpeg'), ['-v', 'error', '-ss', '3', '-i', made, '-frames:v', '1', '-vf', 'scale=360:-1', join(dir, 'kare.png')])
  await button('Listeden kaldır').click()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 560))
  await button('Ayarlar').click()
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
  await button('Takip').click()
  await page.locator('.follow-form').waitFor()
  await shot('follow')
  assert.deepEqual(errors, [])
  console.log('Desktop smoke OK', dir)
} finally {
  await app.close()
}
