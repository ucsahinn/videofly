import { useEffect, useState } from 'react'
import type { ErrorCode, NicheChannel, NicheOutliers, NicheResearch, ResearchVideo } from '@shared/types'
import { create } from 'zustand'
import { api } from '../../api'
import { Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { filterOutliers, outliersCsv } from '../../lib/discover'
import { recoverFocus } from '../../lib/focus'
import { createSequencer, fileName } from '../../lib/research'
import { runResearch, saveCsv } from '../../store/research'
import { Failed } from './Failed'
import { Multiple, VideoRow } from './parts'

const CHANNELS = 12

interface State {
  /** Hangi niş aramasının sonucu. */
  of?: NicheResearch
  count: number
  loading: boolean
  result?: NicheOutliers
  error?: ErrorCode
  view: 'list' | 'wall'
  min: number
  /** 0: sınır yok. */
  rate: number
}
const useOutliers = create<State>(() => ({ count: 0, loading: false, view: 'list', min: 2, rate: 0 }))
const next = createSequencer()

async function find(of: NicheResearch, urls: string[]): Promise<void> {
  const current = next()
  useOutliers.setState({ of, count: urls.length, loading: true, result: undefined, error: undefined })
  const reply = await api()
    .nicheOutliers(urls)
    .catch(() => ({ ok: false as const, error: { code: 'unknown' as const, detail: '' } }))
  if (!current()) return
  if (reply.ok) useOutliers.setState({ loading: false, result: reply.value })
  else useOutliers.setState({ loading: false, error: reply.error.detail === 'aborted' ? undefined : reply.error.code })
}

function cancel(): void {
  next()
  useOutliers.setState({ loading: false })
  void api().nicheOutliers([]).catch(() => undefined)
}

export function Outliers({ niche, channels }: { niche: NicheResearch; channels: NicheChannel[] }) {
  const t = useT()
  const lang = useLang()
  const o = t.research.outliers
  const state = useOutliers()
  const mine = state.of === niche
  const loading = mine && state.loading
  const result = mine ? state.result : undefined
  const error = mine ? state.error : undefined
  const urls = channels.slice(0, CHANNELS).map((c) => c.url)
  const [shownCount, setShownCount] = useState(20)
  useEffect(recoverFocus, [loading, result])

  const videos = result ? filterOutliers(result, state.min, state.rate || undefined) : []
  const run = () => void find(niche, urls)

  return (
    <div className="outliers">
      {!result && !loading && !error && urls.length > 0 && (
        <>
          <button type="button" className="button is-small" onClick={run}>{o.go}</button>
          <p className="hint">{o.cost(urls.length)}</p>
        </>
      )}
      {loading && (
        <div className="research-loading">
          <p role="status">{o.loading(state.count)}</p>
          <button type="button" className="button is-small" onClick={cancel}>{o.cancel}</button>
        </div>
      )}
      {error && <Failed code={error} retry={run} />}
      {result && (
        <>
          <div className="section-head">
            <h4>{o.title}</h4>
            {videos.length > 0 && (
              <div>
                <button type="button" className="text-button" onClick={() => void saveCsv(fileName(`${niche.term} ${o.title}`), outliersCsv(result, videos, o.headers, lang))}>{t.research.csv}</button>
              </div>
            )}
          </div>
          <p className="hint">{o.note}</p>
          {result.partial && (
            <div className="research-failure">
              <p role="status">{o.partial}</p>
              <button type="button" className="button is-small" onClick={run}>{t.update.retry}</button>
            </div>
          )}
          {result.videos.length ? (
            <>
              <div className="research-filters">
                <Select label={o.min} value={state.min} onChange={(min) => useOutliers.setState({ min })} options={[2, 3, 5, 10].map((value) => ({ value, label: o.minOption(value) }))} />
                <Select
                  label={o.rate}
                  value={state.rate}
                  onChange={(rate) => useOutliers.setState({ rate })}
                  options={[0, 1, 2, 3, 7].map((value) => ({ value, label: value ? o.rateOption(value) : o.anyRate }))}
                />
                <fieldset className="filters">
                  <legend className="sr-only">{o.view}</legend>
                  {(['list', 'wall'] as const).map((view) => (
                    <label key={view} className="check">
                      <input type="radio" name="outlier-view" checked={state.view === view} onChange={() => useOutliers.setState({ view })} />
                      <span>{o[view]}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
              <p className="hint" role="status">{t.research.listed(videos.length, result.videos.length)}</p>
              {!videos.length ? (
                <div className="nothing">
                  <p>{o.noMatch}</p>
                  <button type="button" className="button is-small" onClick={() => { useOutliers.setState({ min: 2, rate: 0 }); recoverFocus() }}>{o.clear}</button>
                </div>
              ) : state.view === 'list' ? (
                <ul className="videos">
                  {videos.slice(0, shownCount).map((video) => (
                    <VideoRow key={video.id} video={video} />
                  ))}
                </ul>
              ) : (
                <ul className="wall">
                  {videos.slice(0, shownCount).map((video) => (
                    <Cover key={video.id} video={video} />
                  ))}
                </ul>
              )}
              {videos.length > shownCount && (
                <button type="button" className="text-button" onClick={() => setShownCount(videos.length)}>{t.research.showAll(videos.length)}</button>
              )}
            </>
          ) : (
            <p className="nothing">{o.none}</p>
          )}
        </>
      )}
    </div>
  )
}

function Cover({ video }: { video: ResearchVideo }) {
  return (
    <li>
      <Thumb src={video.thumb} state="done" />
      <button type="button" className="link" onClick={() => void runResearch(video.url, true)}>
        <bdi>{video.title}</bdi>
      </button>
      <p className="row-meta">
        {video.author && <span>{video.author}</span>}
        <Multiple value={video.multiple} />
      </p>
    </li>
  )
}
