import { createHash } from 'node:crypto'
import { existsSync, renameSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { net } from 'electron'
import type { EngineStatus, Result } from '@shared/types'
import { EngineError, toFailure } from './errors'
import type { Engines } from './paths'
import { engineBusy, onEngineIdle, run } from './run'

const RELEASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
const DAY = 86_400_000

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

async function fetchOk(url: string): Promise<Response> {
  const response = await net.fetch(url, { signal: AbortSignal.timeout(300_000) })
  if (!response.ok) throw new EngineError('network', `HTTP Error ${response.status}: ${url}`)
  return response
}

export class EngineUpdater {
  private status: EngineStatus = { ready: false, updating: false }
  private pending: string | undefined
  private running: Promise<Result<EngineStatus>> | undefined

  constructor(
    private readonly engines: Engines,
    private readonly checkedAt: { get: () => number; set: (value: number) => void },
    private readonly emit: (engine: EngineStatus) => void,
    private readonly log: (message: string) => void
  ) {
    onEngineIdle(() => void this.swap())
  }

  get(): EngineStatus {
    return this.status
  }

  private set(patch: Partial<EngineStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit(this.status)
  }

  private async version(file: string, args: string[]): Promise<string> {
    const result = await run(file, args, { capture: true, env: this.engines.env(), timeoutMs: 60_000 })
    if (result.code !== 0) throw new EngineError('engine_missing', result.stderr.slice(-200))
    return result.stdout.split(/\r?\n/)[0]!.trim()
  }

  async refresh(): Promise<EngineStatus> {
    try {
      const paths = this.engines.paths()
      const [ytdlp, ffmpeg, deno] = await Promise.all([
        this.version(paths.ytdlp, ['--version']),
        this.version(paths.ffmpeg, ['-version']),
        this.version(paths.deno, ['--version'])
      ])
      this.set({
        ready: true, ytdlp, error: undefined,
        ffmpeg: /version (\S+)/.exec(ffmpeg)?.[1] ?? ffmpeg,
        deno: /deno (\S+)/.exec(deno)?.[1] ?? deno
      })
    } catch (e) {
      this.set({ ready: false, error: toFailure(e).detail })
    }
    return this.status
  }

  /** Günde en çok bir kez, otomatik güncelleme için. */
  async updateIfDue(): Promise<void> {
    if (Date.now() - this.checkedAt.get() >= DAY) await this.update()
  }

  update(): Promise<Result<EngineStatus>> {
    this.running ??= this.download().finally(() => (this.running = undefined))
    return this.running
  }

  private async download(): Promise<Result<EngineStatus>> {
    this.set({ updating: true, error: undefined })
    const dir = this.engines.dirs.user
    const temp = join(dir, 'yt-dlp.new.exe')
    try {
      const sums = await (await fetchOk(`${RELEASE}/SHA2-256SUMS`)).text()
      const expected = /^([a-f0-9]{64}) [ *]yt-dlp\.exe$/im.exec(sums)?.[1]?.toLowerCase()
      if (!expected) throw new EngineError('unknown', 'SHA2-256SUMS içinde yt-dlp.exe yok')
      const current = this.engines.paths().ytdlp
      if (sha256(await readFile(current)) !== expected) {
        const data = Buffer.from(await (await fetchOk(`${RELEASE}/yt-dlp.exe`)).arrayBuffer())
        if (sha256(data) !== expected) throw new EngineError('unknown', 'yt-dlp SHA-256 uyuşmuyor')
        await mkdir(dir, { recursive: true })
        await writeFile(temp, data)
        this.log(`yt-dlp indirildi: ${await this.version(temp, ['--version'])}`)
        this.pending = temp
        await this.swap()
      }
      this.checkedAt.set(Date.now())
      this.set({ updating: false })
      return { ok: true, value: this.status }
    } catch (e) {
      await rm(temp, { force: true }).catch(() => undefined)
      const failure = toFailure(e)
      this.log(`motor güncellenemedi: ${failure.detail}`)
      this.set({ updating: false, error: failure.detail })
      return { ok: false, error: failure }
    }
  }

  /** Çalışan iş varken dosya değiştirilmez; boşa çıkınca yeniden çağrılır. */
  private async swap(): Promise<void> {
    if (!this.pending || engineBusy() || !existsSync(this.pending)) return
    try {
      renameSync(this.pending, join(this.engines.dirs.user, 'yt-dlp.exe'))
      this.pending = undefined
      await this.refresh()
    } catch (e) {
      this.log(`yt-dlp değiştirilemedi: ${e instanceof Error ? e.message : e}`)
    }
  }
}
