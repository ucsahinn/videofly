import { useId, type CSSProperties } from 'react'
import { useLang } from '../../i18n'
import { compact } from '../../lib/research'
import { useDraw } from './motion'
import { Reader } from './Reader'
import './video.css'
import './keyword.css'

/** Isı haritasıyla aynı görünümde tek çizgi; uçlardaki sayılar yazılır, noktalar tek tek okunur. */
export function LineChart({ values, label, from, to, invert, fit, at, format }: {
  values: number[]; label: string; from: string; to: string
  /** Sıra gibi küçüğün iyi olduğu dizi: 1 en üstte. */
  invert?: boolean
  /** Taban sıfır değil en küçük değer: takipçi gibi büyük sayılarda küçük değişim görünsün. */
  fit?: boolean
  /** Noktanın adı (tarih ya da süre). */
  at?: (index: number) => string
  format?: (value: number) => string
}) {
  const title = useId()
  const lang = useLang()
  const draw = useDraw()
  const low = invert ? 1 : Math.min(...(fit ? values : [0, ...values]))
  const top = Math.max(...values, ...(invert ? [low + 1] : []))
  if (values.length < 2 || top <= low) return null
  const show = format ?? ((value: number) => compact(value, lang))
  const line = `M${values.map((v, i) => `${((i / (values.length - 1)) * 1000).toFixed(1)},${(invert ? 4 + ((v - low) / (top - low)) * 92 : 100 - ((v - low) / (top - low)) * 96).toFixed(1)}`).join(' L')}`
  const area = `${line} L1000,100 L0,100 Z`
  // d stil olarak da verilir: aynı sayıda noktada çizgi yeni biçimine akar.
  const shape = (d: string) => ({ d: `path("${d}")` }) as CSSProperties
  return (
    <figure className="heatmap line-chart" {...draw}>
      <div className="compare-plot">
        <span className="compare-scale" aria-hidden><span>{show(invert ? low : top)}</span><span>{show(invert ? top : low)}</span></span>
        <div className="reader-box">
          <svg className="draws" viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-labelledby={title}>
            <title id={title}>{label}</title>
            <path className="heatmap-area" d={area} style={shape(area)} />
            <path className="heatmap-line" d={line} style={shape(line)} />
          </svg>
          <Reader label={label} xs={values.map((_, i) => i / (values.length - 1))} say={(i) => (at ? `${at(i)}: ${show(values[i]!)}` : show(values[i]!))} />
        </div>
      </div>
      <figcaption>
        <span>{from}</span>
        <span>{to}</span>
      </figcaption>
    </figure>
  )
}
