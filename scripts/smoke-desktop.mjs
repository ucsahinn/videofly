// npm run build sonrasında, gerçek kullanıcı profiline girmeden pencere akışlarını denetle.
import assert from 'node:assert/strict'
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
await writeFile(join(profile, 'state.json'), JSON.stringify({
  version: 1,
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
  await page.waitForSelector('#link-field:focus')
  await page.locator('#link-field').fill('https://vimeo.com/1234567')
  await button('İndir').waitFor()
  await page.keyboard.press('Escape')
  await button('Yapıştır ve indir').waitFor()
  await shot('home')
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
