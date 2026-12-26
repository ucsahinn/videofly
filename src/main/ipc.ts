import { existsSync } from 'node:fs'
import { extname } from 'node:path'
import { clipboard, dialog, ipcMain, shell, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron'
import type { AddRequest, Result, Settings, SiteId, Snapshot, VideoflyApi } from '@shared/types'
import type { Accounts } from './accounts/accounts'
import type { SiteWindows } from './accounts/sitewindow'
import type { ClipboardWatcher } from './clipboard'
import { exportData, importData } from './data'
import { toFailure } from './engine/errors'
import type { EngineUpdater } from './engine/update'
import { parseHttpUrl, SITE_IDS } from './lib/urls'
import type { Queue } from './queue'
import { isObject, toPreset } from './settings'
import { strings } from './strings'
import { toPublicSub, type Store } from './store'
import type { Subscriptions } from './subscriptions'

export interface IpcDeps {
  window: () => BrowserWindow | undefined
  store: Store
  queue: Queue
  subscriptions: Subscriptions
  accounts: Accounts
  sites: SiteWindows
  engine: EngineUpdater
  clipboard: ClipboardWatcher
  updateSettings: (patch: unknown) => Settings
  appVersion: string
  logDir: string
  dragIcon: string
}

const OPENABLE = new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi', '.flv', '.m4a', '.mp3', '.opus', '.ogg', '.wav', '.aac', '.flac', '.mka', '.ts', '.3gp'])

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
const fail = (code: 'file_access' | 'unavailable', detail: string): Result<null> => ({ ok: false, error: { code, detail } })

type Invokable = Exclude<keyof VideoflyApi, 'onEvent' | 'startDrag'>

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

  const file = (id: unknown): string | undefined => {
    const path = store.state.downloads.find((d) => d.id === id)?.filePath
    return path && existsSync(path) ? path : undefined
  }

  const openDialog = async (options: OpenDialogOptions): Promise<string | null> => {
    const result = await dialog.showOpenDialog(deps.window()!, options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }

  handle('snapshot', (): Snapshot => ({
    downloads: queue.list(),
    subscriptions: store.state.subscriptions.map(toPublicSub),
    accounts: deps.accounts.list(),
    settings: store.state.settings,
    engine: deps.engine.get(),
    appVersion: deps.appVersion,
    maximized: deps.window()?.isMaximized() ?? false
  }))
  handle('analyze', (url) => queue.analyze(text(url, 4000)))
  handle('search', (query) => queue.search(text(query, 500)))
  handle('add', (req) => {
    const r = object(req)
    return queue.add({ ...(r as unknown as AddRequest), text: text(r.text), allowDuplicate: r.allowDuplicate === true })
  })
  handle('collection', (id) => queue.collection(text(id)))
  handle('chooseEntries', (id, entryIds, preset) =>
    queue.chooseEntries(text(id), entryIds === null ? null : ids(entryIds), preset ? toPreset(preset, store.state.settings.preset) : undefined))
  handle('pause', (list) => queue.pause(ids(list)))
  handle('resume', (list) => queue.resume(ids(list)))
  handle('retry', (list) => queue.retry(ids(list)))
  handle('remove', (list, deleteFiles) => queue.remove(ids(list), deleteFiles === true))

  handle('openFile', async (id) => {
    const path = file(id)
    if (!path) return fail('unavailable', 'Dosya bulunamadı')
    if (!OPENABLE.has(extname(path).toLowerCase())) return fail('file_access', 'Bu dosya türü açılmaz')
    const error = await shell.openPath(path)
    return error ? fail('file_access', error) : { ok: true, value: null }
  })
  handle('showInFolder', (id) => {
    const path = file(id)
    if (!path) return fail('unavailable', 'Dosya bulunamadı')
    shell.showItemInFolder(path)
    return { ok: true, value: null }
  })
  ipcMain.on('vf:startDrag', (event, id) => {
    const path = trusted(event) ? file(id) : undefined
    if (path) event.sender.startDrag({ file: path, icon: deps.dragIcon })
  })

  handle('subscribe', (req) => {
    const r = object(req)
    return deps.subscriptions.subscribe({ url: text(r.url, 4000), preset: r.preset, folder: r.folder, downloadLatest: r.downloadLatest })
  })
  handle('updateSubscription', (id, patch) => deps.subscriptions.update(text(id), object(patch)))
  handle('unsubscribe', (id) => deps.subscriptions.remove(text(id)))
  handle('checkSubscriptions', (id) => deps.subscriptions.check(typeof id === 'string' ? id : undefined))

  handle('openSite', (id) => deps.sites.open(site(id)))
  handle('disconnectAccount', (id) => deps.accounts.disconnect(site(id)))

  handle('updateSettings', (patch) => deps.updateSettings(patch))
  handle('pickFolder', () =>
    openDialog({ title: strings(store.state.settings.language).pickFolder, properties: ['openDirectory', 'createDirectory'] }))
  handle('pickCookieFile', () =>
    openDialog({ title: strings(store.state.settings.language).pickCookies, properties: ['openFile'], filters: [{ name: 'cookies.txt', extensions: ['txt'] }] }))
  handle('exportData', async (kind) => {
    const links = kind === 'links'
    const target = await dialog.showSaveDialog(deps.window()!, {
      title: strings(store.state.settings.language).exportTitle,
      defaultPath: links ? 'videofly-baglantilar.txt' : 'videofly-yedek.json'
    })
    if (target.canceled || !target.filePath) return { ok: true, value: null }
    try {
      await exportData(store, links ? 'links' : 'backup', target.filePath)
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
      const value = await importData(store, queue, path)
      deps.updateSettings({})
      return { ok: true, value }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  })
  handle('updateEngine', () => deps.engine.update())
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
