import { keepEdit, type KeptEdit } from '../lib/captionEdit'
import { create } from 'zustand'
import type { AfterQueue, AppEvent, CollectionEntry, Diagnostic, Download, ErrorCode, Preset, Snapshot, SiteId, CollectionAnalysis, Clip, EditJob, Research } from '@shared/types'
import { DEFAULT_PRESET } from '@shared/types'
import { api } from '../api'
import type { ListView } from '../lib/list'
import { EMPTY_SELECTION, type Selection } from '../lib/selection'
import { canConnect } from '../lib/sites'
import { showResearchStart } from './research'

export type View = 'downloads' | 'subscriptions' | 'research' | 'settings'

export type Dialog =
  /** typed: bağlantı alandan alındı; vazgeçilirse oraya geri konur. */
  | { type: 'options'; url: string; preset?: Preset; again?: boolean; clip?: Clip; typed?: boolean }
  | { type: 'edit'; id: string; clip?: Clip }
  | { type: 'collection'; id: string }
  | { type: 'collectionPreview'; analysis: CollectionAnalysis }
  | { type: 'update' }
  | { type: 'cover'; id?: string }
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

export interface ResearchState {
  field: string
  /** Son aranan metin; yeniden deneme için. */
  query: string
  loading: boolean
  result: Research | null
  error: { code: ErrorCode; detail: string } | null
  /** "Geri" ile dönülecek raporlar. */
  back: Research[]
}

export interface State extends Omit<Snapshot, 'downloads'> {
  downloads: Record<string, Download>
  /** Yazı taslağı işlerinin kimlikleri: iş listesinde görünmez. */
  drafts: string[]
  /** Yanıtı beklenen taslak istekleri; o sırada gelen iş düzenleme şeridinde listelenmez. */
  drafting: { downloadId: string; known: string[] }[]
  /** Gönderilmemiş döküm düzeltmeleri ve kesimleri, indirme başına. */
  reviews: Record<string, KeptEdit>
  /** Kuyruk bitince yapılacak olan. */
  after: AfterQueue
  view: View
  research: ResearchState
  /** Bu oturumdaki düzenleme işleri; pencere kapansa da kalır. */
  edits: Record<string, EditJob>
  /** Henüz kaydedilmemiş fikir notları: ekran değişse ya da kayıt başarısız olsa da yazı kaybolmaz. */
  noteDrafts: Record<string, string>
  settingsSection: string | null
  /** Son tanılama; görünüm değişince kaybolmaz. */
  diagnosis: { running: boolean; results: Diagnostic[] } | null
  field: string
  search: SearchState | null
  list: ListView
  selection: Selection
  dialog: Dialog | null
  /** Kapak yapıcıdan başlık denemesine geçen görsel. */
  trialCover?: string
  trialTitle?: string
  listSearchOpen: boolean
  /** Açılıp kapatılan gruplar; uygulama açık kaldıkça hatırlanır. */
  expanded: Record<string, boolean>
  toasts: Toast[]
  announcement: string
  /** Liste adresine göre sonradan gelen ad, süre ve kapaklar (girdi kimliğiyle). */
  late: Record<string, Record<string, CollectionEntry>>
}

const INITIAL: State = {
  downloads: {}, drafts: [], drafting: [], reviews: {}, after: { action: 'none' }, subscriptions: [], ideas: [], savedChannels: [], watched: [], accounts: [], appVersion: '', maximized: false,
  settings: {
    language: 'tr', theme: 'system', folder: '', subfolderPerSite: false, subfolderPerCollection: true, fileName: 'title', keepHistory: true, preset: DEFAULT_PRESET,
    concurrent: 3, speedLimitKBps: 0, proxy: '', watchClipboard: true, autoDownloadClipboard: false, notifications: true,
    closeToTray: false, launchAtLogin: false, preventSleep: true, subscriptionIntervalMin: 60, autoUpdateEngine: true,
    autoUpdateApp: true,
    watchAlert: { multiple: 3, perHour: 0, words: '' }, cookieSource: 'none', cookieFile: ''
  },
  engine: { ready: true, updating: false }, shortcuts: null, firstRun: false, update: null, diagnosis: null,
  view: 'downloads', research: { field: '', query: '', loading: false, result: null, error: null, back: [] }, edits: {}, noteDrafts: {}, settingsSection: null, field: '', search: null,
  list: { query: '', state: 'all', kind: 'all', sort: 'newest' },
  selection: EMPTY_SELECTION, dialog: null, listSearchOpen: false, expanded: {}, toasts: [], announcement: '', late: {}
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
    .filter((d) => d.status === 'error' && canConnect(d.error?.code, d.site) && sites.includes(d.site as SiteId))
    .map((d) => d.id)
  if (ids.length) void api().retry(ids)
}

