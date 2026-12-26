import { useShallow } from 'zustand/react/shallow'
import { useT } from '../../i18n'
import { visibleIds } from '../../lib/list'
import { useStore } from '../../store/store'
import { DownloadList } from './DownloadList'
import { EmptyState } from './EmptyState'
import { LinkBar } from './LinkBar'
import { PresetSentence } from './PresetSentence'
import { SearchResults } from './SearchResults'
import { Toolbar } from './Toolbar'

export function DownloadsView() {
  const t = useT()
  const search = useStore((s) => s.search)
  const engine = useStore((s) => s.engine)
  const ids = useStore(useShallow((s) => visibleIds(Object.values(s.downloads), s.list)))
  const total = useStore((s) => Object.keys(s.downloads).length)

  return (
    <main className="view downloads">
      <div className="column downloads-head">
        <LinkBar />
        <PresetSentence />
        {!engine.ready && (
          <p className="notice" role="status">
            <span>{engine.error ? t.engine.broken : t.engine.preparing}</span>
            {engine.error && (
              <button type="button" className="text-button is-accent" onClick={() => useStore.setState({ view: 'settings', settingsSection: 'engine' })}>
                {t.engine.fix}
              </button>
            )}
          </p>
        )}
      </div>
      {search ? (
        <SearchResults search={search} />
      ) : total === 0 ? (
        <div className="scroller">
          <div className="column"><EmptyState /></div>
        </div>
      ) : (
        <>
          <Toolbar />
          <div className="scroller" onClick={(event) => event.target === event.currentTarget && useStore.setState({ selection: { ids: [], anchor: null } })}>
            <div className="column">
              {ids.length ? (
                <DownloadList ids={ids} />
              ) : (
                <p className="nothing">
                  {t.list.noMatch}{' '}
                  <button type="button" className="text-button is-accent" onClick={() => useStore.setState((s) => ({ list: { ...s.list, query: '', state: 'all', kind: 'all' } }))}>
                    {t.list.reset}
                  </button>
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </main>
  )
}
