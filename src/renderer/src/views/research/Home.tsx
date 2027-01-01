import { RefreshCw } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { Idea, Trend, WatchedChannel } from '@shared/types'
import { api } from '../../api'
import { Thumb } from '../../components/Thumb'
import { errorText, useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { breakouts, compareChannels, ideasCsv } from '../../lib/discover'
import { formatAgo } from '../../lib/format'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { add } from '../../store/actions'
import { checkWatched, commitNote, draftNote, removeIdea, runResearch, saveCsv, unwatchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Explain, VideoRow } from './parts'
import { Niche } from './Niche'
import { Preflight } from './Preflight'
import { Studio } from './Studio'
import { TitleTrial } from './TitleTrial'

export function Home() {
  const t = useT()
  const watched = useStore((s) => s.watched)
  const ideas = useStore((s) => s.ideas)
  useEffect(recoverFocus, [watched, ideas])
  return (
    <>
      <Breakouts watched={watched} />
      <Niche />
      <Preflight />
      <TitleTrial />
      <Studio />
      {watched.length > 0 && <section aria-labelledby="watched-heading">
        <div className="section-head">
          <h2 id="watched-heading">{t.research.watched}</h2>
          {watched.length > 1 && (
            <button type="button" className="text-button" onClick={() => void checkWatched()}>
              <RefreshCw size={15} aria-hidden /> {t.subs.checkAll}
            </button>
          )}
        </div>
        <ul className="watched">
          {watched.map((channel) => (
            <Watched key={channel.id} channel={channel} />
          ))}
        </ul>
      </section>}
      {watched.length > 1 && <Comparison watched={watched} />}
      {ideas.length > 0 && <Saved ideas={ideas} />}
      <Trends />
    </>
  )
}

function Breakouts({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const videos = breakouts(watched, Date.now())
  return (
    <section aria-labelledby="breakouts-heading">
      <h2 id="breakouts-heading">{t.research.breakouts}</h2>
      {watched.some((w) => w.videos.some((v) => v.speeding)) && <Explain speeding />}
      {videos.length ? (
        <ul className="videos">
          {videos.map((video) => (
            <VideoRow key={video.url} video={video} />
          ))}
        </ul>
      ) : (
        <p className="nothing">{watched.length ? t.research.noBreakouts : t.research.noWatched}</p>
      )}
    </section>
  )
}

function Comparison({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const lang = useLang()
  const count = (value: number | undefined) => (value === undefined ? t.research.unknown : compact(value, lang))
  return (
    <section aria-labelledby="compare-heading">
      <h2 id="compare-heading">{t.research.compare}</h2>
      <p className="hint">{t.research.compareNote}</p>
      <table className="compare" aria-labelledby="compare-heading">
        <thead>
          <tr>
            {t.research.compareHeaders.map((header) => (
              <th key={header} scope="col">{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {compareChannels(watched, Date.now()).map((row) => (
            <tr key={row.id}>
              <th scope="row" dir="auto">{row.title}</th>
              <td>{count(row.median)}</td>
              <td>{row.uploads === undefined ? t.research.unknown : row.atLeast ? t.research.atLeast(row.uploads) : row.uploads}</td>
              <td>{count(row.perHour)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Başlangıç ekranı uzamasın: önce bu kadarı görünür. */
const IDEAS_SHOWN = 5

function Saved({ ideas }: { ideas: Idea[] }) {
  const [all, setAll] = useState(false)
  const t = useT()
  const lang = useLang()
  const exportCsv = () => {
    const { noteDrafts } = useStore.getState()
    const current = ideas.map((idea) => ({ ...idea, note: noteDrafts[idea.id] ?? idea.note }))
    void saveCsv(fileName(t.research.ideas), ideasCsv(current, t.research.ideaHeaders, lang))
  }
  return (
    <section aria-labelledby="ideas-heading">
      <div className="section-head">
        <h2 id="ideas-heading">{t.research.ideas}</h2>
        <button type="button" className="text-button" onClick={exportCsv}>{t.research.csv}</button>
      </div>
      <ul className="ideas">
        {(all ? ideas : ideas.slice(0, IDEAS_SHOWN)).map((idea) => (
          <SavedIdea key={idea.id} idea={idea} />
        ))}
      </ul>
      {ideas.length > IDEAS_SHOWN && (
        <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.research.showLess : t.research.showAll(ideas.length)}</button>
      )}
    </section>
  )
}

function SavedIdea({ idea }: { idea: Idea }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const note = useStore((s) => s.noteDrafts[idea.id]) ?? idea.note
  const [added, setAdded] = useState(false)
  const [kept, setKept] = useState(false)

  // Odaktaki alan ekrandan kalkınca ya da pencere kapanınca blur gelmez.
  useEffect(() => {
    const save = () => void commitNote(idea.id)
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [idea.id])

  const get = async () => {
    if (added) return
    setAdded(true)
    const result = await add({ text: idea.url })
    if (!result.added.length) setAdded(false)
  }

  return (
    <li className="watch">
      <Thumb src={idea.thumb} state="done" />
      <div className="watch-body">
        <h3 id={heading} dir="auto">{idea.title}</h3>
        <p className="row-meta">
          {idea.author && <span>{idea.author}</span>}
          {idea.views !== undefined && <span>{t.collection.views(compact(idea.views, lang))}</span>}
          {idea.multiple !== undefined && <span>{t.research.times(multipleNumber(idea.multiple, lang))}</span>}
        </p>
        <textarea
          className="input idea-note"
          rows={2}
          maxLength={2000}
          value={note}
          aria-label={`${t.research.note}: ${idea.title}`}
          placeholder={t.research.note}
          onChange={(event) => { draftNote(idea.id, event.target.value); setKept(false) }}
          onBlur={() => void commitNote(idea.id).then((saved) => saved && setKept(true))}
        />
        <p className="hint" role="status">{kept && t.research.noteSaved}</p>
        <div className="watch-actions">
          <button type="button" className="button is-small" aria-describedby={heading} onClick={() => void runResearch(idea.url, true)}>{t.research.inspect}</button>
          <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={added || undefined} onClick={() => void get()}>{added ? t.search.added : t.search.get}</button>
          <button type="button" className="text-button" aria-describedby={heading} onClick={() => removeIdea(idea)}>{t.research.removeIdea}</button>
        </div>
      </div>
    </li>
  )
}

function Watched({ channel }: { channel: WatchedChannel }) {
  const t = useT()
  const lang = useLang()
  const fastest = channel.videos.filter((v) => v.perHour !== undefined).sort((a, b) => b.perHour! - a.perHour!)[0]
  const renames = channel.videos
    .flatMap((video) =>
      (video.renames ?? []).map((rename, i, all) => ({ key: `${video.id}-${rename.at}`, at: rename.at, from: rename.from, to: all[i + 1]?.from ?? video.title }))
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
  const covers = channel.videos
    .flatMap((video) => (video.coverChanges ?? []).map((at) => ({ key: `${video.id}-${at}`, at, title: video.title })))
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)

  return (
    <li className="watch" aria-busy={channel.checking}>
      <Thumb src={channel.thumb ?? channel.videos[0]?.thumb} state="done" />
      <div className="watch-body">
        <h3 dir="auto">{channel.title}</h3>
        {channel.medianViews !== undefined && <p>{t.research.median(compact(channel.medianViews, lang))}</p>}
        {fastest && (
          <p>
            {t.research.fastest(compact(fastest.perHour!, lang))}{' '}
            <button type="button" className="link" onClick={() => void runResearch(fastest.url, true)}>
              <bdi>{fastest.title}</bdi>
            </button>
            {fastest.speeding && <> {t.research.speeding}</>}
          </p>
        )}
        {renames.map((rename) => (
          <p key={rename.key} className="watch-change">{t.research.renamed(rename.from, rename.to)}</p>
        ))}
        {covers.map((cover) => (
          <p key={cover.key} className="watch-change">{t.research.coverChanged(cover.title, formatAgo(cover.at, lang))}</p>
        ))}
        {channel.error && <p data-tone="error">{errorText(t, channel.error.code, 'youtube').what} {t.subs.retryNext}</p>}
        <p className="watch-checked">
          {channel.checking ? t.subs.checking : channel.checkedAt ? t.subs.checked(formatAgo(channel.checkedAt, lang)) : t.subs.never}
        </p>
        <div className="watch-actions">
          <button type="button" className="button is-small" aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url)}>
            {t.research.openReport}
          </button>
          <button type="button" className="text-button" aria-label={`${t.subs.check}: ${channel.title}`} aria-disabled={channel.checking || undefined} onClick={() => !channel.checking && void checkWatched(channel.id)}>
            {t.subs.check}
          </button>
          <button type="button" className="text-button" aria-label={`${t.research.unwatch}: ${channel.title}`} onClick={() => unwatchChannel(channel.id, channel.title)}>
            {t.research.unwatch}
          </button>
        </div>
      </div>
    </li>
  )
}

/** Alınamazsa bölüm hiç görünmez: başlangıç ekranı hata göstermez. */
function Trends() {
  const t = useT()
  const lang = useLang()
  const [trends, setTrends] = useState<Trend[]>([])

  useEffect(() => {
    let alive = true
    setTrends([])
    api()
      .trends()
      .then((result) => alive && result.ok && setTrends(result.value))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [lang])

  if (!trends.length) return null
  return (
    <section aria-labelledby="trends-heading" className="trends">
      <h2 id="trends-heading">{t.research.trends}</h2>
      <ul className="words">
        {trends.map((trend) => (
          <li key={trend.term}>
            <button type="button" className="link" onClick={() => void runResearch(trend.term)}>{trend.term}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
