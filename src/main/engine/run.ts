import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { EngineError } from './errors'

const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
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
  /** Uzun JSON çıktısı için stdout'u biriktir. */
  capture?: boolean
  timeoutMs?: number
  /** yt-dlp işleri: güncelleme bunlar bitmeden dosyayı değiştirmez. */
  holdsEngine?: boolean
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

export const engineBusy = (): boolean => busy > 0
export function onEngineIdle(listener: () => void): void {
  idleListeners.add(listener)
}

export function run(file: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new EngineError('unknown', 'aborted'))
    const child = spawn(file, args, { windowsHide: true, shell: false, env: options.env })
    if (child.pid) live.add(child)
    if (options.holdsEngine) busy++
    const out: Buffer[] = []
    let stderr = ''
    const kill = () => {
      // yt-dlp.exe (PyInstaller) asıl işi alt süreçte yapar: bütün ağaç kapatılmalı.
      if (live.has(child) && running(child)) execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined)
    }
    options.signal?.addEventListener('abort', kill, { once: true })
    const timer = options.timeoutMs ? setTimeout(kill, options.timeoutMs) : undefined

    const stdoutLines = options.onStdout ? lineReader(options.onStdout) : undefined
    child.stdout.on('data', (chunk: Buffer) => {
      if (options.capture) out.push(chunk)
      stdoutLines?.(chunk)
    })
    const stderrLines = lineReader((line) => {
      stderr = `${stderr}${line}\n`.slice(-20_000)
      options.onStderr?.(line)
    })
    child.stderr.on('data', stderrLines)

    let settled = false
    const finish = (result: RunResult | EngineError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', kill)
      live.delete(child)
      if (options.holdsEngine && --busy === 0) for (const listener of idleListeners) listener()
      if (result instanceof EngineError) reject(result)
      else resolve(result)
    }
    child.on('error', (e) => finish(new EngineError('engine_missing', e.message)))
    child.on('close', (code) => {
      stderrLines(Buffer.from('\n'))
      stdoutLines?.(Buffer.from('\n'))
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
