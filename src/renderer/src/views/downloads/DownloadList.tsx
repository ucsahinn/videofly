import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useT } from '../../i18n'
import { rowIds, type ListRow } from '../../lib/groups'
import { select, selectAll } from '../../lib/selection'
import { openFile } from '../../store/actions'
import { useStore } from '../../store/store'
import { DownloadRow } from './DownloadRow'
import { GroupRow } from './GroupRow'
import { useRowMotion } from './useRowMotion'

const OVERSCAN = 6
/** Satır ve kartlar arası boşluk. */
const GAP = 10
/** Izgarada en dar kart ve kapağın altında kalan yükseklik. */
const CARD_MIN = 232
const CARD_BODY = 190
/** Kısa pencerede kapak en çok buraya kadar kırpılır. */
const COVER_MIN = 64

/** Yalnız görünen satırlar (ve odaktaki) çizilir; satır yüksekliği CSS'te sabittir. */
export const toggleGroup = (groupId: string, open: boolean) => useStore.setState((s) => ({ expanded: { ...s.expanded, [groupId]: open } }))

export function DownloadList({ rows, grid }: { rows: ListRow[]; grid: boolean }) {
  const t = useT()
  const anchor = useStore((s) => s.selection.anchor)
  const ref = useRef<HTMLDivElement>(null)
  const ids = rows.map((row) => row.key)
  const view = useStore((s) => s.list)
  const expand = (key: string) => {
    const row = rows.find((r) => r.key === key)
    return row ? rowIds(row) : []
  }
  const current = useRef({ ids, expand })
  current.current = { ids, expand }
  const [cursor, setCursor] = useState<string | null>(null)
  const [box, setBox] = useState({ columns: 1, width: 0, height: 141 })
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
    let next: typeof box
    if (grid) {
      const columns = Math.max(1, Math.floor((list.clientWidth + GAP) / ((list.clientWidth < 700 ? CARD_MIN - 32 : CARD_MIN) + GAP)))
      const width = (list.clientWidth - GAP * (columns - 1)) / columns
      // Kart dolgusu 8px; kapak onun içinde 16:9. Kısa pencerede kırpılır: odaktaki kart bütün görünsün.
      const cover = Math.round(((width - 16) * 9) / 16)
      next = { columns, width, height: Math.min(cover, Math.max(COVER_MIN, scroller.clientHeight - CARD_BODY - 2 * GAP)) + CARD_BODY }
    } else next = { columns: 1, width: 0, height: list.querySelector<HTMLElement>('.row')?.offsetHeight || box.height }
    if (next.columns !== box.columns || next.width !== box.width || next.height !== box.height) setBox(next)
    const step = next.height + GAP
    const overscan = grid ? 2 : OVERSCAN
    const top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top
    const first = Math.max(0, Math.floor(top / step) - overscan) * next.columns
    const last = Math.max(0, Math.ceil((top + scroller.clientHeight) / step) + overscan) * next.columns
    setRange((current) => (current.first === first && current.last === last ? current : { first, last }))
  }, [grid, box])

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
    // Çizili satır hemen odaklanır: hareket yoksa (ilk satırda yukarı) çizim de olmaz, bekleyen odak sonra başka yerden geri alırdı.
    // Çizilmemiş satırın odağı çizimden sonra verilir.
    const node = ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
    if (node) node.focus()
    else pendingFocus.current = id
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
    const columns = grid ? box.columns : 1
    const down = (i: number) => {
      // Son sıradayken yerinde kalır; kısa son sıraya inerken son karta gider.
      if (Math.floor(i / columns) < Math.floor((ids.length - 1) / columns)) moveTo(i + columns, event.shiftKey)
    }
    if (event.key === 'ArrowDown') down(index)
    else if (event.key === 'ArrowUp') moveTo(index >= columns ? index - columns : index, event.shiftKey)
    else if (grid && event.key === 'ArrowRight') moveTo(index + 1, event.shiftKey)
    else if (grid && event.key === 'ArrowLeft') moveTo(index - 1, event.shiftKey)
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

  const columnCount = grid ? box.columns : 1
  useRowMotion(ref, ids, view, `${grid} ${columnCount} ${box.height}`)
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
      className={grid ? 'list is-grid' : 'list'}
      role={rows.some((row) => row.type === 'group') ? 'treegrid' : 'grid'}
      aria-label={t.list.label}
      aria-multiselectable="true"
      aria-rowcount={ids.length}
      style={{ height: Math.max(0, Math.ceil(ids.length / columnCount) * (box.height + GAP) - GAP), ...(grid && { ['--cover-h' as string]: `${box.height - CARD_BODY}px` }) }}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const id = (event.target as HTMLElement).closest<HTMLElement>('.row')?.dataset.id
        if (id) setCursor(id)
      }}
    >
      {shown.map((i) => {
        const row = rows[i]!
        const common = {
          index: i,
          top: Math.floor(i / columnCount) * (box.height + GAP),
          left: grid ? (i % columnCount) * (box.width + GAP) : undefined,
          width: grid ? box.width : undefined,
          height: grid ? box.height : undefined,
          active: row.key === active,
          onSelect
        }
        return row.type === 'group' ? (
          <GroupRow key={row.key} row={row} {...common} />
        ) : (
          <DownloadRow key={row.key} id={row.id} child={row.child} {...common} />
        )
      })}
    </div>
  )
}