/** Birden çok öğe tek sözlük kopyasıyla işlenir. */
function applyDownloads(items: Iterable<Download>): void {
  const before = useStore.getState().downloads
  const downloads = { ...before }
  const changed: [Download, Download | undefined][] = []
  for (const item of items) {
    changed.push([item, before[item.id]])
    downloads[item.id] = item
  }
  useStore.setState({ downloads })
  for (const [item, previous] of changed) itemListeners.forEach((listener) => listener(item, previous))
}

export function applyEvent(event: AppEvent): void {
  const state = useStore.getState()
  switch (event.type) {
    case 'after-queue':
      useStore.setState({ after: event.after })
      break
    case 'download':
      applyDownloads([event.item])
      break
    case 'download-removed': {
      const downloads = { ...state.downloads }
      let reviews = state.reviews
      for (const id of event.ids) {
        delete downloads[id]
        reviews = keepEdit(reviews, id)
      }
      const ids = new Set([...state.selection.ids].filter((id) => downloads[id]))
      const anchor = state.selection.anchor
      useStore.setState({ downloads, reviews, selection: { ids, anchor: anchor && (anchor.startsWith('g:') || downloads[anchor]) ? anchor : null } })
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
    case 'watched': {
      const exists = state.watched.some((w) => w.id === event.item.id)
      useStore.setState({ watched: exists ? state.watched.map((w) => (w.id === event.item.id ? event.item : w)) : [event.item, ...state.watched] })
      break
    }
    case 'idea': {
      const exists = state.ideas.some((i) => i.id === event.item.id)
      useStore.setState({ ideas: exists ? state.ideas.map((i) => (i.id === event.item.id ? event.item : i)) : [event.item, ...state.ideas] })
      break
    }
    case 'idea-removed':
      useStore.setState({ ideas: state.ideas.filter((i) => i.id !== event.id) })
      break
    case 'saved-channel': {
      const exists = state.savedChannels.some((c) => c.id === event.item.id)
      useStore.setState({ savedChannels: exists ? state.savedChannels.map((c) => (c.id === event.item.id ? event.item : c)) : [event.item, ...state.savedChannels] })
      break
    }
    case 'saved-channel-removed':
      useStore.setState({ savedChannels: state.savedChannels.filter((c) => c.id !== event.id) })
      break
    case 'watched-removed':
      useStore.setState({ watched: state.watched.filter((w) => w.id !== event.id) })
      break
    case 'edit':
      useStore.setState({
        edits: { ...state.edits, [event.job.id]: event.job },
        // Yarıda kalan işin düzeltmeleri kaybolmaz; yenisi yazıldıysa o da durur.
        ...(event.job.status === 'done' && state.reviews[event.job.downloadId]?.job === event.job.id && { reviews: keepEdit(state.reviews, event.job.downloadId) })
      })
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
    case 'shortcuts':
      useStore.setState({ shortcuts: event.shortcuts })
      break
    case 'update':
      useStore.setState({ update: event.update })
      break
    case 'diagnostic':
      if (state.diagnosis?.running) {
        const results = [...state.diagnosis.results.filter((r) => r.id !== event.result.id), event.result]
        useStore.setState({ diagnosis: { running: true, results } })
      }
      break
    case 'window':
      useStore.setState({ maximized: event.maximized })
      break
    case 'navigate':
      // Bildirim başlangıç sayfasını açar, eski bir raporu değil.
      if (event.view === 'research') showResearchStart()
      useStore.setState({ view: event.view, dialog: null })
      break
    case 'collection-entries': {
      const known = { ...state.late[event.url] }
      for (const entry of event.entries) known[entry.id] = entry
      useStore.setState({ late: { ...state.late, [event.url]: known } })
      break
    }
    case 'clipboard-link':
    case 'duplicate':
    case 'seen':
      // Bildirim metinleri dile bağlı olduğu için App tarafında üretilir.
      break
  }
}

const pending = new Map<string, Download>()
let frame = 0
let timer: ReturnType<typeof setTimeout> | undefined

function flush(): void {
  cancelAnimationFrame(frame)
  clearTimeout(timer)
  frame = 0
  if (!pending.size) return
  const items = [...pending.values()]
  pending.clear()
  applyDownloads(items)
}

/** İndirme olayları kare başına bir kez uygulanır; diğer olaylar sırayı bozmadan hemen. */
export function receive(event: AppEvent): void {
  if (event.type !== 'download') {
    flush()
    applyEvent(event)
    return
  }
  pending.set(event.item.id, event.item)
  if (frame) return
  frame = requestAnimationFrame(flush)
  // Gizli pencerede kare çizilmez; bildirimler yine de gecikmesin.
  timer = setTimeout(flush, 250)
}

export async function connect(): Promise<void> {
  const early: AppEvent[] = []
  let ready = false
  api().onEvent((event) => (ready ? receive(event) : early.push(event)))
  const snapshot = await api().snapshot()
  useStore.setState({ ...snapshot, downloads: Object.fromEntries(snapshot.downloads.map((d) => [d.id, d])) })
  ready = true
  early.forEach(applyEvent)
}
