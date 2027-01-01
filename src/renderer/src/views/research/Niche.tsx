import { Copy } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { NicheChannel } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { nicheChannels, nicheCsv, viewsPerFollower, type NicheSort } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { cancelNiche, findNiche, useNiche } from '../../store/niche'
import { copyText, runResearch, saveCsv, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Select } from '../../components/controls'
import { Failed } from './Failed'
import { Fold } from './Fold'
import { Outliers } from './Outliers'

export function Niche() {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const { open, term, loading, result, error, reveal } = useNiche()
  const [field, setField] = useState(term)
  const root = useRef<HTMLDivElement>(null)
  const [sort, setSort] = useState<NicheSort>('views')
  const [small, setSmall] = useState(false)
  const channels = result ? nicheChannels(result.channels, sort, small) : []
  const shown = result && { ...result, channels }

  useEffect(() => setField(term), [term])
  useEffect(() => {
    if (!reveal) return
    useNiche.setState({ reveal: false })
    requestAnimationFrame(() => {
      root.current?.scrollIntoView({ block: 'start' })
      root.current?.querySelector('summary')?.focus({ preventScroll: true })
    })
  }, [reveal])
  useEffect(recoverFocus, [loading])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!loading) void findNiche(field)
  }

  const copy = () => {
    if (!shown) return
    void copyText(nicheCsv(shown, n.headers, lang).replace(/^\uFEFF/, ''), n.copied)
  }

  return (
    <div ref={root}>
      <Fold title={n.title} open={open} onToggle={(value) => value !== useNiche.getState().open && useNiche.setState({ open: value })}>
        <p className="hint">{n.intro}</p>
        <form className="inline-form" onSubmit={submit}>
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
        {result && (
          <>
            <p role="status">{n.basis(result.channels.length, result.branches.reduce((sum, b) => sum + b.results, 0))}</p>
            {result.partial && <p className="hint">{n.partial}</p>}
            <h4>{n.branches}</h4>
            <ul className="traces">
              {result.branches.map((b) => (
                <li key={b.term}>
                  <button type="button" className="link" onClick={() => void runResearch(b.term, true)}>{b.term}</button>
                  {b.medianViews !== undefined && <span className="hint">{n.median(compact(b.medianViews, lang))}</span>}
                  {b.recent !== undefined && <span className="hint">{n.recent(b.recent)}</span>}
                </li>
              ))}
            </ul>
            <div className="section-head">
              <h4>{n.channels}</h4>
              {channels.length > 0 && (
                <div>
                  <button type="button" className="text-button" onClick={copy}>
                    <Copy size={15} aria-hidden /> {n.copy}
                  </button>
                  <button type="button" className="text-button" onClick={() => void saveCsv(fileName(result.term), nicheCsv({ ...result, channels }, n.headers, lang))}>{t.research.csv}</button>
                </div>
              )}
            </div>
            {result.channels.length > 0 && (
              <div className="research-filters">
                <Select<NicheSort> label={t.research.sortBy} value={sort} onChange={setSort} options={(['views', 'ratio'] as const).map((value) => ({ value, label: t.research.nicheSorts[value] }))} />
                <label className="check-line">
                  <input type="checkbox" checked={small} onChange={(e) => setSmall(e.target.checked)} />
                  {t.research.smallOnly}
                </label>
              </div>
            )}
            {channels.length ? (
              <ul className="traces">
                {channels.map((channel) => (
                  <Channel key={channel.url} channel={channel} />
                ))}
              </ul>
            ) : (
              <p className="hint">{result.channels.length ? t.research.noSmall : n.none}</p>
            )}
            <Outliers niche={result} channels={channels} />
          </>
        )}
      </Fold>
    </div>
  )
}

function Channel({ channel }: { channel: NicheChannel }) {
  const t = useT()
  const lang = useLang()
  const n = t.research.niche
  const watched = useStore((s) => s.watched.some((w) => w.url === channel.url))
  const best = channel.videos[0]
  const ratio = viewsPerFollower(channel)
  return (
    <li>
      <strong dir="auto">{channel.title}</strong>
      <span className="hint">{n.seen(channel.videos.length)}</span>
      {channel.medianViews > 0 && <span className="hint">{n.median(compact(channel.medianViews, lang))}</span>}
      {ratio !== undefined && ratio > 0 && <span className="hint">{t.research.perFollower(multipleNumber(ratio, lang))}</span>}
      {best && (
        <p className="traces-line">
          {n.best}{' '}
          <button type="button" className="link" onClick={() => void runResearch(best.url, true)}>
            <bdi>{best.title}</bdi>
          </button>
        </p>
      )}
      <div className="research-actions traces-line">
        <button type="button" className="button is-small" aria-label={`${t.research.openReport}: ${channel.title}`} onClick={() => void runResearch(channel.url, true)}>{t.research.openReport}</button>
        <button type="button" className="text-button" aria-label={`${t.research.watch}: ${channel.title}`} aria-disabled={watched || undefined} onClick={() => !watched && void watchChannel(channel.url)}>
          {watched ? n.watched : t.research.watch}
        </button>
      </div>
    </li>
  )
}
