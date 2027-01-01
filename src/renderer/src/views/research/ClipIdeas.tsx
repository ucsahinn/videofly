import { ExternalLink, Film } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Clip, ErrorCode, Transcript, VideoResearch } from '@shared/types'
import { api } from '../../api'
import { Still } from '../../components/Thumb'
import { useT } from '../../i18n'
import { clipIdeas, LENGTHS, momentUrl, punctuated, totalSeconds, type ClipIdea, type ClipLength } from '../../lib/clipIdeas'
import { formatDuration } from '../../lib/format'
import { Failed } from './Failed'
import './clips.css'

interface Props {
  data: VideoResearch
  transcript: {
    state: { status: 'idle' | 'loading' } | { status: 'done'; value: Transcript | null } | { status: 'error'; code: ErrorCode }
    fetch: () => unknown
  }
  /** Kuyruğa girmiş kesitlerin anahtarları. */
  queued: Record<string, boolean>
  onCut: (keys: string[], clips: Clip[], vertical: boolean) => Promise<void>
}

const keyOf = (idea: ClipIdea) => `${idea.start}-${idea.end}`
const rangeOf = (idea: ClipIdea) => `${formatDuration(idea.start)} - ${formatDuration(idea.end)}`

export function ClipIdeas({ data, transcript, queued, onCut }: Props) {
  const t = useT()
  const w = t.clips
  const [length, setLength] = useState<ClipLength>('medium')
  const [picked, setPicked] = useState<string[]>([])
  const [active, setActive] = useState<string>()
  const { state, fetch } = transcript
  const lines = state.status === 'done' ? state.value?.lines : undefined
  const ideas = useMemo(() => clipIdeas(data, lines, length), [data, lines, length])
  const total = totalSeconds(data)
  const sources = data.heatmap.length > 0 || data.chapters.length > 0
  // Uzunluk ya da döküm değişince sınırlar kayar: listede kalmayan seçim sayılmaz.
  const selected = ideas.filter((i) => picked.includes(keyOf(i)))
  const waiting = selected.filter((i) => !queued[`v:${keyOf(i)}`])

  const cutSelected = () => {
    if (!waiting.length) return
    setPicked([])
    void onCut(waiting.map((i) => `v:${keyOf(i)}`), waiting, true)
  }

  return (
    <section className="clip-ideas" aria-labelledby="clips-heading">
      <h3 id="clips-heading">{w.title}</h3>
      {sources ? <p className="hint">{w.note}</p> : <p className="hint">{data.partial ? w.nothingPartial : w.nothing} {w.nothingNext}</p>}
      {sources && !data.heatmap.length && !data.partial && <p className="hint">{w.noReplay}</p>}
      {sources && !data.chapters.length && <p className="hint">{w.noChapters}</p>}

      {sources && (
        <>
          <div className="clip-transcript">
            {state.status === 'idle' && <button type="button" className="button is-small" onClick={() => void fetch()}>{w.load}</button>}
            {state.status === 'error' && <Failed code={state.code} retry={() => void fetch()} />}
            <p className="hint" role="status">
              {state.status === 'idle' && w.loadNote}
              {state.status === 'loading' && w.loading}
              {state.status === 'done' && (!lines?.length ? w.noTranscript : punctuated(lines) ? w.sentences : w.lines)}
            </p>
          </div>

          <fieldset className="clip-lengths">
            <legend>{w.length}</legend>
            {(Object.keys(LENGTHS) as ClipLength[]).map((id) => (
              <label key={id} className="check">
                <input type="radio" name="clip-length" checked={length === id} onChange={() => setLength(id)} />
                <span>{w.lengths[id]}</span>
              </label>
            ))}
          </fieldset>

          {!ideas.length && <p className="hint" role="status">{w.noneFit}</p>}
        </>
      )}

      {ideas.length > 0 && (
        <>
          <div className="clip-bar">
            {Number.isFinite(total) && (
              <figure className="clip-map">
                <figcaption>{w.map}</figcaption>
                <div aria-hidden>
                  {ideas.map((idea) => (
                    <span
                      key={keyOf(idea)}
                      data-active={active === keyOf(idea) || undefined}
                      data-picked={picked.includes(keyOf(idea)) || undefined}
                      style={{ left: `${(idea.start / total) * 100}%`, width: `${((idea.end - idea.start) / total) * 100}%` }}
                    />
                  ))}
                </div>
                <p aria-hidden>
                  <span>0:00</span>
                  <span>{formatDuration(total)}</span>
                </p>
              </figure>
            )}
            <div className="clip-bulk">
              <button type="button" className={`button is-small${waiting.length ? ' is-primary' : ''}`} aria-disabled={!waiting.length || undefined} onClick={cutSelected}>
                {w.cutSelected}
              </button>
              <span className="hint" role="status">{selected.length > 0 && w.selected(selected.length)}</span>
            </div>
          </div>

          <ul className="clip-cards">
            {ideas.map((idea) => {
              const key = keyOf(idea)
              const range = rangeOf(idea)
              const heading = idea.sentence ?? idea.chapter
              const reason = idea.source === 'chapter' ? w.chapter(idea.chapter ?? '') : w[idea.source]
              return (
                <li
                  key={key}
                  data-picked={picked.includes(key) || undefined}
                  onPointerEnter={() => setActive(key)}
                  onPointerLeave={() => setActive(undefined)}
                  onFocus={() => setActive(key)}
                  onBlur={() => setActive(undefined)}
                >
                  <div className="clip-cover">
                    <Still src={data.thumb} fallback={<Film size={22} aria-hidden />} />
                    <label className="clip-pick">
                      <input type="checkbox" aria-label={w.select(range)} checked={picked.includes(key)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, key] : p.filter((k) => k !== key)))} />
                    </label>
                    <span className="clip-length">{formatDuration(idea.end - idea.start)}</span>
                  </div>
                  <div className="clip-body">
                    {heading && <h4 dir="auto">{heading}</h4>}
                    <p className="clip-range">{range}</p>
                    <p className="clip-reason" dir="auto">{reason}</p>
                    {idea.rough && <p className="clip-reason">{w.rough}</p>}
                    <div className="clip-actions">
                      {([['v', w.vertical, true], ['h', w.horizontal, false]] as const).map(([kind, name, vertical]) => {
                        const done = queued[`${kind}:${key}`]
                        return (
                          <button key={kind} type="button" className="button is-small" aria-label={`${done ? w.added : name}: ${range}`} aria-disabled={done || undefined} onClick={() => void onCut([`${kind}:${key}`], [idea], vertical)}>
                            {done ? w.added : name}
                          </button>
                        )
                      })}
                    </div>
                    <button type="button" className="text-button clip-link" aria-label={`${w.open}: ${range}`} onClick={() => void api().openExternal(momentUrl(data.url, idea.start))}>
                      <ExternalLink size={14} aria-hidden /> {w.open}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
