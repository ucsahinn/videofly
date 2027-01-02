import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { setPriority } from 'node:os'
import { basename, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { EngineError } from './errors'

const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const taskkill = join(system32, 'taskkill.exe')
const powershell = join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe')
/** Yalnız tutamacı hâlâ bizde olan, çıkmamış çocuklar: PID yeniden kullanılmış olamaz. */
const live = new Set<ChildProcess>()
const running = (child: ChildProcess): boolean => !!child.pid && child.exitCode === null && child.signalCode === null
const idleListeners = new Set<() => void>()
let busy = 0

export interface RunOptions {
  signal?: AbortSignal
  onStdout?: (line: string) => void
  onStderr?: (line: string) => void
  env?: NodeJS.ProcessEnv
  cwd?: string
  /** Uzun JSON çıktısı için stdout'u biriktir. */
  capture?: boolean
  timeoutMs?: number
  /** yt-dlp işleri: güncelleme bunlar bitmeden dosyayı değiştirmez. */
  holdsEngine?: boolean
  /** os.constants.priority değeri; uzun hesap işleri bilgisayarı yavaşlatmasın. */
  priority?: number
}

export interface RunResult { code: number; stdout: string; stderr: string }

function lineReader(onLine: (line: string) => void) {
  const decoder = new StringDecoder('utf8')
  let rest = ''
  return (chunk: Buffer) => {
    const parts = (rest + decoder.write(chunk)).split(/\r\n|\n|\r/)
    rest = parts.pop() ?? ''
    for (const line of parts) if (line) onLine(line)
  }
}

/**
 * Üst süreç, alt süreci tam doğururken öldürülürse alt süreç ağaçta görünmez ve işini sürdürür.
 * Yalnız bizim sürecimizin çocuğu, aynı adlı ve bizden sonra başlamış olan kapatılır (PID yeniden kullanılmış olabilir).
 */
function killOrphans(parent: number, file: string, since: number): void {
  const name = basename(file).replace(/'/g, "''")
  const command = `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${parent}' | Where-Object { $_.Name -eq '${name}' -and $_.CreationDate -ge [DateTimeOffset]::FromUnixTimeMilliseconds(${since}).LocalDateTime } | ForEach-Object { $_.ProcessId }`
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 15_000 }, (_error, stdout) => {
    for (const pid of String(stdout ?? '').match(/\d+/g) ?? []) execFile(taskkill, ['/PID', pid, '/T', '/F'], { windowsHide: true }, () => undefined)
  })
}

const ORPHAN_WAIT = 400
const ORPHAN_TRIES = 3

export const engineBusy = (): boolean => busy > 0
export function onEngineIdle(listener: () => void): void {
  idleListeners.add(listener)
}

/** 20.000 videoluk kanal listesi bunun çok altında kalır. */
export const MAX_CAPTURE = 200 * 1024 * 1024

export function run(file: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new EngineError('unknown', 'aborted'))
    const since = Date.now() - 1000
    const child = spawn(file, args, { windowsHide: true, shell: false, env: options.env, cwd: options.cwd })
    if (child.pid) live.add(child)
    if (child.pid && options.priority !== undefined) {
      try {
        setPriority(child.pid, options.priority)
      } catch {
        // Süreç hemen kapandıysa önemi yok.
      }
    }
    if (options.holdsEngine) busy++
    const out: Buffer[] = []
    let size = 0
    let flooded = false
    let stderr = ''
    let settled = false
    let stopping = false
    let orphans: ReturnType<typeof setTimeout> | undefined
    // Süreç çıktığı halde boruları açık tutan bir alt süreç varsa 'close' gelmez.
    const reap = (tries = ORPHAN_TRIES) => {
      clearTimeout(orphans)
      if (!tries) return
      orphans = setTimeout(() => {
        if (settled) return
        killOrphans(child.pid!, file, since)
        reap(tries - 1)
      }, tries === ORPHAN_TRIES ? ORPHAN_WAIT : 4000)
    }
    const kill = () => {
      stopping = true
      if (child.pid && !running(child)) return reap()
      // yt-dlp FFmpeg ve Deno'yu alt süreç olarak çalıştırır: bütün ağaç kapatılmalı.
      if (live.has(child) && running(child)) execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined)
    }
    options.signal?.addEventListener('abort', kill, { once: true })
    const timer = options.timeoutMs ? setTimeout(kill, options.timeoutMs) : undefined

    const stdoutLines = options.onStdout ? lineReader(options.onStdout) : undefined
    child.stdout.on('data', (chunk: Buffer) => {
      if (options.capture && !flooded) {
        size += chunk.length
        // Bozuk ya da kötü niyetli sayfa belleği doldurmasın; çok uzun metin zaten dizeye çevrilemez.
        if (size > MAX_CAPTURE) {
          flooded = true
          out.length = 0
          kill()
        } else out.push(chunk)
      }
      stdoutLines?.(chunk)
    })
    const stderrLines = lineReader((line) => {
      stderr = `${stderr}${line}\n`.slice(-20_000)
      options.onStderr?.(line)
    })
    child.stderr.on('data', stderrLines)

    const finish = (result: RunResult | EngineError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(orphans)
      options.signal?.removeEventListener('abort', kill)
      live.delete(child)
      if (options.holdsEngine && --busy === 0) for (const listener of idleListeners) listener()
      if (result instanceof EngineError) reject(result)
      else resolve(result)
    }
    child.on('error', (e) => finish(new EngineError('engine_missing', e.message)))
    child.on('exit', () => stopping && reap())
    child.on('close', (code) => {
      stderrLines(Buffer.from('\n'))
      stdoutLines?.(Buffer.from('\n'))
      if (flooded) return finish(new EngineError('unknown', 'Motor çıktısı çok büyük'))
      finish({ code: code ?? 1, stdout: Buffer.concat(out).toString('utf8'), stderr })
    })
  })
}

/** Çıkışta: yalnız bizim başlattığımız süreç ağaçları, eşzamanlı olarak. */
export function killAll(): void {
  for (const child of live) {
    if (!running(child)) continue
    try {
      execFileSync(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } catch {
      // Süreç zaten kapanmış.
    }
  }
  live.clear()
}
