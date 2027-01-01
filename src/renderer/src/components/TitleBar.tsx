import { CircleArrowUp, Settings } from 'lucide-react'
import { api } from '../api'
import { useT } from '../i18n'
import { acceptUpdate } from '../store/actions'
import { useStore, type View } from '../store/store'

/** build/icon-small.svg ile aynı çizim. */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 512 512" width="20" height="20" aria-hidden>
      <rect width="512" height="512" rx="96" fill="#FFC542" />
      <g strokeWidth="20" strokeLinejoin="round">
        <path d="M58 98 L168 98 L230 246 L230 430 Z" fill="#0A0A0A" stroke="#0A0A0A" />
        <path d="M454 98 L344 98 L304 194 L404 194 Z M372 256 L286 256 L282 266 L282 430 Z" fill="#4A4336" stroke="#4A4336" />
      </g>
    </svg>
  )
}

export function TitleBar() {
  const t = useT()
  const view = useStore((s) => s.view)
  const maximized = useStore((s) => s.maximized)
  const go = (next: View) => useStore.setState({ view: next })
  const ready = useStore((s) => s.update?.state === 'ready')
  const offered = useStore((s) => (['available', 'downloading', 'ready', 'error'].includes(s.update?.state ?? '') ? s.update?.version : undefined))
  const toggleSettings = () =>
    useStore.setState(view === 'settings' ? { view: 'downloads' } : { view: 'settings', settingsSection: ready ? 'update' : null })

  return (
    <header className="titlebar">
      <span className="wordmark">
        <Mark />
        <span className="wordmark-text">Videofly</span>
      </span>
      <nav className="tabs" aria-label={t.nav.main}>
        {(['downloads', 'subscriptions', 'research'] as const).map((id) => (
          <button key={id} type="button" className="tab" aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
            {t.nav[id]}
          </button>
        ))}
      </nav>
      <div className="titlebar-end">
        {offered && (
          <button type="button" className="update-button" aria-label={t.update.openOffer(offered)} title={t.update.openOffer(offered)} onClick={() => (useStore.getState().update?.state === 'error' ? acceptUpdate() : useStore.setState({ dialog: { type: 'update' } }))}>
            <CircleArrowUp size={16} aria-hidden />
            <span>{t.update.offer}</span>
          </button>
        )}
        <button
          type="button"
          className="icon-button settings-toggle"
          aria-label={t.nav.settings}
          aria-current={view === 'settings' ? 'page' : undefined}
          onClick={toggleSettings}
        >
          <Settings size={17} />
          <span className="settings-label">{t.nav.settings}</span>
        </button>
        <div className="caption-buttons">
          <button type="button" aria-label={t.window.minimize} onClick={() => void api().window('minimize')}>
            <svg width="10" height="10" aria-hidden><path d="M0 5.5h10" /></svg>
          </button>
          <button type="button" aria-label={maximized ? t.window.restore : t.window.maximize} onClick={() => void api().window('maximize')}>
            <svg width="10" height="10" aria-hidden><path d={maximized ? 'M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2' : 'M.5.5h9v9h-9z'} /></svg>
          </button>
          <button type="button" className="is-close" aria-label={t.window.close} onClick={() => void api().window('close')}>
            <svg width="10" height="10" aria-hidden><path d="M0 0l10 10M10 0L0 10" /></svg>
          </button>
        </div>
      </div>
    </header>
  )
}

