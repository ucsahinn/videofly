import { ChevronDown } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Menu } from './Menu'

export function IconButton({ label, onClick, children, tabIndex }: { label: string; onClick: () => void; children: ReactNode; tabIndex?: number }) {
  return (
    <button type="button" className="icon-button" aria-label={label} data-tip={label} tabIndex={tabIndex} onClick={onClick}>
      {children}
    </button>
  )
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" aria-disabled={disabled || undefined} onClick={() => !disabled && onChange(!checked)}>
      <span />
    </button>
  )
}

interface SelectProps<T> {
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (value: T) => void
  label: string
}

export function Select<T extends string | number>({ value, options, onChange, label }: SelectProps<T>) {
  const current = options.find((o) => o.value === value)?.label ?? String(value)
  return (
    <Menu
      className="select"
      label={`${label}: ${current}`}
      entries={options.map((o) => ({ type: 'item', role: 'radio', label: o.label, hint: o.hint, checked: o.value === value, onSelect: () => onChange(o.value) }))}
    >
      <span>{current}</span>
      <ChevronDown size={16} aria-hidden />
    </Menu>
  )
}

/** Yazarken değil, odaktan çıkınca ya da Enter ile kaydeder. onCommit false dönerse kayıt olmamıştır: yazılan alanda kalır. */
export function CommitInput({ value, onCommit, label, type = 'text', placeholder }: { value: string; onCommit: (value: string) => void | Promise<boolean>; label: string; type?: 'text' | 'number'; placeholder?: string }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    const next = draft.trim()
    setDraft(value)
    if (next === value) return
    void Promise.resolve(onCommit(next)).then((saved) => {
      if (saved === false) setDraft((now) => (now === value ? next : now))
    })
  }
  return (
    <input
      className="input"
      type={type}
      min={type === 'number' ? 0 : undefined}
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        // Odak alanda kalır.
        if (event.key === 'Enter') commit()
        else if (event.key === 'Escape' && draft !== value) {
          event.preventDefault()
          setDraft(value)
        }
      }}
    />
  )
}
