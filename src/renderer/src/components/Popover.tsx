import { LoaderCircle } from 'lucide-react'
import { leaving } from './motion'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  trigger: ReactNode
  label: string
  className?: string
  tabIndex?: number
  children: (close: () => void) => ReactNode
  /** Verilirse açıklık dışarıdan yönetilir: düğmeye basınca ne olacağına çağıran karar verir. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onTrigger?: () => void
  busy?: boolean
  /** false: düğme bu durumda kutu açmıyor, doğrudan iş yapıyor. */
  popup?: boolean
}

/** Küçük, kipsiz açılır kutu: form denetimleri taşır (menü rolü bunlara uymaz). */
export function Popover({ trigger, label, className, tabIndex, children, open: controlled, onOpenChange, onTrigger, busy, popup: hasPopup = true }: Props) {
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const setOpen = (next: boolean) => (onOpenChange ?? setOwn)(next)
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const attach = useCallback((node: HTMLDivElement | null) => {
    box.current = node
    const out = leaving(node)
    return out && (() => {
      out()
      box.current = null
    })
  }, [])
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }

  // Odak kutudan ve düğmeden çıkınca kapanır. Devre dışı kalan düğme odağı body'ye bırakır; o kapatmaz.
  const leave = () =>
    setTimeout(() => {
      const next = document.activeElement
      if (next && next !== document.body && next !== button.current && !box.current?.contains(next)) setOpen(false)
    })

  useLayoutEffect(() => {
    const popup = box.current
    const anchor = button.current
    if (!open || !popup || !anchor) return
    popup.showPopover()
    const place = () => {
      const a = anchor.getBoundingClientRect()
      const height = popup.offsetHeight
      const below = a.bottom + 6 + height <= window.innerHeight - 8
      popup.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - popup.offsetWidth - 8))}px`
      popup.style.top = `${below ? a.bottom + 6 : Math.max(8, a.top - 6 - height)}px`
      popup.dataset.side = below ? 'bottom' : 'top'
      popup.style.transformOrigin = `left ${below ? 'top' : 'bottom'}`
    }
    place()
    // İçerik sonradan gelirse (sekme sayıları) yeniden yerleşir.
    const observer = new ResizeObserver(place)
    observer.observe(popup)
    ;(popup.querySelector<HTMLElement>('input, button') ?? popup).focus()
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!box.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    const dismiss = () => setOpen(false)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        tabIndex={tabIndex}
        aria-haspopup={hasPopup ? 'dialog' : undefined}
        aria-expanded={hasPopup ? open : undefined}
        aria-controls={open ? id : undefined}
        aria-busy={busy || undefined}
        onBlur={() => open && leave()}
        onClick={() => (onTrigger ? onTrigger() : setOpen(!open))}
      >
        {trigger}
        {busy && <span className="spin button-busy"><LoaderCircle size={15} aria-hidden /></span>}
      </button>
      {open && (
        <div
          ref={attach}
          id={id}
          className="menu popbox"
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          popover="manual"
          onBlur={leave}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key !== 'Escape') return
            event.preventDefault()
            close()
          }}
        >
          {children(close)}
        </div>
      )}
    </>
  )
}
