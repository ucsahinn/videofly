/** İşler bitince bilgisayarı uyutma ya da kapatma: 60 saniyelik, vazgeçilebilir geri sayımla. */
import type { execFile } from 'node:child_process'
import { isAbsolute, win32 } from 'node:path'
import type { AfterQueue, AppEvent, Result } from '@shared/types'

export const COUNTDOWN_MS = 60_000
/** Bilgisayar sayım sırasında uyuduysa uyanınca kapatılmaz. */
const LATE_MS = 15_000

export type PowerAction = Exclude<AfterQueue['action'], 'none'>

export interface AfterQueueDeps {
  /** İndirme, bekletilen yeniden deneme ya da düzenleme var mı. */
  busy: () => boolean
  run: (action: PowerAction) => void | Promise<void>
  emit: (event: AppEvent) => void
  log: (message: string) => void
}

/** Windows'un kendi komutları, tam yol ve sabit argümanla. Kapatmada /f yok (/t 0): uygulamalar itiraz edebilsin. */
export function powerCommand(action: PowerAction, root = process.env.SystemRoot): { file: string; args: string[] } {
  const system = win32.join(root && isAbsolute(root) ? root : 'C:\\Windows', 'System32')
  return action === 'shutdown'
    ? { file: win32.join(system, 'shutdown.exe'), args: ['/s', '/t', '0'] }
    : { file: win32.join(system, 'rundll32.exe'), args: ['powrprof.dll,SetSuspendState', '0,0,0'] }
}

/** exec dışarıdan verilir: hiçbir test gerçek komutu yanlışlıkla çalıştırmasın. */
export function runPowerAction(action: PowerAction, exec: typeof execFile): Promise<void> {
  const { file, args } = powerCommand(action)
  return new Promise((resolve, reject) => {
    exec(file, args, { windowsHide: true }, (error) => (error ? reject(error) : resolve()))
  })
}

export class AfterQueueRunner {
  private action: AfterQueue['action'] = 'none'
  private at: number | undefined
  private timer: NodeJS.Timeout | undefined
  private holding = false

  constructor(private readonly deps: AfterQueueDeps) {}

  get(): AfterQueue {
    return this.at === undefined ? { action: this.action } : { action: this.action, at: this.at }
  }

  private emit(): void {
    this.deps.emit({ type: 'after-queue', after: this.get() })
  }

  private cancel(): void {
    clearTimeout(this.timer)
    this.timer = this.at = undefined
  }

  private count(): void {
    this.at = Date.now() + COUNTDOWN_MS
    this.timer = setTimeout(() => void this.fire(), COUNTDOWN_MS)
    this.emit()
  }

  set(action: AfterQueue['action']): Result<AfterQueue> {
    if (action !== 'none' && action !== 'sleep' && action !== 'shutdown') {
      return { ok: false, error: { code: 'unsupported', detail: 'Geçersiz işlem' } }
    }
    const busy = this.deps.busy()
    // Sayım sürerken seçim değiştirilebilir: sayım baştan başlar.
    const counting = !!this.timer
    if (action !== 'none' && !busy && !counting) return { ok: false, error: { code: 'unavailable', detail: 'Süren iş yok' } }
    this.cancel()
    this.action = action
    if (action !== 'none' && !busy) this.count()
    else this.emit()
    return { ok: true, value: this.get() }
  }

  /** Kullanıcı her şeyi kendisi duraklattıysa iş bitmiş sayılmaz: sayım başlamaz, seçim kalkar. */
  async paused(pause: () => void | Promise<void>): Promise<void> {
    this.holding = true
    try {
      await pause()
    } finally {
      this.holding = false
    }
    if (this.action !== 'none' && !this.timer && !this.deps.busy()) this.set('none')
    else this.update()
  }

  /** İş durumu her değiştiğinde çağrılır. */
  update(): void {
    if (this.action === 'none' || this.holding) return
    if (this.deps.busy()) {
      if (!this.timer) return
      this.cancel()
      this.emit()
    } else if (!this.timer) this.count()
  }

  private async fire(): Promise<void> {
    const action = this.action
    const late = Date.now() - (this.at ?? 0) > LATE_MS
    this.cancel()
    if (action === 'none') return
    // Haber verilmeden başlayan iş: seçim kalır, o da bitince yeniden sayılır.
    if (this.deps.busy()) return this.emit()
    this.action = 'none'
    this.emit()
    if (late) return
    try {
      await this.deps.run(action)
    } catch (e) {
      this.deps.log(`iş bitince ${action} olmadı: ${e instanceof Error ? e.message : e}`)
    }
  }

  /** Kapanış: sayım durur. */
  stop(): void {
    this.cancel()
    this.action = 'none'
  }
}
