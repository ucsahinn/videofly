import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useT } from '../i18n'
import { recoverFocus } from '../lib/focus'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'small' | 'medium' | 'large'
}

/** İletişim kutusu açıkken erişilemeyen her şey; pencere düğmeleri ve bildirimler açık kalır. */
const BEHIND = '.app > .view, .app > .edits, .titlebar > :not(.titlebar-end), .titlebar-end > :not(.caption-buttons)'
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]'

function trapTab(event: KeyboardEvent, dialog: HTMLElement): void {
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0
  )
  const first = items[0]
  const last = items.at(-1)
  if (!first || !last) return
  const inside = dialog.contains(document.activeElement)
  const edge = event.shiftKey ? first : last
  if (inside && document.activeElement !== edge) return
  event.preventDefault()
  ;(event.shiftKey ? last : first).focus()
}

export function Dialog({ title, onClose, children, footer, size = 'medium' }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const t = useT()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement as HTMLElement | null
    // showModal pencere düğmelerini de kilitlerdi; onun yerine yalnız içerik etkisizleştirilir.
    const blocked = [...document.querySelectorAll<HTMLElement>(BEHIND)].filter((el) => !el.inert)
    for (const el of blocked) el.inert = true
    dialog.show()
    // show ilk odaklanabilir öğeyi seçer; güvenli seçenek varsa odak ona geçer.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      dialog.close()
      for (const el of blocked) el.inert = false
      previous?.focus()
      recoverFocus()
    }
  }, [])

  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const dialog = ref.current
      if (!dialog || event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
      } else if (event.key === 'Tab') trapTab(event, dialog)
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        // Metin alanı dışında Ctrl+A arkadaki sayfayı seçmesin.
        if (!(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="dialog-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <dialog ref={ref} className={`dialog dialog-${size}`} aria-labelledby={heading}>
        <div className="dialog-box">
          <header className="dialog-head">
            <h2 id={heading}>{title}</h2>
            <button type="button" className="icon-button" aria-label={t.options.close} onClick={onClose}>
              <X size={18} />
            </button>
          </header>
          <div className="dialog-body">{children}</div>
          {footer && <footer className="dialog-foot">{footer}</footer>}
        </div>
      </dialog>
    </div>
  )
}
