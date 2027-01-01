import { useState } from 'react'
import { keywordFacts } from '@shared/insights'
import type { KeywordResearch } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { filterVideos, NO_RESULT_FILTER } from '../../lib/discover'
import { compact, fileName, sortVideos, toCsv, type SortKey } from '../../lib/research'
import { runResearch, saveCsv } from '../../store/research'
import { Branches } from './Branches'
import { Interest } from './Interest'
import { Sponsors } from './Sponsors'
import { Explain, VideoList } from './parts'

export function KeywordReport({ data }: { data: KeywordResearch }) {
  const t = useT()
  const lang = useLang()
  const [sort, setSort] = useState<SortKey>('views')
  const [filter, setFilter] = useState(NO_RESULT_FILTER)
  const listed = filterVideos(data.videos, filter, Date.now())
  const facts = keywordFacts(data.term, data.videos, Date.now())
  const dated = data.videos.some((v) => v.publishedAt !== undefined)
  const sentences = facts.total
    ? [
        t.research.factChannels(facts.total, facts.channels),
        facts.medianViews !== undefined && t.research.factMedian(compact(facts.medianViews, lang)),
        dated && t.research.factFresh(facts.fresh),
        t.research.factExact(facts.exact, facts.total)
      ].filter((s): s is string => !!s)
    : []

  return (
    <article>
      <div className="section-head">
        <h2 tabIndex={-1} dir="auto">{data.term}</h2>
        <button type="button" className="button is-small" disabled={!listed.length} onClick={() => void saveCsv(fileName(data.term), toCsv(sortVideos(listed, sort), t.research.csvHeaders, lang))}>
          {t.research.csv}
        </button>
      </div>
      {sentences.length > 0 && <p className="summary">{sentences.join(' ')}</p>}
      <p className="hint">{t.research.noVolume}</p>

      {data.suggestions.length > 0 && (
        <section aria-labelledby="suggest-heading">
          <h3 id="suggest-heading">{t.research.suggestions}</h3>
          <ul className="words">
            {data.suggestions.map((term) => (
              <li key={term}>
                <button type="button" className="link" onClick={() => void runResearch(term, true)}>{term}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Branches key={data.term} term={data.term} />
      <Interest term={data.term} />
      <Sponsors videos={data.videos} name={data.term} />

      {data.videos.some((v) => v.multiple !== undefined) && <Explain />}
      <VideoList videos={data.videos} listed={listed} filter={filter} onFilter={setFilter} sort={sort} onSort={setSort} empty={t.search.none} />
    </article>
  )
}
