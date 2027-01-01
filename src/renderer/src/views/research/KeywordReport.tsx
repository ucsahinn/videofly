import { useState } from 'react'
import type { KeywordResearch } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { filterVideos, NO_RESULT_FILTER } from '../../lib/discover'
import { keywordNumbers } from '../../lib/reports'
import { compact, fileName, sortVideos, toCsv, type SortKey } from '../../lib/research'
import { runResearch, saveCsv } from '../../store/research'
import { Branches } from './Branches'
import { Interest } from './Interest'
import { Sponsors } from './Sponsors'
import { Explain, VideoList } from './parts'
import { Stats } from './Stats'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import './keyword.css'

type View = 'results' | 'suggestions' | 'interest' | 'sponsors'

export function KeywordReport({ data }: { data: KeywordResearch }) {
  const t = useT()
  const lang = useLang()
  const [sort, setSort] = useState<SortKey>('views')
  const [filter, setFilter] = useState(NO_RESULT_FILTER)
  const listed = filterVideos(data.videos, filter, Date.now())
  const [view, setView] = useState<View>('results')
  const numbers = keywordNumbers(data.term, data.videos, Date.now())
  const k = t.research.report
  const views: View[] = data.videos.length ? ['results', 'suggestions', 'interest', 'sponsors'] : ['results', 'suggestions', 'interest']

  return (
    <article className="report">
      <h2 className="keyword-term" tabIndex={-1} dir="auto">{data.term}</h2>
      <Stats
        items={[
          { name: k.results, value: numbers.results },
          { name: k.channels, value: numbers.channels },
          { name: k.median, value: numbers.medianViews === undefined ? undefined : compact(numbers.medianViews, lang) },
          { name: k.fresh, value: numbers.fresh },
          { name: k.exact, value: numbers.exact }
        ]}
      />
      <p className="hint">{t.research.noVolume}</p>

      <ViewSwitch<View> label={k.switch} views={views.map((key) => ({ key, name: k.keywordViews[key] }))} value={view} onChange={setView} />

      <ViewPanel shown={view === 'results'}>
        <div className="keyword-tools">
          <button type="button" className="button is-small" disabled={!listed.length} onClick={() => void saveCsv(fileName(data.term), toCsv(sortVideos(listed, sort), t.research.csvHeaders, lang))}>
            {t.research.csv}
          </button>
        </div>
        {data.videos.some((v) => v.multiple !== undefined) && <Explain />}
        <VideoList videos={data.videos} listed={listed} filter={filter} onFilter={setFilter} sort={sort} onSort={setSort} empty={t.search.none} />
      </ViewPanel>

      <ViewPanel shown={view === 'suggestions'}>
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
      </ViewPanel>

      <ViewPanel shown={view === 'interest'}>
        <Interest term={data.term} />
      </ViewPanel>
      <ViewPanel shown={view === 'sponsors'}>
        <Sponsors videos={data.videos} name={data.term} flat />
      </ViewPanel>
    </article>
  )
}
