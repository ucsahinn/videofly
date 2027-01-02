import { createHash } from 'node:crypto'
import { constants, existsSync, renameSync, rmSync } from 'node:fs'
import { access, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { EngineStatus, Result } from '@shared/types'
import { githubUrl } from '../lib/github'
import { fetchBuffer } from '../lib/http'
import type { ProxyAuth } from '../lib/proxy'
import { EngineError, toFailure } from './errors'
import { YTDLP_SOURCE, type Engines } from './paths'
import { isNewer, matureTag, type Release } from './release'
import { engineBusy, onEngineIdle, run } from './run'

const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases'
const RELEASE_LIST = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases?per_page=15'
const DAY = 86_400_000
const SWAP_TRIES = 5
const ARCHIVE = 'yt-dlp_win.zip'
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

async function fetchOk(url: string, proxyAuth?: ProxyAuth): Promise<Buffer> {
  const { status, data } = await fetchBuffer(url, { maxBytes: 100_000_000, timeoutMs: 300_000, proxyAuth, allowRedirect: githubUrl })
  if (status !== 200) throw new EngineError('network', `HTTP Error ${status}: ${url}`)
  return data
}

export class EngineUpdater {
  private status: EngineStatus = { ready: false, updating: false }
  private pending: string | undefined
  private swapping = false
  private swept = false
  private running: { manual: boolean; done: Promise<Result<EngineStatus>> } | undefined

  constructor(
    private readonly engines: Engines,
    private readonly checkedAt: { get: () => number; set: (value: number) => void },
    private readonly emit: (engine: EngineStatus) => void,
    private readonly log: (message: string) => void,
    private readonly proxyAuth: () => ProxyAuth | undefined = () => undefined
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
    this.recover()
    if (!this.swept) this.sweep()
    this.swept = true
    await this.chooseOld()
    try {
      const paths = this.engines.paths()
      const [ytdlp, ffmpeg, deno] = await Promise.all([
        this.version(paths.ytdlp, ['--version']),
        this.version(paths.ffmpeg, ['-version']),
        this.version(paths.deno, ['--version'])
      ])
      this.set({
        ready: true, ytdlp, error: undefined,
        ffmpeg: /version ([^\s-]+)/.exec(ffmpeg)?.[1] ?? ffmpeg,
        deno: /deno (\S+)/.exec(deno)?.[1] ?? deno
      })
    } catch (e) {
      this.set({ ready: false, error: toFailure(e).detail })
    }
    return this.status
  }

  /** Otomatik güncelleme kapalıyken ya da ağ yokken uygulama güncellemesi motoru eskitmesin. */
  private async chooseOld(): Promise<void> {
    this.engines.preferOld = false
    const old = this.engines.oldYtdlp()
    const bundled = this.engines.ytdlp()
    if (!old || !bundled || bundled === old) return
    const [had, has] = await Promise.all([old, bundled].map((file) => this.version(file, ['--version']).catch(() => undefined)))
    this.engines.preferOld = !!had && (!has || isNewer(had, has))
  }

  /** Değişim iki adlandırma arasında kesildiyse (elektrik, çökme) önceki motor yerine konur. */
  private recover(): void {
    const target = join(this.engines.dirs.user, 'yt-dlp')
    const previous = `${target}.old`
    if (this.swapping || existsSync(target) || !existsSync(previous)) return
    try {
      renameSync(previous, target)
    } catch (e) {
      this.log(`önceki yt-dlp geri konamadı: ${e instanceof Error ? e.message : e}`)
    }
  }

  /** Kapanışta yarım kalan indirme sonraki güncellemeye dek yer tutmasın. */
  private sweep(): void {
    if (this.running || this.pending) return
    for (const name of ['yt-dlp.new', 'yt-dlp.new.zip']) void rm(join(this.engines.dirs.user, name), { recursive: true, force: true }).catch(() => undefined)
  }

  /** Günde en çok bir kez, otomatik güncelleme için. */
  async updateIfDue(): Promise<void> {
    // Mutlak fark: saat geri alındıysa "gelecekteki" denetim güncellemeyi durdurmasın.
    // Kullanıcı klasöründe eski tek dosya varsa paketteki motor ondan eski olabilir: beklemeden denetlenir.
    if (!this.engines.ytdlp() || this.engines.oldYtdlp() || Math.abs(Date.now() - this.checkedAt.get()) >= DAY) await this.update(false)
  }

  /** manual: kullanıcının "Güncelle" düğmesi en son sürümü alır. */
  update(manual = true): Promise<Result<EngineStatus>> {
    if (this.running) {
      const { done } = this.running
      return manual && !this.running.manual ? done.then(() => this.update(true)) : done
    }
    const done = this.download(manual).finally(() => (this.running = undefined))
    this.running = { manual, done }
    return done
  }

  /** İndirilecek sürümün adres kökü; yapılacak iş yoksa undefined. */
  private async source(manual: boolean, works: boolean): Promise<string | undefined> {
    if (manual) return `${RELEASES}/latest/download`
    const list: unknown = JSON.parse((await fetchOk(RELEASE_LIST, this.proxyAuth())).toString('utf8'))
    const tag = Array.isArray(list) ? matureTag(list as Release[], Date.now()) : undefined
    // Elle alınmış daha yeni sürüm geri düşürülmez; eski tek dosya halindeyse klasör hali indirilir.
    const old = this.engines.oldYtdlp()
    const had = old && await this.version(old, ['--version']).catch(() => undefined)
    if (had && this.engines.ytdlp() === old && /^\d{4}\.\d\d\.\d\d$/.test(had) && !(tag && isNewer(tag, had))) return `${RELEASES}/download/${had}`
    if (!tag || (works && this.status.ytdlp && !isNewer(tag, this.status.ytdlp))) return undefined
    return `${RELEASES}/download/${tag}`
  }

  private async download(manual: boolean): Promise<Result<EngineStatus>> {
    this.set({ updating: true, error: undefined })
    const dir = this.engines.dirs.user
    const temp = join(dir, 'yt-dlp.new')
    const archive = join(dir, 'yt-dlp.new.zip')
    let writing = false
    try {
      // Eksik ya da karantinaya alınmış dosya okunamaz; o zaman yeniden indirilir.
      const current = this.engines.ytdlp()
      const installed = current ? await access(current, constants.R_OK).then(() => true, () => false) : false
      // Klasörün bir dosyası eksikse motor açılmaz: özet tutsa da yeniden kurulur.
      const works = installed && await this.version(current!, ['--version']).then(() => true, () => false)
      const base = await this.source(manual, works)
      if (base) {
        const sums = (await fetchOk(`${base}/SHA2-256SUMS`, this.proxyAuth())).toString('utf8')
        const expected = /^([a-f0-9]{64}) [ *]yt-dlp_win\.zip$/im.exec(sums)?.[1]?.toLowerCase()
        if (!expected) throw new EngineError('unknown', `SHA2-256SUMS içinde ${ARCHIVE} yok`)
        if (!works || this.engines.ytdlpSource() !== expected) {
          const data = await fetchOk(`${base}/${ARCHIVE}`, this.proxyAuth())
          if (sha256(data) !== expected) throw new EngineError('unknown', 'yt-dlp SHA-256 uyuşmuyor')
          await mkdir(dir, { recursive: true })
          // Yazım sürerken swap() yarım dosyayı taşımasın.
          this.pending = undefined
          writing = true
          await rm(temp, { recursive: true, force: true })
          await mkdir(temp)
          await writeFile(archive, data)
          // Windows'un tar'ı ASCII dışı yolu (C:\Users\Çağrı) açamaz: klasörün içinden göreli adla çağrılır.
          const opened = await run(tar, ['-xf', '../yt-dlp.new.zip'], { cwd: temp, timeoutMs: 120_000 })
          if (opened.code !== 0) throw new EngineError('unknown', `yt-dlp arşivi açılamadı: ${opened.stderr.slice(-200)}`)
          await writeFile(join(temp, YTDLP_SOURCE), expected)
          this.log(`yt-dlp indirildi: ${await this.version(join(temp, 'yt-dlp.exe'), ['--version'])}`)
          this.pending = temp
          await this.swap()
          // Çalışan iş yokken de değişmediyse eski motor duruyordur: "güncel" denmez, boşta yeniden denenir.
          if (this.pending && !engineBusy()) throw new EngineError('file_access', 'yt-dlp değiştirilemedi: dosya kullanımda')
        }
      }
      // İndirme sürdüğü için ertelenen değişim yapılmış sayılmaz.
      if (!this.pending) {
        this.checkedAt.set(Date.now())
        await this.dropOld()
      }
      this.set({ updating: false })
      return { ok: true, value: this.status }
    } catch (e) {
      if (writing && !this.pending) await rm(temp, { recursive: true, force: true }).catch(() => undefined)
      const failure = toFailure(e)
      this.log(`motor güncellenemedi: ${failure.detail}`)
      this.set({ updating: false, error: failure.detail })
      return { ok: false, error: failure }
    } finally {
      await rm(archive, { force: true }).catch(() => undefined)
    }
  }

  /** Denetim bitti, klasör hali güncel: eski tek dosya artık gerekmez. */
  private async dropOld(): Promise<void> {
    const old = this.engines.oldYtdlp()
    if (old && this.engines.ytdlp() !== old && !engineBusy()) await rm(old, { force: true }).catch(() => undefined)
  }

  /** Çalışan iş varken dosya değiştirilmez; boşa çıkınca yeniden çağrılır. */
  private async swap(): Promise<void> {
    if (this.swapping) return
    this.swapping = true
    let moved = false
    try {
      // Antivirüs yeni yazılan dosyaları kısa süre tutabilir.
      for (let tries = 0; !moved && tries < SWAP_TRIES; tries++) {
        if (tries) await sleep(400)
        if (!this.pending || engineBusy() || !existsSync(this.pending)) return
        moved = this.move(this.pending)
      }
    } finally {
      this.swapping = false
    }
    if (!moved) return
    this.pending = undefined
    this.checkedAt.set(Date.now())
    void rm(join(this.engines.dirs.user, 'yt-dlp.old'), { recursive: true, force: true }).catch(() => undefined)
    await this.refresh()
  }

  private move(fresh: string): boolean {
    const target = join(this.engines.dirs.user, 'yt-dlp')
    const previous = `${target}.old`
    try {
      if (existsSync(target)) {
        rmSync(previous, { recursive: true, force: true })
        renameSync(target, previous)
      }
      try {
        renameSync(fresh, target)
      } catch (e) {
        // Yenisi yerine konamadıysa çalışan motor geri gelsin.
        if (existsSync(previous)) renameSync(previous, target)
        throw e
      }
      return true
    } catch (e) {
      this.log(`yt-dlp değiştirilemedi: ${e instanceof Error ? e.message : e}`)
      return false
    }
  }
}
