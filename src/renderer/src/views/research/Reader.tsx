import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import './motion.css'

/** Yataydaki yeri verilen noktalardan imlece en yakını. */
export const nearest = (xs: number[], at: number): number => xs.reduce((best, x, i) => (Math.abs(x - at) < Math.abs(xs[best]! - at) ? i : best), 0)

/** Ok tuşunun götürdüğü nokta; tanınmayan tuşta undefined. */
export function stepTo(key: string, index: number, count: number): number | undefined {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  const step = key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : key === 'ArrowRight' || key === 'ArrowUp' ? 1 : 0
  return step ? Math.min(count - 1, Math.max(0, index + step)) : undefined
}

/** Grafiğin nokta okuması: fareyle gezilir, klavyede kaydırıcıdır ve ekran okuyucu değeri söyler.
    xs: noktaların yataydaki yeri (0-1), soldan sağa. */
export function Reader({ label, xs, say }: { label: string; xs: number[]; say: (index: number) => string }) {
  const [at, setAt] = useState<number>()
  const [shown, setShown] = useState(false)
  if (!xs.length) return null
  // Odakta olmayan okuma en son noktayı söyler.
  const index = Math.min(at ?? xs.length - 1, xs.length - 1)
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setAt(nearest(xs, (event.clientX - box.left) / box.width))
    setShown(true)
  }
  const press = (event: KeyboardEvent) => {
    const next = stepTo(event.key, index, xs.length)
    if (next === undefined) return
    event.preventDefault()
    setAt(next)
    setShown(true)
  }
  const x = xs[index]!
  return (
    <div
      className="reader" role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={xs.length} aria-valuenow={index + 1} aria-valuetext={say(index)}
      onPointerMove={move} onPointerLeave={(event) => event.currentTarget !== document.activeElement && setShown(false)}
      onKeyDown={press} onFocus={() => setShown(true)} onBlur={() => setShown(false)}
    >
      {shown && (
        <>
          <i className="reader-line" style={{ left: `${x * 100}%` }} />
          <output className="reader-value" aria-hidden style={{ left: `${x * 100}%`, translate: `${-x * 100}% 0` }}>{say(index)}</output>
        </>
      )}
    </div>
  )
}
