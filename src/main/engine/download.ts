import { existsSync, readdirSync, renameSync } from 'node:fs'
import { mkdir, open, readdir, rm, rmdir, stat, statfs } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Clip, MediaInfo, Preset, Warning } from '@shared/types'
import { composeName, freeBaseName, OUTPUT_EXTENSIONS, type Naming } from '../lib/filenames'
import { baseArgs, networkArgs, presetArgs, type ArgContext, type EnginePaths } from './args'
import { finishClip } from './clip'
import { EngineError, mapJobError } from './errors'
import { probe, toUniversal } from './ffmpeg'
import type { Engines } from './paths'
import { ProgressAggregator, type PlannedStream, type ProgressState } from './progress'
import { run } from './run'

export const TEMP_DIR = '.videofly-temp'
export const workDir = (folder: string, id: string): string => join(folder, TEMP_DIR, id)

export interface JobRequest {
  id: string
  url: string
  title: string
  naming?: Naming
  videoId?: string
  preset: Preset
  clip?: Clip
  /** Videonun bilinen süresi. */
  duration?: number
  folder: string
  context: ArgContext
  rateKBps: number
  proxy: string
  cookieArgs: string[]
  signal: AbortSignal
  onProgress: (state: ProgressState & { speed?: number; eta?: number }) => void
  onProcessing: () => void
  log: (message: string) => void
  /** Altyazı 429 verince beklenecek süre. */
  subtitleRetryMs?: number
}

export interface JobResult { files: string[]; extras: string[]; media: MediaInfo; bytes: number; warnings: Warning[] }

const SEP = '\t'
const TEMPLATES = [
  '--print', `before_dl:__vfdate__${SEP}%(upload_date>%Y%m%d|)s`,
  '--print', `before_dl:__vfplan__${SEP}%(playlist_index|1)s${SEP}%(n_entries|1)s${SEP}%(format_id)s${SEP}%(filesize,filesize_approx|0)s${SEP}%(requested_formats.:.{format_id,filesize,filesize_approx})j`,
  '--print', `after_move:__vffile__${SEP}%(filepath)s`,
  '--progress-template', `download:__vfp__${SEP}%(info.playlist_index|1)s${SEP}%(info.format_id)s${SEP}%(progress.status)s${SEP}%(progress.downloaded_bytes|0)s${SEP}%(progress.total_bytes,progress.total_bytes_estimate|0)s${SEP}%(progress.speed|0)s${SEP}%(progress.eta|0)s`,
  '--progress-template', `postprocess:__vfpp__${SEP}%(progress.postprocessor)s`
]

const QUIET_STEPS = /^(MoveFiles|ThumbnailsConvertor|SubtitlesConvertor|SponsorBlock|MetadataParser)/

const SUBTITLE_RETRY_MS = 8_000

/** steps: hata metni adımı söylemediğinde ("Conversion failed!") bakılan yt-dlp işlemleri. */
interface Extra { warning: Warning; pattern: RegExp; steps: RegExp; disable: (preset: Preset) => Preset }
/** Bunlar yüzünden video başarısız sayılmaz: özellik kapatılıp yeniden denenir. */
const EXTRAS: Extra[] = [
  { warning: 'subtitles', pattern: /subtitle/i, steps: /^(EmbedSubtitle|SubtitlesConvertor)$/, disable: (p) => ({ ...p, subtitles: { ...p.subtitles, enabled: false } }) },
  { warning: 'thumbnail', pattern: /thumbnail/i, steps: /^(EmbedThumbnail|ThumbnailsConvertor)$/, disable: (p) => ({ ...p, embedThumbnail: false, saveThumbnail: false }) },
  { warning: 'sponsorblock', pattern: /sponsorblock/i, steps: /^ModifyChapters$/, disable: (p) => ({ ...p, sponsorBlock: false }) },
  { warning: 'metadata', pattern: /(?!)/, steps: /^Metadata$/, disable: (p) => ({ ...p, embedMetadata: false }) }
]

/** FFmpeg dosyanın bir kopyasını yazar; yer yoksa yt-dlp yarım kopyayı siler ve asıl neden görünmez. */
async function lacksRoom(dir: string): Promise<boolean> {
  try {
    const sizes = await Promise.all((await readdir(dir)).map(async (name) => (await stat(join(dir, name))).size))
    const { bavail, bsize } = await statfs(dir)
    return bavail * bsize < sizes.reduce((sum, size) => sum + size, 0) * 1.05
  } catch {
    return false
  }
}

