import { useEffect } from 'react'
import { Dialog } from '../components/Dialog'
import { useT } from '../i18n'
import { acceptUpdate, postponeUpdate } from '../store/actions'
import { useStore } from '../store/store'

/** Yeni sürüm sorusu; indirme arkada sürerken de sorulur. */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const update = useStore((s) => s.update)
  const running = useStore((s) => Object.values(s.downloads).some((d) => d.status === 'downloading' || d.status === 'processing' || d.status === 'queued'))
  const gone = !update || update.state === 'error' || update.state === 'idle'
  useEffect(() => {
    if (gone) onClose()
  }, [gone])
  if (gone) return null
  const later = () => {
    postponeUpdate()
    onClose()
  }
  return (
    <Dialog
      title={t.update.ask(update.version ?? '')}
      size="small"
      onClose={later}
      footer={
        <>
          <button type="button" className="button" data-autofocus onClick={later}>{t.update.later}</button>
          <button type="button" className="button is-primary" onClick={acceptUpdate}>{t.update.accept}</button>
        </>
      }
    >
      <p className="dialog-message">
        {update.state === 'ready' ? t.update.askReady : t.update.askDownloading}
        {running && ` ${t.update.resumes}`}
      </p>
      {update.notes && (
        <div className="update-notes update-ask">
          <h3>{t.update.notes}</h3>
          <p>{update.notes}</p>
        </div>
      )}
    </Dialog>
  )
}
