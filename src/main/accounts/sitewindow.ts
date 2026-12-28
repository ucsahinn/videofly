import { BrowserWindow, WebContentsView, type WebContents } from 'electron'
import type { SiteId } from '@shared/types'
import { isMediaPage, parseHttpUrl } from '../lib/urls'
import { strings } from '../strings'
import { PARTITION } from './accounts'

const HOMES: Record<SiteId, string> = {
  youtube: 'https://www.youtube.com/', instagram: 'https://www.instagram.com/', x: 'https://x.com/',
  tiktok: 'https://www.tiktok.com/', facebook: 'https://www.facebook.com/', vimeo: 'https://vimeo.com/',
  reddit: 'https://www.reddit.com/', twitch: 'https://www.twitch.tv/'
}
const BAR = 52
/** Araç çubuğu JS köprüsü kullanmaz: düğmeler bu adrese gitmeye çalışır, ana süreç yakalar. */
const ACTION = 'https://videofly.invalid/'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function toolbarHtml(language: 'tr' | 'en', dark: boolean): string {
  const t = strings(language)
  const [bg, surface, line, text] = dark ? ['#0A0A0A', '#181818', '#2E2E2E', '#F7F7F7'] : ['#F3F3F3', '#FFFFFF', '#D9D9D9', '#0A0A0A']
  const button = (action: string, label: string, glyph: string) =>
    `<a class="b" href="${ACTION}${action}" title="${escape(label)}" aria-label="${escape(label)}">${glyph}</a>`
  return `<!doctype html><html lang="${language}"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action ${ACTION}">
<style>body{margin:0;height:${BAR}px;display:flex;align-items:center;gap:6px;padding:0 10px;background:${bg};color:${text};font:13px "Segoe UI",sans-serif;box-sizing:border-box}
a{text-decoration:none;color:inherit}a:focus-visible,input:focus-visible{outline:2px solid #FFC542}
.b{width:32px;height:32px;display:grid;place-items:center;border-radius:8px;font-size:17px}.b:hover{background:${surface}}
form{flex:1;display:flex;margin:0}input{flex:1;height:32px;border:1px solid ${line};border-radius:8px;background:${surface};color:${text};padding:0 10px}
.h{white-space:nowrap;opacity:.8}[hidden]{display:none}
.d{background:#FFC542;color:#0A0A0A;border-radius:8px;padding:8px 14px;font-weight:600;white-space:nowrap}</style>
<body>${button('back', t.back, '&#8592;')}${button('forward', t.forward, '&#8594;')}${button('reload', t.reload, '&#8635;')}
<form action="${ACTION}go"><input name="u" aria-label="${escape(t.address)}" autocomplete="off" spellcheck="false"></form>
<span class="h" id="hint">${escape(t.signInHint)}</span><a class="d" id="download" hidden href="${ACTION}download">${escape(t.downloadThis)}</a></body></html>`
}

function guard(contents: WebContents, icon: string, opened: (child: BrowserWindow) => void): void {
  const block = (event: { preventDefault: () => void; url: string }) => {
    if (!parseHttpUrl(event.url) && event.url !== 'about:blank') event.preventDefault()
  }
  contents.on('will-navigate', block)
  contents.on('will-redirect', block)
  // WebRTC vekili atlayıp doğrudan UDP açmasın.
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // Giriş akışları açılır pencere ister; aynı kısıtlı ayarlarla açılır.
  contents.setWindowOpenHandler(({ url }) =>
    parseHttpUrl(url) || url === 'about:blank'
      ? {
          action: 'allow',
          overrideBrowserWindowOptions: {
            autoHideMenuBar: true, icon,
            webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, preload: undefined }
          }
        }
      : { action: 'deny' }
  )
  contents.on('did-create-window', (child) => {
    child.setMenu(null)
    // Başlığı sayfa seçemez: parola yazılan yerin gerçek adresi görünür.
    const title = () => {
      const url = parseHttpUrl(child.webContents.getURL())
      child.setTitle(url ? (url.protocol === 'https:' ? url.host : `http://${url.host}`) : 'about:blank')
    }
    child.on('page-title-updated', (event) => {
      event.preventDefault()
      title()
    })
    child.webContents.on('did-navigate', title)
    title()
    opened(child)
    guard(child.webContents, icon, opened)
  })
}

export interface SiteWindowOptions {
  language: () => 'tr' | 'en'
  dark: () => boolean
  icon: string
  /** Düğmede gösterilecek sonuç; geçersiz adreste boş. */
  onDownload: (url: string) => 'added' | 'duplicate' | undefined
}