export function parsePlan(parts: string[]): { entry: number; entries: number; streams: PlannedStream[] } {
  const [entry, entries, formatId = '', size, json = ''] = parts
  let formats: { format_id?: string; filesize?: number; filesize_approx?: number }[] = []
  try {
    const parsed: unknown = JSON.parse(json)
    if (Array.isArray(parsed)) formats = parsed
  } catch {
    // Tek akışta alan "NA" gelir.
  }
  const streams = formats.length
    ? formats.map((f) => ({ formatId: f.format_id ?? '', bytes: f.filesize ?? f.filesize_approx }))
    : [{ formatId, bytes: Number(size) || undefined }]
  return { entry: Number(entry) || 1, entries: Number(entries) || 1, streams }
}

async function fetchFiles(engines: Engines, job: JobRequest, preset: Preset, dir: string): Promise<{ files: string[]; date?: string; stderr: string; code: number; step: string }> {
  const paths = engines.paths()
  const args = [
    ...baseArgs(paths, dirname(paths.ffmpeg)),
    ...networkArgs(job),
    ...job.cookieArgs,
    ...presetArgs(preset, { ...job.context, clip: job.clip }),
    '-N', '4', '--retries', '5', '--fragment-retries', '10', '--abort-on-unavailable-fragments',
    '--windows-filenames', '--no-mtime', '--continue',
    '--no-simulate', '--newline', '--progress', '--progress-delta', '0.15', ...TEMPLATES,
    // Gömülen başlıkta gönderi bağlantıları kalmasın.
    '--replace-in-metadata', 'title', 'https?://\\S+', '',
    '-P', `home:${dir}`, '-o', '%(playlist_index|0)s.%(ext)s',
    '--', job.url
  ]

  const aggregator = new ProgressAggregator()
  let planned: Set<string> | undefined
  const files = new Set<string>()
  let date: string | undefined
  const clipLength = job.clip ? job.clip.end - job.clip.start : 0
  let clipFraction = 0
  let step = ''

  const result = await run(paths.ytdlp, args, {
    signal: job.signal,
    env: engines.env(),
    holdsEngine: true,
    onStdout: (line) => {
      const [tag, ...parts] = line.split(SEP)
      if (tag === '__vfplan__') {
        const plan = parsePlan(parts)
        planned = new Set(plan.streams.map((s) => s.formatId))
        aggregator.start(plan.entry, plan.entries, plan.streams)
      } else if (tag === '__vfp__') {
        const [entry, formatId = '', status, downloaded, total, speed, eta] = parts
        if (!planned?.has(formatId)) return
        const state = aggregator.update({
          formatId, entry: Number(entry), downloaded: Number(downloaded) || 0,
          total: Number(total) || undefined, finished: status === 'finished'
        })
        job.onProgress({ ...state, speed: Number(speed) || undefined, eta: Number(eta) || undefined })
      } else if (tag === '__vfdate__') {
        date ??= parts[0] || undefined
      } else if (tag === '__vffile__' && parts[0]) {
        files.add(parts[0])
      }
    },
    onStderr: (line) => {
      // yt-dlp işlem adımlarını (indirme ilerlemesinden farklı olarak) stderr'e yazar.
      if (line.startsWith(`__vfpp__${SEP}`)) {
        step = line.slice(line.indexOf(SEP) + 1).trim()
        if (step && !QUIET_STEPS.test(step)) job.onProcessing()
        return
      }
      // Klipte indirmeyi ffmpeg yapar; ilerleme onun zaman damgasından okunur.
      const time = /\btime=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line)
      if (time && clipLength > 0) {
        const seconds = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3])
        clipFraction = Math.max(clipFraction, Math.min(0.99, seconds / clipLength))
        job.onProgress({ fraction: clipFraction, bytesDone: 0 })
      }
    }
  })
  return { files: [...files].filter((f) => existsSync(f)), date, stderr: result.stderr, code: result.code, step }
}

