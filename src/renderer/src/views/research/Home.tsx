import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Trend, WatchedChannel } from '@shared/types'
import { api } from '../../api'
import { Thumb } from '../../components/Thumb'
import { errorText, useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { formatAgo } from '../../lib/format'
import { compact } from '../../lib/research'
import { checkWatched, runResearch, unwatchChannel } from '../../store/research'
import { useStore } from '../../store/store'

export function Home() {
  const t = useT()
  const watched = useStore((s) => s.watched)
  useEffect(recoverFocus, [watched])
  return (
    <>
      <section aria-labelledby="watched-heading">
        <div className="section-head">
          <h2 id="watched-heading">{t.research.watched}</h2>
          {watched.length > 1 && (
            <button type="button" className="text-button" onClick={() => void checkWatched()}>
              <RefreshCw size={15} aria-hidden /> {t.subs.checkAll}
            </button>
          )}
        </div>
        {watched.length ? (
          <ul className="watched">
            {watched.map((channel) => (
              <Watched key={channel.id} channel={channel} />
            ))}
          </ul>
        ) : (
          <p className="nothing">{t.research.noWatched}</p>
        )}
      </section>
      <Trends />
    </>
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
          </p>
        )}
        {renames.map((rename) => (
          <p key={rename.key}>{t.research.renamed(rename.from, rename.to)}</p>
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
