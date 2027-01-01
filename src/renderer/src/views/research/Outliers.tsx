import { useEffect, type ReactNode } from 'react'
import type { ErrorCode, NicheChannel, NicheOutliers, NicheResearch, ResearchVideo } from '@shared/types'
import { create } from 'zustand'
import { api } from '../../api'
import { Select } from '../../components/controls'
import { useLang, useT } from '../../i18n'
import { map } from '../../i18n/map'
import { filterOutliers, outliersCsv } from '../../lib/discover'
import { recoverFocus } from '../../lib/focus'
import { applyFilters, blockers, withinDays, type Filter } from '../../lib/niche'
import { createSequencer, fileName } from '../../lib/research'
import { saveCsv } from '../../store/research'
import { Failed } from './Failed'
import { Blocked } from './NicheMap'
import { CoverWall } from './CoverWall'
import { ListViewSwitch, useListView, VideoRow } from './parts'
import { Chips } from './ToolParts'

const CHANNELS = 12

interface State {
  /** Hangi niş aramasının sonucu. */
  of?: NicheResearch
  count: number
  loading: boolean
  result?: NicheOutliers
  error?: ErrorCode
  /** "Tümünü göster"e basıldı. */
  all: boolean
  min: number
  /** 0: sınır yok. */
  rate: number
  /** Son kaç gün; 0: hepsi. */
  days: number
}
const useOutliers = create<State>(() => ({ count: 0, loading: false, all: false, min: 2, rate: 0, days: 0 }))
const next = createSequencer()

async function find(of: NicheResearch, urls: string[]): Promise<void> {
  const current = next()
  useOutliers.setState({ of, count: urls.length, loading: true, result: undefined, error: undefined, all: false })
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

/** Bu aramada getirilmiş patlayan videolar; kanal satırları katı buradan okur. */
export function useOutlierVideos(niche: NicheResearch): ResearchVideo[] {
  return useOutliers((s) => (s.of === niche ? s.result?.videos : undefined)) ?? NONE
}
const NONE: ResearchVideo[] = []

/** Kanalların haftalık yükleme sayısı; yalnız bu aramada taranan kanallarda bilinir. */
export function useOutlierChannels(niche: NicheResearch): NicheOutliers['channels'] | undefined {
  return useOutliers((s) => (s.of === niche ? s.result?.channels : undefined))
}

/** empty: kanal süzgeçleri listeyi boşalttıysa gösterilecek açıklama. */
export function Outliers({ niche, channels, empty }: { niche: NicheResearch; channels: NicheChannel[]; empty?: ReactNode }) {
  const t = useT()
  const lang = useLang()
  const o = t.research.outliers
  const m = map[lang]
  const state = useOutliers()
  const mine = state.of === niche
  const loading = mine && state.loading
  const result = mine ? state.result : undefined
  const error = mine ? state.error : undefined
  const urls = channels.slice(0, CHANNELS).map((c) => c.url)
  const view = useListView((v) => v.view)
  useEffect(recoverFocus, [loading, result])

  const filters: Filter<ResearchVideo, 'min' | 'rate' | 'days'>[] = []
  const now = Date.now()
  if (result) {
    if (state.min > 2) filters.push({ key: 'min', test: (v) => (v.multiple ?? 0) >= state.min })
    if (state.rate) {
      const slow = new Set(filterOutliers(result, 0, state.rate).map((v) => v.id))
      filters.push({ key: 'rate', test: (v) => slow.has(v.id) })
    }
    if (state.days) filters.push({ key: 'days', test: (v) => withinDays([v], state.days, now).length > 0 })
  }
  const videos = result ? applyFilters(filterOutliers(result, 2, undefined), filters) : []
  const filterName = { min: o.minOption(state.min), rate: o.rateOption(state.rate), days: m.lastThirty }
  const clear = (patch: Partial<State>) => {
    useOutliers.setState(patch)
    recoverFocus()
  }
  const reset = { min: { min: 2 }, rate: { rate: 0 }, days: { days: 0 } }
  const run = () => void find(niche, urls)
  const shown = state.all ? videos : videos.slice(0, 20)

  return (
    <div className="outliers">
      {!result && !loading && !error && urls.length > 0 && (
        <div className="panel outliers-ask">
          <p>{o.note}</p>
          <button type="button" className="button is-primary" onClick={run}>{o.go}</button>
          <p className="panel-lead">{o.cost(urls.length)}</p>
        </div>
      )}
      {loading && (
        <div className="research-loading">
          <p role="status">{o.loading(state.count)}</p>
          <button type="button" className="button is-small" onClick={cancel}>{o.cancel}</button>
        </div>
      )}
      {error && <Failed code={error} retry={run} />}
      {!urls.length && !result && !loading && (niche.channels.length ? empty : <p className="hint">{t.research.niche.none}</p>)}
      {result && (
        <>
          <p className="hint">{o.note}</p>
          {result.partial && (
            <div className="research-failure">
              <p role="status">{o.partial}</p>
              <button type="button" className="button is-small" onClick={run}>{t.update.retry}</button>
            </div>
          )}
          {result.videos.length ? (
            <>
              <div className="list-tools">
                <Chips label={o.min} value={state.min} onChange={(min) => useOutliers.setState({ min })} options={[2, 3, 5, 10].map((value) => ({ value, label: o.minOption(value) }))} />
                <Chips shown label={m.period} value={state.days} onChange={(days) => useOutliers.setState({ days })} options={[{ value: 0, label: m.anyTime }, { value: 30, label: m.lastThirty }]} />
                <Select
                  label={o.rate}
                  value={state.rate}
                  onChange={(rate) => useOutliers.setState({ rate })}
                  options={[0, 1, 2, 3, 7].map((value) => ({ value, label: value ? o.rateOption(value) : o.anyRate }))}
                />
                <ListViewSwitch />
                {videos.length > 0 && (
                  <button type="button" className="button is-small" onClick={() => void saveCsv(fileName(`${niche.term} ${o.title}`), outliersCsv(result, videos, o.headers, lang))}>{t.research.csv}</button>
                )}
              </div>
              <p className="hint" role="status">{t.research.listed(videos.length, result.videos.length)}</p>
              {!videos.length ? (
                <Blocked
                  found={blockers(filterOutliers(result, 2, undefined), filters).map(({ key, back }) => ({ name: filterName[key], back: m.videosBack(back), remove: () => clear(reset[key]) }))}
                  clearAll={() => clear({ min: 2, rate: 0, days: 0 })}
                />
              ) : view === 'wall' ? (
                <CoverWall videos={shown} />
              ) : (
                <ul className="videos">
                  {shown.map((video) => (
                    <VideoRow key={video.id} video={video} />
                  ))}
                </ul>
              )}
              {videos.length > shown.length && (
                <button type="button" className="text-button" onClick={() => useOutliers.setState({ all: true })}>{t.research.showAll(videos.length)}</button>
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