/** İndirilen dosyaları yan dosyalarıyla hedef klasöre, var olanı ezmeden taşır. */
export function moveOutputs(job: Pick<JobRequest, 'title' | 'naming' | 'videoId' | 'preset' | 'folder'>, dir: string, files: string[]): { files: string[]; extras: string[] } {
  // Tek bir yabancı dosya bile varsa hiçbiri taşınmaz.
  const foreign = files.find((f) => !OUTPUT_EXTENSIONS.has(extname(f).toLowerCase()))
  if (foreign) throw new EngineError('unsupported', `İzin verilmeyen dosya türü: ${extname(foreign) || '(uzantısız)'}`)
  const listing = readdirSync(dir)
  const wanted = [
    ...(job.preset.subtitles.enabled && !job.preset.subtitles.embed ? ['srt', 'vtt', 'ass'] : []),
    ...(job.preset.saveThumbnail ? ['jpg', 'png', 'webp'] : [])
  ]
  const out: { files: string[]; extras: string[] } = { files: [], extras: [] }
  files.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const name = composeName(job.title, job.naming)
  files.forEach((file, index) => {
    const stem = basename(file, extname(file))
    const sidecars = listing.filter((name) => name.startsWith(`${stem}.`) && name !== basename(file) && wanted.includes(extname(name).slice(1).toLowerCase()))
    const suffixes = [extname(file).toLowerCase(), ...sidecars.map((name) => name.slice(stem.length))]
    // Aşağıdaki denetim ve taşıma eşzamanlı: başka iş araya girip aynı adı alamaz.
    const base = freeBaseName({
      dir: job.folder,
      title: files.length > 1 ? `${name} (${index + 1})` : name,
      id: job.videoId,
      suffixes,
      exists: existsSync,
      join
    })
    const target = join(job.folder, base + suffixes[0])
    renameSync(file, target)
    out.files.push(target)
    sidecars.forEach((name, i) => {
      const extra = join(job.folder, base + suffixes[i + 1])
      renameSync(join(dir, name), extra)
      out.extras.push(extra)
    })
  })
  return out
}

export async function removeWorkDir(folder: string, id: string): Promise<void> {
  await rm(workDir(folder, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined)
  await rmdir(join(folder, TEMP_DIR)).catch(() => undefined)
}

/** yt-dlp'nin başarılı saydığı ama açılmayacak dosya: video diye gelen web sayfası ya da boş inen kesit. */
async function hollow(paths: EnginePaths, file: string, job: JobRequest): Promise<EngineError | undefined> {
  const handle = await open(file, 'r')
  let head: string
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(512), 0, 512, 0)
    head = buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
  if (/^\uFEFF?\s*<(!doctype html|html)\b/i.test(head)) return new EngineError('unsupported', 'Sunucu video yerine web sayfası gönderdi')
  // Kaynak eksik veri gönderince FFmpeg akışsız bir kapsayıcı yazıp başarıyla çıkar.
  if (!job.clip) return undefined
  const media = await probe(paths, file, job.signal)
  if (!media.vcodec && !media.acodec) return new EngineError('network', 'Kesit boş indi: kaynak eksik veri gönderdi')
  // Bağlantı yarıda kapanınca da FFmpeg başarıyla çıkar. Süre yuvarlak yazılmış olabilir: bir saniyelik pay.
  const wanted = job.duration ? Math.min(job.clip.end, job.duration) - job.clip.start : 0
  return media.duration && media.duration < wanted * 0.9 - 1 ? new EngineError('network', 'Kesit eksik indi: bağlantı yarıda kesildi') : undefined
}

export async function download(engines: Engines, job: JobRequest): Promise<JobResult> {
  try {
    return await downloadInto(engines, job)
  } catch (e) {
    // Yarım veri yeniden deneme için kalır; boş klasör kalmaz (rmdir dolu klasörü silmez).
    await rmdir(workDir(job.folder, job.id)).then(() => rmdir(join(job.folder, TEMP_DIR))).catch(() => undefined)
    throw e
  }
}

