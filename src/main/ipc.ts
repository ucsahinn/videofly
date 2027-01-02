import { extname } from 'node:path'
import { clipboard, dialog, ipcMain, shell, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import type { AddRequest, AfterQueue, AppEvent, Diagnostic, Settings, SiteId, Snapshot, VideoflyApi } from '@shared/types'
import type { AppUpdater } from './app-update'
import type { AfterQueueRunner } from './after-queue'
import type { Accounts } from './accounts/accounts'
import type { SiteWindows } from './accounts/sitewindow'
import type { ClipboardWatcher } from './clipboard'
import { exportData, importData } from './data'
import { toFailure } from './engine/errors'
import { fileActions } from './files'
import { parseImage } from './frames'
import type { Media } from './media'
import { PathGate } from './lib/folders'
import type { EngineUpdater } from './engine/update'
import { safeName } from './lib/filenames'
import { toSections } from './lib/lists'
import { parseHttpUrl, SITE_IDS } from './lib/urls'
import { replaceFile } from './lib/replace-file'
import type { Queue } from './queue'
import type { Edits } from './edits'
import type { Ideas } from './ideas'
import type { Ranks } from './ranks'
import type { SubtitleSearch } from './subtitle-search'
import type { Research } from './research'
import type { SavedChannels } from './saved-channels'
import type { ShortcutService } from './shortcuts'
import { isObject, toPreset } from './settings'
import { strings } from './strings'
import { toPublicSub, type Store } from './store'
import type { Subscriptions } from './subscriptions'

export interface IpcDeps {
  window: () => BrowserWindow | undefined
  store: Store
  queue: Queue
  subscriptions: Subscriptions
  research: Research
  edits: Edits
  media: Media
  ideas: Ideas
  savedChannels: SavedChannels
  ranks: Ranks
  afterQueue: AfterQueueRunner
  subtitles: SubtitleSearch
  accounts: Accounts
  sites: SiteWindows
  engine: EngineUpdater
  clipboard: ClipboardWatcher
  updateSettings: (patch: unknown) => Settings
  emit: (event: AppEvent) => void
  appVersion: string
  logDir: string
  dragIcon: string
  shortcuts: ShortcutService
  firstRun: boolean
  /** NSIS kurulumu değilse null. */
  update: AppUpdater | null
  diagnose: () => Promise<Diagnostic[]>
  /** Temizlenmiş rapor metni. */
  report: () => Promise<{ name: string; text: string }>
  clearLogs: () => void
}

const text = (v: unknown, max = 200_000): string => {
  if (typeof v !== 'string') throw new TypeError('metin bekleniyordu')
  return v.slice(0, max)
}
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const object = (v: unknown): Record<string, unknown> => {
  if (!isObject(v)) throw new TypeError('nesne bekleniyordu')
  return v
}
const site = (v: unknown): SiteId => {
  if (!SITE_IDS.includes(v as SiteId)) throw new TypeError('bilinmeyen site')
  return v as SiteId
}

const TEXT_MAX = 5_000_000
const TEXT_TYPES = ['.txt', '.csv', '.md', '.srt', '.json']

/** Arayüzden gelen ad yalnız öneridir: klasör ve çalıştırılabilir uzantı taşıyamaz. */
export function textName(name: string): string {
  const ext = extname(name).toLowerCase()
  const known = TEXT_TYPES.includes(ext)
  return `${safeName(known ? name.slice(0, -ext.length) : name, 100, 'videofly')}${known ? ext : '.txt'}`
}

type Invokable =Exclude<keyof VideoflyApi, 'onEvent' | 'startDrag'>

export function registerIpc(deps: IpcDeps): void {
  const { store, queue } = deps
  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const window = deps.window()
    return !!window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame
  }
  const handle = (name: Invokable, handler: (...args: unknown[]) => unknown) => {
    ipcMain.handle(`vf:${name}`, (event, ...args) => {
      if (!trusted(event)) throw new Error('yetkisiz çağrı')
      return handler(...args)
    })
  }

  const gate = new PathGate(() => [
    store.state.settings.folder,
    store.state.settings.cookieFile,
    ...store.state.downloads.map((d) => d.folder),
    ...store.state.subscriptions.map((s) => s.folder)
  ])

  const files = fileActions(queue, shell)

  const openDialog = async (options: OpenDialogOptions): Promise<string | null> => {
    const result = await dialog.showOpenDialog(deps.window()!, options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }

  handle('snapshot', (): Snapshot => ({
    downloads: queue.list(),
    subscriptions: store.state.subscriptions.map(toPublicSub),
    watched: deps.research.list(),
    ideas: deps.ideas.list(),
    savedChannels: deps.savedChannels.list(),
    accounts: deps.accounts.list(),
    settings: store.state.settings,
    engine: deps.engine.get(),
    appVersion: deps.appVersion,
    maximized: deps.window()?.isMaximized() ?? false,
    shortcuts: deps.shortcuts.status(),
    firstRun: deps.firstRun,
    after: deps.afterQueue.get(),
    update: deps.update?.get() ?? null
  }))
  handle('analyze', (url) => queue.analyze(text(url, 4000)))
  handle('search', (query) => queue.search(text(query, 500)))
  handle('add', (req) => {
    const r = object(req)
    return queue.add({ ...(gate.strip(r, 'folder') as unknown as AddRequest), text: text(r.text, 2_000_000), allowDuplicate: r.allowDuplicate === true })
  })
  handle('collection', (id, retryFailed) => (retryFailed === true ? queue.retrySections(text(id)) : queue.collection(text(id))))
  handle('chooseEntries', (id, choice) => {
    const c = gate.strip(object(choice), 'folder')
    return queue.chooseEntries(text(id), {
      entryIds: c.entryIds === null ? null : ids(c.entryIds),
      sections: toSections(c.sections),
      preset: c.preset ? toPreset(c.preset, store.state.settings.preset) : undefined,
      folder: typeof c.folder === 'string' ? c.folder : undefined,
      numbered: c.numbered === true,
      asAlbum: c.asAlbum === true
    })
  })
  handle('reorder', (list, before) => queue.reorder(ids(list), typeof before === 'string' ? before : null))
  handle('setAfterQueue', (action) => deps.afterQueue.set(action as AfterQueue['action']))
  handle('clearHistory', () => queue.clearHistory())
  handle('schedule', (list, at) => queue.schedule(ids(list), typeof at === 'number' ? at : null))
  handle('pause', (list) => deps.afterQueue.paused(() => queue.pause(ids(list))))
  handle('resume', (list) => queue.resume(ids(list)))
  handle('retry', (list) => queue.retry(ids(list)))
  // Süren son işi kaldırmak işi bitirmek değildir: bilgisayar kapanmaya başlamasın.
  // Bitmiş satırı kaldırırken son iş biterse seçim durur.
  handle('remove', (list, deleteFiles) => {
    const targets = ids(list)
    const remove = () => queue.remove(targets, deleteFiles === true)
    return queue.holds(targets) ? deps.afterQueue.paused(remove) : remove()
  })

  handle('openFile', (id) => files.open(text(id)))
  handle('showInFolder', (id) => files.show(text(id)))
  ipcMain.on('vf:startDrag', (event, id) => {
    const path = trusted(event) && typeof id === 'string' ? files.dragPath(id) : undefined
    if (path) event.sender.startDrag({ file: path, icon: deps.dragIcon })
  })
  handle('createShortcut', (where) => {
    if (where !== 'startMenu' && where !== 'desktop') throw new TypeError('bilinmeyen kısayol yeri')
    const result = deps.shortcuts.create(where)
    const shortcuts = deps.shortcuts.status()
    if (result.ok && shortcuts) deps.emit({ type: 'shortcuts', shortcuts })
    return result
  })

  handle('subscribe', (req) => {
    const r = object(req)
    return deps.subscriptions.subscribe({ url: text(r.url, 4000), preset: r.preset, folder: gate.strip(r, 'folder').folder, downloadLatest: r.downloadLatest, sections: r.sections, filter: r.filter })
  })
  handle('updateSubscription', (id, patch) => deps.subscriptions.update(text(id), gate.strip(object(patch), 'folder')))
  handle('unsubscribe', (id) => deps.subscriptions.remove(text(id)))
  handle('checkSubscriptions', (id) => deps.subscriptions.check(typeof id === 'string' ? id : undefined))

  handle('research', (value) => deps.research.research(text(value, 4000)))
  handle('trends', () => deps.research.trends())
  handle('researchNiche', (term) => deps.research.researchNiche(text(term, 200)))
  handle('keywordInterest', (term, geo, period) => deps.research.keywordInterest(text(term, 200), text(geo, 10), period))
  handle('compareInterest', (terms, geo, period) => deps.research.compareInterest(ids(terms), text(geo, 10), period))
  handle('nicheOutliers', (channels) => deps.research.nicheOutliers(ids(channels)))
  handle('videoDetails', (urls) => deps.research.videoDetails(ids(urls)))
  handle('expandKeyword', (term) => deps.research.expandKeyword(text(term, 200)))
  handle('searchRank', async (url, terms, title) => {
    const link = text(url, 4000)
    const result = await deps.research.searchRank(link, ids(terms))
    if (result.ok) deps.ranks.record(link, typeof title === 'string' ? title : '', result.value)
    return result
  })
  handle('rankTracks', () => ({ ok: true, value: deps.ranks.list() }))
  handle('trackRank', (id, daily) => deps.ranks.track(text(id, 20), daily === true))
  handle('removeRank', (id) => deps.ranks.remove(text(id, 20)))
  handle('showsAds', (url) => deps.research.showsAds(text(url, 4000)))
  handle('viewHistory', (id) => deps.research.viewHistory(text(id, 40)))
  handle('videoFrame', (id, at) => deps.research.videoFrame(text(id, 200), at))
  handle('saveImage', async (name, dataUrl) => {
    const image = parseImage(name, dataUrl)
    if (!image) return { ok: false, error: { code: 'unsupported', detail: 'geçersiz görsel' } }
    const target = await dialog.showSaveDialog(deps.window()!, { defaultPath: image.name, filters: [{ name: 'Image', extensions: [image.ext] }] })
    if (target.canceled || !target.filePath) return { ok: true, value: null }
    try {
      await replaceFile(target.filePath, image.data)
      return { ok: true, value: target.filePath }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('researchTranscript', (url) => deps.research.transcript(text(url, 4000)))
  handle('researchComments', (url) => deps.research.comments(text(url, 4000)))
  handle('saveText', async (name, content) => {
    // Kesilmiş dosya yazmaktansa reddedilir.
    if (typeof content !== 'string' || Buffer.byteLength(content) > TEXT_MAX) {
      return { ok: false, error: { code: 'unsupported', detail: 'metin çok büyük' } }
    }
    const defaultPath = textName(text(name, 300))
    const target = await dialog.showSaveDialog(deps.window()!, {
      defaultPath, filters: [{ name: 'Text', extensions: [extname(defaultPath).slice(1)] }]
    })
    if (target.canceled || !target.filePath) return { ok: true, value: null }
    try {
      await replaceFile(target.filePath, content)
      return { ok: true, value: target.filePath }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('watchChannel', (url) => deps.research.watch(text(url, 4000)))
  handle('unwatchChannel', (id) => deps.research.unwatch(text(id, 40)))
  handle('checkWatched', (id) => deps.research.checkWatched(typeof id === 'string' ? id : undefined))

  handle('editInfo', (id) => deps.edits.info(id))
  handle('mediaTrack', (id, part, gap) => {
    if (part !== 'sound' && part !== 'strip' && part !== 'scenes') throw new Error('geçersiz parça')
    return deps.media.track(text(id, 200), part, gap)
  })
  handle('cancelTracks', () => deps.media.cancel())
  handle('mediaUrl', (id) => deps.media.url(text(id, 200)))
  handle('edit', (req) => deps.edits.edit(req))
  handle('splitChapters', (id, output) => deps.edits.splitChapters(id, output))
  handle('transcribe', (id) => deps.edits.transcribe(text(id, 200)))
  handle('cancelEdit', (jobId) => deps.edits.cancel(jobId))
  handle('showEdit', (jobId) => deps.edits.showResult(jobId))

  handle('saveIdea', (video) => deps.ideas.save(video))
  handle('captionDraft', (id, clip) => deps.edits.captionDraft(id, clip))
  handle('captionWords', (id) => deps.edits.captionWords(id))
  handle('updateIdea', (id, patch) => deps.ideas.update(text(id, 20), object(patch)))
  handle('noteIdea', (id, note) => deps.ideas.note(text(id, 20), text(note, 2000)))
  handle('removeIdea', (id) => deps.ideas.remove(text(id, 20)))
  handle('restoreIdea', (idea) => deps.ideas.restore(idea))
  handle('saveChannel', (channel) => deps.savedChannels.save(channel))
  handle('updateSavedChannel', (id, patch) => deps.savedChannels.update(text(id, 200), object(patch)))
  handle('noteSavedChannel', (id, note) => deps.savedChannels.note(text(id, 200), text(note, 2000)))
  handle('removeSavedChannel', (id) => deps.savedChannels.remove(text(id, 200)))
  handle('restoreSavedChannel', (channel) => deps.savedChannels.restore(channel))
  handle('searchSubtitles', (query) => deps.subtitles.search(text(query, 200)))

  handle('openSite', (id) => deps.sites.open(site(id)))
  handle('disconnectAccount', async (id) => {
    const target = site(id)
    await deps.sites.close(target)
    return deps.accounts.disconnect(target)
  })

  handle('updateSettings', (patch) => deps.updateSettings(gate.strip(object(patch), 'folder', 'cookieFile')))
  const picked = async (options: OpenDialogOptions) => {
    const path = await openDialog(options)
    if (path) gate.pick(path)
    return path
  }
  handle('pickFolder', () =>
    picked({ title: strings(store.state.settings.language).pickFolder, properties: ['openDirectory', 'createDirectory'] }))
  handle('pickCookieFile', () =>
    picked({ title: strings(store.state.settings.language).pickCookies, properties: ['openFile'], filters: [{ name: 'cookies.txt', extensions: ['txt'] }] }))
  handle('exportData', async (kind) => {
    const links = kind === 'links'
    const target = await dialog.showSaveDialog(deps.window()!, {
      title: strings(store.state.settings.language).exportTitle,
      defaultPath: links ? 'videofly-baglantilar.txt' : 'videofly-yedek.json'
    })
    if (target.canceled || !target.filePath) return { ok: true, value: null }
    try {
      await exportData(store, links ? 'links' : 'backup', target.filePath, deps.ideas.list(), deps.savedChannels.list())
      return { ok: true, value: target.filePath }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('importData', async () => {
    const path = await openDialog({
      title: strings(store.state.settings.language).importTitle, properties: ['openFile'],
      filters: [{ name: 'Videofly', extensions: ['json', 'txt'] }]
    })
    if (!path) return { ok: true, value: null }
    try {
      const value = await importData({ store, queue, emit: deps.emit, updateSettings: deps.updateSettings, ideas: deps.ideas, savedChannels: deps.savedChannels }, path)
      return { ok: true, value }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('updateEngine', () => deps.engine.update())
  const noUpdate = { ok: false, error: { code: 'unsupported', detail: 'bu kopya kendini güncelleyemez' } }
  handle('checkAppUpdate', () => deps.update?.check(true) ?? noUpdate)
  handle('installAppUpdate', () => deps.update?.install() ?? noUpdate)
  handle('diagnose', () => deps.diagnose())
  handle('saveReport', async () => {
    const report = await deps.report()
    const target = await dialog.showSaveDialog(deps.window()!, { defaultPath: report.name, filters: [{ name: 'Text', extensions: ['txt'] }] })
    if (target.canceled || !target.filePath) return { ok: true, value: null }
    try {
      await replaceFile(target.filePath, report.text)
      return { ok: true, value: target.filePath }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('copyReport', async () => {
    try {
      deps.clipboard.copy((await deps.report()).text)
      return { ok: true, value: null }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('clearLogs', () => {
    try {
      deps.clearLogs()
      return { ok: true, value: null }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('openLogs', async () => {
    await shell.openPath(deps.logDir)
  })
  handle('openExternal', async (url) => {
    const parsed = parseHttpUrl(text(url, 4000))
    if (parsed) await shell.openExternal(parsed.toString())
  })
  handle('readClipboard', () => clipboard.readText())
  handle('copyText', (value) => deps.clipboard.copy(text(value)))
  handle('window', (action) => {
    const window = deps.window()
    if (action === 'minimize') window?.minimize()
    else if (action === 'maximize') {
      if (window?.isMaximized()) window.unmaximize()
      else window?.maximize()
    } else if (action === 'close') window?.close()
  })
}
