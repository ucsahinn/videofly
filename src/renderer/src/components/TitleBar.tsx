import { CircleArrowUp } from 'lucide-react'
import { api } from '../api'
import { useT } from '../i18n'
import { acceptUpdate } from '../store/actions'
import { useStore } from '../store/store'

export function TitleBar() {
  const t = useT()
  const maximized = useStore((s) => s.maximized)
  const offered = useStore((s) => (['available', 'downloading', 'ready', 'error'].includes(s.update?.state ?? '') ? s.update?.version : undefined))
  return (
    <header className="titlebar">
      <div className="titlebar-end">
        {offered && (
          <button type="button" className="update-button" aria-label={t.update.openOffer(offered)} title={t.update.openOffer(offered)} onClick={() => (useStore.getState().update?.state === 'error' ? acceptUpdate() : useStore.setState({ dialog: { type: 'update' } }))}>
            <CircleArrowUp size={16} aria-hidden />
            <span>{t.update.offer}</span>
          </button>
        )}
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

