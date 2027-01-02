import { ArrowDownToLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api'
import { EditJobs } from './components/EditJobs'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { Toasts } from './components/Toasts'
import { DialogHost } from './dialogs/DialogHost'
import { siteName, useT } from './i18n'
import { recoverFocus, trackFocus } from './lib/focus'
import { buildRows, rowIds } from './lib/groups'
import { EMPTY_SELECTION, selectAll } from './lib/selection'
import { add, dict, editsRunning, offerList, offerShortcut, followUpdate, queueDuplicate, queueSeen, removeItems, takeText, toast } from './store/actions'
import { onItemChange, useStore } from './store/store'
import { AfterQueueNotice } from './views/downloads/AfterQueueChoice'
import { DownloadsView } from './views/downloads/DownloadsView'
import { closeSearch } from './views/downloads/SearchResults'
import { ResearchView } from './views/research/ResearchView'
import { SettingsView } from './views/settings/SettingsView'
import { SubscriptionsView } from './views/subscriptions/SubscriptionsView'
import { rowTitle } from './views/downloads/rowText'
import './styles/motion.css'
import './components/disclosure.css'

const isTextTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"])')

/** Depoda tutulmayan pencere (takip süzgeci) açıkken de arkadaki kısayollar susar. */
const localDialog = () => !!document.querySelector('dialog[open]')
const listShown = () => useStore.getState().view === 'downloads' && !useStore.getState().search
const shownIds = () => {
  const { downloads, list, expanded } = useStore.getState()
  return [...new Set(buildRows(Object.values(downloads), list, expanded).flatMap(rowIds))]
}

function onKeyDown(event: KeyboardEvent): void {
  const state = useStore.getState()
  if (event.defaultPrevented || state.dialog || localDialog()) return
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  const typing = isTextTarget(event.target)
  // Ekran değişince kapanan alan odak kaybını bildirmez: yazılan ayar önce kaydedilsin.
  if (ctrl && typing && (key === 'f' || (key === ',' && state.view !== 'settings'))) (event.target as HTMLElement).blur()

  if (ctrl && key === ',') useStore.setState({ view: 'settings' })
  else if (ctrl && key === 'f') {
    const hasItems = Object.keys(state.downloads).length > 0
    useStore.setState({ view: 'downloads', search: null, listSearchOpen: hasItems, ...(hasItems && state.search && { field: '' }) })
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(hasItems ? '.toolbar-search input' : '#link-field')?.focus())
  }
  else if (ctrl && key === 'a' && !typing) {
    // Yalnız ekranda listelenenler seçilir; arama sonuçlarında ve diğer görünümlerde hiçbir şey olmaz.
    if (listShown()) useStore.setState({ selection: selectAll(shownIds()) })
  } else if (event.key === 'Delete' && !typing && listShown() && state.selection.ids.size) {
    removeItems(shownIds().filter((id) => state.selection.ids.has(id)))
  } else if (event.key === 'Escape') {
    // Yazı alanında Escape ekranı değiştirmez: yazılan not ya da süzgeç yarıda kalmasın.
    if (typing && state.view !== 'downloads') return
    if (state.view !== 'downloads') {
      useStore.setState({ view: 'downloads' })
      // Kapanan görünümdeki odak yitmesin.
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.side-item')?.focus())
    }
    else if (state.search) closeSearch()
    else if (state.selection.ids.size) useStore.setState({ selection: EMPTY_SELECTION })
    else return
  } else return
  event.preventDefault()
}

function onPaste(event: ClipboardEvent): void {
  if (isTextTarget(event.target) || useStore.getState().dialog || localDialog()) return
  const text = event.clipboardData?.getData('text/plain')
  if (!text) return
  event.preventDefault()
  takeText(text)
}

function useTheme() {
  const theme = useStore((s) => s.settings.theme)
  useEffect(() => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme
    }
    apply()
    dark.addEventListener('change', apply)
    return () => dark.removeEventListener('change', apply)
  }, [theme])
}

function useDropTarget() {
  const [over, setOver] = useState(false)
  useEffect(() => {
    // Açık pencerede bağlantı alınmaz; oradaki sürükleme (parça sırası) pencerenin kendi işidir.
    const accepts = (e: DragEvent) => !useStore.getState().dialog && !localDialog() && !!e.dataTransfer?.types.some((type) => type === 'text/plain' || type === 'text/uri-list')
    const enter = (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      setOver(true)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false)
    const drop = (e: DragEvent) => {
      // Dosya bırakılınca pencere o dosyaya gitmesin.
      e.preventDefault()
      setOver(false)
      const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain')
      if (text && !useStore.getState().dialog) takeText(text)
    }
    window.addEventListener('dragover', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return over
}

export function App() {
  const t = useT()
  const view = useStore((s) => s.view)
  const language = useStore((s) => s.settings.language)
  const announcement = useStore((s) => s.announcement)
  const over = useDropTarget()
  useTheme()

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    const stopFocus = trackFocus()
    const stopItems = onItemChange((item, previous) => {
      offerList(item)
      recoverFocus()
      if (!previous || previous.status === item.status) return
      if (item.status === 'done') useStore.setState({ announcement: dict().toast.done(rowTitle(item, dict())) })
      else if (item.status === 'error') useStore.setState({ announcement: dict().toast.failed(rowTitle(item, dict())) })
    })
    const stopEvents = api().onEvent((event) => {
      if (event.type === 'duplicate') return queueDuplicate(event.url, event.existingId)
      if (event.type === 'download-removed') return recoverFocus()
      if (event.type === 'seen') return queueSeen(event)
      if (event.type !== 'clipboard-link' || useStore.getState().settings.autoDownloadClipboard) return
      toast(dict().toast.clipboard(siteName(event.site)), {
        sticky: true,
        actions: [{ label: dict().toast.download, run: () => void add({ text: event.url }) }]
      })
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
      stopItems()
      stopEvents()
      stopFocus()
    }
  }, [])

  const offer = useStore((s) => s.firstRun && s.shortcuts?.startMenu === false)
  useEffect(() => {
    if (offer) offerShortcut()
  }, [offer])

  const updateState = useStore((s) => s.update?.state)
  const updateVersion = useStore((s) => s.update?.version)
  const free = useStore((s) => !s.dialog)
  const editing = useStore(editsRunning)
  useEffect(followUpdate, [updateState, updateVersion, free, editing])

  return (
    <div className="app">
      <Sidebar />
      <TitleBar />
      <AfterQueueNotice />
      {view === 'downloads' && <DownloadsView />}
      {view === 'subscriptions' && <SubscriptionsView />}
      {view === 'research' && <ResearchView />}
      {view === 'settings' && <SettingsView />}
      <EditJobs />
      <DialogHost />
      <Toasts />
      {over && (
        <div className="drop">
          <ArrowDownToLine size={32} aria-hidden />
          <p>{view === 'research' ? t.research.drop : t.link.drop}</p>
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>
  )
}
