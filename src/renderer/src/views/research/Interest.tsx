import { useEffect, useState, type FormEvent } from 'react'
import type { ErrorCode, InterestPeriod, KeywordInterest } from '@shared/types'
import { api } from '../../api'
import { Select } from '../../components/controls'
import { useLang, useT } from '../../i18n'
import { recall, remember, running, track } from '../../lib/research'
import { compareSummary, compareTerms, interestDirection } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { runResearch } from '../../store/research'
import { CompareChart } from './CompareChart'
import { Failed } from './Failed'
import { LineChart } from './LineChart'

type Reply<T> = { status: 'loading' } | { status: 'done'; value: T } | { status: 'error'; code: ErrorCode }
type Comparison = { terms: string[]; points: { at: number; values: number[] }[] | null }

const PERIODS: InterestPeriod[] = ['7d', '1m', '3m', '12m', '5y']

/** Yanıtlar anahtarıyla tutulur: dönem ya da bölge değişince geri dönülen yer yeniden istenmez. */
function useReplies<T>(report: object, name: string) {
  const saved = () => recall<Record<string, Reply<T>>>(report, name) ?? {}
  const [replies, setReplies] = useState<Record<string, Reply<T>>>(() => ({
    ...saved(),
    ...Object.fromEntries([...running(report, name).keys()].map((key): [string, Reply<T>] => [key, { status: 'loading' }]))
  }))
  const put = (key: string, next: Reply<T>) => setReplies((old) => ({ ...old, [key]: next }))
  useEffect(() => {
    // Ekrandan ayrılıp dönülünce süren isteğin yanıtı da gelsin.
    for (const [key, pending] of running(report, name)) void (pending as Promise<Reply<T>>).then((reply) => put(key, reply))
  }, [report, name])
  const load = async (key: string, request: () => Promise<{ ok: true; value: T } | { ok: false; error: { code: ErrorCode } }>) => {
    put(key, { status: 'loading' })
    recoverFocus()
    const reply = await track(report, name, key, async (): Promise<Reply<T>> => {
      const result = await request().catch(() => ({ ok: false as const, error: { code: 'unknown' as const } }))
      if (!result.ok) return { status: 'error', code: result.error.code }
      // Ekran bu arada kapandıysa da yanıt rapora yazılır.
      remember(report, name, { ...recall<object>(report, name), [key]: { status: 'done', value: result.value } })
      return { status: 'done', value: result.value }
    })
    put(key, reply)
    recoverFocus()
  }
  return [replies, load] as const
}

