import { ArrowDown, ArrowUp, EllipsisVertical, Plus, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { MediaTracks } from '@shared/types'
import { Menu, type MenuEntry } from '../components/Menu'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import { PART_LIMIT, type Part } from '../lib/parts'
import { stripIndex } from '../lib/timeline'
import { Tiles } from './Tiles'
import './parts.css'

interface Props {
  parts: Part[]
  selected: number | null
  strip: MediaTracks['strip'] | null | undefined
  duration: number
  /** Üretilecek toplam süre. */
  length: number
  separate: boolean
  canUndo: boolean
  onAdd: () => void
  onSelect: (id: number) => void
  onMove: (id: number, to: number) => void
  onRemove: (id: number) => void
  onUndo: () => void
  onSeparate: (separate: boolean) => void
}

export function Parts({ parts, selected, strip, duration, length, separate, canUndo, onAdd, onSelect, onMove, onRemove, onUndo, onSeparate }: Props) {
  const t = useT()
  const list = useRef<HTMLOListElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const dragged = useRef<number | null>(null)
  /** Taşıma ya da silmeden sonra odağın gideceği kart. */
  const next = useRef<number | null | undefined>(undefined)
  const undo = useRef<HTMLButtonElement>(null)
  const undoing = useRef(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    // Art arda geri alınabilsin: düğme durdukça odak onda kalır.
    const stay = undoing.current && undo.current
    undoing.current = false
    if (stay) {
      next.current = undefined
      return stay.focus()
    }
    const id = next.current
    if (id === undefined) return
    next.current = undefined
    const card = list.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)
    ;(card ?? add.current)?.focus()
  }, [parts])

  const move = (part: Part, to: number) => {
    const from = parts.indexOf(part)
    if (to === from || to < 0 || to >= parts.length) return
    next.current = part.id
    setNote(t.parts.moved(from + 1, to + 1))
    onMove(part.id, to)
  }
  const remove = (part: Part) => {
    const index = parts.indexOf(part)
    next.current = (parts[index + 1] ?? parts[index - 1])?.id ?? null
    setNote(t.parts.removed(index + 1))
    onRemove(part.id)
  }

  return (
    <div className="parts" role="group" aria-labelledby="edit-parts">
      <h4 id="edit-parts">{t.parts.title}</h4>
      {!parts.length && <p className="hint">{t.parts.hint}</p>}
      {!!parts.length && (
        <ol ref={list} className="parts-list">
          {parts.map((part, i) => {
            const entries: MenuEntry[] = [
              ...(i > 0 ? [{ type: 'item' as const, label: t.parts.up, icon: <ArrowUp size={15} aria-hidden />, onSelect: () => move(part, i - 1) }] : []),
              ...(i < parts.length - 1 ? [{ type: 'item' as const, label: t.parts.down, icon: <ArrowDown size={15} aria-hidden />, onSelect: () => move(part, i + 1) }] : []),
              { type: 'item', label: t.parts.remove, icon: <Trash2 size={15} aria-hidden />, danger: true, onSelect: () => remove(part) }
            ]
            return (
              <li
                key={part.id}
                data-selected={part.id === selected || undefined}
                draggable
                onDragStart={(event) => {
                  dragged.current = part.id
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', String(i + 1))
                }}
                onDragOver={(event) => {
                  if (dragged.current !== null) event.preventDefault()
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const source = parts.find((p) => p.id === dragged.current)
                  if (source) move(source, i)
                }}
                onDragEnd={() => {
                  dragged.current = null
                }}
              >
                <button
                  type="button"
                  className="part-card"
                  data-id={part.id}
                  aria-pressed={part.id === selected}
                  onClick={() => onSelect(part.id)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete') return
                    event.preventDefault()
                    remove(part)
                  }}
                >
                  <span className="part-cover" aria-hidden>
                    {strip && (
                      <i
                        style={{
                          aspectRatio: `${strip.width} / ${strip.height}`,
                          '--strip': `url("${strip.image}")`,
                          backgroundSize: `${strip.count * 100}% 100%`,
                          backgroundPositionX: `${strip.count > 1 ? (stripIndex(0, part.start * 2, duration, strip.count) / (strip.count - 1)) * 100 : 0}%`
                        } as CSSProperties}
                      />
                    )}
                    <b>{i + 1}</b>
                  </span>
                  <span className="part-text">
                    <strong>{t.parts.part(i + 1)}</strong>
                    <span>{t.parts.range(formatDuration(part.start), formatDuration(part.end), formatDuration(part.end - part.start))}</span>
                  </span>
                </button>
                <Menu entries={entries} className="icon-button" label={t.parts.actions(i + 1)}>
                  <EllipsisVertical size={16} aria-hidden />
                </Menu>
              </li>
            )
          })}
        </ol>
      )}
      <div className="parts-bar">
        <button ref={add} type="button" className="button is-small" disabled={parts.length >= PART_LIMIT} onClick={onAdd}>
          <Plus size={15} aria-hidden />
          {t.parts.add}
        </button>
        {canUndo && (
          <button ref={undo} type="button" className="button is-small" onClick={() => {
            undoing.current = true
            next.current = selected
            onUndo()
          }}>
            <Undo2 size={15} aria-hidden />
            {t.parts.undo}
          </button>
        )}
        {!!parts.length && <span>{t.parts.total(formatDuration(length))}</span>}
      </div>
      {parts.length >= PART_LIMIT && <p className="hint">{t.parts.limit(PART_LIMIT)}</p>}
      {parts.length > 1 && (
        <Tiles name="result" legend={t.parts.result} values={['one', 'many'] as const} value={separate ? 'many' : 'one'} label={(v) => t.parts.results[v]} onChange={(v) => onSeparate(v === 'many')} />
      )}
      <p className="sr-only" role="status">{note}</p>
    </div>
  )
}
