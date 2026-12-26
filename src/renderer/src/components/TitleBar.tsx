import { Settings } from 'lucide-react'
import { api } from '../api'
import { useT } from '../i18n'
import { useStore, type View } from '../store/store'

export function TitleBar() {
  const t = useT()
  const view = useStore((s) => s.view)
  const maximized = useStore((s) => s.maximized)
  const go = (next: View) => useStore.setState({ view: next })

  return (
    <header className="titlebar">
      <span className="wordmark">Videofly</span>
      <nav className="tabs" aria-label={t.nav.main}>
        {(['downloads', 'subscriptions'] as const).map((id) => (
          <button key={id} type="button" className="tab" aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
            {t.nav[id]}
          </button>
        ))}
      </nav>
      <div className="titlebar-end">
        <button
          type="button"
          className="icon-button"
          aria-label={t.nav.settings}
          aria-current={view === 'settings' ? 'page' : undefined}
          onClick={() => go(view === 'settings' ? 'downloads' : 'settings')}
        >
          <Settings size={17} />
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

