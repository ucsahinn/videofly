// Resmî yt-dlp, Deno ve FFmpeg ikililerini resources/bin'e indirir. Sürümler ve SHA-256 özetleri
// engines.lock.json dosyasında sabittir; `--update` son sürümlere geçip dosyayı yeniler.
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

const lockFile = join(root, 'scripts', 'engines.lock.json')
const updating = process.argv.includes('--update')
const ffmpegPackage = (version) => `https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-${version}-essentials_build.zip`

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
  if (!existsSync(file) || !lock.files[name]) return false
  if ((await sha256(file)) === lock.files[name]) return true
  console.log(`özet tutmuyor, yeniden kurulacak: ${name}`)
  return false
}

/** Son sürümleri ve yayımcının özetlerini okur; yalnız `--update` ile. */
async function latest() {
  const tag = async (repo) => (await get(`https://github.com/${repo}/releases/latest`)).url.split('/tag/')[1]
  const ytdlp = await tag('yt-dlp/yt-dlp')
  const deno = await tag('denoland/deno')
  const ffmpeg = (await text('https://www.gyan.dev/ffmpeg/builds/release-version')).trim()
  if (![ytdlp, deno, ffmpeg].every((v) => /^v?[0-9]+(\.[0-9]+)+$/.test(v ?? ''))) throw new Error('Sürüm okunamadı')
  const ytdlpBase = `https://github.com/yt-dlp/yt-dlp/releases/download/${ytdlp}`
  const denoUrl = `https://github.com/denoland/deno/releases/download/${deno}/deno-x86_64-pc-windows-msvc.zip`
  return {
    engines: {
      ytdlp: { version: ytdlp, url: `${ytdlpBase}/yt-dlp.exe`, sha256: findHash(await text(`${ytdlpBase}/SHA2-256SUMS`), 'yt-dlp.exe') },
      deno: { version: deno, url: denoUrl, sha256: findHash(await text(`${denoUrl}.sha256sum`)) },
      ffmpeg: { version: ffmpeg, url: ffmpegPackage(ffmpeg), sha256: findHash(await text(`${ffmpegPackage(ffmpeg)}.sha256`)) }
    },
    files: {}
  }
}

async function place(from, name) {
  const tmp = join(bin, `${name}.tmp`)
  await copyFile(from, tmp)
  await rename(tmp, join(bin, name))
  // Antivirüs karantinaya aldıysa dosya birkaç saniye içinde kaybolur.
  await new Promise((r) => setTimeout(r, 2000))
  if (!existsSync(join(bin, name))) throw new Error(`${name} kayboldu (antivirüs karantinası?). Durduruldu.`)
  manifest[name] = await sha256(from)
  if (!updating && manifest[name] !== lock.files[name]) throw new Error(`${name} kilit dosyasındaki özetle uyuşmuyor`)
  lock.files[name] = manifest[name]
  if ((await sha256(join(bin, name))) !== manifest[name]) throw new Error(`${name} kopyası kaynağıyla uyuşmuyor`)
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
}

const has = (...names) => names.every((n) => existsSync(join(bin, n)))

async function ytdlp() {
  const { version, url, sha256: expected } = lock.engines.ytdlp
  if (!(await verified('yt-dlp.exe'))) await place(await download(url, 'yt-dlp.exe', expected), 'yt-dlp.exe')
  if (updating || !has('yt-dlp.LICENSE.txt', 'yt-dlp.THIRD_PARTY_LICENSES.txt')) {
    const raw = `https://raw.githubusercontent.com/yt-dlp/yt-dlp/${version}`
    await writeFile(join(bin, 'yt-dlp.LICENSE.txt'), await text(`${raw}/LICENSE`))
    await writeFile(join(bin, 'yt-dlp.THIRD_PARTY_LICENSES.txt'), await text(`${raw}/THIRD_PARTY_LICENSES.txt`))
  }
}

async function deno() {
  const { version, url, sha256: expected } = lock.engines.deno
  if (!(await verified('deno.exe'))) {
    const dir = await unzip(await download(url, 'deno-x86_64-pc-windows-msvc.zip', expected))
    await place(join(dir, 'deno.exe'), 'deno.exe')
    await rm(dir, { recursive: true, force: true })
  }
  if (updating || !has('deno.LICENSE.md')) {
    await writeFile(join(bin, 'deno.LICENSE.md'), await text(`https://raw.githubusercontent.com/denoland/deno/${version}/LICENSE.md`))
  }
}

async function ffmpeg() {
  const { url, sha256: expected } = lock.engines.ffmpeg
  if ((await verified('ffmpeg.exe')) && (await verified('ffprobe.exe')) && has('ffmpeg.LICENSE.txt')) return
  const dir = await unzip(await download(url, 'ffmpeg-release-essentials.zip', expected))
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
const lock = updating ? await latest() : JSON.parse(await readFile(lockFile, 'utf8'))
await ytdlp()
await deno()
await ffmpeg()
if (updating) await writeFile(lockFile, `${JSON.stringify(lock, null, 2)}\n`)
console.log(`motorlar hazır: ${bin}`)
