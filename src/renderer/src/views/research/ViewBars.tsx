import { useState, type CSSProperties } from 'react'
import type { ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { compact, formatAge, multipleNumber } from '../../lib/research'
import { runResearch } from '../../store/research'
import { useDraw } from './motion'

const SHOWN = 30

/** Son videoların izlenmesi, eskiden yeniye. Ortancanın 2 katını aşan sarıdır; çizgi ortancadır.
    relative: farklı kanalların videoları izlenmeyle değil, kendi kanalının kaç katı olduğuyla ölçülür. */
export function ViewBars({ videos, median, relative }: { videos: ResearchVideo[]; median?: number; relative?: boolean }) {
  const size = (v: ResearchVideo) => (relative ? v.multiple : v.views)
  const t = useT()
  const lang = useLang()
  const draw = useDraw()
  const [read, setRead] = useState<string>()
  const dated = videos
    .filter((v) => size(v) !== undefined && v.publishedAt !== undefined)
    .sort((a, b) => b.publishedAt! - a.publishedAt!)
    .slice(0, SHOWN)
    .reverse()
  if (dated.length < 5) return null
  const top = Math.max(...dated.map((v) => size(v)!), 1)
  const line = relative ? 1 : median
  return (
    <figure className="bars" {...draw} onMouseLeave={() => setRead(undefined)}>
      <figcaption>
        <span>{relative ? t.research.bars.all(dated.length) : t.research.bars.title(dated.length)}</span>
        {line !== undefined && !read && <span className="bars-key">{relative ? t.research.bars.usual : t.research.bars.median(compact(line, lang))}</span>}
        {/* Yerel ipucu geç gelir: değer üzerine gelince ya da odaklanınca hemen yazılır. */}
        {read && <span className="bars-read" aria-hidden>{read}</span>}
      </figcaption>
      <ul style={{ '--n': dated.length, '--median': line === undefined ? undefined : line / top } as CSSProperties}>
        {dated.map((video) => {
          const label = [video.title, relative && video.author, relative && t.research.times(multipleNumber(video.multiple!, lang)), video.views !== undefined && t.collection.views(compact(video.views, lang)), formatAge(video.publishedAt!, lang)].filter(Boolean).join(', ')
          return (
            <li key={video.id}>
              <button type="button" aria-label={label} onMouseEnter={() => setRead(label)} onFocus={() => setRead(label)} onBlur={() => setRead(undefined)} data-open={video.url} data-high={(video.multiple ?? 0) >= 2 || undefined} style={{ '--h': size(video)! / top } as CSSProperties} onClick={() => void runResearch(video.url, true)} />
            </li>
          )
        })}
        {line !== undefined && <li className="bars-median" aria-hidden />}
      </ul>
    </figure>
  )
}
