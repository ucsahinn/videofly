import { clipboard } from 'electron'
import { siteOf, videoSiteLink } from './lib/urls'

export class ClipboardWatcher {
  private timer: NodeJS.Timeout | undefined
  private last = ''

  constructor(private readonly onLink: (url: string, site: string) => void) {}

  set(enabled: boolean): void {
    if (!enabled) {
      clearInterval(this.timer)
      this.timer = undefined
      return
    }
    if (this.timer) return
    // Açıldığı anda panoda duran metin yeni sayılmaz.
    let primed = false
    const poll = async () => {
      const text = await clipboard.readText()
      if (!primed || text === this.last) {
        primed = true
        this.last = text
        return
      }
      this.last = text
      const url = text.length < 5000 ? videoSiteLink(text) : null
      if (url) this.onLink(url, siteOf(url))
    }
    void poll().catch(() => undefined)
    this.timer = setInterval(() => void poll().catch(() => undefined), 1000)
  }

  /** Kendi kopyaladığımız metin yakalanmaz. */
  async copy(text: string): Promise<void> {
    this.last = text
    await clipboard.writeText(text)
  }
}
