import { ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, SquareSplitHorizontal, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { Clip, MediaPart, MediaTracks } from '@shared/types'
import { api } from '../api'
import { useLang, useT } from '../i18n'
import { formatDuration, formatNumber, parseTime } from '../lib/format'
import type { Part } from '../lib/parts'
import { clamp, followScroll, markEdge, moveEdge, percent, rulerStep, shortcut, snapTime, stripIndex, timeAt, wavePath, zoomBy, zoomScroll, ZOOM_MAX, type Clock } from '../lib/timeline'
import { useTime, type Playback } from './Player'
import './timeline.css'

/** Eksenin iki yanındaki boşluk (px): kesit tutamaçları uçlarda da sığar. */
const GUTTER = 14
const ZOOM_STEP = 1.6

/** undefined: geliyor. null: yok ya da alınamadı. */
type Loaded<T> = T | null | undefined

function usePart<P extends MediaPart>(id: string, part: P, wanted: boolean, gap?: number): Loaded<MediaTracks[P]> {
  const [reply, setReply] = useState<{ key: string; value: MediaTracks[P] | null }>()
  const key = `${id} ${gap ?? ''}`
  useEffect(() => {
    if (!wanted) return
    let alive = true
    void api()
      .mediaTrack(id, part, gap)
      .catch(() => undefined)
      .then((result) => alive && setReply({ key, value: result?.ok ? result.value : null }))
    return () => {
      alive = false
    }
  }, [id, part, wanted, gap])
  if (!wanted) return null
  return reply?.key === key ? reply.value : undefined
}

/** Zaman çizgisinin verileri parça parça gelir. Eşik değişince ses yeniden istenir. */
export function useTracks(id: string, wants: { sound: boolean; picture: boolean }, gap: number | undefined) {
  // Pencere kapanınca süren okumalar boşuna sürmez.
  useEffect(() => () => void api().cancelTracks().catch(() => undefined), [id])
  const sound = usePart(id, 'sound', wants.sound, gap)
  const strip = usePart(id, 'strip', wants.picture)
  const scenes = usePart(id, 'scenes', wants.picture)
  // Yeni eşik beklenirken dalga yerinde kalır; eski sessizlikler kullanılmaz.
  const [peaks, setPeaks] = useState<number[]>()
  useEffect(() => {
    if (sound) setPeaks(sound.peaks)
  }, [sound])
  return { sound, peaks: sound === null ? null : (sound?.peaks ?? peaks), strip, scenes }
}

export type Tracks = ReturnType<typeof useTracks>

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (seconds: number) => void }) {
  const [draft, setDraft] = useState(formatDuration(value))
  useEffect(() => setDraft(formatDuration(value)), [value])
  const commit = () => {
    // Dokunulmayan alan kesirli ucu yuvarlamaz.
    if (draft === formatDuration(value)) return
    const seconds = parseTime(draft)
    setDraft(formatDuration(value))
    if (seconds !== null) onCommit(seconds)
  }
  return (
    <input
      className="input tlx-field"
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        commit()
      }}
    />
  )
}

function Playhead({ clock, duration, onSeek }: { clock: Clock; duration: number; onSeek: (time: number) => void }) {
  const t = useT()
  const time = useTime(clock)
  return (
    <div className="tlx-playhead" style={{ left: percent(time, duration) }}>
      <span
        className="tlx-playhead-grip"
        role="slider"
        tabIndex={0}
        aria-label={t.edit.frame}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={formatDuration(time)}
        onKeyDown={(event) => {
          const edge = { Home: 0, End: duration }[event.key]
          if (edge === undefined) return
          event.preventDefault()
          onSeek(edge)
        }}
      />
    </div>
  )
}

function Now({ clock }: { clock: Clock }) {
  return <span className="tlx-now">{formatDuration(useTime(clock))}</span>
}

interface Props {
  duration: number
  chapters: { start: number; end: number; title: string }[]
  clip: Clip | null
  onClip: (clip: Clip | null) => void
  clock: Clock
  playback: Playback
  tracks: Tracks
  /** Dosyada görüntü var: kare şeridi gösterilir. */
  hasPicture: boolean
  /** Çıkarılacak cümleler. */
  drops: Clip[]
  /** "Sessizlikleri at" açıkken atılacak yerler. */
  silenceCuts: Clip[]
  /** Parça listesi; çizgide numaralarıyla durur. */
  parts: Part[]
  /** Seçili parça: `clip` onun uçlarıdır. */
  selected: number | null
  onPart: (id: number) => void
  onSplit: () => void
  /** Bölünemedi gibi kısa uyarı. */
  note: string
}

