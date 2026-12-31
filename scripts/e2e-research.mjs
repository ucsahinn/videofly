// Gerçek YouTube verisiyle uçtan uca: kanal raporu → patlayan video → en çok izlenen an → kesit indirme → dikey, altyazılı dosya.
// Kullanım (npm run build sonrası): node scripts/e2e-research.mjs [kanal] ; ekran görüntüleri için SHOTS=<klasör>
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const channel = process.argv[2] ?? 'https://www.youtube.com/@MrBeast'
const base = await mkdtemp(join(tmpdir(), 'videofly-arastir-'))
const profile = join(base, 'profil')
const folder = join(base, 'indirilen')
await mkdir(profile)
await writeFile(join(profile, 'state.json'), JSON.stringify({
  version: 1,
  settings: {
    language: 'tr', theme: 'dark', folder, autoUpdateEngine: false, autoUpdateApp: false, notifications: false, closeToTray: false, watchClipboard: false,
    preset: { kind: 'video', quality: '720', subtitles: { enabled: true, langs: ['en', 'tr'], auto: true, embed: true } }
  }
}))
const started = Date.now()
const step = (name, detail = '') => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} sn  ${name}  ${detail}`)
const app = await _electron.launch({ args: [root], env: { ...process.env, VIDEOFLY_USER_DATA: profile } })
let failed = false
let page
const shot = (name) => (process.env.SHOTS ? page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) : undefined)
try {
  page = await app.firstWindow()
  page.setDefaultTimeout(60_000)
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const search = async (text) => {
    await page.locator('#research-field').fill(text)
    await button('Araştır').last().click()
  }

  await button('Araştır').first().click()
  await page.getByText('Bugün yükselen aramalar').waitFor()
  step('trendler')

  await search('minecraft hayatta kalma')
  await page.getByText(/Tahmini rekabet/).waitFor()
  step('sözcük raporu', (await page.locator('.summary').first().innerText()).replace(/\s+/g, ' '))
  await shot('8-sozcuk')

  await search(channel)
  await page.locator('.videos .video').first().waitFor()
  step('kanal raporu', (await page.locator('.summary').first().innerText()).replace(/\s+/g, ' '))
  await shot('1-kanal')
  await button('Kanalı izle').click()
  await button('İzlemeyi bırak').first().waitFor()
  step('kanal izlemede')

  const top = page.locator('.videos .video').first()
  const picked = await top.locator('h3').innerText()
  await top.getByRole('button', { name: 'İncele' }).click()
  const refused = page.getByText('YouTube şu an doğrulama istiyor')
  await page.locator('.video-hero').or(refused).first().waitFor()
  if (await refused.count()) throw new Error('YouTube bu bağlantıdan doğrulama istiyor: biraz bekleyip yeniden deneyin')
  step('video raporu', `${picked}: ${(await page.locator('.summary').first().innerText()).replace(/\s+/g, ' ')}`)
  for (let tries = 0; tries < 3 && (await page.getByText('bilgilerini şu an vermedi').count()); tries++) {
    step('YouTube eksik verdi, yeniden deneniyor')
    await sleep(8000)
    await button('Yeniden dene').click()
    await page.locator('.video-hero').waitFor()
  }
  await shot('2-video')

  await button('Dökümü getir').click()
  await button('Yorumları getir').click()
  await page.locator('.lines li').first().waitFor()
  await page.locator('.comments li').first().waitFor()
  step('döküm ve yorumlar', `${await page.locator('.lines li').count()} satır, ${await page.locator('.comments li').count()} yorum`)
  await page.locator('.lines').scrollIntoViewIfNeeded()
  await shot('3-dokum')

  await page.getByRole('button', { name: /^Bu anı kes/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('.button.is-primary').waitFor()
  await sleep(500)
  await shot('4-kesit')
  await dialog.locator('.button.is-primary').click()
  let item
  for (const end = Date.now() + 240_000; Date.now() < end; await sleep(500)) {
    item = JSON.parse(await readFile(join(profile, 'state.json'), 'utf8').catch(() => '{}')).downloads?.[0]
    if (item?.status === 'done' || item?.status === 'error') break
  }
  assert.equal(item?.status, 'done', JSON.stringify(item))
  step('kesit indi', JSON.stringify(item.media))

  await button('İndirilenler').first().click()
  await button('Diğer işlemler').first().click()
  await page.getByRole('menuitem', { name: 'Düzenle' }).click()
  await dialog.getByLabel('Bulanık dolgu').check()
  const burn = dialog.getByLabel('Altyazıyı görüntüye işle')
  const subtitled = await burn.isEnabled()
  if (subtitled) await burn.check()
  await dialog.getByLabel('Ses düzeyini eşitle').check()
  await shot('5-duzenle')
  await button('Dosyayı oluştur').click()
  await page.getByText('Dosya hazır', { exact: true }).waitFor({ timeout: 180_000 })
  await shot('6-bitti')
  const made = (await readdir(folder, { recursive: true })).find((n) => n.endsWith('(dikey).mp4'))
  assert.ok(made, 'dikey dosya yok')
  const probe = execFileSync(join(root, 'resources/bin/ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'compact', join(folder, made)], { encoding: 'utf8' })
  assert.match(probe, /width=1080\|height=1920/)
  step('dikey dosya', `altyazı ${subtitled ? 'işlendi' : 'YOK'} ${probe.replace(/\s+/g, ' ')}`)
  if (process.env.SHOTS) execFileSync(join(root, 'resources/bin/ffmpeg.exe'), ['-y', '-v', 'error', '-ss', '5', '-i', join(folder, made), '-frames:v', '1', join(process.env.SHOTS, '7-kare.png')])

  await button('Araştır').first().click()
  await button('Araştırmayı temizle').click()
  await page.getByText('İzlenen kanallar').waitFor()
  await shot('9-izlenen')
  assert.deepEqual(errors, [])
  console.log('GEÇTİ')
} catch (e) {
  failed = true
  await shot('kaldi')
  console.error('KALDI', e)
} finally {
  await app.close().catch(() => undefined)
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
process.exit(failed ? 1 : 0)
