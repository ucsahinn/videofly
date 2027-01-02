/** Niş bul: konu x kanal haritası, "siz nerede olurdunuz" ve boş süzgeç açıklaması. */
import { useDraw } from './motion'
import { X } from 'lucide-react'
import { useId, useRef } from 'react'
import type { NicheResearch } from '@shared/types'
import { Select } from '../../components/controls'
import { useLang } from '../../i18n'
import { map } from '../../i18n/map'
import { parseCount } from '../../lib/followers'
import { buildMap, heatLevel, standing, type Standing } from '../../lib/nicheMap'
import { compact } from '../../lib/research'
import { useNicheView } from '../../store/niche'
import { useStore } from '../../store/store'
import { CoverWall } from './CoverWall'

/** Boş sonucun nedeni: tek başına kaldırılınca sonuç getiren süzgeçler, düğmeleriyle. */
export function Blocked({ found, clearAll }: { found: { name: string; back: string; remove: () => void }[]; clearAll: () => void }) {
  const m = map[useLang()]
  const box = useRef<HTMLDivElement>(null)
  /** Basılan düğme kalkar: odak ekranın başına değil, geri gelen sonuçların bölümüne gider. */
  const act = (run: () => void) => {
    const home = box.current?.parentElement
    requestAnimationFrame(() => {
      if (!home?.isConnected) return
      if (home.tabIndex < 0) home.tabIndex = -1
      home.focus({ preventScroll: true })
    })
    run()
  }
  return (
    <div ref={box} className="nothing niche-blocked">
      <p role="status">{m.zeroed}</p>
      {found.map((f) => (
        <div key={f.name}>
          <p>{m.culprit(f.name, f.back)}</p>
          <button type="button" className="button is-small" onClick={() => act(f.remove)}>{m.remove(f.name)}</button>
        </div>
      ))}
      {!found.length && <p>{m.several}</p>}
      {found.length !== 1 && (
        <button type="button" className="button is-small" onClick={() => act(clearAll)}>{m.removeAll}</button>
      )}
    </div>
  )
}

