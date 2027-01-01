import { useId } from 'react'
import type { VideoResearch } from '@shared/types'
import { useT } from '../../i18n'
import { formatDuration } from '../../lib/format'

/** "En çok tekrar izlenen" eğrisi: tepeler boyalı, bölümler dikey çizgi. Aynı bilgi altında metin olarak da durur. */
export function Heatmap({ data, moments }: { data: VideoResearch; moments: { start: number; end: number }[] }) {
  const t = useT()
  const title = useId()
  const total = data.heatmap.at(-1)?.end ?? 0
  if (!total) return null
  const x = (seconds: number) => (seconds / total) * 1000
  const points = data.heatmap.map((h) => `${x((h.start + h.end) / 2).toFixed(1)},${(100 - Math.min(1, Math.max(0, h.value)) * 96).toFixed(1)}`)
  const line = `M${points.join(' L')}`
  const label = [t.research.curve, ...moments.map((m) => `${formatDuration(m.start)} - ${formatDuration(m.end)}`)].join('. ')

  return (
    <figure className="heatmap is-replay">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-labelledby={title}>
        <title id={title}>{label}</title>
        {moments.map((m) => (
          <rect key={m.start} className="heatmap-peak" x={x(m.start)} width={x(m.end) - x(m.start)} y={0} height={100} />
        ))}
        <path className="heatmap-area" d={`${line} L1000,100 L0,100 Z`} />
        <path className="heatmap-line" d={line} />
        {data.chapters.filter((c) => c.start > 0 && c.start < total).map((c) => (
          <line key={c.start} className="heatmap-chapter" x1={x(c.start)} x2={x(c.start)} y1={0} y2={100}>
            <title>{`${formatDuration(c.start)} ${c.title}`}</title>
          </line>
        ))}
      </svg>
      <figcaption>
        <span>0:00</span>
        <span>{formatDuration(total)}</span>
      </figcaption>
      {data.chapters.length > 0 && (
        <ul className="sr-only" aria-label={t.edit.chapters}>
          {data.chapters.map((c) => (
            <li key={c.start}>{`${formatDuration(c.start)} ${c.title}`}</li>
          ))}
        </ul>
      )}
    </figure>
  )
}
