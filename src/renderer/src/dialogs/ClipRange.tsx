import { useEffect, useState, type CSSProperties } from 'react'
import type { Clip } from '@shared/types'
import { useT } from '../i18n'
import { formatDuration, parseTime } from '../lib/format'

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (seconds: number) => void }) {
  const [draft, setDraft] = useState(formatDuration(value))
  useEffect(() => setDraft(formatDuration(value)), [value])
  const commit = () => {
    const seconds = parseTime(draft)
    if (seconds === null) setDraft(formatDuration(value))
    else {
      onCommit(seconds)
      setDraft(formatDuration(value))
    }
  }
  return (
    <label className="clip-field">
      <span>{label}</span>
      <input
        className="input"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          commit()
        }}
      />
    </label>
  )
}

export function ClipRange({ duration, clip, onChange }: { duration: number; clip: Clip; onChange: (clip: Clip) => void }) {
  const t = useT()
  const setStart = (value: number) => onChange({ start: Math.max(0, Math.min(value, clip.end - 1)), end: clip.end })
  const setEnd = (value: number) => onChange({ start: clip.start, end: Math.min(duration, Math.max(value, clip.start + 1)) })
  const style = { '--from': clip.start / duration, '--to': clip.end / duration } as CSSProperties

  return (
    <div className="clip">
      <div className="range" style={style}>
        <span className="range-fill" />
        <input type="range" min={0} max={duration} value={clip.start} aria-label={t.options.start} aria-valuetext={formatDuration(clip.start)} onChange={(e) => setStart(Number(e.target.value))} />
        <input type="range" min={0} max={duration} value={clip.end} aria-label={t.options.end} aria-valuetext={formatDuration(clip.end)} onChange={(e) => setEnd(Number(e.target.value))} />
      </div>
      <div className="clip-fields">
        <TimeField label={t.options.start} value={clip.start} onCommit={setStart} />
        <p>{t.options.clipLength(formatDuration(clip.end - clip.start))}</p>
        <TimeField label={t.options.end} value={clip.end} onCommit={setEnd} />
      </div>
    </div>
  )
}
