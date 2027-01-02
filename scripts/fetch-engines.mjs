// Resmî yt-dlp, Deno, FFmpeg ve whisper.cpp ikililerini ve konuşma modelini resources/bin'e indirir. Sürümler ve SHA-256 özetleri
// engines.lock.json dosyasında sabittir; `--update` son sürümlere geçip dosyayı yeniler.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bin = join(root, 'resources', 'bin')
const cache = join(root, '.engines-cache')
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

const lockFile = join(root, 'scripts', 'engines.lock.json')
const updating = process.argv.includes('--update')
/** Uygulamayla gelen konuşma modeli; değiştirmek için yalnız bu satır yeter. */
// Büyük model (574 MB) kurulumu, kurulu sürümlerin güncellemede kabul ettiği 600 MB sınırının üstüne taşır.
const WHISPER_MODEL = 'small-q5_1'
const MODELS = {
  'large-v3-turbo-q5_0': '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  'small-q5_1': 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'
}
const MODEL_REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1'
const WHISPER_FILES = [
  'whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll',
  // İşlemciye uyanını ggml çalışırken seçer.
  ...['alderlake', 'cannonlake', 'cascadelake', 'haswell', 'icelake', 'sandybridge', 'skylakex', 'sse42', 'x64'].map((cpu) => `ggml-cpu-${cpu}.dll`)
]
/** whisper.cpp arşivinde olmayan Visual C++ çalışma zamanı: Visual Studio'nun dağıtılabilir klasöründen alınır. */
const VC_FILES = {
  'msvcp140.dll': 'CRT', 'vcruntime140.dll': 'CRT', 'vcruntime140_1.dll': 'CRT', 'vcomp140.dll': 'OpenMP'
}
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
      ytdlp: { version: ytdlp, url: `${ytdlpBase}/yt-dlp_win.zip`, sha256: findHash(await text(`${ytdlpBase}/SHA2-256SUMS`), 'yt-dlp_win.zip') },
      deno: { version: deno, url: denoUrl, sha256: findHash(await text(`${denoUrl}.sha256sum`)) },
      ffmpeg: { version: ffmpeg, url: ffmpegPackage(ffmpeg), sha256: findHash(await text(`${ffmpegPackage(ffmpeg)}.sha256`)) }
    },
    files: {}
  }
}

/** Kurulu Visual Studio'ların x64 dağıtılabilir klasörleri; en yeni sürüm önce. */
async function redistDirs() {
  const dirs = []
  const list = (dir) => readdir(dir).catch(() => [])
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
    const studio = join(base, 'Microsoft Visual Studio')
    for (const year of await list(studio)) {
      for (const edition of await list(join(studio, year))) {
        const msvc = join(studio, year, edition, 'VC', 'Redist', 'MSVC')
        for (const version of await list(msvc)) dirs.push({ version, path: join(msvc, version, 'x64') })
      }
    }
  }
  return dirs.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true })).map((d) => d.path)
}

async function place(from, name) {
  const sum = await sha256(from)
  if (!updating && sum !== lock.files[name]) throw new Error(`${name} kilit dosyasındaki özetle uyuşmuyor`)
  await mkdir(dirname(join(bin, name)), { recursive: true })
  const tmp = join(bin, `${name}.tmp`)
  await copyFile(from, tmp)
  await rename(tmp, join(bin, name))
  // Antivirüs karantinaya aldıysa dosya birkaç saniye içinde kaybolur.
  await new Promise((r) => setTimeout(r, 2000))
  if (!existsSync(join(bin, name))) throw new Error(`${name} kayboldu (antivirüs karantinası?). Durduruldu.`)
  manifest[name] = sum
  lock.files[name] = manifest[name]
  if ((await sha256(join(bin, name))) !== manifest[name]) throw new Error(`${name} kopyası kaynağıyla uyuşmuyor`)
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
}

const has = (...names) => names.every((n) => existsSync(join(bin, n)))

async function ytdlp() {
  const { version, url, sha256: expected } = lock.engines.ytdlp
  // Klasör hali: tek dosyalık sürüm her çağrıda kendini geçici klasöre açar ve her isteği saniyelerce uzatır.
  await rm(join(bin, 'yt-dlp.exe'), { force: true })
  const names = Object.keys(lock.files).filter((n) => n.startsWith('yt-dlp/'))
  let whole = names.length > 0
  for (const name of names) whole &&= await verified(name)
  if (!whole) {
    const dir = await unzip(await download(url, 'yt-dlp_win.zip', expected))
    await writeFile(join(dir, 'kaynak.sha256'), expected)
    const found = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())
      .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/')).sort()
    if (updating) for (const name of names) delete lock.files[name]
    for (const name of found) {
      const sum = await sha256(join(dir, name))
      if (!updating && sum !== lock.files[`yt-dlp/${name}`]) throw new Error(`yt-dlp/${name} kilit dosyasındaki özetle uyuşmuyor`)
      manifest[`yt-dlp/${name}`] = lock.files[`yt-dlp/${name}`] = sum
    }
    await rm(join(bin, 'yt-dlp'), { recursive: true, force: true })
    await rename(dir, join(bin, 'yt-dlp'))
    // Antivirüs karantinaya aldıysa dosya birkaç saniye içinde kaybolur.
    await new Promise((r) => setTimeout(r, 2000))
    for (const name of found) if (!(await verified(`yt-dlp/${name}`))) throw new Error(`yt-dlp/${name} kayboldu (antivirüs karantinası?). Durduruldu.`)
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
  }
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

