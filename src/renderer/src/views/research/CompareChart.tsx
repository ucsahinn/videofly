import { useId } from 'react'
import './keyword.css'

/** Çizgiler renkten bağımsız da ayrılır: her sözcüğün kendi kesik deseni vardır, açıklamada aynısı durur. */
const DASHES = ['', '9 5', '2 4', '14 4 2 4', '20 6']

const Sample = ({ index }: { index: number }) => (
  <svg className="compare-sample" viewBox="0 0 48 8" width="48" height="8" aria-hidden>
    <path className="compare-line" data-series={index} strokeDasharray={DASHES[index]} d="M0,4 L48,4" />
  </svg>
)

export function CompareChart({ series, terms, label, from, to }: { series: { values: number[] }[]; terms: string[]; label: string; from: string; to: string }) {
  const title = useId()
  if (series.length < 2) return null
  const path = (k: number) => `M${series.map((p, i) => `${((i / (series.length - 1)) * 1000).toFixed(1)},${(156 - ((p.values[k] ?? 0) / 100) * 152).toFixed(1)}`).join(' L')}`
  return (
    <figure className="compare-chart">
      <div className="compare-plot">
      {/* Ölçek göreli: uçları yazılmazsa çizginin yüksekliği okunmaz. */}
      <span className="compare-scale" aria-hidden><span>100</span><span>0</span></span>
      <svg viewBox="0 0 1000 160" preserveAspectRatio="none" role="img" aria-labelledby={title}>
        <title id={title}>{label}</title>
        {terms.map((term, k) => (
          <path key={term} className="compare-line" data-series={k} strokeDasharray={DASHES[k]} d={path(k)} />
        ))}
      </svg>
      </div>
      <figcaption>
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
      <ul className="compare-legend">
        {terms.map((term, k) => (
          <li key={term}>
            <Sample index={k} /> <span dir="auto">{term}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
