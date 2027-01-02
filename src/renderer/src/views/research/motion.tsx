import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import './motion.css'

/** Giriş süresi dolunca işaret kalkar: sonradan açılan parça yeniden "gelmesin". */
const ENTRY_MS = 600
const COUNT_MS = 450

/** Bir kez gösterilen raporlar; "Geri" ile dönülünce giriş ve çizim yeniden oynamaz. */
const arrived = new WeakSet<object>()
const Still = createContext(false)

export const hasArrived = (report: object): boolean => arrived.has(report)

export function Arrive({ report, children }: { report: object; children: ReactNode }) {
  const [still] = useState(() => arrived.has(report))
  const [entering, setEntering] = useState(!still)
  useEffect(() => {
    arrived.add(report)
    const timer = setTimeout(() => setEntering(false), ENTRY_MS)
    return () => clearTimeout(timer)
  }, [report])
  return (
    <Still.Provider value={still}>
      <div className="arrive" data-enter={entering || undefined} data-still={still || undefined}>{children}</div>
    </Still.Provider>
  )
}

/** Grafik ilk göründüğünde bir kez çizilir: ref ve data-draw aynı öğeye verilir. */
export function useDraw() {
  const still = useContext(Still)
  const [seen, setSeen] = useState(false)
  const ref = useCallback((node: Element | null) => {
    if (!node || still) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      setSeen(true)
      observer.disconnect()
    }, { threshold: 0.15 })
    observer.observe(node)
    return () => observer.disconnect()
  }, [still])
  return { ref, 'data-draw': still ? undefined : seen ? 'in' : 'wait' }
}

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Biçimli yazıdaki ilk sayıyı 0'dan kendisine sayar; binlik ve ondalık ayracı yazıdaki gibi kalır.
    Sayı bulunmazsa undefined döner. */
export function countFrame(text: string, progress: number, lang: 'tr' | 'en'): string | undefined {
  const found = /\d+(?:[.,]\d+)*/.exec(text)
  if (!found) return undefined
  if (progress >= 1) return text
  const [thousands, decimal] = lang === 'tr' ? ['.', ','] : [',', '.']
  const raw = found[0]
  const target = Number(raw.split(thousands).join('').replace(decimal, '.'))
  if (!Number.isFinite(target)) return undefined
  const digits = raw.includes(decimal) ? raw.length - raw.indexOf(decimal) - 1 : 0
  const shown = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: raw.includes(thousands) })
    .format(target * Math.max(0, progress))
  return text.slice(0, found.index) + shown + text.slice(found.index + raw.length)
}

/** Ana sayı bir kez sayar. Son değer baştan sayfadadır (yer kaymaz, ekran okuyucu hemen okur); sayan kopya süstür. */
export function Count({ value, lang }: { value: string; lang: 'tr' | 'en' }) {
  const still = useContext(Still)
  const [frame, setFrame] = useState(() => (still || reducedMotion() ? undefined : countFrame(value, 0, lang)))
  const done = useRef(frame === undefined)
  useEffect(() => {
    // Sonradan değişen değer doğrudan yazılır.
    if (done.current) return setFrame(undefined)
    let id = 0
    let start: number | undefined
    const step = (now: number) => {
      start ??= now
      const progress = Math.min(1, (now - start) / COUNT_MS)
      if (progress === 1) {
        done.current = true
        return setFrame(undefined)
      }
      setFrame(countFrame(value, 1 - (1 - progress) ** 3, lang))
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [value, lang])
  if (frame === undefined) return <>{value}</>
  return (
    <span className="count">
      <span className="count-final">{value}</span>
      <span className="count-live" aria-hidden>{frame}</span>
    </span>
  )
}

/** Küçük kümede süzme ve sıralama kartları yumuşakça taşır; büyük listede hiç ölçülmez. */
export function useShuffle(list: RefObject<HTMLElement | null>, order: string, count: number): void {
  const places = useRef<{ width: number; at: Map<string, [number, number]> }>(undefined)
  useLayoutEffect(() => {
    const root = list.current
    // Gizli panelde ölçü sıfırdır.
    if (!root || count > 30 || !root.offsetWidth) {
      places.current = undefined
      return
    }
    const before = places.current
    const items = [...root.children] as HTMLElement[]
    const at = new Map(items.map((item) => [item.dataset.key ?? '', [item.offsetLeft, item.offsetTop] as [number, number]]))
    places.current = { width: root.offsetWidth, at }
    // Pencere boyu değiştiyse eski yerler geçersizdir.
    if (!before || before.width !== root.offsetWidth || reducedMotion()) return
    for (const item of items) {
      if (typeof item.animate !== 'function') return
      const now = at.get(item.dataset.key ?? '')!
      const old = before.at.get(item.dataset.key ?? '')
      if (!old) item.animate([{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { duration: 200, easing: 'ease-out' })
      else if (old[0] !== now[0] || old[1] !== now[1]) {
        item.animate([{ translate: `${old[0] - now[0]}px ${old[1] - now[1]}px` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
      }
    }
  }, [list, order, count])
}
