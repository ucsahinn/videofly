import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AppEvent, VideoflyApi } from '@shared/types'

const call = <K extends keyof VideoflyApi>(name: K) =>
  ((...args: unknown[]) => ipcRenderer.invoke(`vf:${name}`, ...args)) as VideoflyApi[K]

const api: VideoflyApi = {
  snapshot: call('snapshot'),
  onEvent: (cb) => {
    const listener = (_event: IpcRendererEvent, e: AppEvent) => cb(e)
    ipcRenderer.on('vf:event', listener)
    return () => ipcRenderer.removeListener('vf:event', listener)
  },
  analyze: call('analyze'),
  search: call('search'),
  add: call('add'),
  collection: call('collection'),
  chooseEntries: call('chooseEntries'),
  pause: call('pause'),
  resume: call('resume'),
  retry: call('retry'),
  remove: call('remove'),
  createShortcut: call('createShortcut'),
  openFile: call('openFile'),
  showInFolder: call('showInFolder'),
  startDrag: (id) => ipcRenderer.send('vf:startDrag', id),
  editInfo: call('editInfo'),
  edit: call('edit'),
  splitChapters: call('splitChapters'),
  saveIdea: call('saveIdea'),
  noteIdea: call('noteIdea'),
  removeIdea: call('removeIdea'),
  searchSubtitles: call('searchSubtitles'),
  transcribe: call('transcribe'),
  cancelEdit: call('cancelEdit'),
  showEdit: call('showEdit'),
  research: call('research'),
  trends: call('trends'),
  researchNiche: call('researchNiche'),
  keywordInterest: call('keywordInterest'),
  searchRank: call('searchRank'),
  showsAds: call('showsAds'),
  viewHistory: call('viewHistory'),
  videoFrame: call('videoFrame'),
  saveImage: call('saveImage'),
  researchTranscript: call('researchTranscript'),
  researchComments: call('researchComments'),
  saveText: call('saveText'),
  watchChannel: call('watchChannel'),
  unwatchChannel: call('unwatchChannel'),
  checkWatched: call('checkWatched'),
  subscribe: call('subscribe'),
  updateSubscription: call('updateSubscription'),
  unsubscribe: call('unsubscribe'),
  checkSubscriptions: call('checkSubscriptions'),
  openSite: call('openSite'),
  disconnectAccount: call('disconnectAccount'),
  updateSettings: call('updateSettings'),
  pickFolder: call('pickFolder'),
  pickCookieFile: call('pickCookieFile'),
  exportData: call('exportData'),
  importData: call('importData'),
  updateEngine: call('updateEngine'),
  checkAppUpdate: call('checkAppUpdate'),
  installAppUpdate: call('installAppUpdate'),
  diagnose: call('diagnose'),
  saveReport: call('saveReport'),
  copyReport: call('copyReport'),
  clearLogs: call('clearLogs'),
  openLogs: call('openLogs'),
  openExternal: call('openExternal'),
  readClipboard: call('readClipboard'),
  copyText: call('copyText'),
  window: call('window')
}

contextBridge.exposeInMainWorld('videofly', api)
