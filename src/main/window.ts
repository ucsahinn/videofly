import { readFileSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { BrowserWindow, nativeTheme, protocol, screen, session, type Rectangle } from 'electron'

export const APP_SCHEME = 'vf-app'
const APP_URL = `${APP_SCHEME}://app/index.html`
const background = () => (nativeTheme.shouldUseDarkColors ? '#0A0A0A' : '#F3F3F3')

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: vf-thumb:; media-src vf-media:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon'
}

/** file:// yerine kendi şeması: CSP başlık olarak her yanıta eklenebilir. */
export function serveRenderer(root: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolve(root, `.${decodeURIComponent(new URL(request.url).pathname)}`)
    if (!file.startsWith(resolve(root) + sep)) return new Response(null, { status: 403 })
    try {
      return new Response(new Uint8Array(await readFile(file)), {
        headers: { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-security-policy': CSP }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

/** Vite geliştirme sunucusu satır içi betik ve websocket ister. */
function devCsp(origin: string): void {
  const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: vf-thumb:; media-src vf-media:; font-src 'self' data:; connect-src 'self' ${origin.replace(/^http/, 'ws')}`
  session.defaultSession.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, (details, callback) =>
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } })
  )
}

function savedBounds(file: string): Partial<Rectangle> & { maximized?: boolean } {
  try {
    const b = JSON.parse(readFileSync(file, 'utf8')) as Rectangle & { maximized: boolean }
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) return {}
    // Ekran çıkarılmışsa pencere görünmez yerde açılmasın.
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 100)
    return visible ? b : { width: b.width, height: b.height, maximized: b.maximized }
  } catch {
    return {}
  }
}

export interface MainWindowOptions {
  userData: string
  preload: string
  icon: string
  devUrl?: string
  /** true ise pencere kapanmaz, gizlenir. */
  hideOnClose: () => boolean
}

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const stateFile = join(options.userData, 'window.json')
  const { maximized, ...bounds } = savedBounds(stateFile)
  const window = new BrowserWindow({
    width: 1320, height: 840, ...bounds, minWidth: 760, minHeight: 560,
    show: false, titleBarStyle: 'hidden', backgroundColor: background(), icon: options.icon,
    webPreferences: { preload: options.preload, contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  if (maximized) window.maximize()
  window.once('ready-to-show', () => window.show())

  const applyTheme = () => window.setBackgroundColor(background())
  nativeTheme.on('updated', applyTheme)
  window.on('closed', () => nativeTheme.off('updated', applyTheme))
  window.on('close', (event) => {
    try {
      writeFileSync(stateFile, JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() }))
    } catch {
      // Konum hatırlanamazsa sorun değil.
    }
    if (options.hideOnClose()) {
      event.preventDefault()
      window.hide()
    }
  })

  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.session.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'))

  if (options.devUrl) devCsp(new URL(options.devUrl).origin)
  void window.loadURL(options.devUrl ?? APP_URL)
  return window
}
