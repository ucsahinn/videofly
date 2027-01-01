import { useState, type ChangeEvent } from 'react'
import { useLang, useT } from '../../i18n'
import { formatDuration, formatNumber } from '../../lib/format'
import { parseStudio, STUDIO_BYTES, studioLists, type StudioData, type StudioRow } from '../../lib/studio'
import { Fold } from './Fold'

const SHOWN = 10

export function Studio() {
  const t = useT()
  const lang = useLang()
  const w = t.research.studio
  const [data, setData] = useState<StudioData>()
  const [bad, setBad] = useState(false)
  const [all, setAll] = useState(false)

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const parsed = file.size <= STUDIO_BYTES ? parseStudio(await file.text().catch(() => '')) : null
    setData(parsed ?? undefined)
    setBad(!parsed)
    setAll(false)
  }

  const number = (value: number) => formatNumber(value, lang)
  const rows = (items: StudioRow[]) => (
    <ul className="traces">
      {items.map((row, i) => (
        <li key={`${row.id}-${i}`}>
          <strong dir="auto">{row.title}</strong>
          <p className="traces-line row-meta">
            {row.views !== undefined && <span>{t.collection.views(number(row.views))}</span>}
            {row.impressions !== undefined && <span>{w.impressions(number(row.impressions))}</span>}
            {row.ctr !== undefined && <span>{w.ctr(formatNumber(row.ctr, lang, 1))}</span>}
            {row.duration !== undefined && <span>{w.duration(formatDuration(row.duration))}</span>}
          </p>
        </li>
      ))}
    </ul>
  )
  const lists = data && studioLists(data.rows)

  return (
    <Fold title={w.title}>
      <p>{w.export}</p>
      <p className="hint">{w.local}</p>
      <label className="rpm">
        <span>{w.file}</span>
        <input type="file" accept=".csv,text/csv" onChange={(e) => void choose(e)} />
      </label>
      {bad && <p role="alert">{w.bad}</p>}
      {data && (
        <>
          <p role="status">{w.read(data.rows.length)}</p>
          {data.missing.length > 0 && <p className="hint">{w.missing(data.missing.map((key) => w.columns[key]).join(', '))}</p>}
          {lists && (
            <>
              <p className="hint">{w.medians(number(Math.round(lists.impressions)), formatNumber(lists.ctr, lang, 1))}</p>
              <h4>{w.weakCover}</h4>
              {lists.weakCover.length ? rows(lists.weakCover) : <p className="hint">{w.noRows}</p>}
              <h4>{w.underShown}</h4>
              {lists.underShown.length ? rows(lists.underShown) : <p className="hint">{w.noRows}</p>}
            </>
          )}
          <h4>{w.all}</h4>
          {rows(all ? data.rows : data.rows.slice(0, SHOWN))}
          {data.rows.length > SHOWN && (
            <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.research.showLess : t.research.showAll(data.rows.length)}</button>
          )}
        </>
      )}
    </Fold>
  )
}