async function vcRuntime() {
  const dirs = await redistDirs()
  for (const [file, kind] of Object.entries(VC_FILES)) {
    const name = `whisper/${file}`
    if (await verified(name)) continue
    let source
    for (const dir of dirs) {
      const found = (await readdir(dir).catch(() => [])).find((d) => d.startsWith('Microsoft.VC') && d.endsWith(`.${kind}`))
      const candidate = found && join(dir, found, file)
      if (candidate && existsSync(candidate) && (updating || (await sha256(candidate)) === lock.files[name])) {
        source = candidate
        break
      }
    }
    if (!source) throw new Error(`${file} bulunamadı: kilitli Visual C++ dağıtılabilir sürümü (Visual Studio Build Tools) gerekli`)
    await place(source, name)
  }
}

async function whisper() {
  const { version, url, sha256: expected } = lock.engines.whisper
  const missing = []
  for (const file of WHISPER_FILES) if (!(await verified(`whisper/${file}`))) missing.push(file)
  if (missing.length) {
    const dir = await unzip(await download(url, `whisper-${version}-bin-x64.zip`, expected))
    for (const file of missing) await place(join(dir, 'Release', file), `whisper/${file}`)
    await rm(dir, { recursive: true, force: true })
  }
  await vcRuntime()

  // Model büyük olduğundan yerindeki dosya kendi özetiyle denetlenir.
  const model = join(bin, 'whisper', 'model.bin')
  const sum = MODELS[WHISPER_MODEL]
  if (!sum) throw new Error(`Bilinmeyen model: ${WHISPER_MODEL}`)
  // Model yukarıdaki sabitle seçilir: kilit de onunla değişir.
  const moved = lock.files['whisper/model.bin'] !== sum
  lock.files['whisper/model.bin'] = sum
  if (!existsSync(model) || (await sha256(model)) !== sum) {
    const source = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${MODEL_REVISION}/ggml-${WHISPER_MODEL}.bin`
    await place(await download(source, `whisper-${WHISPER_MODEL}.bin`, sum), 'whisper/model.bin')
  }
  if (moved) await writeFile(lockFile, `${JSON.stringify(lock, null, 2)}\n`)

  // whisper-cli'nin `-dtw` adı: 'large-v3-turbo-q5_0' -> 'large.v3.turbo'.
  await writeFile(join(bin, 'whisper', 'model.preset'), `${WHISPER_MODEL.replace(/-q\d.*$/, '').replaceAll('-', '.')}\n`)

  if (updating || !has('whisper.cpp.LICENSE.txt', 'whisper-model.LICENSE.txt')) {
    await writeFile(join(bin, 'whisper.cpp.LICENSE.txt'), await text(`https://raw.githubusercontent.com/ggml-org/whisper.cpp/${version}/LICENSE`))
    // Model, OpenAI Whisper ağırlıklarının ggml biçimidir (v20250625).
    await writeFile(join(bin, 'whisper-model.LICENSE.txt'), await text('https://raw.githubusercontent.com/openai/whisper/31243bad24cc746f07d4c8bfdd2d974872cb1803/LICENSE'))
  }
}

/** Paketlemeden önce: her ikili dosya kilitteki özetle aynı olmalı, kilitte olmayan ikili bulunmamalı. */
async function check() {
  const pinned = JSON.parse(await readFile(lockFile, 'utf8')).files
  if (pinned['whisper/model.bin'] !== MODELS[WHISPER_MODEL]) throw new Error('Kilitteki model seçilen modelle aynı değil')
  for (const [name, sum] of Object.entries(pinned)) {
    if (!existsSync(join(bin, name)) || (await sha256(join(bin, name))) !== sum) throw new Error(`${name} eksik ya da kilitle uyuşmuyor; "npm run engines" çalıştırın`)
  }
  for (const entry of await readdir(bin, { recursive: true })) {
    const name = entry.replaceAll('\\', '/')
    if (/\.(exe|dll|pyd|bin|tmp)$/i.test(name) && !pinned[name]) throw new Error(`${name} kilit dosyasında yok`)
  }
  console.log('motorlar kilitle aynı')
}

if (process.argv.includes('--check')) {
  await check()
  process.exit(0)
}

await mkdir(bin, { recursive: true })
await mkdir(cache, { recursive: true })
manifest = JSON.parse(await readFile(manifestFile, 'utf8').catch(() => '{}'))
const pinned = JSON.parse(await readFile(lockFile, 'utf8'))
const lock = updating ? await latest() : pinned
// whisper.cpp sürümü elle yükseltilir: `--update` onu olduğu gibi taşır.
lock.engines.whisper = pinned.engines.whisper
await ytdlp()
await deno()
await ffmpeg()
await whisper()
if (updating) await writeFile(lockFile, `${JSON.stringify(lock, null, 2)}\n`)
console.log(`motorlar hazır: ${bin}`)
