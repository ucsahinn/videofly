import type { ReactNode } from 'react'
import { useLang } from '../../i18n'
import { Count } from './motion'

export interface Stat {
  name: string
  /** Bilinmiyorsa satır hiç yazılmaz: yerine değer uydurulmaz. */
  value: ReactNode | undefined
  note?: string
}

/** Karşılaştırılan sayılar: büyük değer, altında kısa adı. Kutu yoktur. */
export function Stats({ items, small }: { items: Stat[]; small?: boolean }) {
  const lang = useLang()
  const known = items.filter((item) => item.value !== undefined)
  if (!known.length) return null
  return (
    <dl className="stats" data-small={small || undefined}>
      {known.map((item) => (
        <div key={item.name}>
          <dt>{item.name}</dt>
          <dd>{typeof item.value === 'string' || typeof item.value === 'number' ? <Count value={String(item.value)} lang={lang} /> : item.value}</dd>
          {item.note && <dd className="stat-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}
