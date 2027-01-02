import { useId, type CSSProperties } from 'react'
import { useLang } from '../../i18n'
import type { Trend } from '../../lib/channelCompare'
import { useDraw } from './motion'
import { Reader } from './Reader'
import './keyword.css'

/** Çizgiler renkten bağımsız da ayrılır: her sözcüğün kendi kesik deseni vardır, açıklamada aynısı durur. */
const DASHES = ['', '9 5', '2 4', '14 4 2 4', '20 6']

export const SeriesSample = ({ index }: { index: number }) => (
  <svg className="compare-sample" viewBox="0 0 48 8" width="48" height="8" aria-hidden>
    <path className="compare-line" data-series={index} strokeDasharray={DASHES[index]} d="M0,4 L48,4" />
  </svg>
)

export function CompareChart({ series, terms, label, from, to, at }: { series: { values: number[] }[]; terms: string[]; label: string; from: string; to: string; at?: (index: number) => string }) {
  const title = useId()
  const draw = useDraw()
  if (series.length < 2) return null
  const path = (k: number) => `M${series.map((p, i) => `${((i / (series.length - 1)) * 1000).toFixed(1)},${(156 - ((p.values[k] ?? 0) / 100) * 152).toFixed(1)}`).join(' L')}`
  return (
    <figure className="compare-chart" {...draw}>
      <div className="compare-plot">
      {/* Ölçek göreli: uçları yazılmazsa çizginin yüksekliği okunmaz. */}
      <span className="compare-scale" aria-hidden><span>100</span><span>0</span></span>
      <div className="reader-box">
        <svg className="draws" viewBox="0 0 1000 160" preserveAspectRatio="none" role="img" aria-labelledby={title}>
          <title id={title}>{label}</title>
          {terms.map((term, k) => (
            <path key={term} className="compare-line" data-series={k} strokeDasharray={DASHES[k]} d={path(k)} style={{ d: `path("${path(k)}")` } as CSSProperties} />
          ))}
        </svg>
        <Reader label={label} xs={series.map((_, i) => i / (series.length - 1))} say={(i) => `${at ? `${at(i)}: ` : ''}${terms.map((term, k) => `${term} ${series[i]!.values[k] ?? 0}`).join(', ')}`} />
      </div>
      </div>
      <figcaption>
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
      <ul className="compare-legend">
        {terms.map((term, k) => (
          <li key={term}>
            <SeriesSample index={k} /> <span dir="auto">{term}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

/** Zaman eksenli kıyas: her dizi parça parça çizilir, ölçülmeyen ara bağlanmaz. Renk ve kesik deseni yukarıdakiyle aynıdır. */
export function TrendChart({ trend, names, label, from, to, scale }: {
  trend: Trend; names: string[]; label: string; from: string; to: string
  scale: (ratio: number) => string
}) {
  const title = useId()
  const lang = useLang()
  // Hiç değişim yoksa çizgi ortada durur.
  const pad = trend.high === trend.low ? 0.01 : 0
  const low = trend.low - pad
  const high = trend.high + pad
  const y = (ratio: number) => (156 - ((ratio - low) / (high - low)) * 152).toFixed(1)
  const draw = useDraw()
  const xs = [...new Set(trend.lines.flatMap((line) => line.parts.flatMap((part) => part.map((p) => p.x))))].sort((a, b) => a - b)
  const day = (x: number) => new Date(trend.from + x * (trend.to - trend.from)).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short' })
  // Okunan günde ölçümü olmayan kanal yazılmaz.
  const say = (i: number) => {
    const values = trend.lines.flatMap((line, k) => {
      const point = line.parts.flat().find((p) => p.x === xs[i])
      return point ? [`${names[k]} ${scale(point.ratio)}`] : []
    })
    return `${day(xs[i]!)}: ${values.join(', ')}`
  }
  return (
    <figure className="compare-chart trend-chart" {...draw}>
      <div className="compare-plot">
        <span className="compare-scale" aria-hidden><span>{scale(high)}</span><span>{scale(low)}</span></span>
        <div className="reader-box">
        <svg className="draws" viewBox="0 0 1000 160" preserveAspectRatio="none" role="img" aria-labelledby={title}>
          <title id={title}>{label}</title>
          <path className="trend-zero" d={`M0,${y(0)} L1000,${y(0)}`} />
          {trend.lines.map((line, k) =>
            line.parts.map((part, i) => {
              // Tek ölçümlük parça nokta olarak görünür; kesik desen noktayı yutmasın.
              const dot = part.length === 1
              const d = dot ? `M${(part[0]!.x * 1000).toFixed(1)},${y(part[0]!.ratio)} h0.01` : `M${part.map((p) => `${(p.x * 1000).toFixed(1)},${y(p.ratio)}`).join(' L')}`
              return <path key={`${line.id}-${i}`} className="compare-line" data-series={k} data-dot={dot || undefined} strokeDasharray={dot ? undefined : DASHES[k]} d={d} />
            })
          )}
        </svg>
        <Reader label={label} xs={xs} say={say} />
        </div>
      </div>
      <figcaption>
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
      <ul className="compare-legend">
        {names.map((name, k) => (
          <li key={trend.lines[k]!.id}>
            <SeriesSample index={k} /> <span dir="auto">{name}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
