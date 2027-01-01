/** Araç ekranlarının ortak düzeni: başlık ve tek satır açıklama, büyük giriş, örnekler, süzgeç düğmeleri. */
import type { ReactNode } from 'react'
import './tool.css'

export function ToolHead({ id, title, lead }: { id: string; title: string; lead: string }) {
  return (
    <header className="tool-head">
      <h2 id={id} tabIndex={-1}>{title}</h2>
      <p>{lead}</p>
    </header>
  )
}

/** Tek seçimli süzgeç: basılı düğme seçili olandır. */
export function Chips<V extends string | number>({ label, options, value, onChange, shown }: {
  label: string
  options: { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
  /** Grubun adı ekranda da yazılsın. */
  shown?: boolean
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {shown && <span className="chips-name" aria-hidden>{label}</span>}
      {options.map((option) => (
        <button key={option.value} type="button" className="chip" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Boş ekranda tıklanabilir örnekler. */
export function Examples({ label, items, onPick }: { label: string; items: string[]; onPick: (item: string) => void }) {
  return (
    <div className="chips examples" role="group" aria-label={label}>
      <span className="chips-name" aria-hidden>{label}</span>
      {items.map((item) => (
        <button key={item} type="button" className="chip" onClick={() => onPick(item)}>{item}</button>
      ))}
    </div>
  )
}

/** "Buradan ne çıkacak": küçük bir çizim ve iki satır. Çizim süs değil, sonucun biçimi. */
export function StartCards({ items }: { items: { title: string; body: string; visual: ReactNode }[] }) {
  return (
    <ul className="start-cards">
      {items.map((item) => (
        <li key={item.title}>
          <div className="start-visual" aria-hidden>{item.visual}</div>
          <h3>{item.title}</h3>
          <p>{item.body}</p>
        </li>
      ))}
    </ul>
  )
}
