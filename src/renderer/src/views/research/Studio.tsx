import { FileSpreadsheet } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { FilePick } from '../../components/FilePick'
import { useLang, useT } from '../../i18n'
import { formatDuration, formatNumber } from '../../lib/format'
import { useKept } from '../../lib/kept'
import { createSequencer } from '../../lib/research'
import { parseStudio, STUDIO_BYTES, studioLists, type StudioData, type StudioRow } from '../../lib/studio'
import { ToolHead } from './ToolParts'
import './studio.css'

const SHOWN = 10
const next = createSequencer()

export function Studio() {
  const t = useT()
  const lang = useLang()
  const w = t.research.studio
  const [data, setData] = useKept<StudioData | undefined>('studio', undefined)
  const [bad, setBad] = useState(false)
  const [all, setAll] = useState(false)

  const choose = async (file: File) => {
    const current = next()
    const parsed = file.size <= STUDIO_BYTES ? parseStudio(await file.text().catch(() => '')) : null
    // Okuma sürerken başka dosya seçildiyse son seçilen kalır.
    if (!current()) return
    setData(parsed ?? undefined)
    setBad(!parsed)
    setAll(false)
  }

  const [over, setOver] = useState(false)
  /** Bırakılan dosya uygulamanın bağlantı bırakma alanına gitmesin. */
  const drag = (event: DragEvent, inside: boolean) => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    setOver(inside)
  }

  const number = (value: number) => formatNumber(value, lang)
  /** Bir sayı sütunu: değer ve listedeki en büyüğe göre çubuk. */
  const rows = (items: StudioRow[], label: string) => {
    const columns = (['impressions', 'ctr', 'views', 'duration'] as const).filter((key) => items.some((row) => row[key] !== undefined))
    const most = (key: (typeof columns)[number]) => Math.max(...(data?.rows ?? []).map((row) => row[key] ?? 0), 0)
    const shown = (key: (typeof columns)[number], value: number) => (key === 'duration' ? formatDuration(value) : key === 'ctr' ? w.percent(formatNumber(value, lang, 1)) : number(value))
    return (
      <div className="studio-scroll">
        <table className="studio-table" aria-label={label}>
          <thead>
            <tr>
              <th scope="col">{w.columns.title}</th>
              {columns.map((key) => (
                <th key={key} scope="col">{w.short[key]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((row, i) => (
              <tr key={`${row.id}-${i}`}>
                <th scope="row" dir="auto">{row.title}</th>
                {columns.map((key) => {
                  const value = row[key]
                  const max = most(key)
                  return (
                    <td key={key} data-name={w.short[key]}>
                      {/* Bilinmeyen değer boş kalır. */}
                      {value !== undefined && (
                        <>
                          {shown(key, value)}
                          {max > 0 && <span className="studio-bar" aria-hidden><span style={{ width: `${(value / max) * 100}%` }} /></span>}
                        </>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  const lists = data && studioLists(data.rows)

  return (
    <section className="tool-page" aria-labelledby="studio-heading">
      <ToolHead id="studio-heading" title={w.title} lead={w.lead} />
      <div
        className="studio-drop"
        data-over={over || undefined}
        data-small={data ? true : undefined}
        onDragEnter={(e) => drag(e, true)}
        onDragOver={(e) => drag(e, true)}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          drag(e, false)
          const file = e.dataTransfer.files[0]
          if (file) void choose(file)
        }}
      >
        <FileSpreadsheet size={32} aria-hidden />
        <p className="studio-drop-title">{w.drop}</p>
        <FilePick label={w.file} accept=".csv,text/csv" onPick={(file) => void choose(file)} />
        <p className="hint">{w.local}</p>
      </div>
      {bad && <p className="studio-bad" role="alert">{w.bad}</p>}
      {!data && (
        <ol className="studio-steps">
          {w.steps.map((step, i) => (
            <li key={step.title}>
              <span aria-hidden>{i + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
      )}
      {data && (
        <>
          <p className="studio-read" role="status">{w.read(data.rows.length)}</p>
          {data.missing.length > 0 && <p className="hint">{w.missing(data.missing.map((key) => w.columns[key]).join(', '))}</p>}
          {lists && (
            <>
              <p className="hint">{w.medians(number(Math.round(lists.impressions)), formatNumber(lists.ctr, lang, 1))}</p>
              <div className="studio-lists">
                {(['weakCover', 'underShown'] as const).map((key) => (
                  <div key={key} className="panel">
                    <h3>{w[key]}</h3>
                    {lists[key].length ? rows(lists[key], w[key]) : <p className="hint">{w.noRows}</p>}
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="panel studio-all">
            <h3>{w.all}</h3>
            {rows(all ? data.rows : data.rows.slice(0, SHOWN), w.all)}
            {data.rows.length > SHOWN && (
              <button type="button" className="button is-small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.research.showLess : t.research.showAll(data.rows.length)}</button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
