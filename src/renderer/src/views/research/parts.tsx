import { Bookmark, BookmarkCheck, Check, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Idea, ResearchVideo } from '@shared/types'
import { Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import {
  boundable, droppedCounts, filterable, filterChips, ideaFrom, NO_RESULT_FILTER, RESULT_PRESETS, resultPresets, sameFilter, seenKey,
  type FilterChip, type QuickFilter, type ResultFilter
} from '../../lib/discover'
import { formatDuration } from '../../lib/format'
import { isTikTok, postEngagement } from '../../lib/insights'
import { compact, formatAge, multipleNumber, percent, sortVideos, type SortKey } from '../../lib/research'
import { runResearch, saveIdea } from '../../store/research'
import { useStore } from '../../store/store'
import { CoverWall } from './CoverWall'
import { FilterDrawer } from './FilterDrawer'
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
    <details className="explain disclosure">
      <summary>{t.research.explainTitle}</summary>
      <p>{tiktok ? t.research.tiktok.explain : t.research.explain}</p>
      {speeding && <p>{t.research.speedingExplain}</p>}
    </details>
  )
}

/** Kaydedilen fikir buradan silinmez: notu yanlışlıkla gitmesin. `icon`: küçük kapakta yalnız simge. */
export function SaveIdea({ video, className, describedBy, icon }: { video: Omit<Idea, 'savedAt' | 'note'>; className: string; describedBy?: string; icon?: boolean }) {
  const t = useT()
  const saved = useStore((s) => s.ideas.some((i) => i.id === video.id))
  const name = saved ? t.research.saved : t.research.save
  return (
    <button type="button" className={className} aria-label={icon ? name : undefined} title={icon ? name : undefined} aria-describedby={describedBy} aria-disabled={saved || undefined} onClick={() => !saved && void saveIdea(video)}>
      {icon ? (saved ? <BookmarkCheck size={15} aria-hidden /> : <Bookmark size={15} aria-hidden />) : saved ? (<><Check size={14} aria-hidden /> {name}</>) : name}
    </button>
  )
}

export type CoverSize = 'large' | 'medium' | 'small'

/** Kapak duvarı ya da liste ve kapak boyu: oturum boyunca bütün video listelerinde aynı seçim geçer. */
export const useListView = create<{ view: 'wall' | 'list'; size: CoverSize }>(() => ({ view: 'wall', size: 'medium' }))

/** Bu oturumda raporu açılan ya da indirmeye eklenen videolar. */
export const useSeen = create<{ keys: ReadonlySet<string>; hide: boolean }>(() => ({ keys: new Set(), hide: false }))

export function markSeen(url: string): void {
  const key = seenKey(url)
  if (!useSeen.getState().keys.has(key)) useSeen.setState((s) => ({ keys: new Set(s.keys).add(key) }))
}

// Rapor hangi yoldan açılırsa açılsın (kapak, çubuk, adres) gelen sonuç sayılır.
useStore.subscribe((s) => {
  const result = s.research.result
  if (result?.type === 'video') markSeen(result.url)
})

/** İzlenen kanalda videonun, aynı yaştaki önceki videolar arasındaki yeri. Yalnız birincilik sarıdır. */
export function AgeRank({ value }: { value: ResearchVideo['ageRank'] }) {
  const t = useT()
  if (!value) return null
  return <span className="age-rank" data-top={value.rank === 1 || undefined}>{t.research.ageRank(value.hours, value.rank, value.of)}</span>
}

/** Hazır süzgeçler: kanal raporunda sekme satırında, ötekilerde listenin üstünde durur. */
export function Presets({ videos, filter, onFilter }: { videos: ResearchVideo[]; filter: ResultFilter; onFilter: (next: ResultFilter) => void }) {
  const t = useT()
  const presets = resultPresets(videos, Date.now())
  if (!presets.length) return null
  const preset = (next: ResultFilter) => onFilter({ ...next, hidden: filter.hidden })
  return (
    <div className="presets" role="group" aria-label={t.research.presets.label}>
      <button type="button" className="word-chip" aria-pressed={sameFilter(filter, NO_RESULT_FILTER)} onClick={() => preset(NO_RESULT_FILTER)}>
        {t.research.presets.all} <small>{videos.length}</small>
      </button>
      {presets.map(({ key, count }) => (
        <button key={key} type="button" className="word-chip" aria-pressed={sameFilter(filter, RESULT_PRESETS[key])} onClick={() => preset(RESULT_PRESETS[key])}>
          {t.research.presets[key]} <small>{count}</small>
        </button>
      ))}
    </div>
  )
}

