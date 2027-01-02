import { useState, type ReactNode } from 'react'

/** Görünümler arası geçiş. Düğmeler sırayla odaklanır; dar pencerede alt satıra iner, yana kaymaz. */
export function ViewSwitch<K extends string>({ label, views, value, onChange }: {
  label: string
  views: { key: K; name: string }[]
  value: K
  onChange: (key: K) => void
}) {
  return (
    <nav className="view-switch" aria-label={label}>
      {views.map((view) => (
        <button key={view.key} type="button" aria-current={view.key === value || undefined} onClick={() => onChange(view.key)}>
          {view.name}
        </button>
      ))}
    </nav>
  )
}

/** Gizli görünüm sökülmez: yazılmış taslak ve gelen sonuç kaybolmasın. */
export function ViewPanel({ shown, children }: { shown: boolean; children: ReactNode }) {
  // Yalnız sonradan açılan panel belirir.
  const [was, setWas] = useState(false)
  if (!shown && !was) setWas(true)
  return <div className={was ? 'view-panel is-switched' : 'view-panel'} hidden={!shown}>{children}</div>
}
