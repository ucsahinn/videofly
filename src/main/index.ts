import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { app, BrowserWindow, nativeTheme, net, powerMonitor, powerSaveBlocker, protocol, session, shell } from 'electron'
import type { AppEvent, Diagnostic, Settings } from '@shared/types'
import { Accounts, PARTITION } from './accounts/accounts'
import { SiteWindows } from './accounts/sitewindow'
import { AppUpdater, latestRelease } from './app-update'
import { ClipboardWatcher } from './clipboard'
import { Engines } from './engine/paths'
import { setErrorLanguage } from './engine/errors'
import { killAll, run } from './engine/run'
import { EngineUpdater } from './engine/update'
import { createDiagnostics } from './diagnostics'
import { AfterQueueRunner, runPowerAction } from './after-queue'
import { History } from './history'
import { registerIpc } from './ipc'
import { REQUEST_LIMITS } from './instagram'
import { fetchBuffer } from './lib/http'
import { chromiumProxy } from './lib/proxy'
import { retireTemp, sweep } from './lib/sweep'
import { onDomain, parseHttpUrl } from './lib/urls'
import { clearLogs, createLogger, readLogs } from './log'
import { Edits } from './edits'
import { Ideas } from './ideas'
import { Ranks } from './ranks'
import { SubtitleSearch } from './subtitle-search'
import { Research } from './research'
import { SavedChannels } from './saved-channels'
import { Media, MEDIA_SCHEME } from './media'
import { createBreakoutNotifier, createFailureNotifier,createNotifier, createUpdateNotifier, onNotificationShown } from './notify'
import { buildReport, LOG_LINES, reportName } from './report'
import { APP_ID, createShortcuts, dropElectronLink, TOAST_CLSID } from './shortcuts'
import { Throttle } from './engine/throttle'
import { Queue } from './queue'
import { createSearchPage } from './search-page'
import { applySettings, defaultSettings } from './settings'
import { Store } from './store'
import { Subscriptions } from './subscriptions'
import { THUMB_SCHEME, Thumbs } from './thumbs'
import { createTray } from './tray'
import { APP_SCHEME, createMainWindow, serveRenderer } from './window'

const testData = process.env.VIDEOFLY_USER_DATA
const localData = join(process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local'), 'Videofly')
if (testData) app.setPath('userData', resolve(testData))
// Çerezler ve tarayıcı verisi gezici profile (Roaming) yazılmaz; hazır olmadan önce ayarlanmalı.
const sessionData = testData
  ? join(resolve(testData), 'session')
  : join(localData, 'session')
mkdirSync(sessionData, { recursive: true })
app.setPath('sessionData', sessionData)
app.setAppUserModelId(APP_ID)
app.setToastActivatorCLSID(TOAST_CLSID)
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: THUMB_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true } }
])

