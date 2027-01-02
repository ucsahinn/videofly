import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import './motion.css'
import './wall.css'

export type Shape = 'channel' | 'video' | 'keyword' | 'niche'

/** Bu saniyeden uzun süren aramada geçen süre yazılır. */
const SLOW_AFTER = 4

export const shapeOf = (query: string): Shape =>
  /watch\?v=|youtu\.be\/|\/shorts\/|\/video\//i.test(query) ? 'video' : /\/@|\/channel\/|\/c\/|\/user\/|^@/i.test(query.trim()) ? 'channel' : 'keyword'

const blocks = (count: number, className: string) => Array.from({ length: count }, (_, i) => <span key={i} className={`skeleton ${className}`} />)

/** Gelecek raporun biçiminde yer tutucu: sayılar, çizim, kartlar. */
export function Waiting({ shape }: { shape: Shape }) {
  const t = useT()
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <>
      {seconds >= SLOW_AFTER && <p className="hint waiting-time" aria-hidden>{t.research.searchingFor(seconds)}</p>}
      <div className="waiting" data-shape={shape} aria-hidden>
        {shape === 'video' ? <div className="waiting-hero">{blocks(1, 'skeleton-cover')}<div>{blocks(4, 'waiting-line')}</div></div> : <span className="skeleton waiting-title" />}
        <div className="waiting-tiles">{blocks(shape === 'niche' ? 4 : 5, 'waiting-tile')}</div>
        {shape !== 'video' && <div className="waiting-cards">{blocks(4, 'skeleton-cover')}</div>}
        {shape === 'video' && <span className="skeleton waiting-chart" />}
      </div>
    </>
  )
}
