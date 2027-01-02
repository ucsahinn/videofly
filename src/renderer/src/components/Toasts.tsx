import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../i18n'
import { dismissToast } from '../store/actions'
import { useStore, type Toast } from '../store/store'
import { leaving } from './motion'

function ToastItem({ toast }: { toast: Toast }) {
  const t = useT()
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (held || toast.sticky) return
    const timer = setTimeout(() => dismissToast(toast.id), toast.actions ? 9000 : 5000)
    return () => clearTimeout(timer)
  }, [held, toast])

  return (
    <div
      ref={leaving}
      className={toast.sticky ? 'toast is-sticky' : 'toast'}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <p>{toast.text}</p>
      {toast.actions?.map((action) => (
        <button
          key={action.label}
          type="button"
          className="text-button is-accent"
          onClick={() => {
            dismissToast(toast.id)
            action.run()
          }}
        >
          {action.label}
        </button>
      ))}
      <button type="button" className="icon-button" aria-label={t.toast.dismiss} onClick={() => dismissToast(toast.id)}>
        <X size={16} />
      </button>
    </div>
  )
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  )
}
