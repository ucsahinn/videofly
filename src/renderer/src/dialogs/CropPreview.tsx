import { useEffect, useState } from 'react'
import { api } from '../api'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import { createSequencer, type Shape } from '../lib/research'

const DELAY = 250
export const RATIO: Record<Shape, number> = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 }

/** Kırpılacak alanı videodan gerçek bir karenin üstünde gösterir. */
export function CropPreview({ id, duration, start, shape, position }: { id: string; duration: number; start: number; shape: Shape; position: number }) {
  const t = useT()
  const [at, setAt] = useState(() => Math.min(Math.max(start, Math.floor(duration / 10)), Math.floor(duration)))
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
          if (result?.ok) setImage(result.value)
        })
    }, DELAY)
    return () => clearTimeout(timer)
  }, [id, at])

  const width = Math.min(1, RATIO[shape] / source)
  const height = Math.min(1, source / RATIO[shape])

  return (
    <div className="crop-preview">
      {image && (
        <div className="crop-frame">
          <img src={image} alt={t.edit.frameAlt} onLoad={(e) => setSource(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 16 / 9)} />
          <span aria-hidden className="crop-box" style={{ left: `${position * (1 - width) * 100}%`, top: `${((1 - height) / 2) * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }} />
        </div>
      )}
      {failed && <p className="hint" role="alert">{t.edit.frameFailed}</p>}
      <label className="edit-position">
        <span>{t.edit.frame}</span>
        <input type="range" min={0} max={Math.max(1, Math.floor(duration))} value={at} aria-valuetext={formatDuration(at)} onChange={(e) => setAt(Number(e.target.value))} />
      </label>
    </div>
  )
}
