import { AfterQueueMenu } from './AfterQueueChoice'
import { ArrowDownWideNarrow, Eraser, LayoutGrid, List, Pause, Play, RotateCw, Search, Shapes, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { api } from '../../api'
import { Menu } from '../../components/Menu'
import { useGlide } from '../../components/motion'
import { useLang, useT } from '../../i18n'
import { focusList } from '../../lib/focus'
import { formatSpeed } from '../../lib/format'
import { canRetry, clearable, countKind, counts, stateCounts, type KindFilter, type Layout, type ListView, type Sort, type StateFilter } from '../../lib/list'
import { EMPTY_SELECTION } from '../../lib/selection'
import { removeItems, removeRecords } from '../../store/actions'
import { useStore } from '../../store/store'

const patch = (next: Partial<ListView>) => useStore.setState((s) => ({ list: { ...s.list, ...next }, selection: EMPTY_SELECTION }))

export function Toolbar({ layout, onLayout }: { layout: Layout; onLayout: (next: Layout) => void }) {
  const t = useT()
  const lang = useLang()
  const list = useStore((s) => s.list)
  const selected = useStore((s) => s.selection.ids)
  const downloads = useStore((s) => s.downloads)
  const running = counts(downloads).running
  const runningKind = countKind(Object.values(downloads).filter((d) => d.status === 'downloading' || d.status === 'processing'))
  const waiting = Object.values(downloads).filter((d) => d.status === 'queued').length
  const speed = Object.values(downloads).reduce((sum, d) => sum + (d.status === 'downloading' ? (d.speed ?? 0) : 0), 0)
  const amounts = stateCounts(Object.values(downloads), list.kind)
  const done = useStore((s) => clearable(s.downloads, s.edits).length)
  const failed = useStore((s) => Object.values(s.downloads).filter(canRetry).length)
  const searchOpen = useStore((s) => s.listSearchOpen)
  const input = useRef<HTMLInputElement>(null)

  const stateMarker = useGlide<HTMLDivElement>('[aria-pressed="true"]')
  const layoutMarker = useGlide<HTMLDivElement>('[aria-pressed="true"]')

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
  const layouts = [['list', t.list.asList, List], ['grid', t.list.asGrid, LayoutGrid]] as const

  return (
    <div className="toolbar">
      <div ref={stateMarker} className="segments" role="group" aria-label={t.list.state}>
        {states.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={list.state === value} onClick={() => patch({ state: value })}>
            {label} <span className="segment-count">{amounts[value]}</span>
          </button>
        ))}
      </div>
      <div className="toolbar-tools">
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
        <Menu
          className={list.kind === 'all' ? 'tool-button' : 'tool-button is-on'}
          tip={t.list.type}
          entries={kinds.map(([value, label]) => ({ type: 'item', role: 'radio', label, checked: list.kind === value, onSelect: () => patch({ kind: value }) }))}
        >
          <Shapes size={15} aria-hidden /> {kinds.find((k) => k[0] === list.kind)?.[1]}
        </Menu>
        <Menu
          className="tool-button"
          tip={t.list.sort}
          entries={sorts.map(([value, label]) => ({ type: 'item', role: 'radio', label, checked: list.sort === value, onSelect: () => patch({ sort: value }) }))}
        >
          <ArrowDownWideNarrow size={15} aria-hidden /> {sorts.find((s) => s[0] === list.sort)?.[1]}
        </Menu>
        <div ref={layoutMarker} className="segments is-icons" role="group" aria-label={t.list.layout}>
          {layouts.map(([value, label, Icon]) => (
            <button key={value} type="button" aria-label={label} data-tip={label} aria-pressed={layout === value} onClick={() => onLayout(value)}>
              <Icon size={16} aria-hidden />
            </button>
          ))}
        </div>
      </div>
      {/* Boşken gizlenir: yalnız süren iş ya da yapılacak bir eylem varsa görünür. */}
      <div className="toolbar-status">
        {running > 0 && <p className="live">{t.list.running(running, runningKind)}</p>}
        {waiting > 0 && <p className="live">{t.list.waiting(waiting)}</p>}
        {speed > 0 && <p className="live is-speed">{formatSpeed(speed, lang)}</p>}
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
            onClick={() => removeRecords(clearable(useStore.getState().downloads, useStore.getState().edits))}
          >
            <Eraser size={15} aria-hidden /> {t.list.clearDone}
          </button>
        )}
      </div>
    </div>
  )
}
