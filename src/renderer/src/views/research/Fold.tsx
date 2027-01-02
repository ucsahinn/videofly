import { useId, type ReactNode } from 'react'

/** Kapalı başlayan bölüm: açılmadıkça sayfayı uzatmaz. */
export function Fold({ title, children, open, onToggle }: { title: string; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void }) {
  const heading = useId()
  return (
    <section className="fold" aria-labelledby={heading}>
      <details className="disclosure" open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)}>
        <summary>
          <h3 id={heading}>{title}</h3>
        </summary>
        {children}
      </details>
    </section>
  )
}