async function main(): Promise<void> {
  await app.whenReady()
  const userData = app.getPath('userData')
  const resources = app.isPackaged ? process.resourcesPath : app.getAppPath()
  const asset = (name: string) => join(resources, app.isPackaged ? '' : 'build', name)
  const icon = asset('icon.ico')
  // Çerez dosyaları gezici profile (userData) değil, oturumun yanına yazılır.
  const temp = join(dirname(sessionData), 'tmp')
  sweep(temp)
  retireTemp(join(userData, 'tmp'), temp)
  const logDir = join(userData, 'logs')
  const logFile = join(logDir, 'main.log')
  const log = createLogger(logFile)
  log(`başladı: Videofly ${app.getVersion()}, Electron ${process.versions.electron}, Windows ${release()}`)
  process.on('unhandledRejection', (e) => log(`işlenmeyen hata: ${e instanceof Error ? e.stack : e}`))
  // Yalnız kaydeder; Electron'un varsayılan davranışı değişmez.
  process.on('uncaughtExceptionMonitor', (e) => log(`yakalanmayan hata: ${e.stack ?? e.message}`))
  app.on('render-process-gone', (_event, _contents, details) => {
    if (details.reason !== 'clean-exit') log(`arayüz süreci kapandı: ${details.reason} (${details.exitCode})`)
  })
  app.on('child-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') log(`alt süreç kapandı: ${details.type} ${details.name ?? ''} ${details.reason} (${details.exitCode})`)
  })

  const language = app.getLocale().startsWith('tr') ? 'tr' : 'en'
  const stateFile = join(userData, 'state.json')
  const firstRun = app.isPackaged && !existsSync(stateFile) && !existsSync(`${stateFile}.bak`)
  const defaultFolder = join(app.getPath('downloads'), 'Videofly')
  const store = new Store(stateFile, defaultSettings(defaultFolder, language))
  const settings = () => store.state.settings
  // İlk açılış bir kez sayılsın: hiçbir şey değişmeden kapatılsa da durum dosyası oluşur.
  if (firstRun) {
    store.save()
    store.flush()
  }
  const startMenuDir = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  const dropForeignLink = () => {
    if (dropElectronLink(startMenuDir, (path) => shell.readShortcutLink(path), (path) => rmSync(path))) log('Electron kısayolu kaldırıldı')
  }
  if (app.isPackaged) {
    dropForeignLink()
    // Electron kısayolu bildirimin ardından ayrı bir iş parçacığında yazar.
    onNotificationShown((error) => {
      if (error) log(`bildirim gösterilemedi: ${error}`)
      else setTimeout(dropForeignLink, 3000)
    })
    app.on('will-quit', dropForeignLink)
    // Simge ve ad kısayola bağlı kalmasın: exe'nin kendi simgesi Electron'undur.
    app.on('browser-window-created', (_event, created) => created.setAppDetails({
      appId: APP_ID, appIconPath: icon, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Videofly'
    }))
  }
  const shortcuts = createShortcuts({
    packaged: app.isPackaged,
    exe: process.execPath,
    icon,
    testDir: testData ? resolve(testData) : undefined,
    startMenuDir,
    desktopDir: app.getPath('desktop'),
    sharedDirs: {
      startMenu: join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      desktop: join(process.env.PUBLIC ?? 'C:\\Users\\Public', 'Desktop')
    },
    write: (path, operation, options) => shell.writeShortcutLink(path, operation, options)
  })
  const engines = new Engines({
    user: join(userData, 'bin'),
    bundled: app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin'),
    temp
  })
  mkdirSync(temp, { recursive: true })

  let window: BrowserWindow | undefined
  let quitting = false
  let blocker: number | undefined
  const emit = (event: AppEvent) => {
    if (window && !window.isDestroyed()) window.webContents.send('vf:event', event)
  }
  const show = () => {
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
  const focused = () => !!window && !window.isDestroyed() && window.isFocused()
  const navigate = (view: 'downloads' | 'subscriptions' | 'settings' | 'research') => {
    show()
    emit({ type: 'navigate', view })
  }

  const proxy = () => (settings().proxy ? chromiumProxy(settings().proxy) : { rules: '', auth: undefined })
  app.on('login', (event, _contents, details, info, callback) => {
    const { auth } = proxy()
    // Yanlış parolada döngüye girmemek için bir kez yanıtlanır.
    if (!info.isProxy || !auth || !details.firstAuthAttempt) return
    event.preventDefault()
    callback(auth.username, auth.password)
  })

  // Hiçbir siteye Windows'taki kişisel sertifikalar sunulmaz.
  app.on('select-client-certificate', (event, _contents, _url, _list, callback) => {
    event.preventDefault()
    callback()
  })

  let pipeline: Queue | undefined
  let afterQueue: AfterQueueRunner | undefined
  const thumbs = new Thumbs(join(userData, 'thumbs'))
  let forgetResearch = (): void => undefined
  const accounts = new Accounts(temp, settings, (list) => {
    emit({ type: 'accounts', accounts: list })
    forgetResearch()
    // Hesap bağlanınca bot denetimi yavaşlatması kalkar.
    pipeline?.unthrottle(list.filter((a) => a.connected).map((a) => a.site))
  })

  const activity = () => {
    const { awake, progress } = queue.activity()
    const wanted = awake && settings().preventSleep
    if (wanted && blocker === undefined) blocker = powerSaveBlocker.start('prevent-app-suspension')
    else if (!wanted && blocker !== undefined) {
      powerSaveBlocker.stop(blocker)
      blocker = undefined
    }
    if (window && !window.isDestroyed()) window.setProgressBar(progress ?? -1)
    afterQueue?.update()
  }

  setErrorLanguage(() => settings().language)
  const throttle = new Throttle()
  throttle.setRate(settings().speedLimitKBps)
  /** Araştırma istekleri yalnız YouTube ve Google'a gider; yönlendirme de öyle. */
  const allowed = (url: string) => {
    const parsed = parseHttpUrl(url)
    return parsed?.protocol === 'https:' && (onDomain(parsed.hostname, 'youtube.com') || onDomain(parsed.hostname, 'google.com'))
  }
  const fetchText = async (url: string, signal: AbortSignal) => {
    const { status, data } = await fetchBuffer(url, { maxBytes: 3_000_000, timeoutMs: 20_000, proxyAuth: proxy().auth, allowRedirect: allowed, signal })
    if (status !== 200) throw new Error(`HTTP Error ${status}`)
    return data.toString('utf8')
  }
  const searchPage = createSearchPage(fetchText, log)
  const queue: Queue = new Queue({
    throttle, searchPage,
    instagram: {
      signedIn: () => accounts.list().some((a) => a.site === 'instagram' && a.connected),
      request: async (url, headers, signal) => {
        const { status, data } = await fetchBuffer(url, { ...REQUEST_LIMITS, session: accounts.session, useSessionCookies: true, headers, signal, proxyAuth: proxy().auth })
        return { status, body: data.toString('utf8') }
      }
    },
    store, engines, emit, thumbs, log,
    history: new History({ file: join(userData, 'history.json'), log }),
    cookies: accounts.lease,
    onFinished: createNotifier(settings, asset('icon.png')),
    onFailed: createFailureNotifier(settings, asset('icon.png'), focused, () => navigate('downloads')),
    after: (id, steps) => edits.after(id, steps),
    dropEdits: (ids) => edits.drop(ids),
    online: () => net.isOnline(),
    onActivity: activity,
    onNotReady: (id, videoId) => subscriptions.forget(id, videoId),
    trash: (file) => shell.trashItem(resolve(file))
  })
  pipeline = queue
  const subscriptions = new Subscriptions(store, queue, emit, thumbs.prefetch)
  const research = new Research({
    store, engines, emit, thumbs, log, temp,
    cookies: accounts.lease,
    file: join(userData, 'research.json'),
    fetchText, searchPage,
    // Yönlendirme reddedilir; adres tam bu üç ana makineden biri olmalı.
    request: async (url, options) => {
      const parsed = parseHttpUrl(url)
      if (parsed?.protocol !== 'https:' || !['www.youtube.com', 'i.ytimg.com', 'trends.google.com'].includes(parsed.hostname)) {
        throw new Error('request refused')
      }
      const { status, headers, data } = await fetchBuffer(url, { ...options, timeoutMs: 15_000, proxyAuth: proxy().auth, allowRedirect: () => false })
      return { status, headers, body: data.toString('utf8') }
    },
    onBreakout: createBreakoutNotifier(settings, asset('icon.png'), () => navigate('research'))
  })
  forgetResearch = () => research.forget()
  const media = new Media({ engines, temp, log, item: (id) => store.state.downloads.find((d) => d.id === id) })
  const editing = new Set<string>()
  const edits = new Edits({
    engines, temp, log,
    emit: (event) => {
      emit(event)
      if (event.type !== 'edit') return
      if (event.job.status === 'running') editing.add(event.job.id)
      else editing.delete(event.job.id)
      afterQueue?.update()
    },
    item: (id) => store.state.downloads.find((d) => d.id === id),
    language: () => settings().language,
    show: (path) => shell.showItemInFolder(path)
  })
  const powerRunner = new AfterQueueRunner({
    busy: () => queue.busy() || editing.size > 0,
    run: (action) => runPowerAction(action, execFile),
    emit: (event) => {
      // Geri sayım tepside gizli kalmasın: vazgeçme düğmesi pencerede.
      if (event.type === 'after-queue' && event.after.at !== undefined) show()
      emit(event)
    },
    log
  })
  afterQueue = powerRunner
  const ideas = new Ideas({ file: join(userData, 'ideas.json'), thumbs, emit, log })
  const savedChannels = new SavedChannels({ file: join(userData, 'saved-channels.json'), thumbs, emit, log })
  const ranks = new Ranks({
    file: join(userData, 'ranks.json'), log,
    search: (url, terms) => research.searchRank(url, terms, true)
  })
  const subtitles = new SubtitleSearch({
    engines, log,
    items: () => store.state.downloads,
    cache: join(userData, 'subtitle-cache'),
    language: () => settings().language
  })
  const engine = new EngineUpdater(
    engines,
    { get: () => store.state.engineCheckedAt, set: (v) => { store.state.engineCheckedAt = v; store.save() } },
    (status) => emit({ type: 'engine', engine: status }),
    log,
    () => proxy().auth
  )
  /** Arayüz dışından ekleme: zaten listede olan bağlantı sessizce yutulmaz. */
  const addExternal = (url: string, chosen = false): 'added' | 'duplicate' | undefined => {
    let result = queue.add({ text: url })
    // Düğmeye basan kullanıcı, daha önce inip listeden kaldırılmış videoyu yeniden istiyordur.
    if (chosen && result.seen) result = queue.add({ text: url, allowDuplicate: true })
    for (const s of result.seen ?? []) emit({ type: 'seen', ...s })
    for (const d of result.duplicates) emit({ type: 'duplicate', url: d.url, existingId: d.existingId })
    return result.added.length ? 'added' : result.duplicates.length || result.seen ? 'duplicate' : undefined
  }
  const clipboardWatcher = new ClipboardWatcher((url, site) => {
    emit({ type: 'clipboard-link', url, site })
    if (settings().autoDownloadClipboard) addExternal(url)
  })
  const sites = new SiteWindows({
    language: () => settings().language,
    dark: () => nativeTheme.shouldUseDarkColors,
    icon,
    onDownload: (url) => {
      const outcome = addExternal(url, true)
      navigate('downloads')
      return outcome
    }
  })

  let updateTray: (language: 'tr' | 'en') => void = () => undefined

  const applyProxy = async () => {
    const { rules, auth } = proxy()
    const config = rules ? { proxyRules: rules } : { mode: 'system' as const }
    await Promise.all([session.defaultSession, accounts.session].map(async (s) => {
      await s.setProxy(config)
      await s.closeAllConnections()
    }))
    await thumbs.setProxy(rules, auth)
  }

  const applyRuntime = async (previous?: Settings) => {
    const next = settings()
    nativeTheme.themeSource = next.theme
    clipboardWatcher.set(next.watchClipboard)
    const proxied = previous?.proxy !== next.proxy ? applyProxy().catch((e: unknown) => log(`vekil ayarlanamadı: ${e}`)) : undefined
    if (previous?.subscriptionIntervalMin !== next.subscriptionIntervalMin) subscriptions.schedule()
    if (previous && !previous.autoUpdateApp && next.autoUpdateApp) void updater?.check(false)
    // Geliştirme ve test çalıştırmaları Windows başlangıcına kayıt yazmaz.
    if (previous && previous.launchAtLogin !== next.launchAtLogin && app.isPackaged && !testData) {
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin })
    }
    updateTray(next.language)
    await proxied
  }

  const updateSettings = (patch: unknown): Settings => {
    const previous = settings()
    store.state.settings = applySettings(previous, patch)
    if (previous.proxy !== settings().proxy || previous.cookieSource !== settings().cookieSource ||
      previous.cookieFile !== settings().cookieFile) {
      queue.invalidatePreview()
      research.forget()
    }
    store.save()
    void applyRuntime(previous)
    emit({ type: 'settings', settings: settings() })
    activity()
    throttle.setRate(settings().speedLimitKBps)
    queue.applyLimit()
    queue.pump()
    return settings()
  }

  // Kendini yalnız NSIS kurulumu güncelleyebilir: kaldırıcı uygulamanın yanındadır.
  const installed = app.isPackaged && !testData && existsSync(join(dirname(process.execPath), 'Uninstall Videofly.exe'))
  const releases = { current: app.getVersion(), proxyAuth: () => proxy().auth }
  const notifyUpdate = createUpdateNotifier(settings, asset('icon.png'), focused, show)
  const updater = installed
    ? new AppUpdater({
        ...releases,
        dir: join(localData, 'updates'),
        auto: () => settings().autoUpdateApp,
        emit: (update) => {
          emit({ type: 'update', update })
          notifyUpdate(update)
        },
        log,
        editing: () => editing.size > 0,
        flush: () => store.flush(),
        quit: () => app.quit()
      })
    : null
  const diagnostics = createDiagnostics({
    engine: () => engine.refresh(),
    ffprobe: async () => {
      const result = await run(engines.paths().ffprobe, ['-version'], { capture: true, env: engines.env(), timeoutMs: 8000 })
      if (result.code !== 0) throw new Error('ffprobe çalışmadı')
    },
    folder: () => settings().folder,
    language: () => settings().language,
    proxy: () => settings().proxy,
    head: async (url, timeoutMs) => (await fetchBuffer(url, { method: 'HEAD', maxBytes: 100_000, timeoutMs, proxyAuth: proxy().auth, headers: { 'User-Agent': 'Videofly' } })).status,
    newer: async (timeoutMs) => (await latestRelease(releases, timeoutMs))?.version,
    version: app.getVersion(),
    emit: (result) => emit({ type: 'diagnostic', result })
  })
  let lastDiagnostics: Diagnostic[] | undefined
  let diagnosedAt = 0
  const diagnose = async () => {
    lastDiagnostics = await diagnostics()
    diagnosedAt = Date.now()
    return lastDiagnostics
  }
  const report = async () => ({
    name: reportName(),
    text: buildReport({
      state: store.state,
      // Bayat sonuç rapora girmesin.
      diagnostics: lastDiagnostics && Date.now() - diagnosedAt < 300_000 ? lastDiagnostics : await diagnose(),
      logs: readLogs(logFile, LOG_LINES),
      appVersion: app.getVersion(),
      electron: process.versions.electron,
      windows: release(),
      engine: engine.get(),
      accounts: accounts.list().filter((a) => a.connected).length,
      defaultFolder
    })
  })

  serveRenderer(join(import.meta.dirname, '../renderer'))
  thumbs.serve()
  media.serve()
  await accounts.init()

  registerIpc({
    window: () => window, store, queue, subscriptions, research, edits, media, ideas, savedChannels, ranks, afterQueue: powerRunner, subtitles, accounts, sites, engine,
    clipboard: clipboardWatcher, updateSettings, emit, appVersion: app.getVersion(), logDir,
    dragIcon: asset('icon.png'), shortcuts, firstRun,
    update: updater, diagnose, report, clearLogs: () => clearLogs(logFile)
  })

  window = createMainWindow({
    userData,
    preload: join(import.meta.dirname, '../preload/index.cjs'),
    icon,
    devUrl: app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL,
    hideOnClose: () => !quitting && settings().closeToTray
  })
  window.on('maximize', () => emit({ type: 'window', maximized: true }))
  window.on('unmaximize', () => emit({ type: 'window', maximized: false }))
  window.on('focus', () => void queue.refreshMissing())
  window.on('closed', () => {
    window = undefined
    app.quit()
  })

  updateTray = createTray(icon, {
    show,
    navigate,
    pauseAll: () => void powerRunner.paused(() => queue.pause(store.state.downloads.map((d) => d.id))),
    resumeAll: () => queue.resume(store.state.downloads.map((d) => d.id)),
    quit: () => app.quit()
  })
  const ready = applyRuntime()

  // Windows kapanırken before-quit gelmeyebilir.
  window.on('session-end', () => {
    updater?.stop()
    queue.shutdown()
    edits.shutdown()
    research.stop()
    ranks.stop()
    powerRunner.stop()
    subtitles.stop()
    killAll()
    throttle.close()
    sweep(temp)
    store.flush()
  })

  app.on('second-instance', show)
  app.on('before-quit', () => {
    if (quitting) return
    quitting = true
    updater?.stop()
    queue.shutdown()
    subscriptions.stop()
    edits.shutdown()
    research.stop()
    ranks.stop()
    powerRunner.stop()
    subtitles.stop()
    clipboardWatcher.set(false)
    sites.closeAll()
    killAll()
    sweep(temp)
    store.flush()
  })

  // Dış site (ölçülen: Instagram) yüklendikten sonra Chromium'un yerel kapanışı, bütün alt süreçler
  // bittiği halde ana süreci onlarca saniye açık tutuyor; hiçbir olayla kesilemiyor. Veriler
  // diske yazdırılıp süreç sonlandırılır.
  app.on('will-quit', (event) => {
    if (!sites.used) return
    event.preventDefault()
    const stores = [session.defaultSession, session.fromPartition(PARTITION)]
    for (const s of stores) s.flushStorageData()
    const written = Promise.all([queue.settled(), ...stores.map((s) => s.cookies.flushStore().catch(() => undefined))])
    void Promise.race([written, new Promise((done) => setTimeout(done, 1500))]).then(() => {
      // Bu arada biten ölçüm/taşıma durumu değiştirmiş olabilir; gecikmeli yazım kill ile kaybolurdu.
      store.flush()
      process.kill(process.pid)
    })
  })

  // Vekil uygulanmadan ağa çıkılmaz.
  await ready
  await engine.refresh()
  queue.pump()
  if (engine.get().ready) void queue.resumeThen()
  void queue.sweepTemp()
  void edits.sweepLeftovers(store.state.downloads.flatMap((d) => d.filePath ?? []))
  void subscriptions.check()
  research.start()
  // Tepside günlerce açık kalan uygulama da denetler; updateIfDue günde bire sınırlar.
  const checkEngine = () => {
    if (settings().autoUpdateEngine) void engine.updateIfDue()
  }
  checkEngine()
  setInterval(checkEngine, 6 * 3_600_000).unref()
  updater?.start()
  app.on('browser-window-focus', () => updater?.nudge())
  // Ağ uyanıştan birkaç saniye sonra gelir.
  powerMonitor.on('resume', () => setTimeout(() => updater?.nudge(), 15_000).unref())
}

if (app.requestSingleInstanceLock()) {
  void main().catch((e: unknown) => {
    console.error(e)
    app.exit(1)
  })
} else {
  app.quit()
}
