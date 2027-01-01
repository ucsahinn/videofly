import { Copy } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { create } from 'zustand'
import type { NicheChannel, NicheResearch } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { nicheChannels, nicheCsv, viewsPerFollower, type NicheSort } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { cancelNiche, findNiche, useNiche } from '../../store/niche'
import { copyText, runResearch, saveCsv, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { Failed } from './Failed'
import { Fold } from './Fold'
import { Outliers } from './Outliers'
import { Stats } from './Stats'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import './niche.css'

type View = 'outliers' | 'channels' | 'terms'

/** İncele'den dönünce görünüm, sıralama ve süzgeç yerinde kalsın. */
const useNicheView = create<{ view: View; sort: NicheSort; small: boolean }>(() => ({ view: 'outliers', sort: 'views', small: false }))

/** flat: kendi ekranındaysa katlanmaz. */
export function Niche({ flat }: { flat?: boolean }) {
  const t = useT()
  const n = t.research.niche
  const { open, term, loading, result, error, reveal } = useNiche()
  const [field, setField] = useState(term)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => setField(term), [term])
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
      <p className="hint">{n.intro}</p>
      <form className="inline-form niche-form" onSubmit={submit}>
        <input className="input" type="text" maxLength={200} value={field} aria-label={n.field} placeholder={n.field} autoComplete="off" onChange={(e) => setField(e.target.value)} />
        <button type="submit" className="button" disabled={!field.trim()} aria-disabled={loading || undefined}>{n.go}</button>
      </form>
      {loading && (
        <div className="research-loading">
          <p role="status">{n.loading(term)}</p>
          <button type="button" className="button is-small" onClick={cancelNiche}>{t.confirm.cancel}</button>
        </div>
      )}
      {error && <Failed code={error} retry={() => void findNiche(term)} />}
      {result && <Results result={result} />}
    </>
  )

  return (
    <div ref={root} className="niche">
      {flat ? (
        <section aria-labelledby="niche-heading">
          <h2 id="niche-heading" tabIndex={-1}>{n.title}</h2>
          {content}
        </section>
      ) : (
        <Fold title={n.title} open={open} onToggle={(value) => value !== useNiche.getState().open && useNiche.setState({ open: value })}>
          {content}
        </Fold>
      )}
    </div>
  )
}

function Results({ result }: { result: NicheResearch }) {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const { view, sort, small } = useNicheView()
  const channels = nicheChannels(result.channels, sort, small)
  const listed = { ...result, channels }

  return (
    <>
      <p role="status">{n.basis(result.channels.length, result.branches.reduce((sum, b) => sum + b.results, 0))}</p>
      {result.partial && <p className="hint">{n.partial}</p>}
      <ViewSwitch<View>
        label={n.views}
        views={[
          { key: 'outliers', name: t.research.outliers.title },
          { key: 'channels', name: `${n.channels} (${result.channels.length})` },
          { key: 'terms', name: n.branches }
        ]}
        value={view}
        onChange={(next) => useNicheView.setState({ view: next })}
      />
      <ViewPanel shown={view === 'outliers'}>
        <Outliers niche={result} channels={channels} />
      </ViewPanel>
      <ViewPanel shown={view === 'channels'}>
        {result.channels.length > 0 && (
          <div className="list-tools">
            <Select<NicheSort> label={t.research.sortBy} value={sort} onChange={(next) => useNicheView.setState({ sort: next })} options={(['views', 'ratio'] as const).map((value) => ({ value, label: t.research.nicheSorts[value] }))} />
            <label className="check-line">
              <input type="checkbox" checked={small} onChange={(e) => useNicheView.setState({ small: e.target.checked })} />
              {t.research.smallOnly}
            </label>
            {channels.length > 0 && (
              <>
                <button type="button" className="button is-small" onClick={() => void copyText(nicheCsv(listed, n.headers, lang).replace(/^\uFEFF/, ''), n.copied)}>
                  <Copy size={15} aria-hidden /> {n.copy}
                </button>
                <button type="button" className="button is-small" onClick={() => void saveCsv(fileName(result.term), nicheCsv(listed, n.headers, lang))}>{t.research.csv}</button>
              </>
            )}
          </div>
        )}
        {channels.length ? (
          <ul className="niche-channels">
            {channels.map((channel) => (
              <Channel key={channel.url} channel={channel} />
            ))}
          </ul>
        ) : (
          <p className="nothing">{result.channels.length ? t.research.noSmall : n.none}</p>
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
                <td data-name={n.termMedian}>{b.medianViews !== undefined && compact(b.medianViews, lang)}</td>
                <td data-name={n.termRecent}>{b.recent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ViewPanel>
    </>
  )
}

function Channel({ channel }: { channel: NicheChannel }) {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const watched = useStore((s) => s.watched.some((w) => w.url === channel.url))
  const ratio = viewsPerFollower(channel)
  return (
    <li>
      <div className="niche-head">
        <h3 dir="auto">{channel.title}</h3>
        <div>
          <button type="button" className="button is-small" data-open={channel.url} aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url, true)}>{t.research.openReport}</button>
          <button type="button" className="text-button" aria-label={`${t.research.watch}: ${channel.title}`} aria-disabled={watched || undefined} onClick={() => !watched && void watchChannel(channel.url)}>
            {watched ? n.watched : t.research.watch}
          </button>
        </div>
      </div>
      <Stats
        small
        items={[
          { name: n.statMedian, value: channel.medianViews > 0 ? compact(channel.medianViews, lang) : undefined },
          { name: n.statRatio, value: ratio !== undefined && ratio > 0 ? multipleNumber(ratio, lang) : undefined },
          { name: n.statSeen, value: channel.videos.length }
        ]}
      />
      {channel.videos.length > 0 && (
        <ul className="niche-covers">
          {channel.videos.slice(0, 4).map((video) => {
            const inspect = () => void runResearch(video.url, true)
            return (
              <li key={video.id}>
                {/* Başlık aynı yere gider; kapak klavyede ikinci bir durak olmasın. */}
                <div className="cover-open" onClick={inspect}>
                  <Thumb src={video.thumb} state="done" />
                </div>
                <button type="button" data-open={video.url} onClick={inspect}>
                  <bdi>{video.title}</bdi>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}
