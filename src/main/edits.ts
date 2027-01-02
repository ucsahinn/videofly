/** Düzenleme işleri: istek doğrulama, sıra (aynı anda bir iş), iptal ve çıktının yayımlanması. */
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, rmdirSync, rmSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { AppEvent, CaptionWord, EditJob, EditRequest, EditSteps, ErrorCode, Result } from '@shared/types'
import { captionLayout, type CaptionLayout, clean, HEADLINE_SECONDS, headlineAss, SHAPE_HEIGHT, sentences, toAss, toSrt, type Word } from './engine/captions'
import { SRT_LIMIT, type Chapter } from './engine/clip'
import {
  copyArgs, copyExtension, copyJoinArgs, decodeText, editError, encodeArgs, filterGraph, findSidecars, GIF_SECONDS, INVISIBLE, isSilenceLine, joinArgs, joinGraph, LOUDNORM,
  keepRanges, outFraction, parseSilences, pickSubtitle,
  plainSrt, uniqueSrt, probeSource, silenceArgs, snapRanges, totalLength, without, type Plan, type Range, type SourceInfo, type SubtitleSource
} from './engine/edit'
import { toClip } from './settings'
import { FORMAT_GUARD } from './engine/args'
import { EngineError, toFailure } from './engine/errors'
import type { Engines } from './engine/paths'
import { run, type RunOptions } from './engine/run'
import { freeBaseName, MEDIA_EXTENSIONS, PATH_LIMIT, safeName, truncate } from './lib/filenames'
import { canTranscribe, transcribe } from './speech'

export interface EditDeps {
  item: (id: string) => { filePath?: string; title: string; missing?: boolean; status: string } | undefined
  engines: Engines
  temp: string
  language: () => 'tr' | 'en'
  emit: (e: AppEvent) => void
  show: (path: string) => void
  log: (m: string) => void
}

export interface EditInfo { duration: number; hasAudio: boolean; hasSubtitles: boolean; chapters: Chapter[] }

interface Task {
  job: EditJob
  req: EditRequest
  file: string
  abort: AbortController
  /** Yazılmakta olan geçici çıktı. */
  part?: string
  /** FFmpeg'in okuyacağı dosya özgün dosya değilse. */
  input?: string
  /** Bölümlere ayırma işi. */
  split?: boolean
  /** Konuşmayı yanına SRT olarak yazma işi. */
  srt?: boolean
  /** Dosya yazmadan döküm: sözcükler bellekte tutulur. */
  draft?: boolean
  /** İndirme sonrası düzenleme: konuşma bulunamazsa altyazısız sürer. */
  lenient?: boolean
  /** Bu işin açtığı klasör ve içine yazdıkları; iptal ve hatada yalnız bunlar silinir. */
  made?: { dir: string; files: string[] }
  /** İş sonuçlanınca (bitti, hata, iptal) çağrılır; kapanışta çağrılmaz. */
  settled?: () => void
}

const CHAPTER_LIMIT = 200
/** Altyazı konuşmadan çıkarılırken ilerlemenin bu kadarı döküme ayrılır. */
const SPEECH_SHARE = 0.6
const PART_LIMIT = 50
/** Parçaların birleştirilmesine ayrılan ilerleme payı. */
const JOIN_SHARE = 0.1
/** Arayüzden gelen düzeltilmiş döküm ve açılış yazısı için sınırlar. */
const WORD_LIMIT = 20_000
const WORD_CHARS = 100
const HEADLINE_CHARS = 80
const DRAFT_KEPT = 5

const fail = (code: ErrorCode, detail: string): { ok: false; error: { code: ErrorCode; detail: string } } => ({ ok: false, error: { code, detail } })
const invalid = (what: string): never => {
  throw new EngineError('unknown', `invalid request: ${what}`)
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Metin altyazıyla aynı temizlikten geçer: ASS komutu olamaz. */
const typed = (text: string): string => clean(text.replace(INVISIBLE, ''))

function parseWords(raw: unknown): CaptionWord[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > WORD_LIMIT) return invalid('words')
  let from = 0
  return Array.from(raw, (word: unknown) => {
    if (!isObject(word) || !finite(word.start) || !finite(word.end) || word.start < from || word.end <= word.start) return invalid('words')
    if (typeof word.text !== 'string' || word.text.length > WORD_CHARS) return invalid('words')
    const text = typed(word.text)
    if (!text) return invalid('words')
    from = word.start
    return { start: word.start, end: word.end, text }
  })
}

