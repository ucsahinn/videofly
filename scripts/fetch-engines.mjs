// Resmî yt-dlp, Deno ve FFmpeg ikililerini resources/bin'e indirir ve SHA-256 ile doğrular.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bin = join(root, 'resources', 'bin')
const cache = join(root, '.engines-cache')
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

const YTDLP = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
const DENO = 'https://github.com/denoland/deno/releases/latest/download'
const DENO_ZIP = 'deno-x86_64-pc-windows-msvc.zip'
const FFMPEG_ZIP = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'

async function get(url) {
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`${url} -> HTTP ${res.status}`)
  return res
}

const text = async (url) => (await get(url)).text()

async function sha256(file) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

/** Önbellekteki dosyayı özetiyle doğrular; tutmuyorsa yeniden indirir, yine tutmuyorsa durur. */
async function download(url, name, expected) {
  const file = join(cache, name)
  if (existsSync(file) && (await sha256(file)) === expected) return file
  console.log(`indiriliyor: ${url}`)
  const part = `${file}.part`
  await pipeline(Readable.fromWeb((await get(url)).body), createWriteStream(part))
  const actual = await sha256(part)
  if (actual !== expected) {
    await rm(part, { force: true })
    throw new Error(`SHA-256 uyuşmuyor: ${name}\n  beklenen ${expected}\n  gelen    ${actual}`)
  }
  await rename(part, file)
  console.log(`doğrulandı: ${name} ${actual}`)
  return file
}

function findHash(body, name) {
  const lines = body.split(/\r?\n/)
  const line = name ? lines.find((l) => l.trim().split(/\s+\*?/)[1] === name) : body
  const match = /\b[a-f0-9]{64}\b/i.exec(line ?? '')
  if (!match) throw new Error(`Özet bulunamadı: ${name ?? body.slice(0, 80)}`)
  return match[0].toLowerCase()
}

async function unzip(zip) {
  const dir = await mkdtemp(join(cache, 'x-'))
  execFileSync(tar, ['-xf', zip, '-C', dir], { windowsHide: true })
  return dir
}

// Yerleştirilen ikililerin özetleri. Dosyanın varlığı yetmez: bozulmuş ya da değiştirilmiş olan yeniden kurulur.
const manifestFile = join(bin, 'engines.json')
let manifest = {}

async function verified(name) {
  const file = join(bin, name)
  if (!existsSync(file) || !manifest[name]) return false
  if ((await sha256(file)) === manifest[name]) return true
  console.log(`özet tutmuyor, yeniden kurulacak: ${name}`)
  return false
}

async function place(from, name) {
  const tmp = join(bin, `${name}.tmp`)
  await copyFile(from, tmp)
  await rename(tmp, join(bin, name))
  // Antivirüs karantinaya aldıysa dosya birkaç saniye içinde kaybolur.
  await new Promise((r) => setTimeout(r, 2000))
  if (!existsSync(join(bin, name))) throw new Error(`${name} kayboldu (antivirüs karantinası?). Durduruldu.`)
  manifest[name] = await sha256(from)
  if ((await sha256(join(bin, name))) !== manifest[name]) throw new Error(`${name} kopyası kaynağıyla uyuşmuyor`)
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
}

const has = (...names) => names.every((n) => existsSync(join(bin, n)))

async function ytdlp() {
  if (!(await verified('yt-dlp.exe'))) {
    const sums = await text(`${YTDLP}/SHA2-256SUMS`)
    await place(await download(`${YTDLP}/yt-dlp.exe`, 'yt-dlp.exe', findHash(sums, 'yt-dlp.exe')), 'yt-dlp.exe')
  }
  if (!has('yt-dlp.LICENSE.txt', 'yt-dlp.THIRD_PARTY_LICENSES.txt')) {
    const raw = 'https://raw.githubusercontent.com/yt-dlp/yt-dlp/master'
    await writeFile(join(bin, 'yt-dlp.LICENSE.txt'), await text(`${raw}/LICENSE`))
    await writeFile(join(bin, 'yt-dlp.THIRD_PARTY_LICENSES.txt'), await text(`${raw}/THIRD_PARTY_LICENSES.txt`))
  }
}

async function deno() {
  if (!(await verified('deno.exe'))) {
    const hash = findHash(await text(`${DENO}/${DENO_ZIP}.sha256sum`))
    const dir = await unzip(await download(`${DENO}/${DENO_ZIP}`, DENO_ZIP, hash))
    await place(join(dir, 'deno.exe'), 'deno.exe')
    await rm(dir, { recursive: true, force: true })
  }
  if (!has('deno.LICENSE.md')) {
    await writeFile(join(bin, 'deno.LICENSE.md'), await text('https://raw.githubusercontent.com/denoland/deno/main/LICENSE.md'))
  }
}

async function ffmpeg() {
  if ((await verified('ffmpeg.exe')) && (await verified('ffprobe.exe')) && has('ffmpeg.LICENSE.txt')) return
  const hash = findHash(await text(`${FFMPEG_ZIP}.sha256`))
  const dir = await unzip(await download(FFMPEG_ZIP, 'ffmpeg-release-essentials.zip', hash))
  const [top] = await readdir(dir)
  if (!top) throw new Error('FFmpeg arşivi boş')
  await place(join(dir, top, 'bin', 'ffmpeg.exe'), 'ffmpeg.exe')
  await place(join(dir, top, 'bin', 'ffprobe.exe'), 'ffprobe.exe')
  await writeFile(join(bin, 'ffmpeg.LICENSE.txt'), await readFile(join(dir, top, 'LICENSE')))
  await writeFile(join(bin, 'ffmpeg.README.txt'), await readFile(join(dir, top, 'README.txt')))
  await rm(dir, { recursive: true, force: true })
}

await mkdir(bin, { recursive: true })
await mkdir(cache, { recursive: true })
manifest = JSON.parse(await readFile(manifestFile, 'utf8').catch(() => '{}'))
await ytdlp()
await deno()
await ffmpeg()
console.log(`motorlar hazır: ${bin}`)
