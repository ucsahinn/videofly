import type { CSSProperties } from 'react'
import type { ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { compact, formatAge } from '../../lib/research'
import { runResearch } from '../../store/research'

const SHOWN = 30

/** Son videoların izlenmesi, eskiden yeniye. Ortancanın 2 katını aşan sarıdır; çizgi ortancadır. */
export function ViewBars({ videos, median }: { videos: ResearchVideo[]; median?: number }) {
  const t = useT()
  const lang = useLang()
  const dated = videos
    .filter((v) => v.views !== undefined && v.publishedAt !== undefined)
    .sort((a, b) => b.publishedAt! - a.publishedAt!)
    .slice(0, SHOWN)
    .reverse()
  if (dated.length < 5) return null
  const top = Math.max(...dated.map((v) => v.views!), 1)
  return (
    <figure className="bars">
      <figcaption>
        <span>{t.research.bars.title(dated.length)}</span>
        {median !== undefined && <span className="bars-key">{t.research.bars.median(compact(median, lang))}</span>}
      </figcaption>
      <ul style={{ '--n': dated.length, '--median': median === undefined ? undefined : median / top } as CSSProperties}>
        {dated.map((video) => {
          const label = `${video.title}, ${t.collection.views(compact(video.views!, lang))}, ${formatAge(video.publishedAt!, lang)}`
          return (
            <li key={video.id}>
              <button type="button" title={label} aria-label={label} data-open={video.url} data-high={(video.multiple ?? 0) >= 2 || undefined} style={{ '--h': video.views! / top } as CSSProperties} onClick={() => void runResearch(video.url, true)} />
            </li>
          )
        })}
        {median !== undefined && <li className="bars-median" aria-hidden />}
      </ul>
    </figure>
  )
}
