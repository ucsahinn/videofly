import { Check, Copy, Search, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, type FormEvent } from 'react'
import { create } from 'zustand'
import type { NicheChannel, NicheResearch, ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { nicheChannels, nicheCsv, viewsPerFollower, type NicheSort } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { entryChecks, underFollowers, type EntryCheck } from '../../lib/niche'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { useKept } from '../../lib/kept'
import { cancelNiche, findNiche, useNiche } from '../../store/niche'
import { copyText, runResearch, saveCsv, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Thumb } from '../../components/Thumb'
import { Failed } from './Failed'
import { Fold } from './Fold'
import { Outliers, useOutlierVideos } from './Outliers'
import { Multiple } from './parts'
import { Stats } from './Stats'
import { Chips, Examples, StartCards, ToolHead } from './ToolParts'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import './niche.css'

type View = 'channels' | 'outliers' | 'terms'

/** İncele'den dönünce görünüm, sıralama ve süzgeç yerinde kalsın. limit 0: her büyüklük. */
const useNicheView = create<{ view: View; sort: NicheSort; limit: number }>(() => ({ view: 'channels', sort: 'views', limit: 0 }))

const LIMITS = [0, 1_000, 10_000, 100_000]
/** Bir kanal satırında yan yana duran en çok video. */
const STRIP = 4

/** flat: kendi ekranındaysa katlanmaz. */
export function Niche({ flat }: { flat?: boolean }) {
  const t = useT()
  const n = t.research.niche
  const { open, term, loading, result, error, reveal } = useNiche()
  const [field, setField] = useKept('niche-field', term)
  const root = useRef<HTMLDivElement>(null)

  // Yalnız arama başka yerden başlatılınca; geri dönünce yarım kalan yazı silinmesin.
  const shownTerm = useRef(term)
  useEffect(() => {
    if (shownTerm.current !== term) setField(term)
    shownTerm.current = term
  }, [term])
  useEffect(() => {
    if (!reveal) return
    useNiche.setState({ reveal: false })
    // Kendi ekranındayken görünür yere getirmek ve odak başlangıç sayfasının işidir.
    if (flat) return
    requestAnimationFrame(() => {
      root.current?.scrollIntoView({ block: 'start' })
      root.current?.querySelector('summary')?.focus({ preventScroll: true })
    })
  }, [reveal, flat])
  useEffect(recoverFocus, [loading])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!loading) void findNiche(field)
  }

  const content = (
    <>
      <form className="research-form tool-bar niche-form" onSubmit={submit}>
        <Search size={20} aria-hidden />
        <input className="input" type="text" maxLength={200} value={field} aria-label={n.field} placeholder={n.placeholder} autoComplete="off" onChange={(e) => setField(e.target.value)} />
        <button type="submit" className="button is-primary" disabled={!field.trim()} aria-disabled={loading || undefined}>{n.go}</button>
      </form>
      {!result && !loading && <Examples label={n.examplesLabel} items={n.examples} onPick={(example) => void findNiche(example)} />}
      {loading && (
        <div className="research-loading">
          <p role="status">{n.loading(term)}</p>
          <button type="button" className="button is-small" onClick={cancelNiche}>{t.confirm.cancel}</button>
        </div>
      )}
      {error && <Failed code={error} retry={() => void findNiche(term)} />}
      {!result && !loading && !error && (
        <StartCards
          items={[
            { ...n.start.channels, visual: <>{[0, 1, 2].map((i) => <span key={i} className="sk-row"><span className="sk-dot" /><span className="sk-line is-short" /><span className="sk-line" /></span>)}</> },
            { ...n.start.outliers, visual: <span className="sk-row">{['8×', '3×', '2×'].map((k) => <span key={k} className="sk-cover"><b>{k}</b></span>)}</span> },
            { ...n.start.checks, visual: <>{[true, true, false].map((ok, i) => <span key={i} className="sk-row">{ok ? <Check size={16} className="is-ok" /> : <TriangleAlert size={16} className="is-warn" />}<span className="sk-line" /><span className="sk-line is-short" /></span>)}</> }
          ]}
        />
      )}
      {result && <Results result={result} />}
    </>
  )

  return (
    <div ref={root} className="niche">
      {flat ? (
        <section className="tool-page" aria-labelledby="niche-heading">
          <ToolHead id="niche-heading" title={n.title} lead={n.intro} />
          {content}
        </section>
      ) : (
        <Fold title={n.title} open={open} onToggle={(value) => value !== useNiche.getState().open && useNiche.setState({ open: value })}>
          <p className="hint">{n.intro}</p>
          {content}
        </Fold>
      )}
    </div>
  )
}