export function Interest({ report }: { report: { term: string } }) {
  const { term } = report
  const t = useT()
  const lang = useLang()
  const w = t.research.interest
  const r = t.research.rivals
  const [geo, setGeo] = useState<'' | 'TR'>(lang === 'tr' ? 'TR' : '')
  const [period, setPeriod] = useState<InterestPeriod>('12m')
  const [replies, loadOne] = useReplies<KeywordInterest | null>(report, 'interest')
  const key = `${geo} ${period}`
  const reply = replies[key]
  const load = () => void loadOne(key, () => api().keywordInterest(term, geo, period))

  const value = reply?.status === 'done' ? reply.value : null
  // Yön cümlesi son 4 haftayı 12 ayla karşılaştırır: kısa dönemde anlamı yoktur.
  const direction = value && (period === '12m' || period === '5y') ? interestDirection(value.points) : undefined
  const date = useDate(period)
  const rising = value?.rising ?? []
  const related = (value?.related ?? []).filter((item) => !rising.includes(item))
  const words = (heading: string, items: string[]) =>
    items.length > 0 && (
      <>
        <h4>{heading}</h4>
        <ul className="chips">
          {items.map((item) => (
            <li key={item}>
              <button type="button" className="chip" onClick={() => void runResearch(item, true)}>{item}</button>
            </li>
          ))}
        </ul>
      </>
    )

  return (
    <section className="interest" aria-labelledby="interest-heading">
    <div className="panel">
      <h3 id="interest-heading">{w.title}</h3>
      <p className="panel-lead">{w.note}</p>
      <div className="research-filters">
        <fieldset className="segmented">
          <legend className="sr-only">{w.region}</legend>
          {([['', w.world], ['TR', w.turkey]] as const).map(([id, name]) => (
            <label key={id}>
              <input type="radio" name="interest-geo" checked={geo === id} onChange={() => setGeo(id)} />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
        <Select<InterestPeriod> label={r.period} value={period} onChange={setPeriod} options={PERIODS.map((id) => ({ value: id, label: r.periods[id] }))} />
      </div>
      {!reply && <button type="button" className="button is-small" onClick={load}>{w.show}</button>}
      {reply?.status === 'loading' && <p className="hint" role="status">{w.loading}</p>}
      {reply?.status === 'error' && <Failed code={reply.code} retry={load} />}
      {reply?.status === 'done' && !value?.points.length && (
        <div className="research-failure">
          <p role="status">{w.none}</p>
          <button type="button" className="button is-small" onClick={load}>{t.update.retry}</button>
        </div>
      )}
      {!!value?.points.length && (
        <>
          {direction && <p className="interest-direction" role="status">{w.directions[direction]}</p>}
          <div className="split interest-split">
            <div className="interest-chart">
              <LineChart values={value.points.map((p) => p.value)} label={w.chart} from={date(value.points[0]!.at)} to={date(value.points.at(-1)!.at)} at={(i) => date(value.points[i]!.at)} />
            </div>
            <div>
              {words(r.rising, rising)}
              {words(w.related, related)}
            </div>
          </div>
        </>
      )}
    </div>
      <Rivals report={report} geo={geo} period={period} />
    </section>
  )
}

function useDate(period: InterestPeriod) {
  const lang = useLang()
  const short = period === '7d' || period === '1m' || period === '3m'
  return (at: number) =>
    new Date(at).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', short ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' })
}

function Rivals({ report, geo, period }: { report: { term: string }; geo: string; period: InterestPeriod }) {
  const { term } = report
  const t = useT()
  const r = t.research.rivals
  const [field, setField] = useState(() => recall<string>(report, 'field') ?? '')
  const [asked, setAsked] = useState<string[]>(() => recall<string[]>(report, 'asked') ?? [])
  const [short, setShort] = useState(false)
  const [replies, load] = useReplies<Comparison>(report, 'rivals')
  const date = useDate(period)
  const key = `${geo} ${period} ${asked.join('\n')}`
  const reply = asked.length ? replies[key] : undefined

  const run = (terms: string[]) =>
    void load(`${geo} ${period} ${terms.join('\n')}`, async () => {
      const result = await api().compareInterest(terms, geo, period)
      return result.ok ? { ok: true, value: { terms, points: result.value } } : result
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const terms = compareTerms(term, field)
    setShort(terms.length < 2)
    if (terms.length < 2 || reply?.status === 'loading') return
    remember(report, 'asked', terms)
    setAsked(terms)
    run(terms)
  }

  const done = reply?.status === 'done' ? reply.value : undefined
  const summary = done?.points ? compareSummary(done.points, done.terms) : []

  return (
    <div className="rivals panel">
      <h3>{r.title}</h3>
      <form className="inline-form" onSubmit={submit}>
        <input className="input" type="text" maxLength={420} value={field} aria-label={r.field} placeholder={r.field} autoComplete="off" onChange={(e) => { remember(report, 'field', e.target.value); setField(e.target.value); setShort(false) }} />
        <button type="submit" className="button" aria-disabled={reply?.status === 'loading' || undefined}>{r.go}</button>
      </form>
      {short && <p className="hint" role="alert">{r.need}</p>}
      {asked.length > 0 && !reply && <button type="button" className="button is-small" onClick={() => run(asked)}>{r.go}</button>}
      {reply?.status === 'loading' && <p className="hint" role="status">{t.research.interest.loading}</p>}
      {reply?.status === 'error' && <Failed code={reply.code} retry={() => run(asked)} />}
      {done && !done.points?.length && (
        <div className="research-failure">
          <p role="status">{t.research.interest.none}</p>
          <button type="button" className="button is-small" onClick={() => run(asked)}>{t.update.retry}</button>
        </div>
      )}
      {done?.points && done.points.length > 1 && (
        <>
          <CompareChart series={done.points} terms={done.terms} label={r.chart(done.terms.join(', '))} from={date(done.points[0]!.at)} to={date(done.points.at(-1)!.at)} at={(i) => date(done.points![i]!.at)} />
          <p role="status">{r.top(summary[0]!.term)}</p>
          <ul className="traces">
            {summary.map((row) => (
              <li key={row.term} dir="auto">{r.line(row.term, row.mean, row.peak, row.last)}</li>
            ))}
          </ul>
          <p className="hint">{r.scale}</p>
        </>
      )}
    </div>
  )
}
