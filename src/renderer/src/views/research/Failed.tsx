import type { ErrorCode } from '@shared/types'
import { errorText, useT } from '../../i18n'

export function Failed({ code, retry }: { code: ErrorCode; retry: () => void }) {
  const t = useT()
  const message = code === 'unknown' ? { what: t.subs.operationFailed, next: '' } : errorText(t, code, 'youtube')
  return (
    <div className="research-failure">
      <p role="alert">{message.what} {message.next}</p>
      <button type="button" className="button is-small is-primary" onClick={retry}>{t.update.retry}</button>
    </div>
  )
}
