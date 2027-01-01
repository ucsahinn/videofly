import { Music, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Clip } from '@shared/types'
import { api } from '../api'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import type { Shape } from '../lib/research'
import { clamp, playFrom, playStep, type Clock } from '../lib/timeline'
import { CropStage, FramePreview } from './CropPreview'

export const useTime = (clock: Clock): number => useSyncExternalStore(clock.subscribe, clock.get)

/**
 * Oynatmanın tek sahibi: video adresi, oynat/duraklat, atlama. Adres yoksa ya da dosya
 * oynatılamazsa `url` null kalır; an yine `clock` üstünden taşınır.
 */
export function usePlayback(id: string, clock: Clock, duration: number, bounds: Clip, skips: Clip[]) {
  const [url, setUrl] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const video = useRef<HTMLVideoElement | null>(null)
  const limits = useRef({ bounds, skips })
  limits.current = { bounds, skips }

  useEffect(() => {
    let alive = true
    void api()
      .mediaUrl(id)
      .catch(() => undefined)
      .then((result) => alive && setUrl(result?.ok ? result.value : null))
    return () => {
      alive = false
    }
  }, [id])

  const fail = useCallback(() => {
    setPlaying(false)
    setUrl(null)
  }, [])

  const seek = useCallback((time: number) => {
    const next = clamp(time, 0, duration)
    clock.set(next)
    if (video.current) video.current.currentTime = next
  }, [clock, duration])

  const tick = useCallback(() => {
    const element = video.current
    if (!element || element.paused || element.seeking) return
    const { bounds, skips } = limits.current
    const step = playStep(element.currentTime, bounds, skips)
    if (step.stop) {
      element.pause()
      element.currentTime = bounds.end
      clock.set(bounds.end)
    } else if (step.seek !== undefined) {
      element.currentTime = step.seek
      clock.set(step.seek)
    } else clock.set(element.currentTime)
  }, [clock])

  // timeupdate saniyede birkaç kez gelir; atlama ve çizgi için her karede bakılır.
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function loop() {
      tick()
      frame = requestAnimationFrame(loop)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, tick])

  const play = (from: number) => {
    const element = video.current
    if (!element) return
    if (Math.abs(element.currentTime - from) > 0.02) seek(from)
    // Duraklatmayla kesilen istek hata değildir.
    element.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotSupportedError') fail()
    })
  }

  return {
    url,
    playing,
    muted,
    video,
    seek,
    tick,
    fail,
    setPlaying,
    toggle: () => {
      const element = video.current
      if (!element) return
      if (!element.paused) return element.pause()
      play(playFrom(clock.get(), limits.current.bounds, limits.current.skips))
    },
    playClip: () => play(playFrom(limits.current.bounds.start, limits.current.bounds, limits.current.skips)),
    toggleMute: () => setMuted((m) => !m)
  }
}

export type Playback = ReturnType<typeof usePlayback>

interface Props {
  id: string
  title: string
  clock: Clock
  playback: Playback
  duration: number
  /** Çıktıda görüntü var mı; yoksa yalnız ses duyulur. */
  picture: boolean
  /** Dosyada görüntü var mı. */
  hasPicture: boolean
  clip: Clip | null
  mode: 'off' | 'blur' | 'crop'
  shape: Shape
  position: number
  onPosition: (position: number) => void
}

export function Player({ id, title, clock, playback, duration, picture, hasPicture, clip, mode, shape, position, onPosition }: Props) {
  const t = useT()
  const time = useTime(clock)
  const [source, setSource] = useState(16 / 9)
  const backdrop = useRef<HTMLCanvasElement>(null)
  const { url, playing, muted, video } = playback

  // Bulanık dolgu ikinci bir video çözmez: aynı kare küçük bir tuvale çizilir.
  const paint = () => {
    const element = video.current
    const canvas = backdrop.current
    if (element && canvas && element.readyState >= 2) canvas.getContext('2d')?.drawImage(element, 0, 0, canvas.width, canvas.height)
  }
  useEffect(() => {
    if (mode !== 'blur') return
    paint()
    if (!playing) return
    let frame = requestAnimationFrame(function loop() {
      paint()
      frame = requestAnimationFrame(loop)
    })
    return () => cancelAnimationFrame(frame)
  }, [mode, playing, url])

  useEffect(() => {
    if (video.current) video.current.muted = muted
  }, [muted, url])

  const sound = (
    <div className="editor-sound">
      <Music size={40} aria-hidden />
      <p dir="auto">{title}</p>
      <p className="hint">{t.edit.noPicture}</p>
    </div>
  )

  if (!url) {
    return picture ? (
      <FramePreview id={id} mode={mode} shape={shape} position={position} onPosition={onPosition} at={clamp(Math.round(time), 0, Math.floor(duration))} />
    ) : sound
  }

  const label = playing ? t.timeline.pause : t.timeline.play
  return (
    <div className="player" data-sound={!picture || undefined}>
      {!picture && sound}
      <CropStage mode={mode} shape={shape} position={position} onPosition={onPosition} source={source}>
        {mode === 'blur' && <canvas ref={backdrop} className="crop-backdrop" width={96} height={54} aria-hidden />}
        <video
          ref={video}
          className="crop-picture"
          src={url}
          preload="auto"
          playsInline
          aria-label={mode === 'crop' ? t.edit.frameAlt : t.edit.framePlain}
          onClick={playback.toggle}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget
            // Görüntüsü çözülemeyen dosya hata vermeden yalnız ses çalar: tek kareye dönülür.
            if (hasPicture && !element.videoWidth) return playback.fail()
            if (element.videoWidth) setSource(element.videoWidth / element.videoHeight)
            element.currentTime = clock.get()
          }}
          onLoadedData={paint}
          onSeeked={paint}
          onTimeUpdate={playback.tick}
          onPlay={() => playback.setPlaying(true)}
          onPause={() => playback.setPlaying(false)}
          onError={playback.fail}
        />
      </CropStage>
      <div className="player-bar">
        <button type="button" className="icon-button player-play" aria-label={label} aria-keyshortcuts="Space" data-tip={playing ? t.timeline.pauseHint : t.timeline.playHint} onClick={playback.toggle}>
          {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
        </button>
        <span className="player-time"><b>{formatDuration(time)}</b> / {formatDuration(duration)}</span>
        <button type="button" className="icon-button" aria-label={muted ? t.timeline.unmute : t.timeline.mute} data-tip={muted ? t.timeline.unmute : t.timeline.mute} onClick={playback.toggleMute}>
          {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
        </button>
        {clip && <button type="button" className="button is-small" onClick={playback.playClip}>{t.timeline.playClip}</button>}
      </div>
    </div>
  )
}
