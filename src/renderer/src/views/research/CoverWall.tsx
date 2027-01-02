import { Check, Download, Eye, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ResearchVideo } from '@shared/types'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { homeText } from '../../i18n/home'
import { ideaFrom } from '../../lib/discover'
import { formatDuration } from '../../lib/format'
import { isTikTok, similarQuery } from '../../lib/insights'
import { hourlyAverage, observedAt } from '../../lib/quickLook'
import { compact, formatAge } from '../../lib/research'
import { runResearch } from '../../store/research'
import { useStore } from '../../store/store'
import { useShuffle } from './motion'
import { AgeRank, markSeen, Multiple, SaveIdea, useListView } from './parts'
import { QuickLook } from './QuickLook'
import { useGet } from './useGet'
import './wall.css'

/** Kapaklar yan yana: üretici önce kapağa bakar. Kat kapağın üstünde durur, kartlar kapaktan taranır. */
export function CoverWall({ videos }: { videos: ResearchVideo[] }) {
  const tall = videos.length > 0 && videos.every((video) => isTikTok(video.url))
  const size = useListView((s) => s.size)
  const list = useRef<HTMLUListElement>(null)
  useShuffle(list, `${size} ${videos.map((video) => video.id).join(' ')}`, videos.length)
  return (
    <ul ref={list} className="cover-wall" data-size={size} data-tall={tall || undefined}>
      {videos.map((video) => (
        <Cover key={video.id} video={video} />
      ))}
    </ul>
  )
}

function Cover({ video }: { video: ResearchVideo }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const { state, get } = useGet(video.url)
  const tiktok = isTikTok(video.url)
  const similar = tiktok ? '' : similarQuery(video.title, [], video.author, lang)
  const small = useListView((s) => s.size === 'small')
  const [looking, setLooking] = useState(false)
  const h = homeText[lang]
  const seenAt = useStore((s) => observedAt(s.watched, video.url))
  const hourly = hourlyAverage(video, seenAt ?? Date.now())
  useEffect(() => {
    if (state === 'added') markSeen(video.url)
  }, [state, video.url])
  const getName = state === 'added' ? t.search.added : t.search.get
  const proof = video.views === undefined
    ? ''
    : [t.collection.views(compact(video.views, lang)), video.multiple ? t.research.usual(compact(video.views / video.multiple, lang)) : ''].filter(Boolean).join(', ')
  const inspect = () => void runResearch(video.url, true)
  const cover = (
    <Thumb src={video.thumb} state="done">
      {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
      <Multiple value={video.multiple} />
    </Thumb>
  )

  return (
    <li data-key={video.id}>
      {/* Başlık aynı yere gider; kapak klavyede ikinci bir durak olmasın. */}
      {tiktok ? cover : <div className="cover-open" onClick={inspect}>{cover}</div>}
      <button type="button" className="cover-quick" aria-label={h.quick.open} title={h.quick.open} aria-haspopup="dialog" aria-describedby={heading} onClick={() => setLooking(true)}>
        <Eye size={16} aria-hidden />
      </button>
      {looking && <QuickLook video={video} state={state} get={get} onClose={() => setLooking(false)} />}
      {/* Kat rozeti kapağın sol altında; kanıtı hemen altında, tek satırda. */}
      {proof && <p className="cover-proof" title={proof}>{proof}</p>}
      <h3 id={heading} dir="auto">
        {tiktok ? video.title : <button type="button" data-open={video.url} onClick={inspect}>{video.title}</button>}
      </h3>
      {video.author && <p className="cover-author" dir="auto">{video.author}</p>}
      <p className="row-meta">
        {video.publishedAt !== undefined && <span>{formatAge(video.publishedAt, lang)}</span>}
        {hourly !== undefined && <span>{h.hourly(compact(hourly, lang))}</span>}
        {video.speeding && <span className="speeding">{t.research.speeding}</span>}
        <AgeRank value={video.ageRank} />
      </p>
      <div className="cover-actions">
        <button type="button" className="button is-small" aria-label={small ? getName : undefined} title={small ? getName : undefined} aria-describedby={heading} aria-disabled={state !== 'idle' || undefined} onClick={() => void get()}>
          {small ? (state === 'added' ? <Check size={15} aria-hidden /> : <Download size={15} aria-hidden />) : state === 'added' ? (<><Check size={14} aria-hidden /> {getName}</>) : getName}
        </button>
        {!tiktok && <SaveIdea video={ideaFrom(video)} className="button is-small" describedBy={heading} icon={small} />}
        {similar && (
          <button type="button" className="button is-small cover-similar" title={`${t.research.similar}: ${similar}`} aria-label={t.research.similar} aria-describedby={heading} onClick={() => void runResearch(similar, true)}>
            <Search size={15} aria-hidden />
          </button>
        )}
      </div>
    </li>
  )
}