/** Arayüzden gelen istek güvenilmez: yalnız bilinen alanlar, doğru türde alınır. */
export function parseEditRequest(raw: unknown): EditRequest {
  if (!isObject(raw)) return invalid('request')
  const { id, clip, vertical, output } = raw
  if (typeof id !== 'string' || !id || id.length > 200) return invalid('id')
  if (output !== 'mp4' && output !== 'mp3' && output !== 'gif') return invalid('output')
  const req: EditRequest = { id, output }
  if (clip !== undefined) {
    if (!isObject(clip) || !finite(clip.start) || !finite(clip.end) || clip.start < 0 || clip.end - clip.start < 0.1) return invalid('clip')
    req.clip = { start: clip.start, end: clip.end }
  }
  if (raw.parts !== undefined) {
    const { parts } = raw
    if (req.clip || !Array.isArray(parts) || !parts.length || parts.length > PART_LIMIT) return invalid('parts')
    req.parts = Array.from(parts, (p: unknown) => {
      if (!isObject(p) || !finite(p.start) || !finite(p.end) || p.start < 0 || p.end - p.start < 0.1) return invalid('parts')
      return { start: p.start, end: p.end }
    })
  }
  if (vertical !== undefined) {
    if (!isObject(vertical) || (vertical.mode !== 'blur' && vertical.mode !== 'crop')) return invalid('vertical')
    if (!finite(vertical.position) || vertical.position < 0 || vertical.position > 1) return invalid('position')
    const shape = vertical.shape
    if (shape !== undefined && shape !== '9:16' && shape !== '1:1' && shape !== '4:5') return invalid('shape')
    req.vertical = { mode: vertical.mode, position: vertical.position, ...(shape && { shape }) }
  }
  const { headline, words, captionLook: look, silenceGap: gap } = raw
  if (headline !== undefined) {
    if (typeof headline !== 'string' || headline.length > HEADLINE_CHARS) return invalid('headline')
    const text = typed(headline)
    if (text) req.headline = text
  }
  if (words !== undefined) req.words = parseWords(words)
  if (look !== undefined) {
    if (!isObject(look)) return invalid('captionLook')
    const { size, place } = look
    if (size !== 's' && size !== 'm' && size !== 'l') return invalid('captionLook')
    if (place !== 'bottom' && place !== 'middle' && place !== 'top') return invalid('captionLook')
    req.captionLook = { size, place }
  }
  if (raw.drop !== undefined) {
    const { drop } = raw
    if (!Array.isArray(drop) || drop.length > 2000) return invalid('drop')
    const ranges = Array.from(drop, (d: unknown) => toClip(d) ?? invalid('drop')).sort((a, b) => a.start - b.start)
    if (ranges.length) req.drop = ranges
  }
  if (gap !== undefined) {
    if (!finite(gap) || gap < 0.3 || gap > 3) return invalid('silenceGap')
    req.silenceGap = gap
  }
  const style = raw.captionStyle
  if (style !== undefined && style !== 'lines' && style !== 'words' && style !== 'box' && style !== 'single') return invalid('captionStyle')
  if (style) req.captionStyle = style
  for (const key of ['burnSubtitles', 'transcribe', 'cutSilence', 'loudness', 'denoise', 'separate', 'lossless'] as const) {
    const value = raw[key]
    if (value !== undefined && typeof value !== 'boolean') return invalid(key)
    if (value) req[key] = true
  }
  if (req.separate && !req.parts) return invalid('separate')
  // Yeniden kodlamadan kesmede görüntüye ve sese dokunulamaz.
  if (req.lossless && (!(req.clip || req.parts) || output !== 'mp4' || req.vertical || req.headline || req.burnSubtitles ||
    req.cutSilence || req.drop || req.loudness || req.denoise)) return invalid('lossless')
  return req
}

/** İndirme sonrası uygulanacak adımlar: kimlik, kesit ve sözcük taşımaz. */
export function parseSteps(raw: unknown): EditSteps {
  if (!isObject(raw)) return invalid('then')
  const { id: _id, clip: _clip, words: _words, drop: _drop, parts: _parts, separate: _separate, lossless: _lossless, ...steps } = parseEditRequest({ ...raw, id: 'then', clip: undefined, words: undefined, drop: undefined, parts: undefined, separate: undefined, lossless: undefined })
  return steps
}

/** Diskten gelen adımlar: bozuksa yok sayılır. */
export function toSteps(raw: unknown): EditSteps | undefined {
  try {
    return raw === undefined ? undefined : parseSteps(raw)
  } catch {
    return undefined
  }
}

const LABELS = {
  tr: { parts: 'parçalar', denoise: 'gürültüsüz', vertical: 'dikey', square: 'kare', clip: 'kesit', burn: 'altyazılı', chapters: 'bölümler', chapter: 'Bölüm', silence: 'sessizliksiz', loudness: 'ses ayarlı', other: 'düzenlenmiş' },
  en: { parts: 'parts', denoise: 'denoised', vertical: 'vertical', square: 'square', clip: 'clip', burn: 'subtitled', chapters: 'chapters', chapter: 'Chapter', silence: 'no silence', loudness: 'leveled', other: 'edited' }
}

function labelOf(req: EditRequest, language: 'tr' | 'en'): string {
  const l = LABELS[language]
  if (req.output !== 'mp3' && req.vertical) return req.vertical.shape === '1:1' ? l.square : l.vertical
  if (req.parts) return l.parts
  if (req.clip) return l.clip
  if (req.output !== 'mp3' && req.burnSubtitles) return l.burn
  return req.cutSilence ? l.silence : req.loudness ? l.loudness : req.denoise ? l.denoise : l.other
}

