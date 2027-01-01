import { useId } from 'react'

/** Isı haritasıyla aynı görünümde tek çizgi. Sayılar yanındaki yazıda durur. */
export function LineChart({ values, label, from, to }: { values: number[]; label: string; from: string; to: string }) {
  const title = useId()
  const top = Math.max(...values)
  const low = Math.min(0, ...values)
  if (values.length < 2 || top <= low) return null
  const line = `M${values.map((v, i) => `${((i / (values.length - 1)) * 1000).toFixed(1)},${(100 - ((v - low) / (top - low)) * 96).toFixed(1)}`).join(' L')}`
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