/** Yeni başlayana açık mı: her satır bir olgu ve eşiği. Toplam puan yoktur. */
function Entry({ checks }: { checks: EntryCheck[] }) {
  const t = useT()
  const lang = useLang()
  const e = t.research.niche.entry
  const views = (value: number) => compact(value, lang)
  const read = (c: EntryCheck): [value: string, text: string] => {
    switch (c.id) {
      case 'small':
        return [`${c.small}/${c.known}`, e.small.text(c.small, c.known)]
      case 'smallViews':
        return [views(c.small), e.smallViews.text(views(c.small), views(c.large))]
      case 'fresh':
        return [`${c.fresh}/${c.dated}`, e.fresh.text(c.fresh, c.dated)]
      case 'top':
        return [e.percent(c.share), e.top.text(c.title, c.share)]
    }
  }
  if (!checks.length) return null
  return (
    <div className="panel niche-entry">
      <h3>{e.title}</h3>
      <p className="panel-lead">{e.note}</p>
      <ul>
        {checks.map((check) => {
          const [value, text] = read(check)
          const Icon = check.good ? Check : TriangleAlert
          return (
            <li key={check.id}>
              <p className="niche-entry-name">
                <Icon size={16} className={check.good ? 'is-ok' : 'is-warn'} aria-label={check.good ? e.good : e.watch} role="img" />
                {e[check.id].name}
              </p>
              <strong>{value}</strong>
              <p dir="auto">{text}</p>
              <p className="niche-entry-rule">{e[check.id].rule}</p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Results({ result }: { result: NicheResearch }) {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const { view, sort, limit } = useNicheView()
  const channels = underFollowers(nicheChannels(result.channels, sort, false), limit)
  const listed = { ...result, channels }
  const outliers = useOutlierVideos(result)
  const checks = entryChecks(result.channels, Date.now())
  const most = Math.max(0, ...result.branches.map((b) => b.medianViews ?? 0))

  return (
    <>
      <p className="niche-basis" role="status">{n.basis(result.channels.length, result.branches.reduce((sum, b) => sum + b.results, 0))}</p>
      {result.partial && <p className="hint">{n.partial}</p>}
      <Entry checks={checks} />
      <ViewSwitch<View>
        label={n.views}
        views={[
          { key: 'channels', name: `${n.channels} (${result.channels.length})` },
          { key: 'outliers', name: t.research.outliers.title },
          { key: 'terms', name: n.branches }
        ]}
        value={view}
        onChange={(next) => useNicheView.setState({ view: next })}
      />
      {view !== 'terms' && result.channels.length > 0 && (
        <div className="niche-filters">
          <Chips shown label={n.subsFilter} value={limit} onChange={(next) => useNicheView.setState({ limit: next })} options={LIMITS.map((value) => ({ value, label: value ? n.subsUnder(compact(value, lang)) : n.subsAll }))} />
          {view === 'channels' && (
            <Chips<NicheSort> shown label={t.research.sortBy} value={sort} onChange={(next) => useNicheView.setState({ sort: next })} options={(['views', 'ratio'] as const).map((value) => ({ value, label: t.research.nicheSorts[value] }))} />
          )}
        </div>
      )}
      <ViewPanel shown={view === 'outliers'}>
        <Outliers niche={result} channels={channels} />
      </ViewPanel>
      <ViewPanel shown={view === 'channels'}>
        {channels.length ? (
          <>
            <div className="niche-count">
              <p>{n.count(channels.length)}</p>
              <button type="button" className="button is-small" onClick={() => void copyText(nicheCsv(listed, n.headers, lang).replace(/^\uFEFF/, ''), n.copied)}>
                <Copy size={15} aria-hidden /> {n.copy}
              </button>
              <button type="button" className="button is-small" onClick={() => void saveCsv(fileName(result.term), nicheCsv(listed, n.headers, lang))}>{t.research.csv}</button>
            </div>
            <ul className="niche-channels">
              {channels.map((channel) => (
                <Channel key={channel.url} channel={channel} outliers={outliers.filter((v) => v.channelUrl === channel.url)} />
              ))}
            </ul>
          </>
        ) : (
          <p className="nothing">{result.channels.length ? n.noUnder : n.none}</p>
        )}
      </ViewPanel>
      <ViewPanel shown={view === 'terms'}>
        <table className="niche-terms">
          <thead>
            <tr>
              <th scope="col">{n.term}</th>
              <th scope="col">{n.termMedian}</th>
              <th scope="col">{n.termRecent}</th>
            </tr>
          </thead>
          <tbody>
            {result.branches.map((b) => (
              <tr key={b.term}>
                <th scope="row">
                  <button type="button" className="link" data-open={`term:${b.term}`} onClick={() => void runResearch(b.term, true)}>{b.term}</button>
                </th>
                {/* Bilinmeyen değer yazılmaz. */}
                <td data-name={n.termMedian}>
                  {b.medianViews !== undefined && (
                    <>
                      {compact(b.medianViews, lang)}
                      <span className="niche-meter" aria-hidden><span style={{ width: `${most ? (b.medianViews / most) * 100 : 0}%` }} /></span>
                    </>
                  )}
                </td>
                <td data-name={n.termRecent}>{b.recent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ViewPanel>
    </>
  )
}

/** Patlayanlar getirildiyse önce onlar; kalan yer aramada görülen videolarla dolar. */
function strip(channel: NicheChannel, outliers: ResearchVideo[]): ResearchVideo[] {
  const all = [...[...outliers].sort((a, b) => (b.multiple ?? 0) - (a.multiple ?? 0)), ...channel.videos]
  return [...new Map(all.reverse().map((v) => [v.id, v])).values()].reverse().slice(0, STRIP)
}

function Channel({ channel, outliers }: { channel: NicheChannel; outliers: ResearchVideo[] }) {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const watched = useStore((s) => s.watched.some((w) => w.url === channel.url))
  const ratio = viewsPerFollower(channel)
  const videos = strip(channel, outliers)
  return (
    <li>
      <div className="niche-who">
        <div className="niche-head">
          <span className="niche-avatar" aria-hidden>{[...channel.title][0]}</span>
          <h3 dir="auto">{channel.title}</h3>
        </div>
        <Stats
          small
          items={[
            { name: n.statSubs, value: channel.followers === undefined ? undefined : compact(channel.followers, lang) },
            { name: n.statMedian, value: channel.medianViews > 0 ? compact(channel.medianViews, lang) : undefined },
            { name: n.statRatio, value: ratio !== undefined && ratio > 0 ? multipleNumber(ratio, lang) : undefined },
            { name: n.statSeen, value: channel.videos.length }
          ]}
        />
        <div className="niche-actions">
          <button type="button" className="button is-small" data-open={channel.url} aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url, true)}>{t.research.openReport}</button>
          <button type="button" className="button is-small" aria-label={`${t.research.watch}: ${channel.title}`} aria-disabled={watched || undefined} onClick={() => !watched && void watchChannel(channel.url)}>
            {watched ? n.watched : t.research.watch}
          </button>
        </div>
      </div>
      {videos.length > 0 && (
        <ul className="niche-covers">
          {videos.map((video) => {
            const inspect = () => void runResearch(video.url, true)
            return (
              <li key={video.id}>
                {/* Başlık aynı yere gider; kapak klavyede ikinci bir durak olmasın. */}
                <div className="cover-open" onClick={inspect}>
                  <Thumb src={video.thumb} state="done">
                    <Multiple value={video.multiple} />
                  </Thumb>
                </div>
                <button type="button" data-open={video.url} onClick={inspect}>
                  <bdi>{video.title}</bdi>
                </button>
                {video.views !== undefined && <p>{t.collection.views(compact(video.views, lang))}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}
