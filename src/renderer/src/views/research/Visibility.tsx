import { useEffect, useState, type FormEvent } from 'react'
import type { ErrorCode, VideoResearch } from '@shared/types'
import { api } from '../../api'
import { useLang, useT } from '../../i18n'
import { recentViews } from '../../lib/analysis'
import { videoIdOf } from '../../lib/discover'
import { recoverFocus } from '../../lib/focus'
import { formatAgo } from '../../lib/format'
import { compact, recall, remember, running, track as trackReply } from '../../lib/research'
import { loadTracks, useTracks } from '../../store/tracks'
import { TrackCard } from './Tracks'
import { Failed } from './Failed'
import { LineChart } from './LineChart'

const TERMS = 5
const failure = { ok: false as const, error: { code: 'unknown' as const, detail: '' } }

type Rank = { status: 'idle' | 'loading' } | { status: 'done'; asked: string[]; found: { term: string; position: number | null }[] } | { status: 'error'; code: ErrorCode }
type Ads = { status: 'idle' | 'loading' } | { status: 'done'; value: boolean | null } | { status: 'error'; code: ErrorCode }

export function Visibility({ data }: { data: VideoResearch }) {
  const t = useT()
  const w = t.research.rank
  const [terms, setTerms] = useState(() => recall<string[]>(data, 'terms') ?? Array.from({ length: TERMS }, (_, i) => data.tags[i] ?? ''))
  const [rank, setRank] = useState<Rank>(() => (running(data, 'rank').size ? { status: 'loading' } : undefined) ?? recall<Rank>(data, 'rank') ?? { status: 'idle' })
  const [ads, setAds] = useState<Ads>(() => (running(data, 'ads').size ? { status: 'loading' } : undefined) ?? recall<Ads>(data, 'ads') ?? { status: 'idle' })
  const videoId = videoIdOf(data.url)
  const track = useTracks((s) => s.list.find((item) => item.id === videoId))
  useEffect(() => void loadTracks(), [])
  useEffect(() => {
    // Ekrandan ayrılıp dönülünce süren isteğin yanıtı da gelsin.
    void (running(data, 'rank').get('') as Promise<Rank | undefined> | undefined)?.then((reply) => reply && setRank(reply))
    void (running(data, 'ads').get('') as Promise<Ads> | undefined)?.then(setAds)
  }, [data])

  useEffect(recoverFocus, [rank.status, ads.status])

  const search = async (event?: FormEvent) => {
    event?.preventDefault()
    if (rank.status === 'loading') return
    const asked = [...new Set(terms.map((s) => s.trim()).filter(Boolean))]
    if (!asked.length) return
    const ticket = {}
    remember(data, 'rank:ticket', ticket)
    setRank({ status: 'loading' })
    const reply = await trackReply(data, 'rank', '', async (): Promise<Rank | undefined> => {
      const result = await api().searchRank(data.url, asked, data.title).catch(() => failure)
      // Vazgeçilen aramanın yanıtı yazılmaz.
      if (recall(data, 'rank:ticket') !== ticket) return undefined
      if (!result.ok) return { status: 'error', code: result.error.code }
      void loadTracks()
      const done: Rank = { status: 'done', asked, found: result.value }
      remember(data, 'rank', done)
      return done
    })
    if (reply) setRank(reply)
  }

  const type = (at: number, value: string) => {
    const typed = terms.map((old, j) => (j === at ? value : old))
    remember(data, 'terms', typed)
    setTerms(typed)
  }

  // Boş liste süren aramayı keser.
  const cancel = () => {
    remember(data, 'rank:ticket', undefined)
    running(data, 'rank').delete('')
    setRank({ status: 'idle' })
    void api().searchRank(data.url, []).catch(() => undefined)
  }

  const check = async () => {
    setAds({ status: 'loading' })
    setAds(await trackReply(data, 'ads', '', async (): Promise<Ads> => {
      const result = await api().showsAds(data.url).catch(() => failure)
      if (!result.ok) return { status: 'error', code: result.error.code }
      const done: Ads = { status: 'done', value: result.value }
      remember(data, 'ads', done)
      return done
    }))
  }

  return (
    <section aria-labelledby="rank-heading">
      <h3 id="rank-heading">{w.title}</h3>
      <p className="hint">{w.note}</p>
      <form onSubmit={(e) => void search(e)}>
        <div className="rank-terms">
          {terms.map((term, i) => (
            <input key={i} className="input" type="text" maxLength={200} value={term} aria-label={w.term(i + 1)} placeholder={w.term(i + 1)} autoComplete="off" onChange={(e) => type(i, e.target.value)} />
          ))}
        </div>
        <button type="submit" className="button is-small" disabled={!terms.some((s) => s.trim())} aria-disabled={rank.status === 'loading' || undefined}>{w.go}</button>
      </form>
      {rank.status === 'loading' && (
        <div className="research-loading">
          <p role="status">{w.loading}</p>
          <button type="button" className="button is-small" onClick={cancel}>{t.confirm.cancel}</button>
        </div>
      )}
      {rank.status === 'error' && <Failed code={rank.code} retry={() => void search()} />}
      {rank.status === 'done' && (
        <ul className="traces" role="status">
          {rank.asked.map((term) => {
            const found = rank.found.find((f) => f.term === term)
            return (
              <li key={term}>
                <strong dir="auto">{term}</strong>
                <span>{!found ? w.unread : found.position === null ? w.absent : w.position(found.position)}</span>
              </li>
            )
          })}
        </ul>
      )}

      {track && (
        <>
          <h4>{t.research.track.history}</h4>
          <p className="hint">{t.research.track.dailyNote}</p>
          <TrackCard track={track} charts />
        </>
      )}

      <h4>{w.ads}</h4>
      <p className="hint">{w.adsNote}</p>
      {ads.status === 'idle' && <button type="button" className="button is-small" onClick={() => void check()}>{w.adsCheck}</button>}
      {ads.status === 'loading' && <p className="hint" role="status">{w.adsLoading}</p>}
      {ads.status === 'error' && <Failed code={ads.code} retry={() => void check()} />}
      {ads.status === 'done' && <p role="status">{ads.value === null ? w.adsUnknown : ads.value ? w.adsYes : w.adsNo}</p>}
    </section>
  )
}

/** Yalnız izlenen kanalın videosunda ve en az üç ölçüm varsa görünür. */
export function ViewLine({ url }: { url: string }) {
  const t = useT()
  const lang = useLang()
  const w = t.research.rank
  const [samples, setSamples] = useState<{ at: number; views: number }[]>()
  const id = videoIdOf(url)

  useEffect(() => {
    if (!id) return
    let alive = true
    api()
      .viewHistory(id)
      .then((r) => alive && r.ok && setSamples(recentViews(r.value, Date.now())))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [id])

  if (!samples) return null
  const first = samples[0]!
  const last = samples.at(-1)!
  const sentence = w.views(compact(first.views, lang), compact(last.views, lang), samples.length)
  return (
    <section aria-labelledby="views-heading" className="view-line">
      <h3 id="views-heading">{w.viewsTitle}</h3>
      <p>{sentence}</p>
      <div className="panel"><LineChart values={samples.map((s) => s.views)} label={sentence} from={formatAgo(first.at, lang)} to={formatAgo(last.at, lang)} at={(i) => formatAgo(samples[i]!.at, lang)} /></div>
    </section>
  )
}
