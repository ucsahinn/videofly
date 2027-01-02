import type { RankTrack } from '@shared/types'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect } from 'react'
import { Switch } from '../../components/controls'
import { useLang, useT } from '../../i18n'
import { formatAgo } from '../../lib/format'
import { rankMove, RANK_ABSENT, rankValues } from '../../lib/rank'
import { recoverFocus } from '../../lib/focus'
import { openTool, runResearch } from '../../store/research'
import { loadTracks, removeTrack, setDaily, useTracks } from '../../store/tracks'
import { LineChart } from './LineChart'
import { StartCards, ToolHead } from './ToolParts'
import './tracks.css'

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
              <span className="track-term" dir="auto">{term}</span>
              <span className="track-rank">
                <strong>{!last ? text.none : last.position === null ? t.research.rank.absent : t.research.rank.position(last.position)}</strong>
                {move && (
                  <span className="track-move" data-move={move.kind}>
                    {(move.kind === 'up' || move.kind === 'entered') && <ArrowUp size={13} aria-hidden />}
                    {(move.kind === 'down' || move.kind === 'left') && <ArrowDown size={13} aria-hidden />}
                    {move.kind === 'up' || move.kind === 'down' ? text[move.kind](move.by) : text[move.kind]}
                  </span>
                )}
              </span>
              {charts && points.length > 1 && (
                <div className="panel"><LineChart invert values={rankValues(points)} label={text.chart(term)} from={day(points[0]!.at)} to={day(last!.at)} at={(i) => day(points[i]!.at)} format={(value) => (value >= RANK_ABSENT ? t.research.rank.absent : t.research.rank.position(value))} /></div>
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
    <section className="tool-page tracks-page" aria-labelledby="ranks-heading">
      <ToolHead id="ranks-heading" title={t.research.track.title} lead={t.research.track.lead} />
      {list.length ? (
        <>
          <p className="hint">{t.research.track.dailyNote}</p>
          <ul className="track-cards">
            {list.map((track) => (
              <li key={track.id} className="panel">
                <TrackCard track={track} named charts />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="panel track-empty">
            <p className="nothing">{t.research.home.noTracks}</p>
            <button type="button" className="button is-primary" onClick={() => openTool('feed')}>{t.research.track.findVideo}</button>
          </div>
          <StartCards
            items={t.research.track.start.map((card, i) => ({
              ...card,
              visual:
                i === 0 ? <span className="sk-row"><span className="sk-cover" /><span className="sk-line" /></span>
                : i === 1 ? <>{[1, 2].map((n) => <span key={n} className="sk-row"><span className="sk-mark">{n}.</span><span className="sk-line" /></span>)}</>
                : <svg viewBox="0 0 200 60" className="track-sketch"><polyline points="4,52 44,44 84,47 124,28 164,22 196,8" /></svg>
            }))}
          />
        </>
      )}
    </section>
  )
}
