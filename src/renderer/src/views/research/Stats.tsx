import type { ReactNode } from 'react'

export interface Stat {
  name: string
  /** Bilinmiyorsa satır hiç yazılmaz: yerine değer uydurulmaz. */
  value: ReactNode | undefined
  note?: string
}

/** Karşılaştırılan sayılar: büyük değer, altında kısa adı. Kutu yoktur. */
export function Stats({ items, small }: { items: Stat[]; small?: boolean }) {
  const known = items.filter((item) => item.value !== undefined)
  if (!known.length) return null
  return (
    <dl className="stats" data-small={small || undefined}>
      {known.map((item) => (
        <div key={item.name}>
          <dt>{item.name}</dt>
          <dd>{item.value}</dd>
          {item.note && <dd className="stat-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}
