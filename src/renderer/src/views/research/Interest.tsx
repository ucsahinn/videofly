import { useState } from 'react'
import type { ErrorCode, KeywordInterest } from '@shared/types'
import { api } from '../../api'
import { useLang, useT } from '../../i18n'
import { interestDirection } from '../../lib/analysis'
import { recoverFocus } from '../../lib/focus'
import { runResearch } from '../../store/research'
import { Failed } from './Failed'
import { Fold } from './Fold'
import { LineChart } from './LineChart'

type Reply = { status: 'loading' } | { status: 'done'; value: KeywordInterest | null } | { status: 'error'; code: ErrorCode }

export function Interest({ term }: { term: string }) {
  const t = useT()
  const lang = useLang()
  const w = t.research.interest
  const [geo, setGeo] = useState<'' | 'TR'>(lang === 'tr' ? 'TR' : '')
  const [replies, setReplies] = useState<Record<string, Reply>>({})
  const reply = replies[geo]

  const load = async () => {
    const put = (next: Reply) => setReplies((old) => ({ ...old, [geo]: next }))
    put({ status: 'loading' })
    recoverFocus()
    const result = await api()
      .keywordInterest(term, geo)
      .catch(() => ({ ok: false as const, error: { code: 'unknown' as const, detail: '' } }))
    put(result.ok ? { status: 'done', value: result.value } : { status: 'error', code: result.error.code })
  }

  const value = reply?.status === 'done' ? reply.value : null
  const direction = value ? interestDirection(value.points) : undefined
  const month = (at: number) => new Date(at).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { month: 'short', year: 'numeric' })

  return (
    <Fold title={w.title}>
      <p className="hint">{w.note}</p>
      <fieldset className="filters">
        <legend className="sr-only">{w.region}</legend>
        {([['', w.world], ['TR', w.turkey]] as const).map(([id, name]) => (
          <label key={id} className="check">
            <input type="radio" name="interest-geo" checked={geo === id} onChange={() => setGeo(id)} />
            <span>{name}</span>
          </label>
        ))}
      </fieldset>
      {!reply && <button type="button" className="button is-small" onClick={() => void load()}>{w.show}</button>}
      {reply?.status === 'loading' && <p className="hint" role="status">{w.loading}</p>}
      {reply?.status === 'error' && <Failed code={reply.code} retry={() => void load()} />}
      {reply?.status === 'done' && !value?.points.length && (
        <div className="research-failure">
          <p role="status">{w.none}</p>
          <button type="button" className="button is-small" onClick={() => void load()}>{t.update.retry}</button>
        </div>
      )}
      {!!value?.points.length && (
        <>
          {direction && <p role="status">{w.directions[direction]}</p>}
          <LineChart values={value.points.map((p) => p.value)} label={w.chart} from={month(value.points[0]!.at)} to={month(value.points.at(-1)!.at)} />
          {value.related.length > 0 && (
            <>
              <h4>{w.related}</h4>
              <ul className="words">
                {value.related.map((related) => (
                  <li key={related}>
                    <button type="button" className="link" onClick={() => void runResearch(related, true)}>{related}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Fold>
  )
}
