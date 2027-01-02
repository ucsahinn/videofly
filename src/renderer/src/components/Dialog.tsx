import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useT } from '../i18n'
import { recoverFocus } from '../lib/focus'
import { leaving } from './motion'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'small' | 'medium' | 'large' | 'wide' | 'full'
  /** Başlığın yanında hangi dosyayla uğraşıldığı. */
  subtitle?: string
}

/** İletişim kutusu açıkken erişilemeyen her şey; pencere düğmeleri ve bildirimler açık kalır. */
const BEHIND = '.app > .sidebar, .app > .view, .app > .edits, .titlebar > :not(.titlebar-end), .titlebar-end > :not(.caption-buttons)'
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]'

/** Sayım sürerken bildirim pencerenin üstünde açık kalır: Tab döngüsüne o da girer. */
const COUNTDOWN = '.app > .after-queue[data-counting]'

const focusable = (root: Element | null): HTMLElement[] =>
  [...(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0
  )

function trapTab(event: KeyboardEvent, dialog: HTMLElement): void {
  const bar = focusable(document.querySelector(COUNTDOWN))
  const inner = focusable(dialog)
  const ring = [...bar, ...inner]
  if (!ring.length) return
  const active = document.activeElement as HTMLElement
  const step = event.shiftKey ? -1 : 1
  const at = ring.indexOf(active)
  // Bildirimle pencere arasındaki ve uçlardaki geçişler elle; gerisi tarayıcının sırası.
  const edge = [bar, inner].some((part) => part.length && active === (event.shiftKey ? part[0] : part.at(-1)))
  if ((at >= 0 || dialog.contains(active)) && !edge) return
  event.preventDefault()
  ring[at < 0 ? (event.shiftKey ? ring.length - 1 : 0) : (at + step + ring.length) % ring.length]!.focus()
}

export function Dialog({ title, onClose, children, footer, size = 'medium', subtitle }: Props) {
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
    // Pencere, açan düğmenin yönünden büyür.
    const from = previous?.isConnected ? previous.getBoundingClientRect() : null
    if (from?.width) {
      const box = dialog.getBoundingClientRect()
      dialog.style.transformOrigin = `${from.left + from.width / 2 - box.left}px ${from.top + from.height / 2 - box.top}px`
    }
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
    // Açan düğmeye çift tıklanınca ikinci vuruş arka plana düşer; pencereyi kapatmaz.
    <div ref={leaving} className="dialog-layer" onMouseDown={(event) => {
      if (event.target !== event.currentTarget) return
      // Boşluğa basmak odağı sayfaya düşürmesin: kapanışta açan düğmeye döner, çift vuruşta pencerede kalır.
      event.preventDefault()
      if (event.detail < 2) onClose()
    }}>
      <dialog ref={ref} className={`dialog dialog-${size}`} aria-labelledby={heading}>
        <div className="dialog-box">
          <header className="dialog-head">
            <h2 id={heading}>{title}</h2>
            {subtitle && <p dir="auto">{subtitle}</p>}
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
