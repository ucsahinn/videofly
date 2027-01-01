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
  // Sol menü: inen varken düğmenin adına sayı eklenir, başlığı değişmez.
  const menu = (name) => page.locator('.sidebar').getByTitle(name, { exact: true })
  const search = async (text) => {
    await page.locator('#research-field').fill(text)
    await button('Araştır').last().click()
  }

  await menu('Keşfet').click()
  await page.getByText('Bugün yükselen aramalar').waitFor()
  step('trendler')

  await search('minecraft hayatta kalma')
  await button('Arama ilgisi').waitFor()
  step('sözcük raporu', (await page.locator('.report > .stats').first().innerText()).replace(/\s+/g, ' '))
  await shot('8-sozcuk')

  await search(channel)
  await button('Kanalı izle').waitFor()
  await page.locator('.cover-wall > li:visible').first().waitFor()
  step('kanal raporu', (await page.locator('.report .stats').first().innerText()).replace(/\s+/g, ' '))
  await shot('1-kanal')
  await button('Kanalı izle').click()
  await button('İzlemeyi bırak').first().waitFor()
  step('kanal izlemede')

  // Arama ilgisi YouTube'dan değil Google Trends'ten gelir; vermezse null döner, hata değildir.
  const call = (name, ...args) => page.evaluate(([n, a]) => window.videofly[n](...a), [name, args])
  const interest = await call('keywordInterest', 'minecraft', 'TR')
  assert.ok(interest.ok, JSON.stringify(interest))
  step('arama ilgisi', interest.value ? `${interest.value.points.length} nokta, ${interest.value.related.length} ilgili arama` : 'Google vermedi')
  const niche = await call('researchNiche', 'ahşap oyma')
  assert.ok(niche.ok, JSON.stringify(niche))
  step('niş', `${niche.value.branches.length} dal, ${niche.value.channels.length} kanal: ${niche.value.channels.slice(0, 4).map((c) => c.title).join(', ')}`)
  const rank = await call('searchRank', (await call('research', channel)).value.videos[0].url, ['mrbeast'])
  step('arama sırası', JSON.stringify(rank).slice(0, 200))
  // Video sayfasını isteyen adımlar YouTube doğrulama istediğinde geçmez; ONLY=arama ile burada biter.
  if (process.env.ONLY === 'arama') {
    assert.deepEqual(errors, [])
    console.log('GEÇTİ (yalnız arama)')
    throw null
  }

  const top = page.locator('.cover-wall > li:visible').first()
  const picked = await top.locator('h3').innerText()
  await top.locator('h3 button').click()
  const refused = page.getByText('YouTube şu an doğrulama istiyor')
  const arrived = async (locator) => {
    await locator.first().or(refused.first()).first().waitFor()
    if (await refused.count()) throw new Error('YouTube bu bağlantıdan doğrulama istiyor: biraz bekleyip yeniden deneyin')
  }
  await arrived(page.locator('.video-hero'))
  step('video raporu', `${picked}: ${(await page.locator('.report .stats').first().innerText()).replace(/\s+/g, ' ')}`)
  for (let tries = 0; tries < 3 && (await page.getByText('bilgilerini şu an vermedi').count()); tries++) {
    step('YouTube eksik verdi, yeniden deneniyor')
    await sleep(8000)
    await button('Yeniden dene').click()
    await page.locator('.video-hero').waitFor()
  }
  await shot('2-video')

  await button('Yorumlar').click()
  await button('Yorumları getir').click()
  await arrived(page.locator('.comments li'))
  await button('Döküm').click()
  await button('Dökümü getir').click()
  await arrived(page.locator('.lines li'))
  const lines = await page.locator('.lines li').allInnerTexts()
  assert.deepEqual(lines.filter((l, i) => l === lines[i - 1]), [], 'döküm satırı yineleniyor')
  step('döküm ve yorumlar', `${await page.locator('.lines li').count()} satır, ${await page.locator('.comments li').count()} yorum`)
  await page.locator('.lines').scrollIntoViewIfNeeded()
  await shot('3-dokum')

  // Tek tık: anı indirir, bitince altyazılı dikey dosyayı kendisi yapar.
  await button('En çok izlenen anlar').click()
  await page.getByRole('button', { name: /^Dikey kes/ }).first().click()
  let item
  for (const end = Date.now() + 240_000; Date.now() < end; await sleep(500)) {
    item = JSON.parse(await readFile(join(profile, 'state.json'), 'utf8').catch(() => '{}')).downloads?.[0]
    if (item?.thenDone || item?.status === 'error') break
  }
  assert.equal(item?.status, 'done', JSON.stringify(item))
  assert.ok(item.thenDone, 'düzenleme sonuçlanmadı')
  step('kesit indi ve düzenlendi', JSON.stringify(item.media))
  await menu('İndirilenler').click()
  await page.getByText('Dosya hazır', { exact: true }).waitFor()
  await shot('6-bitti')
  const made = (await readdir(folder, { recursive: true })).find((n) => n.endsWith('(dikey).mp4'))
  assert.ok(made, 'dikey dosya yok')
  const probe = execFileSync(join(root, 'resources/bin/ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'compact', join(folder, made)], { encoding: 'utf8' })
  assert.match(probe, /width=1080\|height=1920/)
  step('dikey dosya', `${item.warnings?.length ? `uyarı ${JSON.stringify(item.warnings)} ` : ''}${probe.replace(/\s+/g, ' ')}`)
  if (process.env.SHOTS) execFileSync(join(root, 'resources/bin/ffmpeg.exe'), ['-y', '-v', 'error', '-ss', '5', '-i', join(folder, made), '-frames:v', '1', join(process.env.SHOTS, '7-kare.png')])

  await menu('Keşfet').click()
  await page.getByRole('heading', { name: 'İzlenen kanallar' }).waitFor()
  await shot('9-izlenen')
  assert.deepEqual(errors, [])
  console.log('GEÇTİ')
} catch (e) {
  // null: ONLY ile erken bitiş.
  failed = e !== null
  if (failed) {
    await shot('kaldi')
    console.error('KALDI', e)
  }
} finally {
  await app.close().catch(() => undefined)
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
process.exit(failed ? 1 : 0)
