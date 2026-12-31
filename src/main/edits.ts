/** Düzenleme işleri: istek doğrulama, sıra (aynı anda bir iş), iptal ve çıktının yayımlanması. */
import { randomUUID } from 'node:crypto'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { AppEvent, EditJob, EditRequest, ErrorCode, Result } from '@shared/types'
import { SRT_LIMIT, type Chapter } from './engine/clip'
import {
  decodeText, editError, encodeArgs, filterGraph, findSidecars, GIF_SECONDS, isSilenceLine, keepRanges, outFraction, parseSilences, pickSubtitle,
  plainSrt, probeSource, silenceArgs, snapRanges, totalLength, type Plan, type Range, type SourceInfo, type SubtitleSource
} from './engine/edit'
import { FORMAT_GUARD } from './engine/args'
import { EngineError, toFailure } from './engine/errors'
import type { Engines } from './engine/paths'
import { run, type RunOptions } from './engine/run'
import { freeBaseName, MEDIA_EXTENSIONS, truncate } from './lib/filenames'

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
}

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
  for (const key of ['burnSubtitles', 'cutSilence', 'loudness'] as const) {
    const value = raw[key]
    if (value !== undefined && typeof value !== 'boolean') return invalid(key)
    if (value) req[key] = true
  }
  return req
}

const LABELS = {
  tr: { vertical: 'dikey', clip: 'kesit', burn: 'altyazılı', silence: 'sessizliksiz', loudness: 'ses ayarlı', other: 'düzenlenmiş' },
  en: { vertical: 'vertical', clip: 'clip', burn: 'subtitled', silence: 'no silence', loudness: 'leveled', other: 'edited' }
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

  async edit(raw: unknown): Promise<Result<EditJob>> {
    try {
      const req = parseEditRequest(raw)
      const { file, title } = this.source(req.id)
      const source = await this.probe(file)
      this.check(req, file, source)
      if (this.closed) return fail('unknown', 'aborted')
      const job: EditJob = { id: randomUUID(), downloadId: req.id, title, status: 'running', progress: null }
      this.waiting.push({ job, req, file, abort: new AbortController() })
      const accepted = { ...job }
      this.emit(job)
      void this.next()
      return { ok: true, value: accepted }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  private check(req: EditRequest, file: string, source: SourceInfo): void {
    if (req.output === 'mp3') {
      if (!source.hasAudio) throw new EngineError('no_video', 'Dosyada ses yok')
    } else {
      if (!source.video) throw new EngineError('no_video', 'Dosyada görüntü yok')
      if (req.burnSubtitles && !this.subtitleOf(file, source)) throw new EngineError('unavailable', 'Altyazı bulunamadı')
    }
    if (req.clip && source.duration && req.clip.start > source.duration - 0.1) invalid('clip')
  }

  cancel(jobId: unknown): void {
    if (this.current && this.current.job.id === jobId) return this.current.abort.abort()
    const index = this.waiting.findIndex((t) => t.job.id === jobId)
    if (index < 0) return
    const [task] = this.waiting.splice(index, 1)
    this.emit({ ...task!.job, status: 'cancelled' })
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
    if (!task.part) return
    // Süreç kapanana kadar dosya kilitli kalır: kısa süre denenir.
    const pause = new Int32Array(new SharedArrayBuffer(4))
    for (let tries = 0; tries < 40; tries++) {
      try {
        rmSync(task.part, { force: true })
        return
      } catch {
        Atomics.wait(pause, 0, 0, 50)
      }
    }
    this.deps.log(`düzenleme: yarım dosya silinemedi ${task.part}`)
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
      const path = await this.process(task, work)
      this.finished.set(job.id, path)
      Object.assign(job, { status: 'done', progress: 1, filePath: path })
    } catch (e) {
      if (abort.signal.aborted) job.status = 'cancelled'
      else {
        job.status = 'error'
        job.error = toFailure(e)
        this.deps.log(`düzenleme hatası: ${job.error.code} ${job.error.detail}`)
      }
    } finally {
      for (const path of [task.part, work]) {
        if (path) await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((e) => this.deps.log(`düzenleme: silinemedi ${String(e)}`))
      }
    }
    this.current = undefined
    this.emit(job)
    void this.next()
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
    if (visual && req.burnSubtitles) plan.subtitle = await this.prepareSubtitle(file, source, work, signal)
    let length = clip ? clip.end - clip.start : source.duration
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
    const { graph, maps } = filterGraph(plan)
    await writeFile(join(work, 'graph.txt'), graph, 'utf8')

    job.progress = length > 0 ? 0 : null
    this.emit(job)
    const result = await run(paths.ffmpeg, encodeArgs(plan, 'graph.txt', maps), {
      ...this.options(signal),
      cwd: work,
      onStdout: (line) => {
        const fraction = outFraction(line, length)
        if (fraction !== undefined && !signal.aborted && fraction - (job.progress ?? 0) >= 0.01) {
          job.progress = fraction
          this.emit(job)
        }
      }
    })
    stopped()
    if (result.code !== 0) throw editError(result.stderr)
    if (!(await stat(plan.output)).size) throw new EngineError('unknown', 'Boş çıktı')

    // Ad yayımlama anında seçilir; denetimle yeniden adlandırma arasında bekleme yok.
    const label = ` (${labelOf(req, this.deps.language())})`
    const stem = basename(file, extname(file))
    const name = freeBaseName({ dir, title: `${truncate(stem, 140 - label.length)}${label}`, suffixes: [ext], exists: existsSync, join })
    const target = join(dir, name + ext)
    renameSync(plan.output, target)
    task.part = undefined
    return target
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
      ['-y', '-v', 'error', ...FORMAT_GUARD, '-i', input, '-map', `0:s:${stream}`, '-c:s', 'srt', srt], this.options(signal))
    if (signal.aborted) throw new EngineError('unknown', 'aborted')
    if (result.code !== 0) throw editError(result.stderr)
    await writeFile(srt, plainSrt(await readFile(srt, 'utf8')), 'utf8')
    return 'subs.srt'
  }
}
