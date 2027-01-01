import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { KeywordIdea } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { addedParts } from '../../lib/niche'
import { csvText, fileName } from '../../lib/research'
import { cancelExpand, expandTerm, useBranches } from '../../store/branches'
import { copyText, runResearch, saveCsv } from '../../store/research'
import { Failed } from './Failed'
import { Chips } from './ToolParts'

type Tab = 'suggested' | KeywordIdea['group']

/** Öneriler satır satır; aranan sözcüğe eklenen kısım kalın. */
function Suggestions({ term, items }: { term: string; items: string[] }) {
  return (
    <ul className="suggest-rows">
      {items.map((item) => (
        <li key={item}>
          <button type="button" dir="auto" onClick={() => void runResearch(item, true)}>
            {addedParts(term, item).map((part, i) => (part.added ? <b key={i}>{part.text}</b> : part.text))}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** A-Z: eklenen sözcüğün ilk harfine göre öbekler. */
function byLetter(term: string, items: string[]): [string, string[]][] {
  const added = (item: string) => addedParts(term, item).filter((p) => p.added).map((p) => p.text).join('').trim()
  const groups = new Map<string, string[]>()
  for (const item of [...items].sort((a, b) => added(a).localeCompare(added(b), 'tr'))) {
    const letter = ([...added(item)][0] ?? '#').toLocaleUpperCase('tr')
    groups.set(letter, [...(groups.get(letter) ?? []), item])
  }
  return [...groups]
}

export function Branches({ term, suggestions }: { term: string; suggestions: string[] }) {
  const [tab, setTab] = useState<Tab>('suggested')
  const t = useT()
  const lang = useLang()
  const b = t.research.branches
  const state = useBranches()
  const mine = state.term === term
  const result = mine ? state.result : undefined
  const loading = mine && state.loading
  useEffect(recoverFocus, [loading, result])
  const csv = () => csvText(b.headers, (result ?? []).map((idea) => [idea.term, b.groups[idea.group]]), lang)

  const of = (group: KeywordIdea['group']) => result?.filter((idea) => idea.group === group).map((idea) => idea.term) ?? []
  const count = (list: string[]) => (list.length ? ` (${list.length})` : '')
  const listed = tab === 'suggested' ? suggestions : of(tab)

  return (
    <section className="branches panel" aria-labelledby="branches-heading">
      <div className="section-head">
        <h3 id="branches-heading">{b.title}</h3>
        {!!result?.length && (
          <div>
            <button type="button" className="button is-small" onClick={() => void copyText(result.map((idea) => idea.term).join('\n'), b.copied)}>
              <Copy size={15} aria-hidden /> {b.copy}
            </button>
            <button type="button" className="button is-small" onClick={() => void saveCsv(fileName(`${term} ${b.title}`), csv())}>{t.research.csv}</button>
          </div>
        )}
      </div>
      <p className="panel-lead">{b.note}</p>
      <Chips<Tab>
        label={b.title}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'suggested', label: `${t.research.suggestions}${count(suggestions)}` },
          { value: 'question', label: `${b.groups.question}${count(of('question'))}` },
          { value: 'letter', label: `${b.groups.letter}${count(of('letter'))}` }
        ]}
      />
      {tab === 'letter' ? (
        <div className="suggest-letters">
          {byLetter(term, listed).map(([letter, items]) => (
            <div key={letter}>
              <h4>{letter}</h4>
              <Suggestions term={term} items={items} />
            </div>
          ))}
        </div>
      ) : (
        <Suggestions term={term} items={listed} />
      )}
      {tab !== 'suggested' && result && !listed.length && <p className="nothing">{b.none}</p>}
      {!result && !loading && !(mine && state.error) && <button type="button" className="button is-primary" onClick={() => void expandTerm(term)}>{b.go}</button>}
      {loading && (
        <div className="research-loading">
          <p role="status">{b.loading}</p>
          <button type="button" className="button is-small" onClick={cancelExpand}>{b.cancel}</button>
        </div>
      )}
      {mine && state.error && <Failed code={state.error} retry={() => void expandTerm(term)} />}
    </section>
  )
}
