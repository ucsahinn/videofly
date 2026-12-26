import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useT } from '../../i18n'
import { rowIds, type ListRow } from '../../lib/groups'
import { select, selectAll } from '../../lib/selection'
import { openFile } from '../../store/actions'
import { useStore } from '../../store/store'
import { DownloadRow } from './DownloadRow'
import { GroupRow } from './GroupRow'

const OVERSCAN = 6

/** Yalnız görünen satırlar (ve odaktaki) çizilir; satır yüksekliği CSS'te sabittir. */
export const toggleGroup = (groupId: string, open: boolean) => useStore.setState((s) => ({ expanded: { ...s.expanded, [groupId]: open } }))

export function DownloadList({ rows }: { rows: ListRow[] }) {
  const t = useT()
  const anchor = useStore((s) => s.selection.anchor)
  const ref = useRef<HTMLDivElement>(null)
  const ids = rows.map((row) => row.key)
  const expand = (key: string) => {
    const row = rows.find((r) => r.key === key)
    return row ? rowIds(row) : []
  }
  const current = useRef({ ids, expand })
  current.current = { ids, expand }
  const [cursor, setCursor] = useState<string | null>(null)
  const [rowHeight, setRowHeight] = useState(114)
  const [range, setRange] = useState({ first: 0, last: 20 })
  const pendingFocus = useRef<string | null>(null)

  // Sekme sırasında listeden yalnız tek satır durur.
  // Odaktaki satır silinirse yerine geçen komşusu etkin olur.
  const lastIndex = useRef(0)
  const active = cursor && ids.includes(cursor) ? cursor : !cursor && anchor && ids.includes(anchor) ? anchor : ids[Math.min(lastIndex.current, ids.length - 1)]
  lastIndex.current = Math.max(0, active ? ids.indexOf(active) : 0)

  const measure = useCallback(() => {
    const list = ref.current
    const scroller = list?.closest<HTMLElement>('.scroller')
    if (!list || !scroller) return
    const height = list.querySelector<HTMLElement>('.row')?.offsetHeight || rowHeight
    if (height !== rowHeight) setRowHeight(height)
    const top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top
    const first = Math.max(0, Math.floor(top / height) - OVERSCAN)
    const last = Math.max(0, Math.ceil((top + scroller.clientHeight) / height) + OVERSCAN)
    setRange((current) => (current.first === first && current.last === last ? current : { first, last }))
  }, [rowHeight])

  useLayoutEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>('.scroller')
    if (!scroller) return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    scroller.addEventListener('scroll', measure, { passive: true })
    measure()
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', measure)
    }
  }, [measure])

  useLayoutEffect(measure, [measure, ids.length])

  useLayoutEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    pendingFocus.current = null
    ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus()
  })

  const onSelect = useCallback((id: string, event: MouseEvent) => {
    setCursor(id)
    const { ids, expand } = current.current
    useStore.setState((s) => ({ selection: select(s.selection, ids, id, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey }, expand) }))
    ;(event.currentTarget as HTMLElement).focus()
  }, [])

  function moveTo(index: number, shift: boolean) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))]
    if (!id) return
    // Satır henüz çizilmemiş olabilir; odak çizimden sonra verilir ve liste ona kayar.
    pendingFocus.current = id
    setCursor(id)
    useStore.setState((s) => ({ selection: select(s.selection, ids, id, { shift }, expand) }))
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      useStore.setState({ selection: selectAll([...new Set(rows.flatMap(rowIds))]) })
      return
    }
    const row = event.target as HTMLElement
    if (row.getAttribute('role') !== 'row') return
    const id = row.dataset.id
    if (!id) return
    const index = ids.indexOf(id)
    if (event.key === 'ArrowDown') moveTo(index + 1, event.shiftKey)
    else if (event.key === 'ArrowUp') moveTo(index - 1, event.shiftKey)
    else if (event.key === 'Home') moveTo(0, event.shiftKey)
    else if (event.key === 'End') moveTo(ids.length - 1, event.shiftKey)
    else if (event.key === ' ') useStore.setState((s) => ({ selection: select(s.selection, ids, id, { ctrl: true }, expand) }))
    else if (event.key === 'Enter') {
      const entry = rows[index]
      if (entry?.type === 'group') toggleGroup(entry.group.id, !entry.open)
      else if (useStore.getState().downloads[id]?.status === 'done') void openFile(id)
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const entry = rows[index]
      const open = event.key === 'ArrowRight'
      if (entry?.type === 'group') {
        if (entry.open !== open) toggleGroup(entry.group.id, open)
        else if (open) moveTo(index + 1, false)
      } else if (!open && entry?.groupKey) moveTo(ids.indexOf(entry.groupKey), false)
    } else return
    event.preventDefault()
  }

  const shown: number[] = []
  for (let i = Math.min(range.first, ids.length); i < Math.min(range.last, ids.length); i++) shown.push(i)
  // Odaktaki satır kaydırınca sökülmesin; yoksa odak kaybolur.
  const activeIndex = active ? ids.indexOf(active) : -1
  if (activeIndex >= 0 && !shown.includes(activeIndex)) {
    if (activeIndex < range.first) shown.unshift(activeIndex)
    else shown.push(activeIndex)
  }

  return (
    <div
      ref={ref}
      className="list"
      role={rows.some((row) => row.type === 'group') ? 'treegrid' : 'grid'}
      aria-label={t.list.label}
      aria-multiselectable="true"
      aria-rowcount={ids.length}
      style={{ height: ids.length * rowHeight }}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const id = (event.target as HTMLElement).closest<HTMLElement>('.row')?.dataset.id
        if (id) setCursor(id)
      }}
    >
      {shown.map((i) => {
        const row = rows[i]!
        const common = { index: i, top: i * rowHeight, active: row.key === active, onSelect }
        return row.type === 'group' ? (
          <GroupRow key={row.key} row={row} {...common} />
        ) : (
          <DownloadRow key={row.key} id={row.id} child={row.child} {...common} />
        )
      })}
    </div>
  )
}
