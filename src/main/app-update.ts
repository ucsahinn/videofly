import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { closeSync, openSync, renameSync, writeSync } from 'node:fs'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { hashFile } from './lib/hash-file'
import { join } from 'node:path'
import type { AppUpdate, ErrorCode, Result } from '@shared/types'
import { EngineError, toFailure } from './engine/errors'
import { githubUrl } from './lib/github'
import { fetchBuffer } from './lib/http'
import type { ProxyAuth } from './lib/proxy'

/** Deponun değişmez numarası (ucsahinn/videofly): hesap adı el değiştirse de başkasının deposuna gidilmez. */
export const LATEST_RELEASE = 'https://api.github.com/repositories/1511998602/releases/latest'
const MAX_SIZE = 600 * 1024 * 1024
/** İnemeyen sürüm arka planda saat başı baştan indirilmez. */
const RETRY_DOWNLOAD = 86_400_000
const START_DELAY = 4_000
/** Yeni sürüm aynı saat içinde duyulsun; istek tek ve küçüktür. */
const CHECK_EVERY = 3_600_000
/** Uyanma ve pencereye dönüş art arda gelebilir. */
const NUDGE_GAP = 10 * 60_000
/** NSIS: güncelleme kipi (kullanıcı verisi ve kısayollar korunur), sessiz kurulum, bitince uygulamayı aç. */
export const INSTALL_ARGS = ['--updated', '/S', '--force-run']
const OWN_FILE = /^Videofly-Kurulum-(\d+\.\d+\.\d+)\.exe(\.part)?$/

const parts = (version: string): number[] | undefined => /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(version)?.slice(1).map(Number)

export function newerThan(candidate: string, current: string): boolean {
  const a = parts(candidate)
  const b = parts(current)
  if (!a || !b) return false
  const at = a.findIndex((n, i) => n !== b[i])
  return at >= 0 && a[at]! > b[at]!
}

const plain = (body: unknown): string | undefined => {
  if (typeof body !== 'string') return undefined
  const text = body.slice(0, 20_000)
    .replace(/<[^<>]*>/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\r/g, '')
    .trim()
  return text || undefined
}

export interface NewRelease { version: string; url: string; sha256: string; size: number; notes?: string }

export interface ReleaseSource {
  /** Kurulu sürüm. */
  current: string
  proxyAuth?: () => ProxyAuth | undefined
  /** Yalnız testler verir; uygulamada her zaman GitHub adresi ve GitHub sunucuları geçerlidir. */
  releaseUrl?: string
  allow?: (url: string) => boolean
}

const HEADERS = { 'User-Agent': 'Videofly' }

/** Kurulu olandan yeni, kurulabilir sürüm; yoksa undefined. Yeni sürüm doğrulanamıyorsa hata. */
export async function latestRelease(source: ReleaseSource, timeoutMs = 30_000, signal?: AbortSignal): Promise<NewRelease | undefined> {
  const allow = source.allow ?? githubUrl
  const url = source.releaseUrl ?? LATEST_RELEASE
  if (!allow(url)) throw new EngineError('unknown', 'güncelleme adresi izinli değil')
  const { status, data } = await fetchBuffer(url, {
    maxBytes: 2_000_000, timeoutMs, signal, allowRedirect: allow, proxyAuth: source.proxyAuth?.(),
    headers: { ...HEADERS, Accept: 'application/vnd.github+json' }
  })
  // Henüz hiç sürüm yayımlanmamış.
  if (status === 404) return undefined
  if (status === 403 || status === 429) throw new EngineError('rate_limited', `HTTP Error ${status}`)
  if (status !== 200) throw new EngineError('network', `HTTP Error ${status}`)
  const release = JSON.parse(data.toString('utf8')) as Record<string, unknown>
  if (release.draft === true || release.prerelease === true) return undefined
  const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
  if (!newerThan(tag, source.current)) return undefined
  const version = parts(tag)!.join('.')
  const name = `Videofly-Kurulum-${version}.exe`
  const assets = Array.isArray(release.assets) ? (release.assets as Record<string, unknown>[]) : []
  const asset = assets.find((a) => a?.name === name)
  const digest = typeof asset?.digest === 'string' ? /^sha256:([a-f0-9]{64})$/i.exec(asset.digest)?.[1] : undefined
  const download = asset?.browser_download_url
  const size = asset?.size
  if (!digest || typeof download !== 'string' || !allow(download) || typeof size !== 'number' || !(size > 0) || size > MAX_SIZE) {
    throw new EngineError('unavailable', `sürüm ${version} doğrulanamadı: kurulum dosyası, özeti ya da boyutu uygun değil`)
  }
  return { version, url: download, sha256: digest.toLowerCase(), size, notes: plain(release.body) }
}

