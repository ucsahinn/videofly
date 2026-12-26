import { Check, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { CollectionAnalysis, CollectionEntry, ErrorCode } from '@shared/types'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import { matches } from '../lib/list'
import { add, reportAdd, toast, dict, whenChoosable } from '../store/actions'
import { useStore } from '../store/store'

const ROW = 60
const close = () => useStore.setState({ dialog: null })
const failed = (code: ErrorCode) => toast(`${dict().errors[code].what} ${dict().errors[code].next}`)

async function download(analysis: CollectionAnalysis, id: string | null, entries: CollectionEntry[]): Promise<void> {
  const all = entries.length === analysis.entries.length
  let rowId = id
  if (!rowId) {
    // Liste klasörü kuralı işlesin diye önce liste satırı açılır, seçim onun üzerinden yapılır.
    const added = await api().add({ text: analysis.url, allowDuplicate: true })
    rowId = added.added[0] ?? null
    if (!rowId || !(await whenChoosable(rowId))) {
      await add({ text: entries.map((e) => e.url).join('\n'), allowDuplicate: true })
      return
    }
  }
  const result = await api().chooseEntries(rowId, all ? null : entries.map((e) => e.id))
  if (result.ok) reportAdd(result.value, { text: analysis.url })
  else failed(result.error.code)
}

export function CollectionById({ id }: { id: string }) {
  const t = useT()
  const [analysis, setAnalysis] = useState<CollectionAnalysis | null>(null)
  const [error, setError] = useState<ErrorCode | null>(null)

  useEffect(() => {
    let alive = true
    void api()
      .collection(id)
      .then((result) => {
        if (!alive) return
        if (result.ok) setAnalysis(result.value)
        else setError(result.error.code)
      })
    return () => {
      alive = false
    }
  }, [id])

  if (analysis) return <CollectionPicker analysis={analysis} id={id} />
  return (
    <Dialog title={t.collection.loading} onClose={close}>
      <div className="dialog-message" role="status">
        {error ? (<><p>{t.errors[error].what}</p><p>{t.errors[error].next}</p></>) : <p>{t.collection.loading}</p>}
      </div>
    </Dialog>
  )
}

export function CollectionPicker({ analysis, id }: { analysis: CollectionAnalysis; id: string | null }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(() => new Set(analysis.entries.filter((e) => !e.alreadyDownloaded).map((e) => e.id)))
  const [active, setActive] = useState(0)
  const [view, setView] = useState({ top: 0, height: 420 })
  const list = useRef<HTMLDivElement>(null)

  const shown = useMemo(
    () => (query.trim() ? analysis.entries.filter((e) => matches(`${e.title} ${e.author ?? ''}`, query)) : analysis.entries),
    [analysis, query]
  )

  useEffect(() => {
    const node = list.current
    if (!node) return
    const observer = new ResizeObserver(() => setView((v) => ({ ...v, height: node.clientHeight })))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setActive(0)
    if (list.current) list.current.scrollTop = 0
  }, [query])

  const first = Math.max(0, Math.floor(view.top / ROW) - 4)
  const last = Math.min(shown.length, Math.ceil((view.top + view.height) / ROW) + 4)

  const toggle = (entryId: string) =>
    setPicked((current) => {
      const next = new Set(current)
      if (!next.delete(entryId)) next.add(entryId)
      return next
    })
  const setShown = (on: boolean) =>
    setPicked((current) => {
      const next = new Set(current)
      for (const entry of shown) {
        if (on) next.add(entry.id)
        else next.delete(entry.id)
      }
      return next
    })

  function move(index: number) {
    const next = Math.max(0, Math.min(shown.length - 1, index))
    setActive(next)
    const node = list.current
    if (!node) return
    if (next * ROW < node.scrollTop) node.scrollTop = next * ROW
    else if ((next + 1) * ROW > node.scrollTop + node.clientHeight) node.scrollTop = (next + 1) * ROW - node.clientHeight
  }

  function onKeyDown(event: KeyboardEvent) {
    const entry = shown[active]
    if (event.key === 'ArrowDown') move(active + 1)
    else if (event.key === 'ArrowUp') move(active - 1)
    else if (event.key === 'PageDown') move(active + Math.floor(view.height / ROW))
    else if (event.key === 'PageUp') move(active - Math.floor(view.height / ROW))
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(shown.length - 1)
    else if (event.key === ' ' && entry) toggle(entry.id)
    else if (event.ctrlKey && event.key.toLowerCase() === 'a') setShown(true)
    else return
    event.preventDefault()
  }

  const chosen = analysis.entries.filter((e) => picked.has(e.id))
  const submit = () => {
    close()
    void download(analysis, id, chosen)
  }

  return (
    <Dialog
      title={analysis.title}
      size="large"
      onClose={close}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">{t.collection.selected(chosen.length, analysis.entries.length)}</p>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={!chosen.length} onClick={submit}>{t.collection.confirm(chosen.length)}</button>
        </>
      }
    >
      <div className="picker">
        <div className="picker-tools">
          <label className="toolbar-search">
            <Search size={15} aria-hidden />
            <input type="search" autoFocus spellCheck={false} autoComplete="off" aria-label={t.collection.search} placeholder={t.collection.search} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="button" className="text-button" onClick={() => setShown(true)}>{t.collection.selectAll}</button>
          <button type="button" className="text-button" onClick={() => setShown(false)}>{t.collection.selectNone}</button>
        </div>
        <div
          ref={list}
          className="picker-list"
          role="listbox"
          tabIndex={0}
          aria-label={analysis.title}
          aria-multiselectable="true"
          aria-activedescendant={shown[active] ? `entry-${active}` : undefined}
          onScroll={(event) => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}
          onKeyDown={onKeyDown}
        >
          {!shown.length && <p className="nothing">{t.collection.noMatch}</p>}
          <div style={{ height: shown.length * ROW }} role="presentation">
            {shown.slice(first, last).map((entry, i) => {
              const index = first + i
              const on = picked.has(entry.id)
              return (
                <div
                  key={entry.id}
                  id={`entry-${index}`}
                  role="option"
                  aria-selected={on}
                  aria-setsize={shown.length}
                  aria-posinset={index + 1}
                  className={index === active ? 'entry is-active' : 'entry'}
                  style={{ transform: `translateY(${index * ROW}px)` }}
                  onClick={() => {
                    setActive(index)
                    toggle(entry.id)
                  }}
                >
                  <span className="entry-box">{on && <Check size={14} strokeWidth={3} />}</span>
                  {entry.thumb ? <img src={entry.thumb} alt="" width={80} height={45} loading="lazy" decoding="async" /> : <span className="entry-blank" />}
                  <span className="entry-text">
                    <bdi>{entry.title}</bdi>
                    <small>
                      {entry.duration !== undefined && <span>{formatDuration(entry.duration)}</span>}
                      {entry.alreadyDownloaded && <span data-tone="ok">{t.collection.downloaded}</span>}
                    </small>
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
