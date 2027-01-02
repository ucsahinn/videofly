import { Check } from 'lucide-react'
import { leaving } from './motion'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export type MenuEntry =
  | { type: 'item'; label: string; hint?: string; icon?: ReactNode; checked?: boolean; role?: 'radio' | 'checkbox'; keepOpen?: boolean; danger?: boolean; onSelect: () => void }
  | { type: 'separator' }
  | { type: 'heading'; label: string }
  | { type: 'note'; label: string }

interface Props {
  entries: MenuEntry[]
  children: ReactNode
  className?: string
  label?: string
  tip?: string
  tabIndex?: number
}

export function Menu({ entries, children, className, label, tip, tabIndex }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const id = useId()
  const attach = useCallback((node: HTMLDivElement | null) => {
    popup.current = node
    const leave = leaving(node)
    return leave && (() => {
      leave()
      popup.current = null
    })
  }, [])

  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }, [])

  const items = () => [...(popup.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]

  useLayoutEffect(() => {
    const menu = popup.current
    const anchor = trigger.current
    if (!open || !menu || !anchor) return
    menu.showPopover()
    const a = anchor.getBoundingClientRect()
    const width = menu.offsetWidth
    const height = menu.offsetHeight
    const below = a.bottom + 6 + height <= window.innerHeight - 8
    const left = a.left + width > window.innerWidth - 8 ? a.right - width : a.left
    menu.style.left = `${Math.max(8, left)}px`
    menu.style.top = `${below ? a.bottom + 6 : Math.max(8, a.top - 6 - height)}px`
    menu.dataset.side = below ? 'bottom' : 'top'
    menu.style.transformOrigin = `${left < a.left ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`
    const list = items()
    ;(list.find((el) => el.getAttribute('aria-checked') === 'true') ?? list[0])?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!popup.current?.contains(target) && !trigger.current?.contains(target)) close(false)
    }
    const dismiss = () => close(false)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [open, close])

  function onKeyDown(event: KeyboardEvent) {
    const list = items()
    const index = list.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => list[(i + list.length) % list.length]?.focus()
    event.stopPropagation()
    if (event.key === 'ArrowDown') go(index + 1)
    else if (event.key === 'ArrowUp') go(index - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(list.length - 1)
    else if (event.key === 'Escape') close()
    else if (event.key === 'Tab') return close()
    else return
    event.preventDefault()
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        data-tip={open ? undefined : tip}
        tabIndex={tabIndex}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(true)
        }}
      >
        {children}
      </button>
      {open && (
        <div ref={attach} id={id} className="menu" role="menu" popover="manual" onKeyDown={onKeyDown}>
          {entries.map((entry, i) => {
            if (entry.type === 'separator') return <div key={i} role="separator" className="menu-separator" />
            if (entry.type === 'heading') return <div key={i} role="presentation" className="menu-heading">{entry.label}</div>
            if (entry.type === 'note') return <div key={i} role="presentation" className="menu-note">{entry.label}</div>
            const role = entry.role === 'radio' ? 'menuitemradio' : entry.role === 'checkbox' ? 'menuitemcheckbox' : 'menuitem'
            return (
              <button
                key={i}
                type="button"
                role={role}
                tabIndex={-1}
                aria-checked={entry.role ? !!entry.checked : undefined}
                className={entry.danger ? 'menu-item is-danger' : 'menu-item'}
                onPointerEnter={(event) => event.currentTarget.focus()}
                onClick={(event) => {
                  event.stopPropagation()
                  if (!entry.keepOpen) close()
                  entry.onSelect()
                }}
              >
                <span className="menu-mark">{entry.role ? entry.checked && <Check size={15} /> : entry.icon}</span>
                <span className="menu-text">
                  {entry.label}
                  {entry.hint && <small>{entry.hint}</small>}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