/** Parça dosyasının adındaki zaman: 0.12, 1.02.03. */
function moment(seconds: number): string {
  const s = Math.floor(seconds)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}.${pad(Math.floor(s / 60) % 60)}.${pad(s % 60)}` : `${Math.floor(s / 60)}.${pad(s % 60)}`
}

/** Ad yayımlama anında seçilir; denetimle yeniden adlandırma arasında bekleme yok. */
function publish(task: Task, file: string, part: string, label: string, ext: string): string {
  const dir = dirname(file)
  const suffix = ` (${label})`
  const name = freeBaseName({ dir, title: `${truncate(basename(file, extname(file)), 140 - suffix.length)}${suffix}`, suffixes: [ext], exists: existsSync, join })
  const target = join(dir, name + ext)
  renameSync(part, target)
  task.part = undefined
  return target
}

/** Çıktı dosyasının yanında bu işe ait yeni klasör. */
async function openFolder(task: Task, file: string, label: string): Promise<NonNullable<Task['made']>> {
  const parent = dirname(file)
  const suffix = ` (${label})`
  const stem = truncate(basename(file, extname(file)), Math.max(10, Math.min(80, PATH_LIMIT - parent.length - suffix.length - 50)))
  const dir = join(parent, freeBaseName({ dir: parent, title: `${stem}${suffix}`, suffixes: [''], exists: existsSync, join }))
  // Var olan klasöre yazılmaz: recursive verilmediği için çakışma hata olur.
  await mkdir(dir)
  return (task.made = { dir, files: [] })
}

/** concat listesi; adlar bizim verdiğimiz yalın adlardır, kaçış gerekmez. */
const writeList = (work: string, names: string[]): Promise<void> => writeFile(join(work, 'list.txt'), names.map((n) => `file '${n}'\n`).join(''), 'utf8')

const LEFTOVER = /^\.vf-[\w-]{8}\.part\.\w{2,5}$/

export class Edits {
  private waiting: Task[] = []
  private current?: Task
  private finished = new Map<string, string>()
  private drafts = new Map<string, CaptionWord[]>()
  private closed = false

  constructor(private readonly deps: EditDeps) {}

  private source(id: unknown): { file: string; title: string } {
    const item = typeof id === 'string' ? this.deps.item(id) : undefined
    if (!item?.filePath || item.status !== 'done') throw new EngineError('unavailable', 'Dosya bulunamadı')
    if (item.missing || !existsSync(item.filePath)) throw new EngineError('file_missing', 'Dosya silinmiş ya da taşınmış')
    if (!MEDIA_EXTENSIONS.includes(extname(item.filePath).toLowerCase())) throw new EngineError('file_access', 'Bu dosya türü düzenlenmez')
    return { file: item.filePath, title: item.title }
  }

  private options(signal?: AbortSignal): RunOptions {
    return { env: this.deps.engines.env(), signal }
  }

  private probe(file: string, signal?: AbortSignal): Promise<SourceInfo> {
    return probeSource(this.deps.engines.paths(), file, this.options(signal))
  }

  private subtitleOf(file: string, source: SourceInfo): SubtitleSource | undefined {
    const language = this.deps.language()
    return pickSubtitle(findSidecars(file, language), source.subtitles, language)
  }

  async info(id: unknown): Promise<Result<EditInfo>> {
    try {
      const { file } = this.source(id)
      const source = await this.probe(file)
      return {
        ok: true,
        value: { duration: source.duration, hasAudio: source.hasAudio, hasSubtitles: !!this.subtitleOf(file, source), chapters: source.chapters }
      }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  /**
   * İndirme bitince istenen düzenleme. İş sonuçlanınca çözülür; uygulama kapanırsa çözülmez ki
   * sonraki açılışta yeniden yapılsın.
   */
  async after(id: string, steps: EditSteps): Promise<void> {
    const info = await this.info(id)
    const req: EditRequest = { ...steps, id }
    if (info.ok && !info.value.hasSubtitles && req.burnSubtitles) {
      if (req.output !== 'mp3' && info.value.hasAudio && canTranscribe(this.deps.engines)) req.transcribe = true
      else delete req.burnSubtitles
    }
    return new Promise((resolve) => {
      void this.start(req, { settled: resolve, lenient: true }).then((result) => {
        if (result.ok || this.closed) return
        // Bu arada listeden kaldırıldıysa söylenecek bir şey yok.
        if (!this.deps.item(id)) return resolve()
        this.deps.log(`indirme sonrası düzenleme başlamadı: ${result.error.code} ${result.error.detail}`)
        this.emit({ id: randomUUID(), downloadId: id, title: this.deps.item(id)?.title ?? '', status: 'error', progress: null, error: result.error })
        resolve()
      })
    })
  }

  async splitChapters(id: unknown, output: unknown): Promise<Result<EditJob>> {
    try {
      if (output !== 'mp4' && output !== 'mp3') return invalid('output')
      const { file, title } = this.source(id)
      const source = await this.probe(file)
      const req: EditRequest = { id: id as string, output }
      this.check(req, file, source)
      if (!source.chapters.length) return fail('unavailable', 'Dosyada bölüm yok')
      return this.enqueue(req, file, title, { split: true })
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  edit(raw: unknown): Promise<Result<EditJob>> {
    return this.start(raw, {})
  }

  private async start(raw: unknown, extra: Partial<Task>): Promise<Result<EditJob>> {
    try {
      const req = parseEditRequest(raw)
      const { file, title } = this.source(req.id)
      const source = await this.probe(file)
      // Dosya okunurken indirme listeden kaldırılmış olabilir.
      this.source(req.id)
      this.check(req, file, source)
      return this.enqueue(req, file, title, extra)
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  /** Konuşmayı medya dosyasının yanına `<ad>.<dil>.srt` olarak yazar. */
  async transcribe(id: unknown): Promise<Result<EditJob>> {
    try {
      const { file, title } = this.source(id)
      this.checkSpeech(await this.probe(file))
      return this.enqueue({ id: id as string, output: 'mp4' }, file, title, { srt: true })
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  /** Konuşmayı düzeltilsin diye yazıya çevirir; dosya yazmaz, sözcükler captionWords ile alınır. */
  async captionDraft(id: unknown, clip?: unknown): Promise<Result<EditJob>> {
    try {
      const req = parseEditRequest({ id, clip, output: 'mp4' })
      const { file, title } = this.source(req.id)
      const source = await this.probe(file)
      this.source(req.id)
      this.checkSpeech(source)
      this.checkClip(req, source)
      return this.enqueue(req, file, title, { draft: true })
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  captionWords(jobId: unknown): Result<CaptionWord[]> {
    const words = typeof jobId === 'string' ? this.drafts.get(jobId) : undefined
    if (!words) return fail('unavailable', 'Döküm bulunamadı')
    return { ok: true, value: words.map((w) => ({ ...w })) }
  }

  private checkClip(req: EditRequest, source: SourceInfo): void {
    if (req.clip && source.duration && req.clip.start > source.duration - 0.1) invalid('clip')
    // Ses görüntüden uzun olabilir: yalnız ses kalan yerden görüntülü dosya çıkmaz.
    const end = req.output === 'mp3' ? undefined : source.video?.end
    if (end && [req.clip, ...(req.parts ?? [])].some((c) => c && c.start > end - 0.05)) throw new EngineError('no_video', 'Seçilen yerde görüntü yok, yalnız ses var')
  }

  private checkSpeech(source: SourceInfo): void {
    this.deps.engines.whisper()
    if (!source.hasAudio) throw new EngineError('no_video', 'Dosyada ses yok')
  }

  private enqueue(req: EditRequest, file: string, title: string, extra: Partial<Task>): Result<EditJob> {
    if (this.closed) return fail('unknown', 'aborted')
    const job: EditJob = { id: randomUUID(), downloadId: req.id, title, status: 'running', progress: null }
    this.waiting.push({ ...extra, job, req, file, abort: new AbortController() })
    const accepted = { ...job }
    this.emit(job)
    void this.next()
    return { ok: true, value: accepted }
  }

  private check(req: EditRequest, file: string, source: SourceInfo): void {
    if (req.output === 'mp3') {
      if (!source.hasAudio) throw new EngineError('no_video', 'Dosyada ses yok')
    } else {
      if (!source.video) throw new EngineError('no_video', 'Dosyada görüntü yok')
      if (req.burnSubtitles && !req.words && !this.subtitleOf(file, source)) {
        if (!req.transcribe) throw new EngineError('unavailable', 'Altyazı bulunamadı')
        this.checkSpeech(source)
      }
    }
    this.checkClip(req, source)
    const end = source.duration
    if (end && req.parts?.some((p) => p.start > end - 0.1 || p.end > end + 0.1)) invalid('parts')
  }

  cancel(jobId: unknown): void {
    if (this.current && this.current.job.id === jobId) return this.current.abort.abort()
    const index = this.waiting.findIndex((t) => t.job.id === jobId)
    if (index < 0) return
    const [task] = this.waiting.splice(index, 1)
    this.emit({ ...task!.job, status: 'cancelled' })
    task!.settled?.()
  }

  /** Listeden kaldırılan indirmelerin işleri: hepsi iptal edilir, süren işin dosyayı bırakması beklenir. */
  async drop(ids: string[]): Promise<void> {
    for (const { job } of this.waiting.filter((t) => ids.includes(t.job.downloadId))) this.cancel(job.id)
    const task = this.current
    if (!task || !ids.includes(task.job.downloadId)) return
    task.abort.abort()
    for (let tries = 0; tries < 200 && this.current === task; tries++) await new Promise((done) => setTimeout(done, 50))
  }

  showResult(jobId: unknown): Result<null> {
    const path = typeof jobId === 'string' ? this.finished.get(jobId) : undefined
    if (!path) return fail('unavailable', 'Dosya bulunamadı')
    if (!existsSync(path)) return fail('file_missing', 'Dosya silinmiş ya da taşınmış')
    this.deps.show(path)
    return { ok: true, value: null }
  }

  /** Açılışta: çökme ya da elektrik kesintisinden kalan yarım dosyalar. Yalnız bizim verdiğimiz ad kalıbı silinir. */
  async sweepLeftovers(files: string[]): Promise<void> {
    for (const dir of new Set(files.map((file) => dirname(file)))) {
      for (const name of await readdir(dir).catch(() => [])) {
        // İş bu arada başlamış olabilir: onun dosyasına dokunulmaz.
        if (!LEFTOVER.test(name) || name.startsWith(`.vf-${this.current?.job.id.slice(0, 8)}.`)) continue
        await rm(join(dir, name), { force: true }).catch((e) => this.deps.log(`düzenleme: silinemedi ${String(e)}`))
      }
    }
  }

  /** Çıkışta: süreç kapatılır ve yarım dosya eşzamanlı silinir. */
  shutdown(): void {
    this.closed = true
    this.waiting = []
    const task = this.current
    if (!task) return
    task.abort.abort()
    // Süreç kapanana kadar dosya kilitli kalır: kısa süre denenir.
    const pause = new Int32Array(new SharedArrayBuffer(4))
    for (const path of [task.part, ...(task.made?.files ?? [])]) {
      if (!path) continue
      let tries = 0
      for (; tries < 40; tries++) {
        try {
          rmSync(path, { force: true })
          break
        } catch {
          Atomics.wait(pause, 0, 0, 50)
        }
      }
      if (tries === 40) this.deps.log(`düzenleme: yarım dosya silinemedi ${path}`)
    }
    try {
      if (task.made) rmdirSync(task.made.dir)
    } catch {
      // Klasörde bu işin yazmadığı bir şey varsa kalır.
    }
  }

  private emit(job: EditJob): void {
    if (!this.closed) this.deps.emit({ type: 'edit', job: { ...job } })
  }

  private async next(): Promise<void> {
    if (this.current || this.closed) return
    const task = this.waiting.shift()
    if (!task) return
    this.current = task
    const { job, abort } = task
    const work = join(this.deps.temp, `edit-${job.id}`)
    try {
      const path = task.draft ? await this.draft(task, work)
        : task.srt ? await this.writeTranscript(task, work)
          : task.split ? await this.split(task, work) : await this.process(task, work)
      if (path) this.finished.set(job.id, path)
      // Biten işin dosyaları artık silinmez.
      task.made = undefined
      Object.assign(job, { status: 'done', progress: 1, ...(path && { filePath: path }) })
    } catch (e) {
      if (abort.signal.aborted) job.status = 'cancelled'
      else {
        job.status = 'error'
        job.error = toFailure(e)
        this.deps.log(`düzenleme hatası: ${job.error.code} ${job.error.detail}`)
      }
    } finally {
      const failed = job.status !== 'done'
      for (const path of [task.part, ...(failed ? task.made?.files ?? [] : []), work]) {
        if (path) await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((e) => this.deps.log(`düzenleme: silinemedi ${String(e)}`))
      }
      // Yalnız boşsa silinir: başkasının koyduğu dosyaya dokunulmaz.
      if (failed && task.made) await rmdir(task.made.dir).catch(() => undefined)
    }
    this.current = undefined
    this.emit(job)
    if (!this.closed) task.settled?.()
    void this.next()
  }

  private async split(task: Task, work: string): Promise<string> {
    const { req, job, file, abort } = task
    const signal = abort.signal
    this.source(req.id)
    const source = await this.probe(file, signal)
    this.check(req, file, source)
    // Bozuk dosyada üst üste binen bölümler aynı süreyi yeniden kodlatmasın.
    const chapters = [...source.chapters].sort((a, b) => a.start - b.start)
      .map((c, i, all) => ({ title: c.title, start: c.start, end: Math.min(c.end, source.duration || Infinity, all[i + 1]?.start ?? Infinity) }))
      .filter((c) => c.end - c.start >= 0.1)
      .slice(0, CHAPTER_LIMIT)
    if (!chapters.length) throw new EngineError('unavailable', 'Dosyada bölüm yok')
    await mkdir(work, { recursive: true })

    const l = LABELS[this.deps.language()]
    const made = await openFolder(task, file, l.chapters)
    const { dir } = made

    const ext = `.${req.output}`
    const digits = Math.max(2, String(chapters.length).length)
    const total = chapters.reduce((sum, c) => sum + c.end - c.start, 0)
    let done = 0
    job.progress = 0
    this.emit(job)
    for (const [index, chapter] of chapters.entries()) {
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
      const length = chapter.end - chapter.start
      const number = String(index + 1).padStart(digits, '0')
      const room = Math.max(1, Math.min(100, PATH_LIMIT - dir.length - digits - ext.length - 2))
      const target = join(dir, `${number} ${safeName(chapter.title, room, `${l.chapter} ${index + 1}`)}${ext}`)
      const output = (task.part = join(dir, `.vf-${job.id.slice(0, 8)}.part${ext}`))
      const plan: Plan = { input: file, output, format: req.output, source, clip: { start: chapter.start, end: chapter.end } }
      await this.encode(task, plan, work, length, (fraction) => (done + fraction * length) / total)
      renameSync(output, target)
      made.files.push(target)
      task.part = undefined
      done += length
    }
    return dir
  }

  /** Süzgeç dosyasıyla tek kodlama. */
  private async encode(task: Task, plan: Plan, work: string, length: number, overall?: (fraction: number) => number): Promise<void> {
    const { graph, maps } = filterGraph(plan)
    await writeFile(join(work, 'graph.txt'), graph, 'utf8')
    await this.ffmpeg(task, encodeArgs(plan, 'graph.txt', maps), plan.output, work, length, overall)
  }

  /** Tek ffmpeg çalıştırması: ilerleme ve boş çıktı denetimi. */
  private async ffmpeg(
    task: Task, args: string[], output: string, work: string, length: number, overall: (fraction: number) => number = (f) => f
  ): Promise<void> {
    const { job, abort: { signal } } = task
    if (signal.aborted) throw new EngineError('unknown', 'aborted')
    const result = await run(this.deps.engines.paths().ffmpeg, args, {
      ...this.options(signal),
      cwd: work,
      onStdout: (line) => {
        const fraction = outFraction(line, length)
        if (fraction === undefined || signal.aborted) return
        const value = overall(fraction)
        if (value - (job.progress ?? 0) >= 0.01) {
          job.progress = value
          this.emit(job)
        }
      }
    })
    if (signal.aborted) throw new EngineError('unknown', 'aborted')
    if (result.code !== 0) {
      // 3 sn'den kısa tam sessizlikte loudnorm geçersiz örnek üretir (AAC reddeder, LAME çöker); sessizliğin düzeyi de yoktur: onsuz yeniden denenir.
      const graph = /NaN\/\+-Inf|psymodel\.c/.test(result.stderr) ? await readFile(join(work, 'graph.txt'), 'utf8') : ''
      if (!graph.includes(`,${LOUDNORM}`)) throw editError(result.stderr)
      await writeFile(join(work, 'graph.txt'), graph.replace(`,${LOUDNORM}`, ''), 'utf8')
      await rm(output, { force: true })
      return this.ffmpeg(task, args, output, work, length, overall)
    }
    if (!(await stat(output)).size) throw new EngineError('unknown', 'Boş çıktı')
  }

  /** Açılış yazısını iş klasörüne koyar. */
  private async prepareHeadline(req: EditRequest, source: SourceInfo, work: string): Promise<Plan['headline']> {
    const { video } = source
    if (req.output === 'mp3' || !req.headline || !video) return undefined
    const vertical = req.vertical
    // Boyut süzgeç zincirindekiyle aynı: dikey yerleşim ya da çifte yuvarlanmış kaynak.
    const [width, height] = vertical
      ? [1080, SHAPE_HEIGHT[vertical.shape ?? '9:16']]
      : [Math.trunc(video.width / 2) * 2, Math.trunc(video.height / 2) * 2]
    const { ass, bottom } = headlineAss(req.headline, width, height)
    await writeFile(join(work, 'headline.ass'), ass, 'utf8')
    return { file: 'headline.ass', bottom }
  }

  /** Sessizlik ve silinen bölümler çıktıktan sonra kalacak aralıklar (aralığın kendi zamanında). */
  private async keptRanges(task: Task, source: SourceInfo, clip: Range | undefined, length: number): Promise<Range[]> {
    const { req, file, abort: { signal } } = task
    let keep: Range[] = [{ start: 0, end: length }]
    if (req.cutSilence && source.hasAudio && length > 0) {
      const lines: string[] = []
      const found = await run(this.deps.engines.paths().ffmpeg, silenceArgs(file, clip, req.silenceGap), {
        ...this.options(signal),
        onStderr: (line) => void (isSilenceLine(line) && lines.push(line))
      })
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
      if (found.code !== 0) throw editError(found.stderr)
      const loud = keepRanges(parseSilences(lines.join('\n'), length), length)
      // Baştan sona sessizse kesilmez.
      if (loud.length) keep = loud
    }
    if (req.drop && length > 0) {
      const from = clip?.start ?? 0
      keep = without(keep, req.drop.map((d) => ({ start: d.start - from, end: d.end - from })))
    }
    return source.video && req.output !== 'mp3' ? snapRanges(keep, source.video.fps) : keep
  }

  /** parts: her parça ayrı işlenir; sonra tek dosyada birleşir ya da klasörde ayrı kalır. */
  private async parts(task: Task, source: SourceInfo, work: string): Promise<string> {
    const { req, job, file, abort: { signal } } = task
    const visual = req.output !== 'mp3'
    const fps = visual ? source.video?.fps : undefined
    const ranges = req.parts!.map((p) => {
      const end = source.duration ? Math.min(p.end, source.duration) : p.end
      // Kare sınırına oturtulur: görüntü ile ses aynı sürede biter.
      return (fps ? snapRanges([{ start: p.start, end }], fps)[0] : undefined) ?? { start: p.start, end }
    })
    const total = totalLength(ranges)
    const l = LABELS[this.deps.language()]
    const ext = `.${req.output}`
    const made = req.separate ? await openFolder(task, file, l.parts) : undefined
    const headline = await this.prepareHeadline(req, source, work)
    const burn = visual && !!req.burnSubtitles
    const sidecar = burn && !req.words && this.subtitleOf(file, source) ? await this.prepareSubtitle(file, source, work, signal) : undefined
    const spoken = burn && !req.words && !sidecar
    const share = made ? 1 : 1 - JOIN_SHARE
    const segments: string[] = []
    let read = 0
    /** Birleşen dosyada şimdiye kadarki süre. */
    let offset = 0
    let captioned = false
    let cut = false
    job.progress = 0
    this.emit(job)

    for (const [index, range] of ranges.entries()) {
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
      // Gif yalnız ilk saniyeleri gösterir: gerisi işlenmez.
      if (!made && req.output === 'gif' && offset >= GIF_SECONDS) break
      const length = range.end - range.start
      let base = (read / total) * share
      let span = (length / total) * share
      read += length
      const keep = await this.keptRanges(task, source, range, length)
      const kept = totalLength(keep)
      if (!keep.length) {
        cut = true
        continue
      }
      const shorter = kept < length - 0.05
      cut ||= shorter
      const plan: Plan = {
        input: task.input ?? file, output: '', format: req.output, source, clip: range,
        vertical: visual ? req.vertical : undefined,
        captionLook: req.captionLook,
        keep: shorter ? keep : undefined,
        // Başlık yeni dosyanın ilk saniyelerindedir: birleşimde sonraki parçaya taşar.
        headline: headline && { ...headline, offset: made ? 0 : Math.min(offset, HEADLINE_SECONDS) }
      }
      if (burn) {
        const portrait = !!plan.vertical || (!!source.video && source.video.height > source.video.width)
        if (sidecar) plan.subtitle = sidecar
        else if (req.words) {
          // Parça dışındaki sözcük komşu satıra karışmasın.
          const words = req.words.filter((w) => w.end > range.start && w.start < range.end)
          plan.subtitle = await this.captions(req, words, portrait, headline?.bottom, work, true)
        } else {
          const { words } = await this.listen(task, file, range, length, work, span * SPEECH_SHARE, base)
          plan.subtitle = await this.captions(req, words, portrait, headline?.bottom, work)
          base += span * SPEECH_SHARE
          span *= 1 - SPEECH_SHARE
        }
        captioned ||= !!plan.subtitle
      }
      const size = req.output === 'gif' ? Math.min(shorter ? kept : length, GIF_SECONDS) : shorter ? kept : length
      const overall = (fraction: number): number => base + fraction * span
      if (made) {
        Object.assign(plan, { loudness: req.loudness && source.hasAudio, denoise: req.denoise && source.hasAudio })
        const wanted = req.parts![index]!
        const number = String(index + 1).padStart(String(ranges.length).length, '0')
        const target = join(made.dir, `${number} - ${moment(wanted.start)}-${moment(Math.min(wanted.end, source.duration || Infinity))}${ext}`)
        plan.output = task.part = join(made.dir, `.vf-${job.id.slice(0, 8)}.part${ext}`)
        await this.encode(task, plan, work, size, overall)
        renameSync(plan.output, target)
        made.files.push(target)
        task.part = undefined
      } else {
        const name = `seg${index}.mkv`
        // Ara dosya: gif'in paleti birleşimden sonra çıkarılır.
        if (req.output === 'gif') Object.assign(plan, { format: 'mp4', source: { ...source, hasAudio: false } })
        plan.output = join(work, name)
        plan.segment = shorter ? kept : length
        await this.encode(task, plan, work, plan.segment, overall)
        segments.push(name)
        offset += plan.segment
      }
    }

    if (made ? !made.files.length : !segments.length) throw new EngineError('unsupported', 'Videodan geriye bir şey kalmadı')
    if ((spoken || req.words) && burn && !captioned) throw new EngineError('unavailable', 'Konuşma bulunamadı')
    if (made) return made.dir

    await writeList(work, segments)
    const output = (task.part = join(dirname(file), `.vf-${job.id.slice(0, 8)}.part${ext}`))
    const plan: Plan = {
      input: task.input ?? file, output, format: req.output, source,
      loudness: req.loudness && source.hasAudio, denoise: req.denoise && source.hasAudio
    }
    const { graph, maps } = joinGraph(plan)
    if (graph) await writeFile(join(work, 'graph.txt'), graph, 'utf8')
    const length = req.output === 'gif' ? Math.min(offset, GIF_SECONDS) : offset
    await this.ffmpeg(task, joinArgs(plan, 'list.txt', graph ? 'graph.txt' : undefined, maps), output, work, length, (f) => share + f * JOIN_SHARE)
    const label = labelOf({ ...req, burnSubtitles: captioned, cutSilence: !!req.cutSilence && cut }, this.deps.language())
    return publish(task, file, output, label, ext)
  }

  /** Yeniden kodlamadan kesme; birden çok parça önce ayrı kesilir. */
  private async lossless(task: Task, source: SourceInfo, work: string): Promise<string> {
    const { req, job, file } = task
    const ranges = (req.parts ?? [req.clip!]).map((p) => ({ start: p.start, end: source.duration ? Math.min(p.end, source.duration) : p.end }))
    const total = totalLength(ranges)
    const ext = copyExtension(source)
    const l = LABELS[this.deps.language()]
    const made = req.separate ? await openFolder(task, file, l.parts) : undefined
    const dir = made?.dir ?? dirname(file)
    const part = join(dir, `.vf-${job.id.slice(0, 8)}.part${ext}`)
    const single = !made && ranges.length === 1
    const segments: string[] = []
    let read = 0
    job.progress = 0
    this.emit(job)
    for (const [index, range] of ranges.entries()) {
      const length = range.end - range.start
      const share = made || single ? 1 : 1 - JOIN_SHARE
      const base = (read / total) * share
      read += length
      const name = `seg${index}.mkv`
      const output = made || single ? (task.part = part) : join(work, name)
      await this.ffmpeg(task, copyArgs(task.input ?? file, range, output, source), output, work, length, (f) => base + f * (length / total) * share)
      if (made) {
        const number = String(index + 1).padStart(String(ranges.length).length, '0')
        const target = join(dir, `${number} - ${moment(range.start)}-${moment(range.end)}${ext}`)
        renameSync(output, target)
        made.files.push(target)
        task.part = undefined
      } else if (!single) segments.push(name)
    }
    if (made) return made.dir
    if (!single) {
      await writeList(work, segments)
      task.part = part
      await this.ffmpeg(task, copyJoinArgs(task.input ?? file, 'list.txt', part, source), part, work, total, (f) => 1 - JOIN_SHARE + f * JOIN_SHARE)
    }
    return publish(task, file, part, labelOf(req, this.deps.language()), ext)
  }

  private captions(
    req: EditRequest, words: Word[], portrait: boolean, headlineBottom: number | undefined, work: string, keepAll?: boolean
  ): Promise<string | undefined> {
    const shape = req.output === 'mp3' ? undefined : req.vertical?.shape
    const layout = captionLayout((req.captionStyle ?? 'lines') === 'lines' ? 'lines' : 'words', portrait, shape, req.captionLook, headlineBottom)
    return this.writeCaptions(words, req.captionStyle, portrait, layout, work, keepAll)
  }

  /** TS dosyasında konum dizini yoktur: kesim bir sonraki anahtar kareden başlardı. Kodlamadan dizinli kapsayıcıya alınır. */
  private async seekable(file: string, work: string, signal: AbortSignal): Promise<string | undefined> {
    if (!/\.(ts|mts|m2ts)$/i.test(file)) return undefined
    const output = join(work, 'kaynak.mkv')
    const { code } = await run(this.deps.engines.paths().ffmpeg, ['-y', '-v', 'error', ...FORMAT_GUARD, '-i', file, '-map', '0:V:0?', '-map', '0:a?', '-c', 'copy', output], { signal })
    return code === 0 ? output : undefined
  }

  private async process(task: Task, work: string): Promise<string> {
    const { req, job, file, abort } = task
    const signal = abort.signal
    const stopped = (): void => {
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
    }
    // Sırada beklerken dosya değişmiş olabilir.
    this.source(req.id)
    const source = await this.probe(file, signal)
    this.check(req, file, source)
    await mkdir(work, { recursive: true })
    if (req.clip || req.parts) task.input = await this.seekable(file, work, signal)
    if (req.lossless) return this.lossless(task, source, work)
    if (req.parts) return this.parts(task, source, work)

    const visual = req.output !== 'mp3'
    const clip: Range | undefined = req.clip && {
      start: req.clip.start,
      end: source.duration ? Math.min(req.clip.end, source.duration) : req.clip.end
    }
    const plan: Plan = {
      input: task.input ?? file, output: '', format: req.output, source, clip,
      vertical: visual ? req.vertical : undefined,
      captionLook: req.captionLook,
      loudness: req.loudness && source.hasAudio,
      denoise: req.denoise && source.hasAudio
    }
    const video = source.video
    const portrait = !!plan.vertical || (!!video && video.height > video.width)
    plan.headline = await this.prepareHeadline(req, source, work)
    const captions = (words: Word[], keepAll?: boolean): Promise<string | undefined> =>
      this.captions(req, words, portrait, plan.headline?.bottom, work, keepAll)
    let length = clip ? clip.end - clip.start : source.duration
    /** İlerlemenin dökümden sonra kalan payı kodlamaya verilir. */
    let spent = 0
    // Ad etiketi ve işlenen altyazı gerçekte yapılanı anlatır.
    let burned = visual && !!req.burnSubtitles
    if (burned) {
      try {
        if (req.words) {
          // Kesit dışındaki sözcük komşu satıra karışmasın: dökümde olduğu gibi yalnız aralıktakiler.
          const words = clip ? req.words.filter((w) => w.end > clip.start && w.start < clip.end) : req.words
          plan.subtitle = await captions(words, true)
          if (!plan.subtitle) throw new EngineError('unavailable', 'Konuşma bulunamadı')
        } else if (this.subtitleOf(file, source)) plan.subtitle = await this.prepareSubtitle(file, source, work, signal)
        else {
          spent = SPEECH_SHARE
          // Kesim yoksa gif yalnız ilk saniyeleri gösterir: gerisi boşuna okunmaz.
          const start = clip?.start ?? 0
          const range = req.output === 'gif' && !req.cutSilence
            ? { start, end: start + Math.min(length || GIF_SECONDS, GIF_SECONDS) }
            : clip
          const { words } = await this.listen(task, file, range, range ? range.end - range.start : length, work, spent)
          plan.subtitle = await captions(words)
          if (!plan.subtitle) throw new EngineError('unavailable', 'Konuşma bulunamadı')
        }
      } catch (e) {
        // İndirme sonrası düzenlemede altyazı ek bilgidir: çıkarılamazsa video yine üretilir.
        if (!task.lenient || signal.aborted) throw e
        this.deps.log(`altyazı işlenemedi, onsuz sürüyor: ${toFailure(e).code}`)
        plan.subtitle = undefined
        burned = false
      }
    }
    const keep = await this.keptRanges(task, source, clip, length)
    if (req.drop && length > 0 && !keep.length) throw new EngineError('unsupported', 'Videodan geriye bir şey kalmadı')
    const kept = totalLength(keep)
    // Atılacak bir şey yoksa kesilmez.
    if (keep.length && kept < length - 0.05) {
      plan.keep = keep
      length = kept
    }
    if (req.output === 'gif') length = Math.min(length || GIF_SECONDS, GIF_SECONDS)
    stopped()

    const ext = `.${req.output}`
    const dir = dirname(file)
    plan.output = task.part = join(dir, `.vf-${job.id.slice(0, 8)}.part${ext}`)

    job.progress = length > 0 ? spent : null
    this.emit(job)
    await this.encode(task, plan, work, length, (fraction) => spent + fraction * (1 - spent))

    const label = labelOf({ ...req, burnSubtitles: burned, cutSilence: !!req.cutSilence && !!plan.keep, loudness: plan.loudness }, this.deps.language())
    return publish(task, file, plan.output, label, ext)
  }

  private async listen(task: Task, input: string, clip: Range | undefined, length: number, work: string, share: number, from = 0) {
    const { job } = task
    job.progress = from
    this.emit(job)
    return transcribe(this.deps.engines, {
      input, clip, length, work, signal: task.abort.signal,
      progress: (fraction) => {
        const value = from + fraction * share
        if (task.abort.signal.aborted || value - (job.progress ?? 0) < 0.01) return
        job.progress = value
        this.emit(job)
      }
    })
  }

  /** Konuşulan söz yoksa undefined. */
  private async writeCaptions(
    words: Word[], style: EditRequest['captionStyle'], portrait: boolean, layout: CaptionLayout, work: string, keepAll?: boolean
  ): Promise<string | undefined> {
    const srt = toSrt(words, layout.chars, keepAll)
    if (!srt) return undefined
    const styled = style && style !== 'lines'
    const name = styled ? 'captions.ass' : 'subs.srt'
    await writeFile(join(work, name), styled ? toAss(words, portrait, layout, keepAll, style) : srt, 'utf8')
    return name
  }

  private async draft(task: Task, work: string): Promise<undefined> {
    const { req, job, file, abort } = task
    this.source(req.id)
    const source = await this.probe(file, abort.signal)
    this.checkSpeech(source)
    this.checkClip(req, source)
    const clip = req.clip && { start: req.clip.start, end: source.duration ? Math.min(req.clip.end, source.duration) : req.clip.end }
    const { words } = await this.listen(task, file, clip, clip ? clip.end - clip.start : source.duration, work, 1)
    let from = 0
    // Dönen liste olduğu gibi `words` olarak geri gönderilebilmeli: sıralı ve sınırlar içinde.
    const draft = sentences(words).flat().map((w) => {
      const start = (from = Math.max(from, w.start))
      return { start, end: Math.max(w.end, start + 0.05), text: w.text.slice(0, WORD_CHARS) }
    })
    if (!draft.length) throw new EngineError('unavailable', 'Konuşma bulunamadı')
    if (draft.length > WORD_LIMIT) throw new EngineError('unsupported', 'Düzeltmek için çok uzun: daha kısa bir kesit seçin')
    this.drafts.set(job.id, draft)
    for (const id of [...this.drafts.keys()].slice(0, -DRAFT_KEPT)) this.drafts.delete(id)
    return undefined
  }

  private async writeTranscript(task: Task, work: string): Promise<string> {
    const { req, file, abort } = task
    this.source(req.id)
    const source = await this.probe(file, abort.signal)
    this.checkSpeech(source)
    const { language, words } = await this.listen(task, file, undefined, source.duration, work, 1)
    const text = toSrt(words)
    if (!text) throw new EngineError('unavailable', 'Konuşma bulunamadı')
    const stem = join(dirname(file), basename(file, extname(file)))
    // Var olanın üstüne yazılmaz ('wx'); "tr-2" gibi ekli ad da yan altyazı olarak bulunur.
    for (let n = 1; n < 100; n++) {
      if (abort.signal.aborted) throw new EngineError('unknown', 'aborted')
      const target = `${stem}.${language}${n > 1 ? `-${n}` : ''}.srt`
      try {
        await writeFile(target, text, { encoding: 'utf8', flag: 'wx' })
        return target
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue
        await rm(target, { force: true })
        throw e
      }
    }
    throw new EngineError('file_access', 'Altyazı dosyası adı boş değil')
  }

  /** Altyazıyı iş klasörüne düz SRT olarak koyar; süzgeçte Windows yolu kaçırma derdi olmaz. */
  private async prepareSubtitle(file: string, source: SourceInfo, work: string, signal: AbortSignal): Promise<string> {
    const picked = this.subtitleOf(file, source)
    if (!picked) throw new EngineError('unavailable', 'Altyazı bulunamadı')
    let input = file
    let stream = 0
    if ('file' in picked) {
      if ((await stat(picked.file)).size > SRT_LIMIT) throw new EngineError('unavailable', 'Altyazı dosyası çok büyük')
      input = join(work, `source${extname(picked.file).toLowerCase()}`)
      await writeFile(input, decodeText(await readFile(picked.file), this.deps.language()), 'utf8')
    } else stream = picked.stream
    const srt = join(work, 'subs.srt')
    const result = await run(this.deps.engines.paths().ffmpeg,
      ['-y', '-v', 'error', ...FORMAT_GUARD, '-i', input, '-map', `0:s:${stream}`, '-c:s', 'srt', '-fs', String(SRT_LIMIT), srt], { ...this.options(signal), timeoutMs: 10 * 60_000 })
    if (signal.aborted) throw new EngineError('unknown', 'aborted')
    if (result.code !== 0) throw editError(result.stderr)
    await writeFile(srt, uniqueSrt(plainSrt(await readFile(srt, 'utf8'))), 'utf8')
    return 'subs.srt'
  }
}
