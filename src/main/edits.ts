/** Düzenleme işleri: istek doğrulama, sıra (aynı anda bir iş), iptal ve çıktının yayımlanması. */
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, rmdirSync, rmSync } from 'node:fs'
import { mkdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { AppEvent, EditJob, EditRequest, EditSteps, ErrorCode, Result } from '@shared/types'
import { toAss, toSrt, type Word } from './engine/captions'
import { SRT_LIMIT, type Chapter } from './engine/clip'
import {
  decodeText, editError, encodeArgs, filterGraph, findSidecars, GIF_SECONDS, isSilenceLine, keepRanges, outFraction, parseSilences, pickSubtitle,
  plainSrt, uniqueSrt, probeSource, silenceArgs, snapRanges, totalLength, type Plan, type Range, type SourceInfo, type SubtitleSource
} from './engine/edit'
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
  /** Bölümlere ayırma işi. */
  split?: boolean
  /** Konuşmayı yanına SRT olarak yazma işi. */
  srt?: boolean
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
/** Satır başına karakter: dikey görüntü dardır. */
const LINE = { portrait: 28, wide: 42 }

const fail = (code: ErrorCode, detail: string): { ok: false; error: { code: ErrorCode; detail: string } } => ({ ok: false, error: { code, detail } })
const invalid = (what: string): never => {
  throw new EngineError('unknown', `invalid request: ${what}`)
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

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
  if (vertical !== undefined) {
    if (!isObject(vertical) || (vertical.mode !== 'blur' && vertical.mode !== 'crop')) return invalid('vertical')
    if (!finite(vertical.position) || vertical.position < 0 || vertical.position > 1) return invalid('position')
    req.vertical = { mode: vertical.mode, position: vertical.position }
  }
  const style = raw.captionStyle
  if (style !== undefined && style !== 'lines' && style !== 'words') return invalid('captionStyle')
  if (style) req.captionStyle = style
  for (const key of ['burnSubtitles', 'transcribe', 'cutSilence', 'loudness'] as const) {
    const value = raw[key]
    if (value !== undefined && typeof value !== 'boolean') return invalid(key)
    if (value) req[key] = true
  }
  return req
}

/** İndirme sonrası uygulanacak adımlar: kimlik ve kesit taşımaz. */
export function parseSteps(raw: unknown): EditSteps {
  if (!isObject(raw)) return invalid('then')
  const { id: _id, clip: _clip, ...steps } = parseEditRequest({ ...raw, id: 'then', clip: undefined })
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
  tr: { vertical: 'dikey', clip: 'kesit', burn: 'altyazılı', chapters: 'bölümler', chapter: 'Bölüm', silence: 'sessizliksiz', loudness: 'ses ayarlı', other: 'düzenlenmiş' },
  en: { vertical: 'vertical', clip: 'clip', burn: 'subtitled', chapters: 'chapters', chapter: 'Chapter', silence: 'no silence', loudness: 'leveled', other: 'edited' }
}

function labelOf(req: EditRequest, language: 'tr' | 'en'): string {
  const l = LABELS[language]
  if (req.output !== 'mp3' && req.vertical) return l.vertical
  if (req.clip) return l.clip
  if (req.output !== 'mp3' && req.burnSubtitles) return l.burn
  return req.cutSilence ? l.silence : req.loudness ? l.loudness : l.other
}

export class Edits {
  private waiting: Task[] = []
  private current?: Task
  private finished = new Map<string, string>()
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
      if (req.burnSubtitles && !this.subtitleOf(file, source)) {
        if (!req.transcribe) throw new EngineError('unavailable', 'Altyazı bulunamadı')
        this.checkSpeech(source)
      }
    }
    if (req.clip && source.duration && req.clip.start > source.duration - 0.1) invalid('clip')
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
      const path = task.srt ? await this.writeTranscript(task, work) : task.split ? await this.split(task, work) : await this.process(task, work)
      this.finished.set(job.id, path)
      // Biten işin dosyaları artık silinmez.
      task.made = undefined
      Object.assign(job, { status: 'done', progress: 1, filePath: path })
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
    const parent = dirname(file)
    const suffix = ` (${l.chapters})`
    const stem = truncate(basename(file, extname(file)), Math.max(10, Math.min(80, PATH_LIMIT - parent.length - suffix.length - 50)))
    const dir = join(parent, freeBaseName({ dir: parent, title: `${stem}${suffix}`, suffixes: [''], exists: existsSync, join }))
    // Var olan klasöre yazılmaz: recursive verilmediği için çakışma hata olur.
    await mkdir(dir)
    const made: NonNullable<Task['made']> = (task.made = { dir, files: [] })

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

  /** Tek ffmpeg çalıştırması: süzgeç dosyası, ilerleme ve boş çıktı denetimi. */
  private async encode(task: Task, plan: Plan, work: string, length: number, overall: (fraction: number) => number = (f) => f): Promise<void> {
    const { job, abort: { signal } } = task
    const { graph, maps } = filterGraph(plan)
    await writeFile(join(work, 'graph.txt'), graph, 'utf8')
    const result = await run(this.deps.engines.paths().ffmpeg, encodeArgs(plan, 'graph.txt', maps), {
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
    if (result.code !== 0) throw editError(result.stderr)
    if (!(await stat(plan.output)).size) throw new EngineError('unknown', 'Boş çıktı')
  }

  private async process(task: Task, work: string): Promise<string> {
    const { req, job, file, abort } = task
    const signal = abort.signal
    const stopped = (): void => {
      if (signal.aborted) throw new EngineError('unknown', 'aborted')
    }
    const paths = this.deps.engines.paths()
    // Sırada beklerken dosya değişmiş olabilir.
    this.source(req.id)
    const source = await this.probe(file, signal)
    this.check(req, file, source)
    await mkdir(work, { recursive: true })

    const visual = req.output !== 'mp3'
    const clip: Range | undefined = req.clip && {
      start: req.clip.start,
      end: source.duration ? Math.min(req.clip.end, source.duration) : req.clip.end
    }
    const plan: Plan = {
      input: file, output: '', format: req.output, source, clip,
      vertical: visual ? req.vertical : undefined,
      loudness: req.loudness && source.hasAudio
    }
    let length = clip ? clip.end - clip.start : source.duration
    /** İlerlemenin dökümden sonra kalan payı kodlamaya verilir. */
    let spent = 0
    // Ad etiketi ve işlenen altyazı gerçekte yapılanı anlatır.
    let burned = visual && !!req.burnSubtitles
    if (burned) {
      try {
        if (this.subtitleOf(file, source)) plan.subtitle = await this.prepareSubtitle(file, source, work, signal)
        else {
          spent = SPEECH_SHARE
          // Kesim yoksa gif yalnız ilk saniyeleri gösterir: gerisi boşuna okunmaz.
          const start = clip?.start ?? 0
          const range = req.output === 'gif' && !req.cutSilence
            ? { start, end: start + Math.min(length || GIF_SECONDS, GIF_SECONDS) }
            : clip
          const { words } = await this.listen(task, file, range, range ? range.end - range.start : length, work, spent)
          const portrait = !!plan.vertical || (!!source.video && source.video.height > source.video.width)
          plan.subtitle = await this.writeCaptions(words, req.captionStyle, portrait, work)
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
    if (req.cutSilence && source.hasAudio && length > 0) {
      const lines: string[] = []
      const found = await run(paths.ffmpeg, silenceArgs(file, clip), {
        ...this.options(signal),
        onStderr: (line) => void (isSilenceLine(line) && lines.push(line))
      })
      stopped()
      if (found.code !== 0) throw editError(found.stderr)
      let keep = keepRanges(parseSilences(lines.join('\n'), length), length)
      if (source.video && visual) keep = snapRanges(keep, source.video.fps)
      const kept = totalLength(keep)
      // Baştan sona sessizse ya da atılacak bir şey yoksa kesilmez.
      if (keep.length && kept < length - 0.05) {
        plan.keep = keep
        length = kept
      }
    }
    if (req.output === 'gif') length = Math.min(length || GIF_SECONDS, GIF_SECONDS)
    stopped()

    const ext = `.${req.output}`
    const dir = dirname(file)
    plan.output = task.part = join(dir, `.vf-${job.id.slice(0, 8)}.part${ext}`)

    job.progress = length > 0 ? spent : null
    this.emit(job)
    await this.encode(task, plan, work, length, (fraction) => spent + fraction * (1 - spent))

    // Ad yayımlama anında seçilir; denetimle yeniden adlandırma arasında bekleme yok.
    const label = ` (${labelOf({ ...req, burnSubtitles: burned }, this.deps.language())})`
    const stem = basename(file, extname(file))
    const name = freeBaseName({ dir, title: `${truncate(stem, 140 - label.length)}${label}`, suffixes: [ext], exists: existsSync, join })
    const target = join(dir, name + ext)
    renameSync(plan.output, target)
    task.part = undefined
    return target
  }

  private async listen(task: Task, input: string, clip: Range | undefined, length: number, work: string, share: number) {
    const { job } = task
    job.progress = 0
    this.emit(job)
    return transcribe(this.deps.engines, {
      input, clip, length, work, signal: task.abort.signal,
      progress: (fraction) => {
        const value = fraction * share
        if (task.abort.signal.aborted || value - (job.progress ?? 0) < 0.01) return
        job.progress = value
        this.emit(job)
      }
    })
  }

  /** Konuşulan söz yoksa undefined. */
  private async writeCaptions(words: Word[], style: EditRequest['captionStyle'], portrait: boolean, work: string): Promise<string | undefined> {
    const srt = toSrt(words, portrait ? LINE.portrait : LINE.wide)
    if (!srt) return undefined
    const name = style === 'words' ? 'captions.ass' : 'subs.srt'
    await writeFile(join(work, name), style === 'words' ? toAss(words, portrait) : srt, 'utf8')
    return name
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