/** Kurulum programını uygulamadan bağımsız başlatır; başlayamazsa reddeder. */
export function launchDetached(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

export interface AppUpdaterDeps extends ReleaseSource {
  /** Kullanıcıya özel klasör (LOCALAPPDATA altında). */
  dir: string
  auto: () => boolean
  emit: (update: AppUpdate) => void
  log: (message: string) => void
  /** Kapanışta yarıda kesilecek bir düzenleme sürüyor. */
  editing?: () => boolean
  launch?: (file: string, args: string[]) => Promise<void>
  /** Kurulum başlamadan hemen önce durum diske yazılır. */
  flush: () => void
  /** Olağan kapanış: indirmeler durur, durum yazılır. */
  quit: () => void
}

export class AppUpdater {
  private state: AppUpdate = { state: 'idle' }
  private checking: Promise<Result<AppUpdate>> | undefined
  private downloading: Promise<void> | undefined
  private ready: { file: string; sha256: string; version: string } | undefined
  private installing = false
  /** Süren denetimi kullanıcı mı istedi. */
  private asked = false
  private lastCheck = 0
  private failed: { version: string; at: number } | undefined
  private readonly stopped = new AbortController()
  private timers: ReturnType<typeof setTimeout>[] = []

  constructor(private readonly deps: AppUpdaterDeps) {}

  get(): AppUpdate {
    return this.state
  }

  private set(next: AppUpdate): void {
    this.state = next
    this.deps.emit(next)
  }

  /** Açılıştan az sonra ve saatte bir; ayar kapalıysa yalnız sorulur, onaysız indirilmez. */
  start(delay = START_DELAY): void {
    void this.sweep()
    const tick = () => void this.check(false)
    this.timers = [setTimeout(tick, delay), setInterval(tick, CHECK_EVERY)]
    for (const timer of this.timers) timer.unref?.()
  }

  stop(): void {
    this.stopped.abort()
    for (const timer of this.timers) clearTimeout(timer)
    this.timers = []
  }

  /** Bilgisayar uyandı ya da pencereye dönüldü: saat başı beklenmez. */
  nudge(now = Date.now()): void {
    if (now - this.lastCheck >= NUDGE_GAP) void this.check(false)
  }

  /** Yeni sürüm varsa indirmeyi de başlatır; indirme bitmeden döner. */
  check(manual = true): Promise<Result<AppUpdate>> {
    if (this.stopped.signal.aborted || this.installing || this.downloading) return Promise.resolve({ ok: true, value: this.state })
    // Arka plandaki denetim indirmeden bitebilir: kullanıcının isteği onun ardından kendi denetimini yapar.
    if (this.checking && manual && !this.asked) return this.checking.then(() => this.check(true))
    if (!this.checking) {
      this.asked = manual
      this.checking = this.look(manual).finally(() => (this.checking = undefined))
    }
    return this.checking
  }

  /** İndirme sürüyorsa bitmesini bekler. */
  settled(): Promise<void> {
    return this.downloading ?? Promise.resolve()
  }

  private async look(manual: boolean): Promise<Result<AppUpdate>> {
    const before = this.state
    this.lastCheck = Date.now()
    if (!this.ready && (manual || before.state !== 'available')) this.set({ state: 'checking' })
    try {
      const release = await latestRelease(this.deps, 30_000, this.stopped.signal)
      const checkedAt = Date.now()
      if (!release) {
        // Geri çekilen sürüm indirilmiş olsa da kurulmaz.
        this.ready = undefined
        this.set({ state: 'idle', checkedAt })
      } else if (this.ready?.version === release.version && this.ready.sha256 === release.sha256 &&
        (await stat(this.ready.file).catch(() => undefined))?.size === release.size) {
        this.set({ state: 'ready', version: release.version, notes: release.notes, checkedAt })
      } else {
        const info = { version: release.version, notes: release.notes, checkedAt }
        // İnen dosyayı antivirüs silmiş olabilir: arka planda saat başı yeniden indirilmez.
        if (this.ready?.version === release.version) this.failed = { version: release.version, at: checkedAt }
        this.ready = undefined
        const file = join(this.deps.dir, `Videofly-Kurulum-${release.version}.exe`)
        // Önceki açılışta indirilmiş dosya yeniden indirilmez.
        if ((await hashFile(file).catch(() => '')) === release.sha256) {
          this.ready = { file, sha256: release.sha256, version: release.version }
          this.set({ state: 'ready', ...info })
        } else if (!manual && (!this.deps.auto() || (this.failed?.version === release.version && checkedAt - this.failed.at < RETRY_DOWNLOAD))) {
          this.set({ state: 'available', ...info })
        } else {
          this.set({ state: 'downloading', progress: 0, ...info })
          this.downloading = this.download(release, file, info, manual).finally(() => (this.downloading = undefined))
        }
      }
      return { ok: true, value: this.state }
    } catch (e) {
      const failure = this.failure(e)
      this.deps.log(`güncelleme denetlenemedi: ${failure.detail}`)
      // Duyurulmuş sürüm, arka plandaki bir bağlantı kopmasıyla ekrandan kalkmaz.
      this.set(this.ready || (!manual && before.state === 'available') ? before : { state: 'error', error: failure.code, checkedAt: Date.now() })
      return { ok: false, error: failure }
    }
  }

  private failure(e: unknown): { code: ErrorCode; detail: string } {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOSPC') return { code: 'disk_full', detail: 'ENOSPC' }
    const failure = toFailure(e)
    if (failure.code !== 'unknown' || e instanceof EngineError) return failure
    return /request aborted|redirect refused|net::|network/i.test(failure.detail) ? { ...failure, code: 'network' } : failure
  }

  private async download(release: NewRelease, file: string, info: Pick<AppUpdate, 'version' | 'notes' | 'checkedAt'>, manual: boolean): Promise<void> {
    const part = `${file}.part`
    const allow = this.deps.allow ?? githubUrl
    let fd: number | undefined
    try {
      await mkdir(this.deps.dir, { recursive: true })
      await this.sweep()
      const hash = createHash('sha256')
      let received = 0
      let shown = 0
      fd = openSync(part, 'w')
      const { status } = await fetchBuffer(release.url, {
        maxBytes: release.size, timeoutMs: 60_000, idle: true, signal: this.stopped.signal,
        allowRedirect: allow, proxyAuth: this.deps.proxyAuth?.(), headers: HEADERS,
        priority: manual ? 'medium' : 'lowest',
        sink: (chunk) => {
          for (let at = 0; at < chunk.length;) at += writeSync(fd!, chunk, at)
          hash.update(chunk)
          received += chunk.length
          const progress = Math.floor((received / release.size) * 100) / 100
          if (progress > shown) {
            shown = progress
            this.set({ state: 'downloading', progress, ...info })
          }
        }
      })
      const open = fd
      // Dolu diskte kapatma da hata verebilir: aşağıda ikinci kez kapatılmasın.
      fd = undefined
      closeSync(open)
      if (status !== 200) throw new EngineError('network', `HTTP Error ${status}`)
      if (received !== release.size) throw new EngineError('network', 'indirme yarım kaldı')
      if (hash.digest('hex') !== release.sha256) throw new EngineError('unknown', 'kurulum dosyasının SHA-256 özeti uyuşmuyor')
      renameSync(part, file)
      this.ready = { file, sha256: release.sha256, version: release.version }
      this.deps.log(`güncelleme indirildi: ${release.version}`)
      this.set({ state: 'ready', ...info })
    } catch (e) {
      if (fd !== undefined) closeSync(fd)
      await rm(part, { force: true }).catch(() => undefined)
      if (this.stopped.signal.aborted) return
      const failure = this.failure(e)
      this.deps.log(`güncelleme indirilemedi: ${failure.detail}`)
      this.failed = { version: release.version, at: Date.now() }
      this.set({ state: 'error', error: failure.code, ...info })
    }
  }

  /** Yalnız 'ready' iken. Dosya kullanıcının yazabildiği bir klasörde durduğundan özet yeniden denetlenir. */
  async install(): Promise<Result<null>> {
    // Denetim henüz bitmeden geri çekilmiş veya değişmiş paketi çalıştırma.
    if (this.checking) await this.checking
    const ready = this.ready
    if (!ready || this.state.state !== 'ready' || this.installing || this.stopped.signal.aborted) {
      return { ok: false, error: { code: 'unavailable', detail: 'kurulacak güncelleme yok' } }
    }
    this.installing = true
    const info = { version: ready.version, notes: this.state.notes, checkedAt: this.state.checkedAt }
    try {
      // Antivirüs dosyayı silmiş olabilir: okunamayan dosya da geçersizdir, yeniden indirilir.
      if ((await hashFile(ready.file).catch(() => '')) !== ready.sha256) {
        this.ready = undefined
        await rm(ready.file, { force: true })
        throw new EngineError('unknown', 'kurulum dosyası indirildikten sonra değişmiş ya da silinmiş')
      }
      if (this.stopped.signal.aborted) throw new EngineError('unavailable', 'uygulama kapanıyor')
      // Doğrulama saniyeler sürer; bu arada başlayan düzenleme kesilmez.
      if (this.deps.editing?.()) {
        this.installing = false
        return { ok: false, error: { code: 'unavailable', detail: 'düzenleme sürüyor' } }
      }
      this.deps.flush()
      await (this.deps.launch ?? launchDetached)(ready.file, INSTALL_ARGS)
    } catch (e) {
      this.installing = false
      const failure = this.failure(e)
      this.deps.log(`güncelleme kurulamadı: ${failure.detail}`)
      // Dosya sağlamsa (yalnız başlatılamadı) yeniden denenebilir.
      this.set(this.ready ? { state: 'ready', ...info, error: failure.code } : { state: 'error', ...info, error: failure.code })
      return { ok: false, error: failure }
    }
    this.deps.log(`güncelleme kuruluyor: ${ready.version}`)
    this.deps.quit()
    return { ok: true, value: null }
  }

  /** Yarım indirmeler ve kurulu sürümden yeni olmayan kurulum dosyaları silinir. */
  async sweep(): Promise<void> {
    for (const name of await readdir(this.deps.dir).catch(() => [] as string[])) {
      const match = OWN_FILE.exec(name)
      if (!match) continue
      const path = join(this.deps.dir, name)
      const keep = !match[2] && newerThan(match[1]!, this.deps.current) && (!this.ready || this.ready.file === path)
      // Az önce çalışan kurulum programı henüz kapanmamış olabilir; sonraki açılışta silinir.
      if (!keep && !(match[2] && this.downloading)) await rm(path, { force: true }).catch(() => undefined)
    }
  }
}
