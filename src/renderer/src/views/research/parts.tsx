import { Check } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Idea, ResearchVideo } from '@shared/types'
import { Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { filterable, ideaFrom, NO_RESULT_FILTER, RESULT_PRESETS, resultPresets, sameFilter, type ResultFilter } from '../../lib/discover'
import { formatDuration } from '../../lib/format'
import { isTikTok, postEngagement } from '../../lib/insights'
import { compact, formatAge, multipleNumber, percent, sortVideos, type SortKey } from '../../lib/research'
import { runResearch, saveIdea } from '../../store/research'
import { useStore } from '../../store/store'
import { CoverWall } from './CoverWall'
import { useGet } from './useGet'

/** Ekrandaki tek vurgulu öğe: yalnız 2 katın üstü renklenir; ölçü yoksa hiçbir şey yazılmaz. */
export function Multiple({ value }: { value?: number }) {
  const t = useT()
  const lang = useLang()
  if (value === undefined) return null
  return (
    <span className="multiple" data-high={value >= 2 || undefined}>
      {t.research.times(multipleNumber(value, lang))}
    </span>
  )
}

export function Explain({ speeding, tiktok }: { speeding?: boolean; tiktok?: boolean }) {
  const t = useT()
  return (
    <details className="explain">
      <summary>{t.research.explainTitle}</summary>
      <p>{tiktok ? t.research.tiktok.explain : t.research.explain}</p>
      {speeding && <p>{t.research.speedingExplain}</p>}
    </details>
  )
}

/** Kaydedilen fikir buradan silinmez: notu yanlışlıkla gitmesin. */
export function SaveIdea({ video, className, describedBy }: { video: Omit<Idea, 'savedAt' | 'note'>; className: string; describedBy?: string }) {
  const t = useT()
  const saved = useStore((s) => s.ideas.some((i) => i.id === video.id))
  return (
    <button type="button" className={className} aria-describedby={describedBy} aria-disabled={saved || undefined} onClick={() => !saved && void saveIdea(video)}>
      {saved ? (<><Check size={14} aria-hidden /> {t.research.saved}</>) : t.research.save}
    </button>
  )
}

/** Kapak duvarı ya da liste: oturum boyunca bütün video listelerinde aynı seçim geçer. */
export const useListView = create<{ view: 'wall' | 'list' }>(() => ({ view: 'wall' }))

export function ListViewSwitch() {
  const t = useT()
  const o = t.research.outliers
  const view = useListView((s) => s.view)
  const name = useId()
  return (
    <fieldset className="segmented list-view">
      <legend className="sr-only">{o.view}</legend>
      {(['wall', 'list'] as const).map((kind) => (
        <label key={kind}>
          <input type="radio" name={name} checked={view === kind} onChange={() => useListView.setState({ view: kind })} />
          <span>{o[kind]}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** Süzgeç durumu rapordadır: CSV de listelenenleri yazar. */
export function VideoList({ videos, listed, filter, onFilter, sort, onSort, empty, actions }: {
  videos: ResearchVideo[]
  listed: ResearchVideo[]
  filter: ResultFilter
  onFilter: (next: ResultFilter) => void
  sort: SortKey
  onSort: (key: SortKey) => void
  empty: string
  /** Araç satırının sonuna eklenen düğmeler (CSV, JSON). */
  actions?: ReactNode
}) {
  const t = useT()
  const view = useListView((s) => s.view)
  if (!videos.length) return <p className="nothing">{empty}</p>
  const has = filterable(videos)
  const presets = resultPresets(videos, Date.now())
  const select = <K extends keyof ResultFilter>(key: K, values: ResultFilter[K][]) =>
    has[key] && (
      <Select
        label={t.research.filters[key].label}
        value={filter[key]}
        onChange={(value) => onFilter({ ...filter, [key]: value })}
        options={values.map((value) => ({ value, label: (t.research.filters[key].options as Record<string, string>)[value]! }))}
      />
    )
  return (
    <>
      {presets.length > 0 && (
        <div className="presets" role="group" aria-label={t.research.presets.label}>
          <button type="button" className="word-chip" aria-pressed={sameFilter(filter, NO_RESULT_FILTER)} onClick={() => onFilter(NO_RESULT_FILTER)}>
            {t.research.presets.all} <small>{videos.length}</small>
          </button>
          {presets.map(({ key, count }) => (
            <button key={key} type="button" className="word-chip" aria-pressed={sameFilter(filter, RESULT_PRESETS[key])} onClick={() => onFilter(RESULT_PRESETS[key])}>
              {t.research.presets[key]} <small>{count}</small>
            </button>
          ))}
        </div>
      )}
      <div className="list-tools">
        {select('multiple', ['all', '2', '3', '5'])}
        {select('age', ['any', '30', '90', '365'])}
        {select('length', ['any', 'short', 'medium', 'long'])}
        <Select
          label={t.collection.sortBy}
          value={sort}
          onChange={onSort}
          options={(['multiple', 'views', 'newest'] as const).map((value) => ({ value, label: t.research.sorts[value] }))}
        />
        <ListViewSwitch />
        {actions}
      </div>
      <p className="hint" role="status">{t.research.listed(listed.length, videos.length)}</p>
      {listed.length && view === 'wall' ? (
        <CoverWall videos={sortVideos(listed, sort)} />
      ) : listed.length ? (
        <ul className="videos">
          {sortVideos(listed, sort).map((video) => (
            <VideoRow key={video.id} video={video} />
          ))}
        </ul>
      ) : (
        <div className="nothing">
          <p>{t.research.nothingMatches}</p>
          <button type="button" className="button is-small" onClick={() => { onFilter(NO_RESULT_FILTER); recoverFocus() }}>{t.research.clearFilters}</button>
        </div>
      )}
    </>
  )
}

/** Başlık incelemeyi açar. TikTok satırında kaydetme ve inceleme yoktur: ikisi de yalnız YouTube videosu içindir. */
export function VideoRow({ video }: { video: ResearchVideo }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const { state, get } = useGet(video.url)
  const tiktok = isTikTok(video.url)

  return (
    <li className="video">
      <Thumb src={video.thumb} state="done">
        {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
      </Thumb>
      <div className="video-body">
        <h3 id={heading} dir="auto">
          {tiktok ? video.title : (
            <button type="button" className="video-open" data-open={video.url} onClick={() => void runResearch(video.url, true)}>
              {video.title}
            </button>
          )}
        </h3>
        <p className="row-meta">
          {video.author && <span>{video.author}</span>}
          {video.views !== undefined && <span>{t.collection.views(compact(video.views, lang))}</span>}
        {video.views !== undefined && !!video.multiple && <span>{t.research.usual(compact(video.views / video.multiple, lang))}</span>}
          {video.publishedAt !== undefined && <span>{formatAge(video.publishedAt, lang)}</span>}
          {video.speeding && <span>{t.research.speeding}</span>}
        </p>
        {tiktok && <PostNumbers video={video} />}
        <div className="video-actions">
          <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={state !== 'idle' || undefined} onClick={() => void get()}>
            {state === 'added' ? (<><Check size={14} aria-hidden /> {t.search.added}</>) : t.search.get}
          </button>
          {!tiktok && <SaveIdea video={ideaFrom(video)} className="button is-small" describedBy={heading} />}
        </div>
      </div>
      <Multiple value={video.multiple} />
    </li>
  )
}

function PostNumbers({ video }: { video: ResearchVideo }) {
  const t = useT()
  const lang = useLang()
  const k = t.research.tiktok
  const rate = postEngagement(video)
  return (
    <p className="row-meta">
      {video.likes !== undefined && <span>{k.likes(compact(video.likes, lang))}</span>}
      {video.comments !== undefined && <span>{k.comments(compact(video.comments, lang))}</span>}
      {video.shares !== undefined && <span>{k.shares(compact(video.shares, lang))}</span>}
      {video.saves !== undefined && <span>{k.saves(compact(video.saves, lang))}</span>}
      {rate !== undefined && <span>{k.rate(percent(rate, lang))}</span>}
    </p>
  )
}
