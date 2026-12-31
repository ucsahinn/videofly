import { Check } from 'lucide-react'
import { useId, useState } from 'react'
import type { ResearchVideo } from '@shared/types'
import { Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { formatDuration } from '../../lib/format'
import { compact, formatAge, multipleNumber, sortVideos, type SortKey } from '../../lib/research'
import { add } from '../../store/actions'
import { runResearch } from '../../store/research'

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

export function Explain() {
  const t = useT()
  return (
    <details className="explain">
      <summary>{t.research.explainTitle}</summary>
      <p>{t.research.explain}</p>
    </details>
  )
}

export function VideoList({ videos, sort, onSort, empty }: { videos: ResearchVideo[]; sort: SortKey; onSort: (key: SortKey) => void; empty: string }) {
  const t = useT()
  if (!videos.length) return <p className="nothing">{empty}</p>
  return (
    <>
      <div className="list-tools">
        <span>{t.collection.sortBy}</span>
        <Select
          label={t.collection.sortBy}
          value={sort}
          onChange={onSort}
          options={(['multiple', 'views', 'newest'] as const).map((value) => ({ value, label: t.research.sorts[value] }))}
        />
      </div>
      <ul className="videos">
        {sortVideos(videos, sort).map((video) => (
          <VideoRow key={video.id} video={video} />
        ))}
      </ul>
    </>
  )
}

function VideoRow({ video }: { video: ResearchVideo }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const [state, setState] = useState<'idle' | 'adding' | 'added'>('idle')

  async function get() {
    if (state !== 'idle') return
    setState('adding')
    const result = await add({ text: video.url })
    setState(result.added.length ? 'added' : 'idle')
  }

  return (
    <li className="video">
      <Thumb src={video.thumb} state="done">
        {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
      </Thumb>
      <div className="video-body">
        <h3 id={heading} dir="auto">{video.title}</h3>
        <p className="row-meta">
          {video.author && <span>{video.author}</span>}
          {video.views !== undefined && <span>{t.collection.views(compact(video.views, lang))}</span>}
          {video.publishedAt !== undefined && <span>{formatAge(video.publishedAt, lang)}</span>}
        </p>
      </div>
      <Multiple value={video.multiple} />
      <div className="video-actions">
        <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={state !== 'idle' || undefined} onClick={() => void get()}>
          {state === 'added' ? (<><Check size={14} aria-hidden /> {t.search.added}</>) : t.search.get}
        </button>
        <button type="button" className="button is-small" aria-describedby={heading} onClick={() => void runResearch(video.url, true)}>
          {t.research.inspect}
        </button>
      </div>
    </li>
  )
}
