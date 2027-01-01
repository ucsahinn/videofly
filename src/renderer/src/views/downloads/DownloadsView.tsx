import { AfterQueueNotice } from './AfterQueueChoice'
import { useMemo } from 'react'
import { useT } from '../../i18n'
import { buildRows } from '../../lib/groups'
import { counts } from '../../lib/list'
import { EMPTY_SELECTION } from '../../lib/selection'
import { useStore } from '../../store/store'
import { DownloadList } from './DownloadList'
import { EmptyState } from './EmptyState'
import { LinkBar } from './LinkBar'
import { PresetSentence } from './PresetSentence'
import { SearchResults } from './SearchResults'
import { SubtitleHits } from './SubtitleHits'
import { Toolbar } from './Toolbar'

export function DownloadsView() {
  const t = useT()
  const search = useStore((s) => s.search)
  const engine = useStore((s) => s.engine)
  const downloads = useStore((s) => s.downloads)
  const list = useStore((s) => s.list)
  const expanded = useStore((s) => s.expanded)
  const rows = useMemo(() => buildRows(Object.values(downloads), list, expanded), [downloads, list, expanded])
  const total = counts(downloads).total

  return (
    <main className="view downloads">
      <div className="column downloads-head">
        <LinkBar />
        <PresetSentence />
        {!engine.ready && (
          <p className="notice" role="status">
            <span>{engine.error ? t.engine.broken : t.engine.preparing}</span>
            {engine.error && (
              <button type="button" className="text-button is-accent" onClick={() => useStore.setState({ view: 'settings', settingsSection: 'update' })}>
                {t.engine.fix}
              </button>
            )}
          </p>
        )}
      </div>
      {search ? (
        <SearchResults search={search} />
      ) : total === 0 ? (
        <div className="scroller is-empty">
          <div className="column"><EmptyState /></div>
        </div>
      ) : (
        <>
          <Toolbar />
          <AfterQueueNotice />
          <div className="scroller" onClick={(event) => event.target === event.currentTarget && useStore.setState({ selection: EMPTY_SELECTION })}>
            <div className="column">
              {rows.length ? (
                <DownloadList rows={rows} />
              ) : (
                <p className="nothing">
                  {t.list.noMatch}{' '}
                  <button type="button" className="text-button is-accent" onClick={() => useStore.setState((s) => ({ list: { ...s.list, query: '', state: 'all', kind: 'all' } }))}>
                    {t.list.reset}
                  </button>
                </p>
              )}
              <SubtitleHits query={list.query} />
            </div>
          </div>
        </>
      )}
    </main>
  )
}
