import { useCallback, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { useT } from '../../i18n'
import { select, selectAll } from '../../lib/selection'
import { openFile } from '../../store/actions'
import { useStore } from '../../store/store'
import { DownloadRow } from './DownloadRow'

export function DownloadList({ ids }: { ids: string[] }) {
  const t = useT()
  const anchor = useStore((s) => s.selection.ids.at(-1))
  const ref = useRef<HTMLDivElement>(null)
  const order = useRef(ids)
  order.current = ids
  const cursor = useRef<string | null>(null)

  // Sekme sırasında listeden yalnız tek satır durur.
  const active = cursor.current && ids.includes(cursor.current) ? cursor.current : (anchor && ids.includes(anchor) ? anchor : ids[0])

  const onSelect = useCallback((id: string, event: MouseEvent) => {
    cursor.current = id
    useStore.setState((s) => ({ selection: select(s.selection, order.current, id, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey }) }))
    ;(event.currentTarget as HTMLElement).focus()
  }, [])

  function moveTo(index: number, shift: boolean) {
    const id = ids[Math.max(0, Math.min(ids.length - 1, index))]
    if (!id) return
    cursor.current = id
    useStore.setState((s) => ({ selection: select(s.selection, ids, id, { shift }) }))
    const row = ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
    row?.focus()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      useStore.setState({ selection: selectAll(ids) })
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
    else if (event.key === ' ') useStore.setState((s) => ({ selection: select(s.selection, ids, id, { ctrl: true }) }))
    else if (event.key === 'Enter') {
      if (useStore.getState().downloads[id]?.status === 'done') void openFile(id)
    } else return
    event.preventDefault()
  }

  return (
    <div ref={ref} className="list" role="grid" aria-label={t.list.label} aria-multiselectable="true" onKeyDown={onKeyDown}>
      {ids.map((id) => (
        <DownloadRow key={id} id={id} active={id === active} onSelect={onSelect} />
      ))}
    </div>
  )
}
