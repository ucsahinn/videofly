import { useId } from 'react'
import './video.css'

/** Isı haritasıyla aynı görünümde tek çizgi. Sayılar yanındaki yazıda durur. */
export function LineChart({ values, label, from, to, invert, fit }: {
  values: number[]; label: string; from: string; to: string
  /** Sıra gibi küçüğün iyi olduğu dizi: 1 en üstte. */
  invert?: boolean
  /** Taban sıfır değil en küçük değer: takipçi gibi büyük sayılarda küçük değişim görünsün. */
  fit?: boolean
}) {
  const title = useId()
  const low = invert ? 1 : Math.min(...(fit ? values : [0, ...values]))
  const top = Math.max(...values, ...(invert ? [low + 1] : []))
  if (values.length < 2 || top <= low) return null
  const line = `M${values.map((v, i) => `${((i / (values.length - 1)) * 1000).toFixed(1)},${(invert ? 4 + ((v - low) / (top - low)) * 92 : 100 - ((v - low) / (top - low)) * 96).toFixed(1)}`).join(' L')}`
  return (
    <figure className="heatmap">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-labelledby={title}>
        <title id={title}>{label}</title>
        <path className="heatmap-area" d={`${line} L1000,100 L0,100 Z`} />
        <path className="heatmap-line" d={line} />
      </svg>
      <figcaption>
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
    </figure>
  )
}
