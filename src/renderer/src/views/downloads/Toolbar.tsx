import { AfterQueueMenu } from './AfterQueueChoice'
import { ArrowDownWideNarrow, Eraser, ListFilter, Pause, Play, RotateCw, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { api } from '../../api'
import { Menu, type MenuEntry } from '../../components/Menu'
import { useT } from '../../i18n'
import { focusList } from '../../lib/focus'
import { canRetry, countKind, counts, type KindFilter, ListView, Sort, StateFilter } from '../../lib/list'
import { EMPTY_SELECTION } from '../../lib/selection'
import { removeItems, removeRecords } from '../../store/actions'
import { useStore } from '../../store/store'

const patch = (next: Partial<ListView>) => useStore.setState((s) => ({ list: { ...s.list, ...next }, selection: EMPTY_SELECTION }))

export function Toolbar() {
  const t = useT()
  const list = useStore((s) => s.list)
  const selected = useStore((s) => s.selection.ids)
  const total = useStore((s) => counts(s.downloads).total)
  const videos = useStore((s) => counts(s.downloads).videos)
  const running = useStore((s) => counts(s.downloads).running)
  const kind = useStore((s) => countKind(Object.values(s.downloads)))
  const runningKind = useStore((s) => countKind(Object.values(s.downloads).filter((d) => d.status === 'downloading' || d.status === 'processing')))
  const done = useStore((s) => counts(s.downloads).done)
  const failed = useStore((s) => Object.values(s.downloads).filter(canRetry).length)
  const searchOpen = useStore((s) => s.listSearchOpen)
  const input = useRef<HTMLInputElement>(null)
  const many = total >= 6

  useEffect(() => {
    if (searchOpen) input.current?.focus()
  }, [searchOpen])

  if (selected.size > 1) {
    const of = (statuses: string[]) => [...selected].filter((id) => statuses.includes(useStore.getState().downloads[id]?.status ?? ''))
    return (
      <div className="toolbar is-selection">
        <p className="toolbar-summary">{t.list.selected(selected.size)}</p>
        <button type="button" className="text-button" onClick={() => void api().pause(of(['downloading', 'queued']))}>
          <Pause size={15} aria-hidden /> {t.list.pause}
        </button>
        <button type="button" className="text-button" onClick={() => void api().resume(of(['paused']))}>
          <Play size={15} aria-hidden /> {t.list.resume}
        </button>
        <button type="button" className="text-button" onClick={() => removeItems([...selected])}>
          <Trash2 size={15} aria-hidden /> {t.list.remove}
        </button>
        <button type="button" className="text-button" onClick={() => useStore.setState({ selection: EMPTY_SELECTION })}>
          {t.list.deselect}
        </button>
      </div>
    )
  }

  const states: [StateFilter, string][] = [['all', t.list.all], ['active', t.list.active], ['done', t.list.done], ['error', t.list.failed]]
  const kinds: [KindFilter, string][] = [['all', t.list.allTypes], ['video', t.list.video], ['audio', t.list.audio]]
  const sorts: [Sort, string][] = [['newest', t.list.newest], ['oldest', t.list.oldest], ['title', t.list.title], ['size', t.list.size]]
  const filterEntries: MenuEntry[] = [
    { type: 'heading', label: t.list.state },
    ...states.map(([value, label]): MenuEntry => ({ type: 'item', role: 'radio', label, checked: list.state === value, onSelect: () => patch({ state: value }) })),
    { type: 'separator' },
    { type: 'heading', label: t.list.type },
    ...kinds.map(([value, label]): MenuEntry => ({ type: 'item', role: 'radio', label, checked: list.kind === value, onSelect: () => patch({ kind: value }) }))
  ]
  const filterLabel = [list.state !== 'all' && states.find((s) => s[0] === list.state)?.[1], list.kind !== 'all' && kinds.find((k) => k[0] === list.kind)?.[1]].filter(Boolean).join(', ')

  return (
    <div className="toolbar">
      <p className="toolbar-summary">
        {videos > 0 && <span>{t.list.count(videos, kind)}</span>}
        {running > 0 && <span>{t.list.running(running, runningKind)}</span>}
      </p>
      {(many || searchOpen || list.query) && (
        <label className="toolbar-search">
          <Search size={15} aria-hidden />
          <input
            ref={input}
            type="search"
            spellCheck={false}
            autoComplete="off"
            aria-label={t.list.search}
            placeholder={t.list.search}
            value={list.query}
            onChange={(event) => patch({ query: event.target.value })}
            onBlur={() => !list.query && useStore.setState({ listSearchOpen: false })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              patch({ query: '' })
              event.currentTarget.blur()
              requestAnimationFrame(focusList)
            }}
          />
        </label>
      )}
      {(many || filterLabel) && (
        <>
          <Menu className={filterLabel ? 'text-button is-on' : 'text-button'} entries={filterEntries}>
            <ListFilter size={15} aria-hidden /> {filterLabel || t.list.filter}
          </Menu>
          <Menu
            className="text-button"
            entries={sorts.map(([value, label]) => ({ type: 'item', role: 'radio', label, checked: list.sort === value, onSelect: () => patch({ sort: value }) }))}
          >
            <ArrowDownWideNarrow size={15} aria-hidden /> {sorts.find((s) => s[0] === list.sort)?.[1]}
          </Menu>
        </>
      )}
      <AfterQueueMenu />
      {failed > 0 && (
        <button
          type="button"
          className="text-button"
          onClick={() => void api().retry(Object.values(useStore.getState().downloads).filter(canRetry).map((d) => d.id))}
        >
          <RotateCw size={15} aria-hidden /> {t.list.retryFailed(failed)}
        </button>
      )}
      {done >= 3 && (
        <button
          type="button"
          className="text-button"
          title={t.list.clearDone}
          onClick={() => removeRecords(Object.values(useStore.getState().downloads).filter((d) => d.status === 'done').map((d) => d.id))}
        >
          <Eraser size={15} aria-hidden /> <span className="toolbar-wide">{t.list.clearDone}</span>
        </button>
      )}
    </div>
  )
}
