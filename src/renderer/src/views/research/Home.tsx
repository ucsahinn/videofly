import { RankPanel } from './Tracks'
import { Saved } from './Saved'
import { RefreshCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { Idea, Trend, WatchedChannel } from '@shared/types'
import { api } from '../../api'
import { Thumb } from '../../components/Thumb'
import { errorText, useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { breakouts, compareChannels } from '../../lib/discover'
import { formatAgo } from '../../lib/format'
import { compact } from '../../lib/research'
import { findPlace, placeKeys } from '../../lib/place'
import { checkWatched, home, openTool, runResearch, setTool, unwatchChannel, useTool, type Tool } from '../../store/research'
import { useStore } from '../../store/store'
import { Followers } from './Followers'
import { CoverWall } from './CoverWall'
import { Explain } from './parts'
import { Niche } from './Niche'
import { Preflight } from './Preflight'
import { Studio } from './Studio'
import { Stats } from './Stats'
import { TitleTrial } from './TitleTrial'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import './home.css'

const TOOLS: Tool[] = ['feed', 'niche', 'preflight', 'trial', 'studio', 'ranks']

const FOCUSABLE = 'button, a[href], input, select, textarea, summary, [tabindex]'

export function Home() {
  const t = useT()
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
      root.current?.querySelector(':scope > .view-switch')?.scrollIntoView({ block: 'start' })
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
      }
      target.focus({ preventScroll: true })
    })
  }, [asked])

  const panels: Record<Tool, ReactElement> = {
    feed: <Feed watched={watched} ideas={ideas} />,
    niche: <Niche flat />,
    preflight: <Preflight flat />,
    trial: <TitleTrial flat />,
    studio: <Studio />,
    ranks: <RankPanel />
  }

  return (
    <div ref={root} className="home">
      <p className="hint">{t.research.tiktokHint}</p>
      <ViewSwitch label={t.research.home.label} views={TOOLS.map((key) => ({ key, name: t.research.home.tools[key] }))} value={tool} onChange={setTool} />
      {TOOLS.map((key) => (
        <ViewPanel key={key} shown={key === tool}>{panels[key]}</ViewPanel>
      ))}
    </div>
  )
}

function Feed({ watched, ideas }: { watched: WatchedChannel[]; ideas: Idea[] }) {
  const t = useT()
  return (
    <div className="feed">
      <Breakouts watched={watched} />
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
    </div>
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
        <CoverWall videos={videos} />
      ) : (
        <>
          <p className="nothing">{watched.length ? t.research.noBreakouts : t.research.noWatched}</p>
          {!watched.length && (
            <button type="button" className="button is-small" onClick={() => openTool('niche')}>{t.research.home.openNiche}</button>
          )}
        </>
      )}
    </section>
  )
}

function Comparison({ watched }: { watched: WatchedChannel[] }) {
  const t = useT()
  const lang = useLang()
  const count = (value: number | undefined) => (value === undefined ? t.research.unknown : compact(value, lang))
  const rows = compareChannels(watched, Date.now()).map((row) => ({
    id: row.id,
    title: row.title,
    values: [count(row.median), row.uploads === undefined ? t.research.unknown : row.atLeast ? t.research.atLeast(row.uploads) : row.uploads, count(row.perHour)]
  }))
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
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" dir="auto">{row.title}</th>
              {row.values.map((value, i) => (
                <td key={i}>{value}</td>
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
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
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
    <li className="feed-row" aria-busy={channel.checking}>
      <Thumb src={channel.thumb ?? channel.videos[0]?.thumb} state="done" />
      <div className="watch-body">
        <h3 dir="auto">{channel.title}</h3>
        <Stats
          small
          items={[
            { name: t.research.home.median, value: channel.medianViews === undefined ? undefined : compact(channel.medianViews, lang) },
            { name: t.research.home.perHour, value: fastest && compact(fastest.perHour!, lang) }
          ]}
        />
        {fastest && (
          <p>
            {t.research.home.fastest}{' '}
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
        <Followers channel={channel} />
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
