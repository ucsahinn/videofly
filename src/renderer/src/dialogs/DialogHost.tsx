import { useRef } from 'react'
import { Dialog } from '../components/Dialog'
import { useT } from '../i18n'
import { useStore } from '../store/store'
import { CollectionById, CollectionPicker } from './CollectionDialog'
import { CoverDialog } from './CoverDialog'
import { EditDialog } from './EditDialog'
import { OptionsDialog } from './OptionsDialog'
import { UpdateDialog } from './UpdateDialog'

/** Çift tıklamanın ikinci tıkı, imlecin altında açılan onay düğmesine düşmesin. */
const SETTLE_MS = 500

const close = () => useStore.setState({ dialog: null })

export function DialogHost() {
  const t = useT()
  const dialog = useStore((s) => s.dialog)
  const shown = useRef({ dialog, at: 0 })
  if (shown.current.dialog !== dialog) shown.current = { dialog, at: performance.now() }
  if (!dialog) return null
  if (dialog.type === 'options') return <OptionsDialog key={dialog.url} request={dialog} />
  if (dialog.type === 'edit') return <EditDialog key={`${dialog.id}:${dialog.clip?.start}`} id={dialog.id} clip={dialog.clip} />
  if (dialog.type === 'collection') return <CollectionById key={dialog.id} id={dialog.id} />
  if (dialog.type === 'collectionPreview') return <CollectionPicker analysis={dialog.analysis} id={null} />
  if (dialog.type === 'cover') return <CoverDialog key={dialog.id ?? 'file'} id={dialog.id} />
  if (dialog.type === 'update') return <UpdateDialog onClose={close} />
  return (
    <Dialog
      title={dialog.title}
      size="small"
      onClose={close}
      footer={
        <>
          <button type="button" className="button" data-autofocus onClick={close}>{t.confirm.cancel}</button>
          <button
            type="button"
            className="button is-danger"
            onClick={() => {
              if (performance.now() - shown.current.at < SETTLE_MS) return
              close()
              dialog.run()
            }}
          >
            {dialog.action}
          </button>
        </>
      }
    >
      <p className="dialog-message">{dialog.body}</p>
    </Dialog>
  )
}