export function ListViewSwitch() {
  const t = useT()
  const o = t.research.outliers
  const { view, size } = useListView()
  const name = useId()
  return (
    <>
      <fieldset className="segmented list-view">
        <legend className="sr-only">{o.view}</legend>
        {(['wall', 'list'] as const).map((kind) => (
          <label key={kind}>
            <input type="radio" name={name} checked={view === kind} onChange={() => useListView.setState({ view: kind })} />
            <span>{o[kind]}</span>
          </label>
        ))}
      </fieldset>
      {view === 'wall' && (
        <fieldset className="segmented list-view">
          <legend className="sr-only">{t.explore.size.label}</legend>
          {(['large', 'medium', 'small'] as const).map((kind) => (
            <label key={kind} title={`${t.explore.size.label}: ${t.explore.size[kind]}`}>
              <input type="radio" name={`${name}-size`} checked={size === kind} onChange={() => useListView.setState({ size: kind })} />
              <span>{t.explore.size[kind]}</span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  )
}

/** Süzgeç durumu rapordadır: CSV de listelenenleri yazar. */
export function VideoList({ videos, listed, filter, onFilter, sort, onSort, empty, actions, presets = true }: {
  videos: ResearchVideo[]
  listed: ResearchVideo[]
  filter: ResultFilter
  onFilter: (next: ResultFilter) => void
  sort: SortKey
  onSort: (key: SortKey) => void
  empty: string
  /** Araç satırının sonuna eklenen düğmeler (CSV, JSON). */
  actions?: ReactNode
  presets?: boolean
}) {
  const t = useT()
  const lang = useLang()
  const e = t.explore
  const view = useListView((s) => s.view)
  const hide = useSeen((s) => s.hide)
  const [drawer, setDrawer] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const chipRow = useRef<HTMLDivElement>(null)
  const focusChip = useRef<number>(undefined)

  // Gizlenecekler düğme açılınca ve liste yeniden gelince alınır: az önce eklenen kart elin altından kaymaz.
  useLayoutEffect(() => {
    const hidden = hide ? [...useSeen.getState().keys] : undefined
    if (String(hidden) !== String(filter.hidden)) onFilter({ ...filter, hidden })
  }, [hide, videos])

  // Kaldırılan çipin yerine gelene, o da yoksa süzgeç düğmesine odaklanılır.
  useEffect(() => {
    const at = focusChip.current
    if (at === undefined) return
    focusChip.current = undefined
    const left = chipRow.current?.querySelectorAll<HTMLButtonElement>('button')
    ;(left?.[Math.min(at, left.length - 1)] ?? opener.current)?.focus()
  })

  if (!videos.length) return <p className="nothing">{empty}</p>
  const has = filterable(videos)
  const dropped = droppedCounts(videos, filter, Date.now())
  const chips = filterChips(videos, filter, { ...e.chips, quick: (key, value) => (t.research.filters[key].options as Record<string, string>)[value]! }, lang)
  const clearAll = () => {
    useSeen.setState({ hide: false })
    onFilter(NO_RESULT_FILTER)
  }
  const remove = (chip: FilterChip, at: number) => {
    focusChip.current = at
    if (chip.id === 'seen') useSeen.setState({ hide: false })
    onFilter(chip.next)
  }
  const select = <K extends QuickFilter>(key: K, values: ResultFilter[K][]) =>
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
      {presets && <Presets videos={videos} filter={filter} onFilter={onFilter} />}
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
        <button ref={opener} type="button" className="select" aria-haspopup="dialog" onClick={() => setDrawer(true)}>
          <SlidersHorizontal size={15} aria-hidden /> {e.open}
        </button>
        <button type="button" className="select seen-toggle" aria-pressed={hide} onClick={() => useSeen.setState({ hide: !hide })}>
          {hide && <Check size={15} aria-hidden />} {e.hideSeen}
        </button>
      </div>
      {chips.length > 0 && (
        <div ref={chipRow} className="filter-chips" role="group" aria-label={e.chips.label}>
          {chips.map((chip, at) => (
            <button key={chip.id} type="button" className="filter-chip" aria-label={e.chips.remove(chip.text)} onClick={() => remove(chip, at)}>
              <span dir="auto">{chip.text}</span> <X size={14} aria-hidden />
            </button>
          ))}
          <button type="button" className="text-button" onClick={() => { focusChip.current = 0; clearAll() }}>{e.chips.clearAll}</button>
        </div>
      )}
      <div className="listed-line">
        <p className="hint" role="status">
          {t.research.listed(listed.length, videos.length)}
          {filter.hidden && `. ${e.seenHidden(dropped.seen)}`}
          {dropped.unknown > 0 && `${filter.hidden ? '' : '.'} ${e.unknownDropped(dropped.unknown)}`}
        </p>
        <div className="listed-actions">
          <ListViewSwitch />
          {actions}
        </div>
      </div>
      {drawer && <FilterDrawer filter={filter} has={boundable(videos)} onApply={onFilter} onClose={() => setDrawer(false)} />}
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
          <button type="button" className="button is-small" onClick={() => { clearAll(); recoverFocus() }}>{t.research.clearFilters}</button>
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
  useEffect(() => {
    if (state === 'added') markSeen(video.url)
  }, [state, video.url])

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
          <AgeRank value={video.ageRank} />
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
