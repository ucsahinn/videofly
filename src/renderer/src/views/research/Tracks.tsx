import type { RankTrack } from '@shared/types'
import { useEffect } from 'react'
import { Switch } from '../../components/controls'
import { useLang, useT } from '../../i18n'
import { formatAgo } from '../../lib/format'
import { rankMove, rankValues } from '../../lib/rank'
import { recoverFocus } from '../../lib/focus'
import { runResearch } from '../../store/research'
import { loadTracks, removeTrack, setDaily, useTracks } from '../../store/tracks'
import { LineChart } from './LineChart'

/** Bir videonun her sözcük için son sırası ve değişimi; istenirse geçmiş çizgisi. */
export function TrackCard({ track, charts, named }: { track: RankTrack; charts?: boolean; named?: boolean }) {
  const t = useT()
  const lang = useLang()
  const text = t.research.track
  const day = (at: number) => formatAgo(at, lang)
  return (
    <div className="track">
      {named && (
        <h4 dir="auto">
          <button type="button" className="link" onClick={() => void runResearch(track.url, true)}>{track.title}</button>
        </h4>
      )}
      <ul className="traces">
        {track.terms.map(({ term, points }) => {
          const last = points.at(-1)
          const move = rankMove(points)
          return (
            <li key={term}>
              <span dir="auto">{term}</span>
              <span>
                {!last ? text.none : last.position === null ? t.research.rank.absent : t.research.rank.position(last.position)}
                {move && <>, {move.kind === 'up' || move.kind === 'down' ? text[move.kind](move.by) : text[move.kind]}</>}
              </span>
              {charts && points.length > 1 && (
                <LineChart invert values={rankValues(points)} label={text.chart(term)} from={day(points[0]!.at)} to={day(last!.at)} />
              )}
            </li>
          )
        })}
      </ul>
      <div className="track-actions">
        <span className="check-line">
          <Switch label={`${text.daily}: ${track.title}`} checked={track.daily} onChange={(daily) => void setDaily(track, daily)} />
          <span aria-hidden>{text.daily}</span>
        </span>
        <button type="button" className="text-button" aria-label={`${text.remove}: ${track.title}`} onClick={() => removeTrack(track)}>{text.remove}</button>
      </div>
    </div>
  )
}

export function RankPanel() {
  const t = useT()
  const list = useTracks((s) => s.list)
  useEffect(() => void loadTracks(), [])
  useEffect(recoverFocus, [list])
  return (
    <section className="tool is-narrow" aria-labelledby="ranks-heading">
      <h2 id="ranks-heading">{t.research.track.title}</h2>
      {list.length ? <p className="hint">{t.research.track.dailyNote}</p> : <p className="nothing">{t.research.home.noTracks}</p>}
      {list.map((track) => (
        <TrackCard key={track.id} track={track} named />
      ))}
    </section>
  )
}
