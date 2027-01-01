import { Copy } from 'lucide-react'
import { useState } from 'react'
import { medianViews } from '@shared/insights'
import type { ChannelResearch, ResearchVideo } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { formatDuration, formatNumber } from '../../lib/format'
import { groupSame } from '../../lib/analysis'
import { extremes, markdown, parseRpm, publishHours, quarters, revenue, uploadFacts, weekdays, wordRows } from '../../lib/insights'
import { compact, multipleNumber } from '../../lib/research'
import { copyText } from '../../store/research'
import { VideoRow } from './parts'
import { Stats } from './Stats'
import './works.css'

/** İncele'den dönünce yazılan RPM yerinde kalsın. */
const kept = new Map<string, string>()

/** Pazartesiden başlar; 0 pazardır. */
const WEEK = [1, 2, 3, 4, 5, 6, 0]

interface Column { label: string; full: string; count: number; multiple?: number }

export function WhatWorks({ data }: { data: ChannelResearch }) {
  const t = useT()
  const lang = useLang()
  const w = t.research.works
  const [typed, setTyped] = useState(() => kept.get(data.url) ?? '')
  // TikTok izlenmeyi RPM ile ödemez: gelir hesabı yalnız YouTube içindir.
  const youtube = data.site !== 'tiktok'
  const [now] = useState(Date.now)
  const videos = data.videos

  const facts = uploadFacts(videos, now)
  const median = medianViews(videos)
  const compare = quarters(videos, now)
  const words = wordRows(videos, now, lang)
  const days = weekdays(videos, now)
  const hours = publishHours(videos, now)
  const ends = extremes(videos, now)
  const rpm = youtube ? parseRpm(typed) : undefined
  const money = rpm === undefined ? undefined : revenue(videos, rpm, now)

  const times = (value: number) => multipleNumber(value, lang)
  const list = (parts: (string | false | undefined)[]) => parts.filter((s): s is string => !!s)
  const amount = (value: number) => formatNumber(value, lang, value < 100 ? 2 : 0)
  const dayName = (day: number) => new Date(2023, 0, 1 + day).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { weekday: 'long' })

  const factLines = list([
    facts.interval !== undefined &&
      (facts.interval < 1 ? w.intervalHours(formatNumber(facts.interval * 24, lang)) : w.intervalDays(formatNumber(facts.interval, lang, 1))),
    facts.recent !== undefined && t.research.summaryRecent(facts.recent, facts.atLeast, false),
    facts.length !== undefined && w.length(formatDuration(facts.length)),
    median !== undefined && t.research.summaryMedian(compact(median, lang), false)
  ])
  const quarterLines = compare
    ? ([['best', compare.best], ['worst', compare.worst]] as const).map(([side, group]) =>
        `${w.quarter(side === 'best', group.count)}: ${list([group.length !== undefined && w.quarterLength(formatDuration(group.length)), w.quarterTitle(group.titleLength)]).join(', ')}`
      )
    : []
  const wordLines = words.map((row) => `${row.word}: ${w.word(row.count, times(row.multiple), times(row.rest))}`)
  const detail = (row: { count: number; multiple?: number }) =>
    list([w.weekday(row.count), row.multiple !== undefined && w.weekdayMultiple(times(row.multiple))]).join(', ')
  const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`
  const grouped = (rows: { label: string; detail: string }[]) => {
    const groups = groupSame(rows)
    const [only] = groups
    if (only && groups.length === 1 && rows.length > 1) return [w.same(only.labels.join(', '), only.detail)]
    return groups.map((g) => `${g.labels.join(', ')}: ${g.detail}`)
  }
  const dayLines = grouped(days?.rows.map((row) => ({ label: dayName(row.day), detail: detail(row) })) ?? [])
  const hourLines = grouped(hours?.map((row) => ({ label: `${clock(row.from)}-${clock(row.from + 3)}`, detail: detail(row) })) ?? [])
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const moneyLines = money
    ? list([
        money.recent !== undefined && w.revenueRecent(money.recentCount, amount(money.recent), facts.atLeast),
        money.median !== undefined && w.revenueMedian(amount(money.median))
      ])
    : []

  const copy = () => {
    const row = (v: ResearchVideo) => `${v.title} (${t.research.times(times(v.multiple!))}) ${v.url}`
    const text = markdown(`${data.title}: ${w.title}`, [
      { lines: [...factLines, w.note(videos.length)] },
      { heading: w.quarters, lines: quarterLines },
      { heading: w.words, lines: wordLines },
      { heading: w.weekdays, lines: dayLines },
      { heading: w.hours, lines: hourLines },
      { heading: w.best, lines: ends?.best.map(row) ?? [] },
      { heading: w.worst, lines: ends?.worst.map(row) ?? [] },
      { heading: w.revenue, lines: moneyLines.length ? [`${w.rpm}: ${typed.trim()}`, ...moneyLines, w.revenueNote] : [] }
    ])
    void copyText(text, w.copied)
  }

  const rows = (heading: string, items: ResearchVideo[]) => (
    <div className="panel">
      <h4>{heading}</h4>
      <ul className="videos">
        {items.map((video) => (
          <VideoRow key={video.id} video={video} />
        ))}
      </ul>
    </div>
  )
  const top = Math.max(1, ...words.map((row) => Math.max(row.multiple, row.rest)))
  const dayColumns = days && WEEK.map((day) => {
    const row = days.rows.find((r) => r.day === day)
    return { label: new Date(2023, 0, 1 + day).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { weekday: 'short' }), full: dayName(day), count: row?.count ?? 0, multiple: row?.multiple }
  })
  const hourColumns = hours && Array.from({ length: 8 }, (_, i) => {
    const row = hours.find((r) => r.from === i * 3)
    return { label: String(i * 3).padStart(2, '0'), full: `${clock(i * 3)}-${clock(i * 3 + 3)}`, count: row?.count ?? 0, multiple: row?.multiple }
  })
  const columns = (heading: string, items: Column[]) => (
    <div className="panel">
      <h4>{heading}</h4>
      <ul className="columns">
        {items.map((item) => (
          <li key={item.full} data-high={(item.multiple ?? 0) >= 2 || undefined} title={`${item.full}: ${detail(item)}`}>
            <span className="sr-only">{item.full}: {detail(item)}</span>
            <span aria-hidden className="columns-count">{item.count || ''}</span>
            <span aria-hidden className="columns-bar" style={{ height: `${(item.count / Math.max(...items.map((c) => c.count))) * 100}%` }} />
            <span aria-hidden className="columns-label">{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )

  return (
    <section className="works" aria-labelledby="works-heading">
      <h3 id="works-heading" className="sr-only">{w.title}</h3>
      <div className="works-head">
        <p className="hint">{w.note(videos.length)}</p>
        <button type="button" className="button is-small" onClick={copy}>
          <Copy size={15} aria-hidden /> {w.copy}
        </button>
      </div>
      <Stats
        items={[
          {
            name: w.tileInterval,
            value: facts.interval === undefined ? undefined : facts.interval < 1 ? w.hoursShort(formatNumber(facts.interval * 24, lang)) : w.days(formatNumber(facts.interval, lang, 1))
          },
          { name: w.tileLength, value: facts.length === undefined ? undefined : formatDuration(facts.length) }
        ]}
      />
      <div className="works-grid">
      {words.length > 0 && (
        <div className="panel">
          <h4>{w.words}</h4>
          <p className="hint">{w.key}</p>
          <ul className="word-bars">
            {words.map((row) => (
              <li key={row.word} data-high={row.multiple >= 2 || undefined}>
                <span dir="auto">{row.word}</span>
                <span aria-hidden className="word-track"><span style={{ width: `${(row.multiple / top) * 100}%` }} /></span>
                <strong>{t.research.times(times(row.multiple))}</strong>
                <small>{w.weekday(row.count)}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {compare && (
        <div className="panel">
          <h4>{w.quarters}</h4>
          <table className="sides">
            <thead><tr><td /><th scope="col">{w.bestSide(compare.best.count)}</th><th scope="col">{w.worstSide(compare.worst.count)}</th></tr></thead>
            <tbody>
              {compare.best.length !== undefined && compare.worst.length !== undefined && (
                <tr><th scope="row">{w.rowLength}</th><td>{formatDuration(compare.best.length)}</td><td>{formatDuration(compare.worst.length)}</td></tr>
              )}
              <tr><th scope="row">{w.rowTitle}</th><td>{w.characters(compare.best.titleLength)}</td><td>{w.characters(compare.worst.titleLength)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
      {dayColumns && columns(w.weekdays, dayColumns)}
      {hourColumns && columns(w.hours, hourColumns)}
      {days && <p className="hint works-wide">{w.columnKey} {w.weekdayNote(days.total, zone)}</p>}
      {ends && rows(w.best, ends.best)}
      {ends && rows(w.worst, ends.worst)}
      {youtube && (
        <div className="panel works-wide">
          <h4>{w.revenue}</h4>
          <p className="hint">{w.revenueNote}</p>
          <label className="rpm">
            <span>{w.rpm}</span>
            <input
              className="input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              maxLength={12}
              value={typed}
              aria-invalid={(!!typed.trim() && rpm === undefined) || undefined}
              onChange={(e) => { kept.set(data.url, e.target.value); setTyped(e.target.value) }}
            />
          </label>
          <div role="status">
            {!!typed.trim() && rpm === undefined && <p className="hint">{w.rpmInvalid}</p>}
            {moneyLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
      )}
      </div>
    </section>
  )
}
