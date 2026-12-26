import { create } from 'zustand'
import type { AppEvent, CollectionEntry, Download, ErrorCode, Preset, Snapshot, SiteId, CollectionAnalysis } from '@shared/types'
import { DEFAULT_PRESET } from '@shared/types'
import { api } from '../api'
import type { ListView } from '../lib/list'
import { EMPTY_SELECTION, type Selection } from '../lib/selection'

export type View = 'downloads' | 'subscriptions' | 'settings'

export type Dialog =
  | { type: 'options'; url: string; preset?: Preset; again?: boolean }
  | { type: 'collection'; id: string }
  | { type: 'collectionPreview'; analysis: CollectionAnalysis }
  | { type: 'confirm'; title: string; body: string; action: string; run: () => void }

export interface Toast {
  id: number
  text: string
  actions?: { label: string; run: () => void }[]
  sticky?: boolean
}

export interface SearchState {
  query: string
  loading: boolean
  results: CollectionEntry[]
  error?: ErrorCode
  added: string[]
}

export interface State extends Omit<Snapshot, 'downloads'> {
  downloads: Record<string, Download>
  view: View
  settingsSection: string | null
  field: string
  search: SearchState | null
  list: ListView
  selection: Selection
  dialog: Dialog | null
  listSearchOpen: boolean
  toasts: Toast[]
  announcement: string
}

const INITIAL: State = {
  downloads: {}, subscriptions: [], accounts: [], appVersion: '', maximized: false,
  settings: {
    language: 'tr', theme: 'system', folder: '', subfolderPerSite: false, subfolderPerCollection: true, preset: DEFAULT_PRESET,
    concurrent: 3, speedLimitKBps: 0, proxy: '', watchClipboard: true, autoDownloadClipboard: false, notifications: true,
    closeToTray: false, launchAtLogin: false, preventSleep: true, subscriptionIntervalMin: 60, autoUpdateEngine: true,
    cookieSource: 'none', cookieFile: ''
  },
  engine: { ready: true, updating: false },
  view: 'downloads', settingsSection: null, field: '', search: null,
  list: { query: '', state: 'all', kind: 'all', sort: 'newest' },
  selection: EMPTY_SELECTION, dialog: null, listSearchOpen: false, toasts: [], announcement: ''
}

export const useStore = create<State>(() => INITIAL)

type Listener = (item: Download, previous: Download | undefined) => void
const itemListeners = new Set<Listener>()

export function onItemChange(listener: Listener): () => void {
  itemListeners.add(listener)
  return () => itemListeners.delete(listener)
}

function retryAfterConnect(sites: SiteId[]): void {
  const ids = Object.values(useStore.getState().downloads)
    .filter((d) => d.status === 'error' && d.error?.code === 'login_required' && sites.includes(d.site as SiteId))
    .map((d) => d.id)
  if (ids.length) void api().retry(ids)
}

export function applyEvent(event: AppEvent): void {
  const state = useStore.getState()
  switch (event.type) {
    case 'download': {
      const previous = state.downloads[event.item.id]
      useStore.setState({ downloads: { ...state.downloads, [event.item.id]: event.item } })
      itemListeners.forEach((listener) => listener(event.item, previous))
      break
    }
    case 'download-removed': {
      const downloads = { ...state.downloads }
      for (const id of event.ids) delete downloads[id]
      const ids = state.selection.ids.filter((id) => downloads[id])
      useStore.setState({ downloads, selection: { ids, anchor: ids[0] ?? null } })
      break
    }
    case 'subscription': {
      const exists = state.subscriptions.some((s) => s.id === event.item.id)
      useStore.setState({
        subscriptions: exists ? state.subscriptions.map((s) => (s.id === event.item.id ? event.item : s)) : [event.item, ...state.subscriptions]
      })
      break
    }
    case 'subscription-removed':
      useStore.setState({ subscriptions: state.subscriptions.filter((s) => s.id !== event.id) })
      break
    case 'accounts': {
      const before = new Set(state.accounts.filter((a) => a.connected).map((a) => a.site))
      useStore.setState({ accounts: event.accounts })
      const fresh = event.accounts.filter((a) => a.connected && !before.has(a.site)).map((a) => a.site)
      if (fresh.length) retryAfterConnect(fresh)
      break
    }
    case 'settings':
      useStore.setState({ settings: event.settings })
      break
    case 'engine':
      useStore.setState({ engine: event.engine })
      break
    case 'window':
      useStore.setState({ maximized: event.maximized })
      break
    case 'navigate':
      useStore.setState({ view: event.view, dialog: null })
      break
    case 'clipboard-link':
      // Teklif metni dile bağlı olduğu için App tarafında üretilir.
      break
  }
}

export async function connect(): Promise<void> {
  const early: AppEvent[] = []
  let ready = false
  api().onEvent((event) => (ready ? applyEvent(event) : early.push(event)))
  const snapshot = await api().snapshot()
  useStore.setState({ ...snapshot, downloads: Object.fromEntries(snapshot.downloads.map((d) => [d.id, d])) })
  ready = true
  early.forEach(applyEvent)
}
