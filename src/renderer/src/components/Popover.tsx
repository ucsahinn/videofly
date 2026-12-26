import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

interface Props {
  trigger: ReactNode
  label: string
  className?: string
  tabIndex?: number
  children: (close: () => void) => ReactNode
}

/** Küçük, kipsiz açılır kutu: form denetimleri taşır (menü rolü bunlara uymaz). */
export function Popover({ trigger, label, className, tabIndex, children }: Props) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }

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
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={box}
          id={id}
          className="menu popbox"
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          popover="manual"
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
