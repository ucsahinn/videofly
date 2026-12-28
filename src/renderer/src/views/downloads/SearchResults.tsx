import { ArrowLeft, Check } from 'lucide-react'
import { useRef, useState } from 'react'
import type { CollectionEntry } from '@shared/types'
import { Thumb } from '../../components/Thumb'
import { useT } from '../../i18n'
import { formatDuration } from '../../lib/format'
import { add } from '../../store/actions'
import { useStore, type SearchState } from '../../store/store'

export const closeSearch = () => useStore.setState({ search: null, field: '' })

export function SearchResults({ search }: { search: SearchState }) {
  const t = useT()
  const failure = search.error === 'unknown' ? t.analysis.unknown : search.error ? t.errors[search.error] : null
  const inFlight = useRef(new Set<string>())
  const [adding, setAdding] = useState<ReadonlySet<string>>(() => new Set())

  async function get(entry: CollectionEntry): Promise<void> {
    if (inFlight.current.has(entry.id)) return
    inFlight.current.add(entry.id)
    setAdding(new Set(inFlight.current))
    try {
      const result = await add({ text: entry.url, allowDuplicate: entry.alreadyDownloaded })
      // Yinelenen veya geçersiz bağlantıyı eklenmiş gösterme.
      if (!result.added.length) return
      useStore.setState((s) =>
        s.search?.query === search.query && s.search.results.some((item) => item.id === entry.id) && !s.search.added.includes(entry.id)
          ? { search: { ...s.search, added: [...s.search.added, entry.id] } }
          : {}
      )
    } finally {
      inFlight.current.delete(entry.id)
      setAdding(new Set(inFlight.current))
    }
  }

  return (
    <section className="results" aria-busy={search.loading}>
      <div className="toolbar">
        <h2 className="toolbar-summary">{t.search.heading(search.query)}</h2>
        <button type="button" className="text-button" onClick={closeSearch}>
          <ArrowLeft size={15} aria-hidden /> {t.search.back}
        </button>
      </div>
      <div className="scroller">
        <div className="column">
          {search.loading && (
            <>
              <p className="sr-only" role="status">{t.search.loading}</p>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="row is-skeleton" aria-hidden>
                  <Thumb state="busy" />
                  <div className="row-body"><i /><i /></div>
                </div>
              ))}
            </>
          )}
          {!search.loading && !search.results.length && (
            <p className="nothing" role="status">
              {failure ? `${failure.what} ${failure.next}` : t.search.none}
            </p>
          )}
          <ul>
            {search.results.map((entry) => {
              const added = search.added.includes(entry.id)
              const isAdding = adding.has(entry.id)
              return (
                <li key={entry.id} className="row">
                  <div className="row-thumb">
                    <Thumb src={entry.thumb} state="done">
                      {entry.duration !== undefined && <span className="thumb-time">{formatDuration(entry.duration)}</span>}
                    </Thumb>
                  </div>
                  <div className="row-body">
                    <h3 id={`result-${entry.id}`} dir="auto">{entry.title}</h3>
                    <p className="row-meta">
                      {entry.author && <span>{entry.author}</span>}
                      {entry.alreadyDownloaded && <span data-tone="ok">{t.collection.downloaded}</span>}
                    </p>
                  </div>
                  <div className="row-actions">
                    <button type="button" className="button is-small" aria-disabled={added || isAdding || undefined} aria-busy={isAdding} aria-describedby={`result-${entry.id}`} onClick={() => !added && !isAdding && void get(entry)}>
                      {added ? (<><Check size={15} aria-hidden /> {t.search.added}</>) : entry.alreadyDownloaded ? t.search.again : t.search.get}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </section>
  )
}
