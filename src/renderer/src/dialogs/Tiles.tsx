import type { ReactNode } from 'react'

interface Props<T extends string | number> {
  name: string
  legend: string
  values: readonly T[]
  value: T
  label: (value: T) => string
  onChange: (value: T) => void
  art?: (value: T) => ReactNode
  off?: (value: T) => boolean
  /** Başlık zaten bölümde duruyorsa yalnız ekran okuyucuya. */
  quiet?: boolean
  className?: string
}

/** Açılır liste yerine görünen seçenekler; altta gerçek radyo düğmeleri, ok tuşları tarayıcının. */
export function Tiles<T extends string | number>({ name, legend, values, value, label, onChange, art, off, quiet, className }: Props<T>) {
  return (
    <fieldset className={className ? `tiles ${className}` : 'tiles'}>
      <legend className={quiet ? 'sr-only' : undefined}>{legend}</legend>
      <div>
        {values.map((each) => (
          <label key={each} className="tile">
            <input type="radio" name={name} disabled={off?.(each)} checked={value === each} onChange={() => onChange(each)} />
            <span className="tile-face">
              {art && <span className="tile-art" aria-hidden>{art(each)}</span>}
              <span className="tile-name">{label(each)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
