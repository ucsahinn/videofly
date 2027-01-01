import { RankPanel } from './Tracks'
import { Saved } from './Saved'
import { Gem, Image as ImageIcon, ListChecks, RefreshCw, Tv, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { Trend, WatchedChannel } from '@shared/types'
import { api } from '../../api'
import { Thumb } from '../../components/Thumb'
import { errorText, useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { breakouts, compareChannels, isNew, overview } from '../../lib/discover'
import { lastLook } from '../../lib/lastLook'
import { formatAgo, formatDuration } from '../../lib/format'
import { compact } from '../../lib/research'
import { findPlace, placeKeys } from '../../lib/place'
import { checkWatched, home, openTool, runResearch, unwatchChannel, useTool, type Tool } from '../../store/research'
import { useStore } from '../../store/store'
import { Followers } from './Followers'
import { CoverWall } from './CoverWall'
import { Explain, Multiple } from './parts'
import { Niche } from './Niche'
import { Preflight } from './Preflight'
import { Studio } from './Studio'
import { Stats } from './Stats'
import { TitleTrial } from './TitleTrial'
import { ViewBars } from './ViewBars'
import { ViewPanel } from './ViewSwitch'
import { WatchAlert, WatchAlertNote } from './WatchAlert'
import './works.css'
import './home.css'

const TOOLS: Tool[] = ['feed', 'niche', 'preflight', 'trial', 'studio', 'ranks', 'saved']

const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]'

export function Home() {
  const watched = useStore((s) => s.watched)
  const ideas = useStore((s) => s.ideas)
  const { tool, asked } = useTool()
  const root = useRef<HTMLDivElement>(null)
  useEffect(recoverFocus, [watched, ideas])

  // Rapordan dönünce kaydırma ve odak bırakıldığı yere gelir.
  useLayoutEffect(() => {
    const node = root.current!
    const scroller = node.closest<HTMLElement>('.scroller')
    const elements = () => [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const place = home.place
    if (place && !useTool.getState().asked) {
      if (scroller) scroller.scrollTop = place.top
      if (!document.activeElement || document.activeElement === document.body) {
        const all = elements()
        all[findPlace(placeKeys(all), place)]?.focus({ preventScroll: true })
      }
    }
    return () => {
      const all = elements()
      const at = all.indexOf(document.activeElement as HTMLElement)
      const keys = placeKeys(all)
      home.place = { top: scroller?.scrollTop ?? 0, key: keys[at], nth: keys.slice(0, at).filter((key) => key === keys[at]).length }
    }
  }, [])

  // Başka yerden istenen araç: seçicisi görünür yere gelir, odak aracın başlığına geçer.
  useEffect(() => {
    if (!asked) return
    useTool.setState({ asked: false })
    requestAnimationFrame(() => {
      const panel = root.current?.querySelector<HTMLElement>(':scope > .view-panel:not([hidden])')
      const target = panel?.querySelector<HTMLElement>('h2')
      if (!target) return
      panel?.scrollIntoView({ block: 'start' })
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
      }
      target.focus({ preventScroll: true })
    })
  }, [asked])

  const panels: Record<Tool, ReactElement> = {
    feed: <Feed watched={watched} />,
    niche: <Niche flat />,
    preflight: <Preflight flat />,
    trial: <TitleTrial flat />,
    studio: <Studio />,
    ranks: <RankPanel />,
    saved: <Saved ideas={ideas} />
  }

  return (
    <div ref={root} className="home">
      {TOOLS.map((key) => (
        <ViewPanel key={key} shown={key === tool}>{panels[key]}</ViewPanel>
      ))}
    </div>
  )
}

function Feed({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  return (
    <div className="feed">
      <Trends />
      {!watched.length && <Start />}
      {watched.length > 0 && <AllChannels watched={watched} />}
      {watched.length > 0 && <Breakouts watched={watched} />}
      {watched.length > 0 && <section aria-labelledby="watched-heading">
        <div className="section-head">
          <h2 id="watched-heading">{t.research.watched}</h2>
          <div>
            <WatchAlert />
            {watched.length > 1 && (
              <button type="button" className="button is-small" onClick={() => void checkWatched()}>
                <RefreshCw size={15} aria-hidden /> {t.subs.checkAll}
              </button>
            )}
          </div>
        </div>
        <WatchAlertNote />
        <ul className="channels">
          {watched.map((channel) => (
            <Watched key={channel.id} channel={channel} />
          ))}
        </ul>
      </section>}
      {watched.length > 1 && <Comparison watched={watched} />}
    </div>
  )
}

/** İzlenen kanal yokken: ne yapılabileceği, tek tıkla açılan kutularda. */
function Start() {
  const t = useT()
  const s = t.research.start
  const ways: [LucideIcon, string, string, () => void][] = [
    [Tv, s.channel, s.channelHint, () => document.getElementById('research-field')?.focus()],
    [Gem, s.niche, s.nicheHint, () => openTool('niche')],
    [ImageIcon, s.title2, s.titleHint, () => openTool('trial')],
    [ListChecks, s.check, s.checkHint, () => openTool('preflight')]
  ]
  return (
    <section className="start" aria-labelledby="start-heading">
      <h2 id="start-heading">{s.title}</h2>
      <p>{s.body}</p>
      <ul>
        {ways.map(([Icon, name, hint, run]) => (
          <li key={name}>
            <button type="button" onClick={run}>
              <Icon size={24} aria-hidden />
              <strong>{name}</strong>
              <span>{hint}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">{t.research.noWatched}</p>
    </section>
  )
}

/** İzlenen bütün kanallar tek bakışta. */
function AllChannels({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const lang = useLang()
  const o = t.research.overview
  const all = overview(watched, Date.now())
  if (!all.videos.length) return null
  const count = (value: number | undefined) => (value === undefined ? undefined : compact(value, lang))
  return (
    <section aria-labelledby="overview-heading">
      <h2 id="overview-heading">{o.title}</h2>
      <div className="overview">
        <Stats
          items={[
            { name: o.week, value: all.week },
            { name: o.views, value: count(all.views) },
            { name: o.breakouts, value: all.breakouts },
            { name: o.perHour, value: count(all.perHour) }
          ]}
        />
        <ViewBars videos={all.videos} relative />
      </div>
    </section>
  )
}

function Breakouts({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const videos = breakouts(watched, Date.now())
  return (
    <section aria-labelledby="breakouts-heading">
      <h2 id="breakouts-heading">{t.research.breakouts}</h2>
      {watched.some((w) => w.videos.some((v) => v.speeding)) && <Explain speeding />}
      {videos.length ? <CoverWall videos={videos} /> : <p className="nothing">{t.research.noBreakouts}</p>}
    </section>
  )
}

function Comparison({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const lang = useLang()
  const count = (value: number | undefined) => (value === undefined ? t.research.unknown : compact(value, lang))
  const channels = compareChannels(watched, Date.now())
  const keys = ['median', 'uploads', 'perHour'] as const
  const most = keys.map((key) => Math.max(0, ...channels.map((row) => row[key] ?? 0)))
  // Kıyaslanacak ikinci değer yoksa en iyi de yoktur.
  const compared = keys.map((key) => channels.filter((row) => row[key] !== undefined).length > 1)
  const rows = channels.map((row) => ({
    id: row.id,
    title: row.title,
    shares: keys.map((key, i) => (row[key] === undefined || !most[i] ? undefined : row[key]! / most[i]!)),
    values: [count(row.median), row.uploads === undefined ? t.research.unknown : row.atLeast ? t.research.atLeast(row.uploads) : row.uploads, count(row.perHour)]
  }))
  return (
    <section aria-labelledby="compare-heading">
      <h2 id="compare-heading">{t.research.compare}</h2>
      <p className="hint">{t.research.compareNote}</p>
      <table className="compare panel" aria-labelledby="compare-heading">
        <thead>
          <tr>
            {t.research.compareHeaders.map((header) => (
              <th key={header} scope="col">{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" dir="auto">{row.title}</th>
              {row.values.map((value, i) => (
                <td key={i} data-best={(compared[i] && row.shares[i] === 1) || undefined}>
                  <span>{value}</span>
                  {row.shares[i] !== undefined && <span aria-hidden className="word-track"><span style={{ width: `${row.shares[i]! * 100}%` }} /></span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="compare-list">
        {rows.map((row) => (
          <li key={row.id}>
            <h3 dir="auto">{row.title}</h3>
            <dl>
              {row.values.map((value, i) => (
                <div key={i}>
                  <dt>{t.research.compareHeaders[i + 1]}</dt>
                  <dd data-best={(compared[i] && row.shares[i] === 1) || undefined}>{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Şeritte duran son video sayısı. */
const RECENT = 4

/** Kanal kartı: solda kim ve kaç, sağda son videoları. */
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

  const since = lastLook()
  const fresh = channel.videos.filter((v) => isNew(v, since)).length
  const { uploads, atLeast } = compareChannels([channel], Date.now())[0]!
  const followers = channel.followers?.at(-1)?.count
  const recent = channel.videos.filter((v) => !v.short).slice(0, RECENT)
  const strip = recent.length ? recent : channel.videos.slice(0, RECENT)

  return (
    <li className="channel" aria-busy={channel.checking}>
      <div className="channel-main">
        <div className="channel-head">
          <Thumb src={channel.thumb ?? channel.videos[0]?.thumb} state="done" />
          <div>
            <h3 dir="auto">{channel.title}</h3>
            <p className="watch-checked">
              {channel.checking ? t.subs.checking : channel.checkedAt ? t.subs.checked(formatAgo(channel.checkedAt, lang)) : t.subs.never}
            </p>
          </div>
          {fresh > 0 && <span className="fresh">{t.research.fresh(fresh)}</span>}
        </div>
        <Stats
          small
          items={[
            { name: t.research.home.median, value: channel.medianViews === undefined ? undefined : compact(channel.medianViews, lang) },
            { name: t.research.videos30, value: uploads === undefined ? undefined : atLeast ? t.research.atLeast(uploads) : uploads },
            { name: t.research.home.perHour, value: fastest && compact(fastest.perHour!, lang) },
            { name: t.research.followersNow, value: followers === undefined ? undefined : compact(followers, lang) }
          ]}
        />
        {channel.error && <p data-tone="error">{errorText(t, channel.error.code, 'youtube').what} {t.subs.retryNext}</p>}
        <div className="channel-actions">
          <button type="button" className="button is-small" aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url)}>
            {t.research.openReport}
          </button>
          <button type="button" className="button is-small" aria-label={`${t.subs.check}: ${channel.title}`} aria-disabled={channel.checking || undefined} onClick={() => !channel.checking && void checkWatched(channel.id)}>
            {t.subs.check}
          </button>
          <button type="button" className="text-button" aria-label={`${t.research.unwatch}: ${channel.title}`} onClick={() => unwatchChannel(channel.id, channel.title)}>
            {t.research.unwatch}
          </button>
        </div>
      </div>
      {strip.length > 0 && (
        <ul className="strip" aria-label={`${t.research.recentVideos}: ${channel.title}`}>
          {strip.map((video) => (
            <li key={video.id}>
              <button type="button" data-open={video.url} onClick={() => void runResearch(video.url, true)}>
                <Thumb src={video.thumb} state="done">
                  {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
                  <Multiple value={video.multiple} />
                </Thumb>
                <strong dir="auto">{video.title}</strong>
                <small>
                  {isNew(video, since) && <span className="fresh">{t.research.newVideo}</span>}
                  {video.views !== undefined && <span>{t.collection.views(compact(video.views, lang))}</span>}
                  {video.speeding && <span className="speeding">{t.research.speeding}</span>}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="channel-foot">
        {(renames.length > 0 || covers.length > 0) && (
          <details className="explain">
            <summary>{t.research.changes} ({renames.length + covers.length})</summary>
            {renames.map((rename) => (
              <p key={rename.key}>{t.research.renamed(rename.from, rename.to)}</p>
            ))}
            {covers.map((cover) => (
              <p key={cover.key}>{t.research.coverChanged(cover.title, formatAgo(cover.at, lang))}</p>
            ))}
          </details>
        )}
        <Followers channel={channel} />
      </div>
    </li>
  )
}

/** Son gelen liste: rapordan dönünce sayfa aynı boyda çizilsin. */
const seen: Partial<Record<string, Trend[]>> = {}

/** Alınamazsa bölüm hiç görünmez: başlangıç ekranı hata göstermez. */
function Trends() {
  const t = useT()
  const lang = useLang()
  const [trends, setTrends] = useState<Trend[]>(() => seen[lang] ?? [])

  useEffect(() => {
    let alive = true
    setTrends(seen[lang] ?? [])
    api()
      .trends()
      .then((result) => {
        if (!result.ok) return
        seen[lang] = result.value
        if (alive) setTrends(result.value)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [lang])

  if (!trends.length) return null
  return (
    <section aria-labelledby="trends-heading" className="trends">
      <h2 id="trends-heading">{t.research.trends}</h2>
      <ul>
        {trends.map((trend) => (
          <li key={trend.term}>
            <button type="button" className="word-chip" onClick={() => void runResearch(trend.term)}>{trend.term}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
