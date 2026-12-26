// Gerçek arayüzden tam (kesitsiz) indirme: alana bağlantı yazılır, "İndir"e basılır, inen dosya ölçülür.
// Kullanım: node scripts/e2e-ui.mjs [bağlantı] [en az yükseklik]
// Paketli uygulama için VIDEOFLY_EXE=dist/win-unpacked/Videofly.exe (tam yol).
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const url = process.argv[2] ?? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const minHeight = Number(process.argv[3] ?? 2160)
const base = await mkdtemp(join(tmpdir(), 'videofly-ui-'))
const profile = join(base, 'profil')
await mkdir(profile)
await writeFile(join(profile, 'state.json'), JSON.stringify({
  version: 1, settings: { language: 'tr', theme: 'dark', folder: join(base, 'indirilen'), autoUpdateEngine: false, notifications: false, closeToTray: false }
}))
const app = await _electron.launch({ ...(process.env.VIDEOFLY_EXE ? { executablePath: process.env.VIDEOFLY_EXE } : { args: [root] }), env: { ...process.env, VIDEOFLY_USER_DATA: profile } })
let failed = false
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.getByRole('button', { name: 'Yapıştır ve indir' }).waitFor()
  await page.locator('input').first().fill(url)
  await page.getByRole('button', { name: 'İndir', exact: true }).click()
  let shot = false
  let item
  for (const end = Date.now() + 900_000; Date.now() < end; await sleep(500)) {
    // Sayfada kod çalıştırılmaz: durum, uygulamanın diske yazdığı kayıttan okunur.
    item = JSON.parse(await readFile(join(profile, 'state.json'), 'utf8').catch(() => '{}')).downloads?.[0]
    if (!shot && item?.status === 'downloading') shot = !!(await page.screenshot({ path: process.env.SHOT ?? join(base, 'iniyor.png') }))
    if (item?.status === 'done' || item?.status === 'error') break
  }
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-bitti.png') })
  if (item?.status !== 'done') throw new Error(JSON.stringify(item))
  const probe = execFileSync(join(root, 'resources/bin/ffprobe.exe'), ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,avg_frame_rate,bit_rate:format=duration,size', '-of', 'compact', item.filePath], { encoding: 'utf8' })
  console.log(probe, JSON.stringify(item.media), item.warnings ?? 'uyarı yok')
  if ((item.media?.height ?? 0) < minHeight) throw new Error('beklenen yükseklik yok')
  if (errors.length) throw new Error(`konsol: ${errors.join(' | ')}`)
  console.log('GEÇTİ')
} catch (e) {
  failed = true
  console.error('KALDI', e)
} finally {
  await app.close().catch(() => undefined)
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
process.exit(failed ? 1 : 0)
