import { Check, Copy, Search, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useRef, type FormEvent } from 'react'
import type { NicheChannel, NicheResearch, ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { map } from '../../i18n/map'
import { nicheChannels, nicheCsv, viewsPerFollower, type NicheSort } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { parseCount } from '../../lib/followers'
import { applyFilters, blockers, channelFilters, entryChecks, lastSeenUpload, type ChannelFilterKey, type EntryCheck } from '../../lib/niche'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { useKept } from '../../lib/kept'
import { cancelNiche, findNiche, useNiche, useNicheView, type Limit, type NicheViewKey } from '../../store/niche'
import { copyText, runResearch, saveCsv, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Thumb } from '../../components/Thumb'
import { Failed } from './Failed'
import { Arrive } from './motion'
import { Waiting } from './Waiting'
import { Fold } from './Fold'
import { Blocked, Place, TopicMap } from './NicheMap'
import { Outliers, useOutlierChannels, useOutlierVideos } from './Outliers'
import { Multiple } from './parts'
import { Stats } from './Stats'
import { Chips, Examples, StartCards, ToolHead } from './ToolParts'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import './niche.css'

const LIMITS: Limit[] = ['minSubs', 'maxSubs', 'minViews']
const PRESETS = ['', '1000', '10000', '100000']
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
  const [shownTerm, setShownTerm] = useKept('niche-shown', term)
  useEffect(() => {
    if (shownTerm !== term) setField(term)
    setShownTerm(term)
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

  // Aynı arama sürerken yeniden başlatılmaz; yeni konu süren aramanın yerini alır.
  const same = loading && field.trim() === term
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!same) void findNiche(field)
  }

  const content = (
    <>
      <form className="research-form tool-bar niche-form" onSubmit={submit}>
        <Search size={20} aria-hidden />
        <input className="input" type="text" maxLength={200} value={field} aria-label={n.field} placeholder={n.placeholder} autoComplete="off" onChange={(e) => setField(e.target.value)} />
        <button type="submit" className="button is-primary" disabled={!field.trim()} aria-disabled={same || undefined}>{n.go}</button>
      </form>
      {!result && !loading && <Examples label={n.examplesLabel} items={n.examples} onPick={(example) => void findNiche(example)} />}
      {loading && (
        <div className="research-loading">
          <p role="status">{n.loading(term)}</p>
          <button type="button" className="button is-small" onClick={cancelNiche}>{t.confirm.cancel}</button>
          <Waiting key={term} shape="niche" />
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
      {result && <Arrive report={result}><Results result={result} /></Arrive>}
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
  const m = map[lang]
  const f = t.finds.niche
  const { view, sort, minSubs, maxSubs, minViews, lastDays, perWeek } = useNicheView()
  const drafts = { minSubs, maxSubs, minViews }
  // Okunamayan yazı sınır sayılmaz; alanın altında söylenir.
  const limit = (text: string) => {
    const value = parseCount(text)
    return Number.isNaN(value) ? undefined : value
  }
  const limits = { minSubs: limit(minSubs), maxSubs: limit(maxSubs), minViews: limit(minViews) }
  // Verisi olmayan süzgeç ne görünür ne de uygulanır.
  const rates = new Map((useOutlierChannels(result) ?? []).flatMap((c) => (c.perWeek === undefined ? [] : [[c.url, c.perWeek] as const])))
  const hasDates = result.channels.some((c) => lastSeenUpload(c) !== undefined)
  const filters = channelFilters({ ...limits, lastDays: hasDates ? lastDays : 0, perWeek: rates.size ? perWeek : 0 }, rates, Date.now())
  const sorted = nicheChannels(result.channels, sort, false)
  const channels = applyFilters(sorted, filters)
  const filterName = (key: ChannelFilterKey): string => {
    switch (key) {
      case 'minSubs':
        return f.chipMin(compact(limits.minSubs!, lang))
      case 'maxSubs':
        return f.chipMax(compact(limits.maxSubs!, lang))
      case 'minViews':
        return f.chipViews(compact(limits.minViews!, lang))
      case 'lastDays':
        return m.lastChip(lastDays)
      case 'perWeek':
        return m.weekChip(perWeek)
    }
  }
  const clear = (keys: ChannelFilterKey[]) => {
    useNicheView.setState(Object.fromEntries(keys.map((key) => [key, key === 'lastDays' || key === 'perWeek' ? 0 : ''])))
    recoverFocus()
  }
  const blocked = result.channels.length > 0 && !channels.length && (
    <Blocked
      found={blockers(sorted, filters).map(({ key, back }) => ({ name: filterName(key), back: m.channelsBack(back), remove: () => clear([key]) }))}
      clearAll={() => clear(filters.map((x) => x.key))}
    />
  )
  const listed = { ...result, channels }
  const outliers = useOutlierVideos(result)
  const checks = entryChecks(result.channels, Date.now())
  const most = Math.max(0, ...result.branches.map((b) => b.medianViews ?? 0))

  // Sıra ve sözcük görünümleri bütün nişe bakar; kanal süzgeci onlarda yoktur.
  const filtered = view !== 'terms' && view !== 'place' && result.channels.length > 0

  return (
    <>
      <p className="niche-basis" role="status">{n.basis(result.channels.length, result.branches.reduce((sum, b) => sum + b.results, 0))}</p>
      {result.partial && <p className="hint">{n.partial}</p>}
      <Entry checks={checks} />
      <ViewSwitch<NicheViewKey>
        label={n.views}
        views={[
          { key: 'channels', name: `${n.channels} (${result.channels.length})` },
          { key: 'map', name: m.view },
          { key: 'place', name: m.placeView },
          { key: 'outliers', name: t.research.outliers.title },
          { key: 'terms', name: n.branches }
        ]}
        value={view}
        onChange={(next) => useNicheView.setState({ view: next })}
      />
      {filtered && (
        <div className="niche-filters">
          <Chips shown label={t.finds.niche.presets} value={maxSubs} onChange={(next) => useNicheView.setState({ maxSubs: next })} options={PRESETS.map((value) => ({ value, label: value ? t.finds.niche.upTo(compact(Number(value), lang)) : t.finds.niche.all }))} />
          {view === 'channels' && (
            <Chips<NicheSort> shown label={t.research.sortBy} value={sort} onChange={(next) => useNicheView.setState({ sort: next })} options={(['views', 'ratio'] as const).map((value) => ({ value, label: t.research.nicheSorts[value] }))} />
          )}
        </div>
      )}
      {filtered && (hasDates || rates.size > 0) && (
        <div className="niche-filters is-more">
          {hasDates && (
            <Chips shown label={m.lastUpload} value={lastDays} onChange={(next) => useNicheView.setState({ lastDays: next })} options={[0, 7, 30, 90].map((value) => ({ value, label: value ? m.days(value) : m.anyTime }))} />
          )}
          {rates.size > 0 && (
            <Chips shown label={m.perWeek} value={perWeek} onChange={(next) => useNicheView.setState({ perWeek: next })} options={[0, 1, 2, 3].map((value) => ({ value, label: value ? m.atLeast(value) : m.anyTime }))} />
          )}
        </div>
      )}
      {filtered && rates.size > 0 && <p className="hint">{m.perWeekNote}</p>}
      {filtered && <Limits drafts={drafts} limits={limits} />}
      <ViewPanel shown={view === 'outliers'}>
        <Outliers niche={result} channels={channels} empty={blocked} />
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
          blocked || <p className="nothing">{n.none}</p>
        )}
      </ViewPanel>
      <ViewPanel shown={view === 'map'}>
        {view === 'map' && (channels.length ? <TopicMap result={result} channels={channels} /> : blocked || <p className="nothing">{n.none}</p>)}
      </ViewPanel>
      <ViewPanel shown={view === 'place'}>
        <Place result={result} />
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

/** Abone ve ortanca izlenme sınırları; etkin olanlar kaldırılabilir çiptir. */
function Limits({ drafts, limits }: { drafts: Record<Limit, string>; limits: Partial<Record<Limit, number>> }) {
  const t = useT()
  const lang = useLang()
  const f = t.finds.niche
  const id = useId()
  const crossed = limits.minSubs !== undefined && limits.maxSubs !== undefined && limits.minSubs > limits.maxSubs
  const chip: Record<Limit, (v: string) => string> = { minSubs: f.chipMin, maxSubs: f.chipMax, minViews: f.chipViews }
  const active = LIMITS.flatMap((key) => (limits[key] === undefined ? [] : [{ key, name: chip[key](compact(limits[key], lang)) }]))
  return (
    <div className="niche-limits">
      {LIMITS.map((key) => {
        const bad = Number.isNaN(parseCount(drafts[key]))
        return (
          <div key={key} className="niche-limit">
            <label htmlFor={`${id}-${key}`}>{f[key]}</label>
            <input
              id={`${id}-${key}`}
              className="input"
              type="text"
              inputMode="numeric"
              maxLength={15}
              autoComplete="off"
              value={drafts[key]}
              aria-invalid={bad || undefined}
              aria-describedby={bad ? `${id}-${key}-bad` : undefined}
              onChange={(event) => useNicheView.setState({ [key]: event.target.value })}
            />
            {bad && <small id={`${id}-${key}-bad`}>{f.bad}</small>}
          </div>
        )
      })}
      {active.length > 0 && (
        <ul className="niche-active" aria-label={f.active}>
          {active.map(({ key, name }) => (
            <li key={key}>
              <button
                type="button"
                className="chip"
                aria-label={f.remove(name)}
                onClick={() => {
                  useNicheView.setState({ [key]: '' })
                  // Çip kalkar; odak ait olduğu alana geçer.
                  document.getElementById(`${id}-${key}`)?.focus()
                }}
              >
                {name} <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {crossed && <p role="alert">{f.crossed}</p>}
    </div>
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
  const f = t.finds.niche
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
        <div className="niche-actions">
          <button type="button" className="button is-small" data-open={channel.url} aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url, true)}>{t.research.openReport}</button>
          <button type="button" className="button is-small" aria-label={`${t.research.watch}: ${channel.title}`} aria-disabled={watched || undefined} onClick={() => !watched && void watchChannel(channel.url)}>
            {watched ? n.watched : t.research.watch}
          </button>
        </div>
      </div>
      <Stats
        small
        items={[
          { name: f.subs, value: channel.followers === undefined ? undefined : compact(channel.followers, lang) },
          { name: f.median, value: channel.medianViews > 0 ? compact(channel.medianViews, lang) : undefined },
          { name: f.seen, value: channel.videos.length },
          { name: f.ratio, value: ratio !== undefined && ratio > 0 ? multipleNumber(ratio, lang) : undefined }
        ]}
      />
      {videos.length > 0 && (
        <ul className="niche-covers" aria-label={f.videos(channel.title)}>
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
                {video.views !== undefined && (
                  <p>
                    <span>{t.collection.views(compact(video.views, lang))}</span>
                    {!!video.multiple && <span>{t.research.usual(compact(video.views / video.multiple, lang))}</span>}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}