export function TopicMap({ result, channels }: { result: NicheResearch; channels: NicheResearch['channels'] }) {
  const draw = useDraw()
  const lang = useLang()
  const m = map[lang]
  const open = useNicheView((s) => s.cell)
  const { columns, rows, max } = buildMap(result.term, result.branches, channels)
  const cells = useRef(new Map<string, HTMLButtonElement>())
  const heading = useRef<HTMLHeadingElement>(null)
  const openRow = rows.find((r) => r.channel.url === open?.url)
  const openCell = openRow?.cells[columns.findIndex((c) => c.term === open?.term)]
  const key = (url: string, term: string) => `${url}\n${term}`

  if (!rows.some((r) => r.cells.some(Boolean))) return <p className="nothing">{m.nothing}</p>

  const show = (url: string, term: string) => {
    useNicheView.setState({ cell: { url, term } })
    requestAnimationFrame(() => heading.current?.focus())
  }
  const close = () => {
    const button = open && cells.current.get(key(open.url, open.term))
    useNicheView.setState({ cell: undefined })
    button?.focus()
  }

  return (
    <div className="niche-map" {...draw}>
      <p className="hint">{m.note}</p>
      <p className="niche-map-legend">
        <span aria-hidden className="niche-map-scale">{[1, 2, 3, 4].map((level) => <i key={level} data-level={level} />)}</span>
        {m.legend}
      </p>
      <div className="niche-map-scroll" role="region" aria-label={m.table} tabIndex={0}>
        <table className="draws">
          <thead>
            <tr>
              <th scope="col">{m.channel}</th>
              {columns.map((column) => (
                <th key={column.term} scope="col">
                  <bdi>{column.term}</bdi>
                  <small>{m.matched(column.shown.join(', '))}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ channel, cells: row }) => (
              <tr key={channel.url}>
                <th scope="row"><bdi>{channel.title}</bdi></th>
                {row.map((cell, i) => {
                  const term = columns[i]!.term
                  if (!cell) return <td key={term}><span className="sr-only">{m.unseen}</span></td>
                  const median = cell.median === undefined ? '' : compact(cell.median, lang)
                  const id = key(channel.url, term)
                  return (
                    <td key={term}>
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) cells.current.set(id, el)
                          else cells.current.delete(id)
                        }}
                        data-level={heatLevel(cell.median, max)}
                        aria-pressed={open?.url === channel.url && open.term === term}
                        aria-label={m.cell(channel.title, term, cell.videos.length, median)}
                        onClick={() => show(channel.url, term)}
                      >
                        {median && <strong>{median}</strong>}
                        <span>{m.videos(cell.videos.length)}</span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && openRow && openCell && (
        <section className="niche-map-open" aria-labelledby="niche-map-open">
          <div>
            <h3 id="niche-map-open" ref={heading} tabIndex={-1} dir="auto">{m.openTitle(openRow.channel.title, open.term)}</h3>
            <button type="button" className="button is-small" onClick={close}>
              <X size={15} aria-hidden /> {m.close}
            </button>
          </div>
          <CoverWall videos={openCell.videos} />
        </section>
      )}
    </div>
  )
}

export function Place({ result }: { result: NicheResearch }) {
  const lang = useLang()
  const m = map[lang]
  const id = useId()
  const me = useNicheView((s) => s.me)
  const watched = useStore((s) => s.watched)
  const set = (patch: Partial<typeof me>) => useNicheView.setState({ me: { ...useNicheView.getState().me, ...patch } })
  const fill = (url: string) => {
    const channel = watched.find((w) => w.url === url)
    if (!channel) return set({ own: '' })
    // Bilinmeyen değer boş kalır.
    set({
      own: url,
      subs: String(channel.followers?.at(-1)?.count ?? ''),
      views: channel.medianViews === undefined ? '' : String(Math.round(channel.medianViews))
    })
  }
  const fields = [
    { key: 'subs' as const, label: m.mySubs, title: m.bySubs, by: 'followers' as const, skipped: m.skippedSubs },
    { key: 'views' as const, label: m.myViews, title: m.byViews, by: 'medianViews' as const, skipped: m.skippedViews }
  ]
  const ownListed = result.channels.some((c) => c.url === me.own)

  return (
    <div className="niche-place">
      <p className="hint">{m.placeNote}</p>
      {watched.length > 0 && (
        <div className="niche-place-fill">
          <span aria-hidden>{m.fill}</span>
          <Select label={m.fill} value={me.own} onChange={fill} options={[{ value: '', label: m.typed }, ...watched.map((w) => ({ value: w.url, label: w.title }))]} />
        </div>
      )}
      <div className="niche-place-columns">
        {fields.map(({ key, label, title, by, skipped }) => {
          const value = parseCount(me[key])
          const bad = Number.isNaN(value)
          const found = value === undefined || bad ? undefined : standing(result.channels, by, value, me.own || undefined)
          return (
            <section key={key} className="panel" aria-labelledby={`${id}-${key}-title`}>
              <h3 id={`${id}-${key}-title`}>{title}</h3>
              <label htmlFor={`${id}-${key}`}>{label}</label>
              <input
                id={`${id}-${key}`}
                className="input"
                type="text"
                inputMode="numeric"
                maxLength={15}
                autoComplete="off"
                value={me[key]}
                aria-invalid={bad || undefined}
                aria-describedby={bad ? `${id}-${key}-bad` : undefined}
                onChange={(event) => set({ [key]: event.target.value })}
              />
              {bad && <small id={`${id}-${key}-bad`} className="niche-place-bad">{m.bad}</small>}
              <div role="status">
                {found ? (
                  <p className="niche-place-rank">
                    <strong>{m.rank(found.rank)}</strong>
                    <span>{m.among(found.total)}</span>
                  </p>
                ) : (
                  !bad && <p className="hint">{m.empty}</p>
                )}
              </div>
              {found && <Ladder found={found} />}
              {found && found.unknown > 0 && <p className="hint">{skipped(found.unknown)}</p>}
            </section>
          )
        })}
      </div>
      {ownListed && <p className="hint">{m.own}</p>}
      <p className="hint">{m.basis}</p>
    </div>
  )
}

/** Sıranın kendisi: büyükten küçüğe, sizin satırınız sarı. */
function Ladder({ found }: { found: Standing }) {
  const lang = useLang()
  const m = map[lang]
  const max = Math.max(1, ...found.rows.map((r) => r.value))
  return (
    <ol className="niche-ladder">
      {found.rows.map((row) => (
        <li key={row.url} data-you={row.you || undefined}>
          <bdi>{row.you ? m.you : row.title}</bdi>
          <span>{compact(row.value, lang)}</span>
          <i aria-hidden><b style={{ width: `${(row.value / max) * 100}%` }} /></i>
        </li>
      ))}
    </ol>
  )
}