export class SiteWindows {
  private windows = new Map<SiteId, BrowserWindow>()
  private popups = new Map<SiteId, Set<BrowserWindow>>()

  /** Bu oturumda bir site sayfası yüklendi mi; kapanış buna göre yapılır. */
  used = false

  constructor(private readonly options: SiteWindowOptions) {}

  async open(site: SiteId): Promise<void> {
    const existing = this.windows.get(site)
    if (existing) return existing.focus()

    const window = new BrowserWindow({
      width: 1100, height: 800, minWidth: 640, minHeight: 480, autoHideMenuBar: true, icon: this.options.icon,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    window.setMenu(null)
    this.used = true
    this.windows.set(site, window)
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    window.contentView.addChildView(view)
    const layout = () => {
      const [width = 0, height = 0] = window.getContentSize()
      view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) })
    }
    layout()
    window.on('resize', layout)
    window.on('closed', () => {
      this.windows.delete(site)
      if (!view.webContents.isDestroyed()) view.webContents.close()
    })

    const page = view.webContents
    guard(page, this.options.icon, (child) => {
      const set = this.popups.get(site) ?? new Set()
      this.popups.set(site, set.add(child))
      child.on('closed', () => set.delete(child))
    })
    const showAddress = () => {
      if (window.isDestroyed()) return
      const media = isMediaPage(page.getURL())
      void window.webContents.executeJavaScript(`document.querySelector('input').value=${JSON.stringify(page.getURL())};document.getElementById('download').hidden=${!media};document.getElementById('hint').hidden=${media}`).catch(() => undefined)
      window.setTitle(page.getTitle() || site)
    }
    page.on('did-navigate', showAddress)
    page.on('did-navigate-in-page', showAddress)
    page.on('page-title-updated', showAddress)

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event) => {
      event.preventDefault()
      if (!event.url.startsWith(ACTION)) return
      const target = new URL(event.url)
      const history = page.navigationHistory
      if (target.pathname === '/back' && history.canGoBack()) history.goBack()
      else if (target.pathname === '/forward' && history.canGoForward()) history.goForward()
      else if (target.pathname === '/reload') page.reload()
      else if (target.pathname === '/download' && isMediaPage(page.getURL())) this.feedback(window, this.options.onDownload(page.getURL()))
      else if (target.pathname === '/go') {
        const typed = (target.searchParams.get('u') ?? '').trim()
        const url = parseHttpUrl(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`)
        if (url) void page.loadURL(url.toString()).catch(() => undefined)
      }
    })

    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(toolbarHtml(this.options.language(), this.options.dark()))}`)
    void page.loadURL(HOMES[site]).catch(() => undefined)
  }

  /** Sayfanın kendi JS'i yok: sonuç düğme yazısında kısa süre ana süreçten gösterilir. */
  private feedback(window: BrowserWindow, outcome: 'added' | 'duplicate' | undefined): void {
    if (!outcome) return
    const t = strings(this.options.language())
    const script = `{const b=document.getElementById('download');clearTimeout(window.vfTimer);b.textContent=${JSON.stringify(t[outcome])};b.setAttribute('role','status');window.vfTimer=setTimeout(()=>{b.textContent=${JSON.stringify(t.downloadThis)};b.removeAttribute('role')},2500)}`
    void window.webContents.executeJavaScript(script).catch(() => undefined)
  }

  /** Sitenin penceresi ve açtığı giriş pencereleri; kapanmadan çerezler silinmez. */
  /** Pencereler ve sayfaları gerçekten kapanınca çözülür (süren yanıt çerez yazamaz). */
  async close(site: SiteId): Promise<void> {
    const open = [...(this.popups.get(site) ?? []), this.windows.get(site)].filter((w): w is BrowserWindow => !!w && !w.isDestroyed())
    const contents = open.flatMap((w) => [w.webContents, ...w.contentView.children.map((v) => (v as WebContentsView).webContents)])
    const gone = contents.filter((c) => c && !c.isDestroyed()).map((c) => new Promise<void>((done) => c.once('destroyed', () => done())))
    for (const window of open) window.destroy()
    await Promise.race([Promise.all(gone), new Promise((done) => setTimeout(done, 2000))])
  }

  closeAll(): void {
    for (const site of new Set([...this.windows.keys(), ...this.popups.keys()])) void this.close(site)
  }
}
