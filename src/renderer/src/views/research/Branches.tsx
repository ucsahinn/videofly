import { Copy } from 'lucide-react'
import { useEffect } from 'react'
import { useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { csvText, fileName } from '../../lib/research'
import { cancelExpand, expandTerm, useBranches } from '../../store/branches'
import { copyText, runResearch, saveCsv } from '../../store/research'
import { Failed } from './Failed'

export function Branches({ term }: { term: string }) {
  const t = useT()
  const lang = useLang()
  const b = t.research.branches
  const state = useBranches()
  const mine = state.term === term
  const result = mine ? state.result : undefined
  const loading = mine && state.loading
  useEffect(recoverFocus, [loading, result])
  const csv = () => csvText(b.headers, (result ?? []).map((idea) => [idea.term, b.groups[idea.group]]), lang)

  return (
    <section className="branches" aria-labelledby="branches-heading">
      <div className="section-head">
        <h3 id="branches-heading">{b.title}</h3>
        {!!result?.length && (
          <div>
            <button type="button" className="text-button" onClick={() => void copyText(result.map((idea) => idea.term).join('\n'), b.copied)}>
              <Copy size={15} aria-hidden /> {b.copy}
            </button>
            <button type="button" className="text-button" onClick={() => void saveCsv(fileName(`${term} ${b.title}`), csv())}>{t.research.csv}</button>
          </div>
        )}
      </div>
      <p className="hint">{b.note}</p>
      {!result && !loading && !(mine && state.error) && <button type="button" className="button is-small" onClick={() => void expandTerm(term)}>{b.go}</button>}
      {loading && (
        <div className="research-loading">
          <p role="status">{b.loading}</p>
          <button type="button" className="button is-small" onClick={cancelExpand}>{b.cancel}</button>
        </div>
      )}
      {mine && state.error && <Failed code={state.error} retry={() => void expandTerm(term)} />}
      {result && !result.length && <p className="nothing">{b.none}</p>}
      {(['question', 'letter'] as const).map((group) => {
        const list = result?.filter((idea) => idea.group === group) ?? []
        if (!list.length) return null
        return (
          <div key={group}>
            <h4>{b.groups[group]}</h4>
            <ul className="words">
              {list.map((idea) => (
                <li key={idea.term}>
                  <button type="button" className="link" onClick={() => void runResearch(idea.term, true)}>{idea.term}</button>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
