import { Check, Search } from 'lucide-react'
import { useId } from 'react'
import type { ResearchVideo } from '@shared/types'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { ideaFrom } from '../../lib/discover'
import { formatDuration } from '../../lib/format'
import { isTikTok, similarQuery } from '../../lib/insights'
import { compact, formatAge } from '../../lib/research'
import { runResearch } from '../../store/research'
import { Multiple, SaveIdea } from './parts'
import { useGet } from './useGet'
import './wall.css'

/** Kapaklar yan yana: üretici önce kapağa bakar. Kat kapağın üstünde durur, kartlar kapaktan taranır. */
export function CoverWall({ videos }: { videos: ResearchVideo[] }) {
  const tall = videos.length > 0 && videos.every((video) => isTikTok(video.url))
  return (
    <ul className="cover-wall" data-tall={tall || undefined}>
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
  const inspect = () => void runResearch(video.url, true)
  const cover = (
    <Thumb src={video.thumb} state="done">
      {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
      <Multiple value={video.multiple} />
    </Thumb>
  )

  return (
    <li>
      {/* Başlık aynı yere gider; kapak klavyede ikinci bir durak olmasın. */}
      {tiktok ? cover : <div className="cover-open" onClick={inspect}>{cover}</div>}
      <h3 id={heading} dir="auto">
        {tiktok ? video.title : <button type="button" data-open={video.url} onClick={inspect}>{video.title}</button>}
      </h3>
      {video.author && <p className="cover-author" dir="auto">{video.author}</p>}
      <p className="row-meta">
        {video.views !== undefined && <span>{t.collection.views(compact(video.views, lang))}</span>}
        {video.views !== undefined && !!video.multiple && <span>{t.research.usual(compact(video.views / video.multiple, lang))}</span>}
        {video.publishedAt !== undefined && <span>{formatAge(video.publishedAt, lang)}</span>}
        {video.speeding && <span className="speeding">{t.research.speeding}</span>}
      </p>
      <div className="cover-actions">
        <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={state !== 'idle' || undefined} onClick={() => void get()}>
          {state === 'added' ? (<><Check size={14} aria-hidden /> {t.search.added}</>) : t.search.get}
        </button>
        {!tiktok && <SaveIdea video={ideaFrom(video)} className="button is-small" describedBy={heading} />}
        {similar && (
          <button type="button" className="button is-small cover-similar" title={`${t.research.similar}: ${similar}`} aria-label={t.research.similar} aria-describedby={heading} onClick={() => void runResearch(similar, true)}>
            <Search size={15} aria-hidden />
          </button>
        )}
      </div>
    </li>
  )
}
