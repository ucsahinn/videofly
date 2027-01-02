import { Play } from 'lucide-react'
import { useId, useState } from 'react'
import type { WatchedChannel } from '@shared/types'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { followerWindow, groupMarks, RANGES, segments, type Mark, type Range } from '../../lib/followers'
import { useKept } from '../../lib/kept'
import { compact } from '../../lib/research'
import { runResearch } from '../../store/research'
import { useDraw } from './motion'
import { Reader } from './Reader'
import { Chips } from './ToolParts'

/** İşaretler bundan yakınsa (eksenin oranı) tek işarette toplanır. */
const GAP = 0.05
/** Açılan kutuda en çok video. */
const LISTED = 4

export function Followers({ channel }: { channel: WatchedChannel }) {
  const t = useT()
  const [open, setOpen] = useKept(`followers-open-${channel.id}`, false)
  return (
    <details className="followers" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.finds.followers.title}</summary>
      {open && <History channel={channel} />}
    </details>
  )
}

function History({ channel }: { channel: WatchedChannel }) {
  const t = useT()
  const lang = useLang()
  const f = t.finds.followers
  const draw = useDraw()
  const [range, setRange] = useKept<Range>(`followers-range-${channel.id}`, 28)
  const { from, to, points, videos } = followerWindow(channel.followers ?? [], channel.videos, range, Date.now())
  const day = (at: number) => new Date(at).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short' })
  const count = (value: number) => compact(value, lang)
  const parts = segments(points)
  const marks = groupMarks(videos, points, from, to, GAP)

  const values = points.map((p) => p.count)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const x = (at: number) => ((at - from) / (to - from)) * 100
  // Tek değer ortada durur; aksi halde taban en küçük ölçümdür ki küçük değişim görünsün.
  const y = (value: number) => (high === low ? 50 : 90 - ((value - low) / (high - low)) * 80)

  const first = points[0]
  const last = points.at(-1)
  const note = !first || !last
    ? f.none
    : points.length < 2
      ? f.one(count(first.count))
      : low === high
        ? f.flat(count(low))
        : f.change(count(first.count), count(last.count))

  return (
    <div className="follow">
      <div className="follow-top">
        <Chips<Range> label={f.range} value={range} onChange={setRange} options={RANGES.map((value) => ({ value, label: f.ranges[value] }))} />
        <p role="status">{note}</p>
      </div>
      {(points.length > 0 || marks.length > 0) && (
        <figure {...draw}>
          <div className="follow-plot">
            {points.length > 0 && (
              <>
                <span className="follow-scale" aria-hidden style={{ top: `${y(high)}%` }}>{count(high)}</span>
                {low !== high && <span className="follow-scale" aria-hidden style={{ top: `${y(low)}%` }}>{count(low)}</span>}
              </>
            )}
            <div className="follow-area">
              <svg className="draws" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${f.chart(channel.title)}. ${note}`}>
                {parts.filter((part) => part.length > 1).map((part) => (
                  <polyline key={part[0]!.at} points={part.map((p) => `${x(p.at)},${y(p.count)}`).join(' ')} />
                ))}
              </svg>
              {points.map((p) => (
                <span key={p.at} className="follow-dot" aria-hidden title={`${day(p.at)}: ${f.count(count(p.count))}`} style={{ left: `${x(p.at)}%`, top: `${y(p.count)}%` }} />
              ))}
              <Reader label={f.chart(channel.title)} xs={points.map((p) => x(p.at) / 100)} say={(i) => `${day(points[i]!.at)}: ${f.count(count(points[i]!.count))}`} />
            </div>
          </div>
          <ul className="follow-marks">
            {marks.map((mark) => (
              <Marker key={mark.days[0]!.at} mark={mark} day={day} />
            ))}
          </ul>
          <figcaption>
            <span>{day(from)}</span>
            <span>{day(to)}</span>
          </figcaption>
        </figure>
      )}
      {parts.length > 1 && <p className="hint">{f.apart}</p>}
      <p className="hint">{f.rounds}</p>
    </div>
  )
}

/** Eksendeki video işareti; üzerine gelince ya da odaklanınca o günün kutusu açılır. */
function Marker({ mark, day }: { mark: Mark; day: (at: number) => string }) {
  const t = useT()
  const lang = useLang()
  const f = t.finds.followers
  const [open, setOpen] = useState(false)
  const id = useId()
  const total = mark.days.reduce((sum, d) => sum + d.videos.length, 0)
  const start = day(mark.days[0]!.at)
  const end = day(mark.days.at(-1)!.at)
  let room = LISTED

  return (
    <li
      style={{ left: `${mark.x * 100}%` }}
      data-open-box={open || undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={(event) => !event.currentTarget.contains(document.activeElement) && setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        event.currentTarget.querySelector<HTMLElement>('button')?.focus()
        setOpen(false)
      }}
    >
      <button type="button" className="follow-mark" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={f.mark(start === end ? start : `${start} - ${end}`, total)} onClick={() => setOpen(true)}>
        {total > 1 ? total : <Play size={11} aria-hidden fill="currentColor" />}
      </button>
      {open && (
        <div id={id} className="follow-box" style={{ translate: `${-mark.x * 100}% 0` }}>
          {mark.days.map((entry) => {
            const shown = entry.videos.slice(0, Math.max(0, room))
            room -= shown.length
            if (!shown.length) return null
            return (
              <div key={entry.at}>
                <p className="follow-when">
                  <strong>{day(entry.at)}</strong>
                  <span>{entry.count === undefined ? f.unmeasured : f.count(compact(entry.count, lang))}</span>
                </p>
                <ul>
                  {shown.map((video) => (
                    <li key={video.id}>
                      <button type="button" data-open={video.url} onClick={() => void runResearch(video.url, true)}>
                        <Thumb src={video.thumb} state="done" />
                        <bdi>{video.title}</bdi>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
          {total > LISTED && <p className="hint">{f.more(total - LISTED)}</p>}
        </div>
      )}
    </li>
  )
}