async function downloadInto(engines: Engines, job: JobRequest): Promise<JobResult> {
  // Kesitleri FFmpeg indirir ve SOCKS bilmez: uyarıp doğrudan bağlanırdı.
  if (job.clip && /^socks/i.test(job.proxy)) throw new EngineError('unsupported', 'SOCKS vekil ile kesit indirilemez; HTTP vekil kullanın')
  const dir = workDir(job.folder, job.id)
  // Yarım kalan kesit baştan alınır: kalan dosya yeniden kesilirse aynı kesim iki kez uygulanır.
  if (job.clip) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  await mkdir(dir, { recursive: true })

  let preset = job.preset
  const pending = [...EXTRAS]
  const warnings: Warning[] = []
  const skipSubs: string[] = []
  const retried = new Set<string>()
  let forceMkv = false
  let files: string[]
  let date: string | undefined
  for (;;) {
    const result = await fetchFiles(engines, { ...job, context: { ...job.context, skipSubs, forceMkv } }, preset, dir)
    if (job.signal.aborted) throw new EngineError('unknown', 'aborted')
    if (result.code === 0) {
      files = result.files
      date = result.date
      break
    }
    const failure = mapJobError(result.stderr, preset.kind)
    // Tek dilin hatası (ör. 429) diğer dilleri düşürmesin.
    const lang = preset.subtitles.enabled ? /subtitles for '([\w-]+)'/.exec(failure.detail)?.[1] : undefined
    if (lang && !skipSubs.includes(lang)) {
      if (/HTTP Error 429|too many requests/i.test(failure.detail) && !retried.has(lang)) {
        retried.add(lang)
        job.log(`altyazı sınırlandı, ara verip yeniden deneniyor: ${lang}`)
        await delay(job.subtitleRetryMs ?? SUBTITLE_RETRY_MS, undefined, { signal: job.signal }).catch(() => undefined)
      } else {
        job.log(`altyazı dili atlanıyor: ${failure.detail}`)
        skipSubs.push(lang)
        if (!warnings.includes('subtitles')) warnings.push('subtitles')
      }
      if (job.signal.aborted) throw new EngineError('unknown', 'aborted')
      continue
    }
    // Windows'ta parça dosyası bazen birleştirilirken bulunamıyor; inen kısım korunup bir kez sürdürülür.
    if (/\[Errno 2\].*\.part-Frag\d+/.test(failure.detail) && !retried.has('fragment')) {
      retried.add('fragment')
      job.log(`parça dosyası bulunamadı, sürdürülüyor: ${failure.detail}`)
      continue
    }
    // "Conversion failed!" nedeni söylemez: son çalışan adıma bakılır.
    const step = /Postprocessing:/i.test(failure.detail) && failure.code === 'unknown' ? result.step : ''
    if (step && await lacksRoom(dir)) throw new EngineError('disk_full', `${failure.detail} (${step})`)
    if (step === 'Merger' && preset.kind === 'video' && !forceMkv) {
      forceMkv = true
      job.log(`birleştirme olmadı, MKV ile yeniden deneniyor: ${failure.detail}`)
      continue
    }
    const index = pending.findIndex((e) => e.pattern.test(failure.detail) || e.steps.test(step))
    if (index < 0 && step && !retried.has('fresh')) {
      // Bozuk inmiş veri yeniden denemede olduğu gibi kullanılırdı: bir kez baştan indirilir.
      retried.add('fresh')
      job.log(`${step} adımı olmadı, baştan indiriliyor: ${failure.detail}`)
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      await mkdir(dir, { recursive: true })
      continue
    }
    if (index < 0 || failure.code === 'disk_full' || failure.code === 'bot_check') throw new EngineError(failure.code, step ? `${failure.detail} (${step})` : failure.detail)
    job.log(`ek özellik kapatılıp yeniden deneniyor${step && ` (${step})`}: ${failure.detail}`)
    const [extra] = pending.splice(index, 1)
    if (!warnings.includes(extra!.warning)) warnings.push(extra!.warning)
    preset = extra!.disable(preset)
  }
  if (!files.length) throw new EngineError('no_video', 'yt-dlp dosya üretmedi')

  const paths = engines.paths()
  for (const file of files) {
    const flaw = await hollow(paths, file, job)
    if (!flaw) continue
    // Yarım veri sayılmaz: kalırsa yeniden denemede yt-dlp 'zaten indirildi' der.
    await removeWorkDir(job.folder, job.id)
    throw flaw
  }
  if (job.clip) {
    for (const file of files) {
      job.onProcessing()
      await finishClip(paths, file, job.clip, preset, job.signal)
    }
  }
  if (preset.kind === 'video' && preset.compat === 'universal') {
    for (const [i, file] of files.entries()) {
      job.onProcessing()
      const media = await probe(paths, file, job.signal)
      files[i] = await toUniversal(paths, file, media, job.signal, () => job.onProcessing())
    }
  }
  if (job.signal.aborted) throw new EngineError('unknown', 'aborted')

  const moved = moveOutputs({ ...job, preset, naming: { ...job.naming, date } }, dir, files)
  await removeWorkDir(job.folder, job.id)
  // Dosya artık yerinde: ölçüm başarısız olsa da indirme bitmiştir.
  const measured = await probe(paths, moved.files[0]!).catch(() => undefined)
  const { pixFmt: _pix, duration: _duration, cover: _cover, subtitles: embedded, ...media } = measured ?? {}
  // Videoda istenen altyazı hiç yoksa yt-dlp hata vermez; kullanıcı yine de bilsin.
  if (measured && preset.kind === 'video' && preset.subtitles.enabled && preset.subtitles.langs.length && !warnings.includes('subtitles')) {
    const found = preset.subtitles.embed ? embedded : moved.extras.some((file) => /\.(srt|vtt|ass)$/i.test(file))
    if (!found) warnings.push('subtitles')
  }
  let bytes = 0
  for (const file of moved.files) bytes += (await stat(file)).size
  return { ...moved, media, bytes, warnings }
}
