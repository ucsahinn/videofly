import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Diagnostic, DiagnosticId, EngineStatus, ErrorCode } from '@shared/types'
import { toFailure } from './engine/errors'

const LIMIT = 8000
const WARN_BYTES = 5 * 1024 ** 3
const FAIL_BYTES = 500 * 1024 ** 2
const INTERNET = 'https://www.gstatic.com/generate_204'
/** Yalnız erişilebilirlik: yt-dlp çalışmaz, çerez gitmez. */
const YOUTUBE = 'https://www.youtube.com/generate_204'

export interface DiagnosticsDeps {
  engine: () => Promise<EngineStatus>
  /** ffprobe de çalışmalı; çalışmazsa reddeder. */
  ffprobe: () => Promise<void>
  folder: () => string
  language: () => 'tr' | 'en'
  proxy: () => string
  /** Ayarlı vekil üzerinden HEAD isteğinin durum kodu. */
  head: (url: string, timeoutMs: number) => Promise<number>
  /** Daha yeni uygulama sürümü varsa adı. */
  newer: (timeoutMs: number) => Promise<string | undefined>
  version: string
  emit: (result: Diagnostic) => void
  freeBytes?: (dir: string) => Promise<number>
  timeoutMs?: number
}

type Outcome = Omit<Diagnostic, 'id'>

/** Var olan en yakın üst klasör: indirme klasörü henüz oluşturulmamış olabilir. */
function existing(path: string): string | undefined {
  for (let current = path; ; current = dirname(current)) {
    if (existsSync(current)) return current
    if (dirname(current) === current) return undefined
  }
}

async function checkFolder(path: string): Promise<Outcome> {
  const base = existing(path)
  if (!base || !(await stat(base)).isDirectory()) return { status: 'fail', code: 'file_access' }
  const probe = join(base, `.videofly-tani-${randomBytes(6).toString('hex')}`)
  try {
    await writeFile(probe, 'x', { flag: 'wx' })
  } catch (e) {
    return { status: 'fail', code: (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'disk_full' : 'file_access' }
  } finally {
    await rm(probe, { force: true }).catch(() => undefined)
  }
  // Klasör henüz yoksa ilk indirmede oluşturulur.
  return { status: 'ok' }
}

const freeOnDisk = async (dir: string): Promise<number> => {
  const { bavail, bsize } = await statfs(dir)
  return bavail * bsize
}

export function createDiagnostics(deps: DiagnosticsDeps): () => Promise<Diagnostic[]> {
  const limit = deps.timeoutMs ?? LIMIT

  const reach = async (url: string): Promise<Outcome> => {
    const started = Date.now()
    const status = await deps.head(url, limit)
    if (status === 429) return { status: 'warn', code: 'rate_limited' }
    if (status === 407 || status >= 500) return { status: 'fail', code: 'network', detail: `HTTP ${status}` }
    return { status: 'ok', detail: `${Date.now() - started} ms` }
  }

  const bounded = (id: DiagnosticId, late: Outcome['status'], code: ErrorCode, check: () => Promise<Outcome>): Promise<Diagnostic> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<Outcome>((done) => (timer = setTimeout(() => done({ status: late, code }), limit)))
    return Promise.race([
      check().catch((e: unknown): Outcome => {
        const failure = toFailure(e)
        return { status: 'fail', code: failure.code === 'unknown' ? code : failure.code }
      }),
      timeout
    ]).then((outcome) => {
      clearTimeout(timer)
      const result: Diagnostic = { id, ...outcome }
      deps.emit(result)
      return result
    })
  }

  return () => {
    const proxy = deps.proxy()
    const internet = () => reach(INTERNET)
    const checks = [
      // Yavaş ilk açılış (virüs taraması) arıza sayılmaz: süre aşımı uyarıdır.
      bounded('engine', 'warn', 'engine_missing', async () => {
        const [engine] = await Promise.all([deps.engine(), deps.ffprobe()])
        return engine.ready
          ? { status: 'ok', detail: `yt-dlp ${engine.ytdlp}, ffmpeg ${engine.ffmpeg}, deno ${engine.deno}` }
          : { status: 'fail', code: 'engine_missing' }
      }),
      bounded('folder', 'fail', 'file_access', () => checkFolder(deps.folder())),
      bounded('disk', 'warn', 'file_access', async () => {
        const base = existing(deps.folder())
        if (!base) return { status: 'fail', code: 'file_access' }
        const free = await (deps.freeBytes ?? freeOnDisk)(base)
        const gb = free / 1024 ** 3
        const amount = gb >= 10 ? String(Math.floor(gb)) : gb.toFixed(1)
        const detail = `${deps.language() === 'tr' ? `${amount.replace('.', ',')} GB boş` : `${amount} GB free`}`
        if (free < FAIL_BYTES) return { status: 'fail', code: 'disk_full', detail }
        return { status: free < WARN_BYTES ? 'warn' : 'ok', detail }
      }),
      bounded('internet', 'fail', 'network', internet),
      bounded('youtube', 'fail', 'network', () => reach(YOUTUBE)),
      // Vekil ayarlıysa her istek ondan geçer; adı ve adresi gösterilmez.
      ...(proxy
        ? [bounded('proxy', 'fail', 'network', async () => {
            const outcome = await internet()
            return outcome.status === 'ok' ? { ...outcome, detail: `${proxy.split(':')[0]}, ${outcome.detail}` } : outcome
          })]
        : []),
      bounded('update', 'warn', 'network', async () => {
        const next = await deps.newer(limit)
        return next ? { status: 'warn', detail: next } : { status: 'ok', detail: deps.version }
      })
    ]
    return Promise.all(checks)
  }
}
