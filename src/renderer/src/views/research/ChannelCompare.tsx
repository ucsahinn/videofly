import { useId } from 'react'
import type { WatchedChannel } from '@shared/types'
import { homeText } from '../../i18n/home'
import { useLang } from '../../i18n'
import { compareCells, MAX_CHANNELS, MIN_CHANNELS, subscriberTrend } from '../../lib/channelCompare'
import { RANGES, type Range } from '../../lib/followers'
import { formatNumber } from '../../lib/format'
import { useKept } from '../../lib/kept'
import { compact } from '../../lib/research'
import { SeriesSample, TrendChart } from './CompareChart'

export function ChannelCompare({ watched }: { watched: WatchedChannel[] }) {
  const lang = useLang()
  const s = homeText[lang].compare
  const name = useId()
  const [chosen, setChosen] = useKept<string[] | undefined>('compare-channels', undefined)
  const [range, setRange] = useKept<Range>('compare-range', 28)
  // İzlemesi bırakılan kanal seçimden de düşer. Sıra izleme listesinindir: renk seçme sırasına göre oynamasın.
  const ids = new Set(chosen ?? watched.slice(0, MIN_CHANNELS).map((w) => w.id))
  const picked = watched.filter((w) => ids.has(w.id)).slice(0, MAX_CHANNELS)
  const full = picked.length >= MAX_CHANNELS
  const toggle = (id: string) => {
    const now = picked.map((w) => w.id)
    if (now.includes(id)) setChosen(now.filter((x) => x !== id))
    else if (!full) setChosen([...now, id])
  }

  const now = Date.now()
  const ready = picked.length >= MIN_CHANNELS
  const trend = ready ? subscriberTrend(picked, range, now) : undefined
  const signed = (value: number, options: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { signDisplay: 'exceptZero', ...options }).format(value)
  const percent = (ratio: number) => signed(ratio, { style: 'percent', maximumFractionDigits: 2 })
  const date = (at: number) => new Date(at).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short' })
  const few = <span className="few">{s.few}</span>
  const drawn = (id: string) => !!trend?.lines.find((l) => l.id === id)?.parts.length
  const missing = picked.filter((w) => !drawn(w.id))

  return (
    <section aria-labelledby="compare-heading" className="channel-compare">
      <h2 id="compare-heading">{s.title}</h2>
      <p className="hint">{s.note}</p>
      <div className="compare-controls">
        <fieldset>
          <legend className="hint">{s.pick}</legend>
          <div className="presets">
            {watched.map((channel) => {
              const on = picked.includes(channel)
              return (
                <button key={channel.id} type="button" className="word-chip" aria-pressed={on} aria-disabled={(!on && full) || undefined} onClick={() => toggle(channel.id)}>
                  <span dir="auto">{channel.title}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
        <fieldset className="segmented">
          <legend className="sr-only">{s.range}</legend>
          {RANGES.map((value) => (
            <label key={value}>
              <input type="radio" name={name} checked={range === value} onChange={() => setRange(value)} />
              <span>{s.ranges[value]}</span>
            </label>
          ))}
        </fieldset>
      </div>
      <p className="hint" role="status">{full && watched.length > MAX_CHANNELS ? s.full : ''}</p>
      {!ready ? (
        <p className="nothing">{s.tooFew}</p>
      ) : (
        <>
          <div className="panel compare-scroll">
            <table aria-labelledby="compare-heading">
              <thead>
                <tr>
                  <th scope="col">{s.channel}</th>
                  <th scope="col">{s.subscribers}</th>
                  <th scope="col">{s.uploads}</th>
                  <th scope="col">{s.median}</th>
                </tr>
              </thead>
              <tbody>
                {picked.map((channel, i) => {
                  const cells = compareCells(channel, range, now)
                  const subs = cells.subscribers
                  return (
                    <tr key={channel.id}>
                      <th scope="row">
                        <SeriesSample index={i} /> <span dir="auto">{channel.title}</span>
                      </th>
                      <td>
                        {subs ? (
                          <>
                            <strong>{signed(subs.change, { notation: 'compact', maximumFractionDigits: 1 })}</strong>
                            {subs.ratio !== undefined && <span>{percent(subs.ratio)}</span>}
                            <small>{s.measured(subs.days)}</small>
                          </>
                        ) : few}
                      </td>
                      <td>
                        {cells.uploads ? <strong>{cells.uploads.atLeast ? s.atLeast(formatNumber(cells.uploads.count, lang)) : formatNumber(cells.uploads.count, lang)}</strong> : few}
                      </td>
                      <td>
                        {cells.median ? (
                          <>
                            <strong>{compact(cells.median.value, lang)}</strong>
                            <small>{s.sample(cells.median.count)}</small>
                          </>
                        ) : few}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="panel compare-trend">
            <h3>{s.chart}</h3>
            {trend ? (
              <>
                <TrendChart
                  trend={trend}
                  names={picked.map((w) => w.title)}
                  label={`${s.chart}: ${picked.filter((w) => drawn(w.id)).map((w) => {
                    const last = trend.lines.find((l) => l.id === w.id)!.parts.at(-1)!.at(-1)!
                    return `${w.title} ${percent(last.ratio)}`
                  }).join(', ')}`}
                  from={date(trend.from)}
                  to={date(trend.to)}
                  scale={percent}
                />
                <p className="hint">{s.chartNote}</p>
                {missing.length > 0 && <p className="hint">{s.noLine(missing.map((w) => w.title).join(', '))}</p>}
              </>
            ) : (
              <p className="nothing">{s.chartEmpty}</p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
