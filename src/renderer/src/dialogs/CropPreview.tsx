import { useEffect, useState, type CSSProperties } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import { createSequencer, type Shape } from '../lib/research'

const DELAY = 250
export const RATIO: Record<Shape, number> = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 }

interface Props {
  id: string
  duration: number
  mode: 'off' | 'blur' | 'crop'
  shape: Shape
  position: number
  onPosition: (position: number) => void
  /** Önizleme anı; zaman çizgisi de aynı anı gösterir. */
  at: number
  onAt: (at: number) => void
}

/**
 * Videodan gerçek bir karenin üstünde sonucu gösterir. Kare yalnız an değişince istenir;
 * biçim, oran ve kırpma yeri aynı kareyle çizilir.
 */
export function FramePreview({ id, duration, mode, shape, position, onPosition, at, onAt }: Props) {
  const t = useT()
  const [image, setImage] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [source, setSource] = useState(16 / 9)
  const [next] = useState(createSequencer)

  useEffect(() => {
    const current = next()
    const timer = setTimeout(() => {
      void api()
        .videoFrame(id, at)
        .catch(() => null)
        .then((result) => {
          if (!current()) return
          setFailed(!result?.ok)
          // Alınamayan anın yerine eski kare gösterilmez.
          setImage(result?.ok ? result.value : null)
        })
    }, DELAY)
    return () => clearTimeout(timer)
  }, [id, at])

  const width = Math.min(1, RATIO[shape] / source)
  const height = Math.min(1, source / RATIO[shape])
  const percent = Math.round(position * 100)
  const measure = (img: HTMLImageElement) => setSource(img.naturalWidth / img.naturalHeight || 16 / 9)

  return (
    <div className="crop-preview">
      <div className="crop-screen">
        <div className="crop-frame" data-mode={mode} style={{ '--ratio': mode === 'blur' ? RATIO[shape] : source } as CSSProperties}>
          {image && mode === 'blur' && <img className="crop-backdrop" src={image} alt="" />}
          {image && <img className="crop-picture" src={image} alt={mode === 'crop' ? t.edit.frameAlt : t.edit.framePlain} onLoad={(e) => measure(e.currentTarget)} />}
          {image && mode === 'crop' && (
            <span aria-hidden className="crop-box" style={{ left: `${position * (1 - width) * 100}%`, top: `${((1 - height) / 2) * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }} />
          )}
          {failed && <p className="hint" role="alert">{t.edit.frameFailed}</p>}
        </div>
      </div>
      {mode === 'blur' && <p className="hint">{t.edit.blurNote}</p>}
      <label className="edit-position">
        <span>{t.edit.frame}</span>
        <input type="range" min={0} max={Math.max(1, Math.floor(duration))} value={at} aria-valuetext={formatDuration(at)} onChange={(e) => onAt(Number(e.target.value))} />
        <span aria-hidden className="edit-time">{formatDuration(at)}</span>
      </label>
      {mode === 'crop' && (
        <label className="edit-position">
          <span>{t.edit.position}</span>
          <input type="range" min={0} max={100} value={percent} aria-valuetext={t.edit.positionValue(percent)} onChange={(e) => onPosition(Number(e.target.value) / 100)} />
        </label>
      )}
    </div>
  )
}