export function Timeline({ duration, chapters, clip, onClip, clock, playback, tracks, hasPicture, drops, silenceCuts, parts, selected, onPart, onSplit, note }: Props) {
  const t = useT()
  const lang = useLang()
  const total = Math.floor(duration)
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const scroll = useRef<HTMLDivElement>(null)
  const axis = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ view: 0, frame: 52 })
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const pendingScroll = useRef<number | null>(null)
  const drag = useRef<{ kind: 'seek' | keyof Clip; offset: number } | null>(null)

  const width = Math.max(0, size.view - 2 * GUTTER) * zoom
  const scale = duration > 0 ? width / duration : 0

  useLayoutEffect(() => {
    const element = scroll.current!
    const measure = () => setSize({ view: element.clientWidth, frame: strip.current?.clientHeight || 52 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasPicture])

  /** `anchor`: görünümün solundan piksel; o noktadaki an yerinde kalır. */
  const zoomTo = (factor: number, anchor?: number) => {
    const element = scroll.current!
    const from = zoomRef.current
    const to = zoomBy(from, factor)
    if (to === from) return
    const head = GUTTER + clock.get() * ((element.clientWidth - 2 * GUTTER) * from / (duration || 1)) - element.scrollLeft
    const at = anchor ?? (head >= 0 && head <= element.clientWidth ? head : element.clientWidth / 2)
    pendingScroll.current = zoomScroll(pendingScroll.current ?? element.scrollLeft, at - GUTTER, from, to)
    zoomRef.current = to
    setZoom(to)
  }
  useLayoutEffect(() => {
    if (pendingScroll.current === null) return
    scroll.current!.scrollLeft = pendingScroll.current
    pendingScroll.current = null
  }, [zoom])

  // React tekerleği edilgen dinler; sayfanın yakınlaşmasını durdurmak için elle bağlanır.
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined)
  wheel.current = (event) => {
    const element = scroll.current!
    if (event.ctrlKey) {
      event.preventDefault()
      zoomTo(Math.exp(-event.deltaY / 240), event.clientX - element.getBoundingClientRect().left)
    } else if (zoomRef.current > 1 && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.preventDefault()
      element.scrollLeft += event.deltaY
    }
  }
  useEffect(() => {
    const element = scroll.current!
    const listener = (event: WheelEvent) => wheel.current(event)
    element.addEventListener('wheel', listener, { passive: false })
    return () => element.removeEventListener('wheel', listener)
  }, [])

  // Çizgi görünümde kalır; sürüklerken görünümü imleç yönetir.
  useEffect(() => clock.subscribe(() => {
    const element = scroll.current
    if (!element || drag.current) return
    element.scrollLeft = followScroll(element.scrollLeft, element.clientWidth, GUTTER + clock.get() * scale)
  }), [clock, scale])

  const whole = { start: 0, end: total }
  const mark = (edge: keyof Clip) => total > 1 && onClip(markEdge(clip ?? whole, edge, clock.get(), total))

  const keys = useRef<(event: globalThis.KeyboardEvent) => void>(() => undefined)
  keys.current = (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target as Element
    const action = shortcut(event.key, event.shiftKey, {
      typing: target.matches('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"])'),
      space: target.matches('button, a[href], input, summary'),
      arrows: target.matches('input[type="radio"], input[type="range"], [role="tab"]')
    })
    if (!action) return
    if (action.type === 'toggle') {
      if (!playback.url) return
      if (!event.repeat) playback.toggle()
    } else if (action.type === 'seek') playback.seek(clock.get() + action.by)
    else if (action.type === 'split') {
      if (!event.repeat) onSplit()
    } else mark(action.type === 'in' ? 'start' : 'end')
    event.preventDefault()
  }
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => keys.current(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])

  const targets = [0, total, ...(tracks.scenes?.at ?? []), ...[...chapters, ...(tracks.sound?.silences ?? [])].flatMap((r) => [r.start, r.end])]

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    const view = scroll.current!.getBoundingClientRect()
    if (event.clientX > view.right - 16) scroll.current!.scrollLeft += 16
    else if (event.clientX < view.left + 16) scroll.current!.scrollLeft -= 16
    const box = axis.current!.getBoundingClientRect()
    const time = timeAt(event.clientX - current.offset - box.left, box.width, duration)
    if (current.kind === 'seek') return playback.seek(time)
    if (!clip) return
    const snapped = event.altKey ? time : snapTime(time, targets, box.width / duration)
    const next = moveEdge(clip, current.kind, snapped, total)
    onClip(next)
    playback.seek(next[current.kind])
  }

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const target = event.target as HTMLElement
    // Parça numarası kendi tıklamasını işler: çizgi oraya atlamasın.
    if (target.closest('[data-part]')) return
    const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge as keyof Clip | undefined
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    // Tutamaç kenarın dışında durur: tutulan yerle kenar arasındaki fark korunur.
    drag.current = edge && clip ? { kind: edge, offset: event.clientX - box.left - (clip[edge] / duration) * box.width } : { kind: 'seek', offset: 0 }
    if (edge) playback.video.current?.pause()
    const focus = edge ? target.closest<HTMLElement>('[data-edge]') : event.currentTarget.querySelector<HTMLElement>('.tlx-playhead-grip')
    focus?.focus({ preventScroll: true })
    if (!edge) move(event)
  }
  const up = () => {
    drag.current = null
  }

  const handle = (edge: keyof Clip, range: Clip) => (
    <span
      className="tlx-handle"
      data-edge={edge}
      role="slider"
      tabIndex={0}
      aria-label={edge === 'start' ? t.options.start : t.options.end}
      aria-valuemin={edge === 'start' ? 0 : Math.ceil(range.start + 1)}
      aria-valuemax={edge === 'start' ? Math.floor(range.end - 1) : total}
      aria-valuenow={Math.round(range[edge])}
      aria-valuetext={formatDuration(range[edge])}
      style={{ left: percent(range[edge], duration) }}
      onKeyDown={(event: KeyboardEvent) => {
        const step = event.shiftKey ? 5 : 1
        const to = { ArrowLeft: range[edge] - step, ArrowDown: range[edge] - step, ArrowRight: range[edge] + step, ArrowUp: range[edge] + step, Home: 0, End: total }[event.key]
        if (to === undefined) return
        event.preventDefault()
        const next = moveEdge(range, edge, to, total)
        onClip(next)
        playback.seek(next[edge])
      }}
    />
  )

  const step = rulerStep(scale || 1)
  const minor = step / (step % 60 === 0 || step < 5 ? 4 : 5)
  const ticks = scale ? Array.from({ length: Math.floor(duration / minor) + 1 }, (_, i) => `M${(i * minor * scale).toFixed(1)} 18v-${i % Math.round(step / minor) ? 4 : 8}`).join('') : ''
  const labels = scale ? Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step).filter((s) => s * scale < width - 28) : []

  const frame = tracks.strip
  const cell = frame ? Math.max(24, size.frame * (frame.width / frame.height || 16 / 9)) : 0
  const cells = cell ? Math.ceil(width / cell) : 0

  const hatch = (list: Clip[], kind: 'quiet' | 'cut') => list.map((r) => (
    <rect key={`${kind}${r.start}`} className={`tlx-${kind}`} x={percent(r.start, duration)} width={percent(r.end - r.start, duration)} y="0" height="100%" fill={`url(#${id}${kind})`} />
  ))
  const patterns = (
    <defs>
      {(['quiet', 'cut'] as const).map((kind) => (
        <pattern key={kind} id={`${id}${kind}`} className={`tlx-pattern-${kind}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          {kind === 'cut' && <rect width="6" height="6" />}
          <line x1="1" y1="0" x2="1" y2="6" />
        </pattern>
      ))}
    </defs>
  )

  return (
    <section className="editor-timeline" aria-label={t.edit.timeline}>
      <div className="tlx-bar">
        <span className="tlx-note" role="status">{note}</span>
        {selected !== null && <strong className="tlx-editing">{t.parts.editing(parts.findIndex((p) => p.id === selected) + 1)}</strong>}
        {total > 1 && selected === null && (
          <label className="check edit-check">
            <input type="checkbox" checked={!!clip} onChange={(e) => onClip(e.target.checked ? whole : null)} />
            <span>{t.edit.clip}</span>
          </label>
        )}
        {clip && (
          <span className="tlx-fields">
            <TimeField label={t.options.start} value={clip.start} onCommit={(value) => onClip(moveEdge(clip, 'start', value, total))} />
            <span aria-hidden>-</span>
            <TimeField label={t.options.end} value={clip.end} onCommit={(value) => onClip(moveEdge(clip, 'end', value, total))} />
          </span>
        )}
        {total > 1 && (
          <span className="tlx-group">
            <button type="button" className="icon-button" aria-label={t.timeline.setStart} aria-keyshortcuts="I" data-tip={t.timeline.setStartHint} onClick={() => mark('start')}><ArrowLeftToLine size={17} aria-hidden /></button>
            <button type="button" className="icon-button" aria-label={t.timeline.setEnd} aria-keyshortcuts="O" data-tip={t.timeline.setEndHint} onClick={() => mark('end')}><ArrowRightToLine size={17} aria-hidden /></button>
            <button type="button" className="icon-button" aria-label={t.parts.split} aria-keyshortcuts="S" data-tip={t.parts.splitHint} onClick={onSplit}><SquareSplitHorizontal size={17} aria-hidden /></button>
          </span>
        )}
        <span className="tlx-group tlx-steps">
          <button type="button" className="icon-button" aria-label={t.timeline.back} aria-keyshortcuts="ArrowLeft" data-tip={t.timeline.backHint} onClick={() => playback.seek(clock.get() - 1)}><ChevronLeft size={18} aria-hidden /></button>
          {!playback.url && <Now clock={clock} />}
          <button type="button" className="icon-button" aria-label={t.timeline.forward} aria-keyshortcuts="ArrowRight" data-tip={t.timeline.forwardHint} onClick={() => playback.seek(clock.get() + 1)}><ChevronRight size={18} aria-hidden /></button>
        </span>
        <span className="tlx-group tlx-zoom">
          <button type="button" className="icon-button" aria-label={t.timeline.zoomOut} data-tip={t.timeline.zoomHint} aria-disabled={zoom <= 1 || undefined} onClick={() => zoomTo(1 / ZOOM_STEP)}><ZoomOut size={17} aria-hidden /></button>
          <output>{t.timeline.zoomValue(formatNumber(zoom, lang, 1))}</output>
          <button type="button" className="icon-button" aria-label={t.timeline.zoomIn} data-tip={t.timeline.zoomHint} aria-disabled={zoom >= ZOOM_MAX || undefined} onClick={() => zoomTo(ZOOM_STEP)}><ZoomIn size={17} aria-hidden /></button>
        </span>
      </div>
      <div ref={scroll} className="tlx-scroll" role="group" aria-label={t.timeline.tracks} data-zoomed={zoom > 1 || undefined}>
        <div className="tlx-content" style={{ width: width + 2 * GUTTER, '--gutter-x': `${GUTTER}px` } as CSSProperties}>
          <div ref={axis} className="tlx-axis" style={{ width }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
            <div className="tlx-ruler" aria-hidden>
              <svg width={width} height="18"><path d={ticks} /></svg>
              {labels.map((s) => <span key={s} style={{ left: s * scale }}>{formatDuration(s)}</span>)}
            </div>
            <div className="tlx-lane">
              {hasPicture && (
                <div ref={strip} className="tlx-strip" data-state={frame ? undefined : frame === null ? 'none' : 'loading'} style={frame ? ({ '--strip': `url("${frame.image}")` } as CSSProperties) : undefined} aria-hidden>
                  {frame && Array.from({ length: cells }, (_, i) => (
                    <i key={i} style={{ width: cell, backgroundSize: `${cell * frame.count}px 100%`, backgroundPositionX: -stripIndex(i, cell, width, frame.count) * cell }} />
                  ))}
                  {tracks.scenes?.at.map((s) => <b key={s} style={{ left: percent(s, duration) }} />)}
                </div>
              )}
              <div className="tlx-wave" data-state={tracks.peaks ? undefined : tracks.peaks === null ? 'none' : 'loading'} aria-hidden>
                {tracks.peaks && (
                  <svg viewBox={`0 0 ${tracks.peaks.length} 100`} preserveAspectRatio="none"><path d={wavePath(tracks.peaks)} /></svg>
                )}
                <svg className="tlx-silences">{patterns}{hatch(tracks.sound?.silences ?? [], 'quiet')}{hatch(silenceCuts, 'cut')}</svg>
              </div>
              <svg className="tlx-drops" aria-hidden>{hatch(drops, 'cut')}</svg>
              {parts.map((part, i) => (
                <span key={part.id} className="tlx-part" data-selected={part.id === selected || undefined} style={{ left: percent(part.start, duration), width: percent(part.end - part.start, duration) }}>
                  <button type="button" data-part aria-pressed={part.id === selected} aria-label={t.parts.part(i + 1)} onClick={() => onPart(part.id)}>{i + 1}</button>
                </span>
              ))}
              {chapters.slice(1).map((c) => <span key={c.start} className="tlx-chapter" title={c.title} style={{ left: percent(c.start, duration) }} />)}
              {clip && (
                <>
                  <span className="tlx-dim" style={{ left: 0, width: percent(clip.start, duration) }} />
                  <span className="tlx-dim" style={{ left: percent(clip.end, duration), right: 0 }} />
                  <span className="tlx-selected" style={{ left: percent(clip.start, duration), width: percent(clip.end - clip.start, duration) }} />
                  {handle('start', clip)}
                  {handle('end', clip)}
                </>
              )}
            </div>
            <Playhead clock={clock} duration={duration} onSeek={(time) => playback.seek(clamp(time, 0, duration))} />
          </div>
        </div>
      </div>
    </section>
  )
}
