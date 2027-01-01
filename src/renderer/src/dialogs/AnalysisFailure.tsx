import { useEffect, useRef } from 'react'
import type { ErrorCode, SiteId } from '@shared/types'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { errorText, siteName, useT, type Dict } from '../i18n'
import { canConnect } from '../lib/sites'
import { toast } from '../store/actions'
import { useStore } from '../store/store'

/** Pencerede "kendiliğinden yeniden indirilir" demek yanlış olur: burada indirme yok, inceleme var. */
function failureText(t: Dict, code: ErrorCode, site: string): { what: string; next: string } {
  if (code === 'unknown') return t.analysis.unknown
  const text = errorText(t, code, site)
  if (!canConnect(code, site)) return text
  if (code === 'login_required') return { what: text.what, next: t.analysis.login }
  if (code === 'bot_check') return { what: text.what, next: t.analysis.botCheck }
  return text
}

interface Props {
  title: string
  error: { code: ErrorCode; detail: string }
  site: string
  onRetry: () => void
  onClose?: () => void
}

export function AnalysisFailure({ title, error, site, onRetry, onClose }: Props) {
  const t = useT()
  const connected = useStore((s) => s.accounts.some((a) => a.site === site && a.connected))
  const connectable = canConnect(error.code, site)
  const message = failureText(t, error.code, site)
  const close = onClose ?? (() => useStore.setState({ dialog: null }))

  // Bağlanınca kendiliğinden yeniden incelenir.
  const before = useRef(connected)
  useEffect(() => {
    if (connected && !before.current && connectable) onRetry()
    before.current = connected
  }, [connected, connectable, onRetry])

  const copyDetail = async () => {
    try {
      await api().copyText(error.detail)
      toast(t.row.copied)
    } catch {
      toast(t.subs.operationFailed)
    }
  }

  const openAccount = async () => {
    try {
      await api().openSite(site as SiteId)
    } catch {
      toast(t.subs.operationFailed)
    }
  }

  return (
    <Dialog
      title={title}
      onClose={close}
      footer={
        <>
          {error.code === 'unknown' && error.detail && (
            <button type="button" className="text-button" onClick={() => void copyDetail()}>{t.analysis.copyDetail}</button>
          )}
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          {error.code !== 'drm' && (
            <button type="button" className={connectable ? 'button' : 'button is-primary'} onClick={onRetry}>{t.row.retry}</button>
          )}
          {connectable && (
            <button type="button" className="button is-primary" data-autofocus onClick={() => void openAccount()}>
              {t.row.connectShort(siteName(site))}
            </button>
          )}
        </>
      }
    >
      <div className="dialog-message" role="alert">
        <p>{message.what}</p>
        <p>{message.next}</p>
      </div>
    </Dialog>
  )
}
