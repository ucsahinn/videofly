import { AudioLines, Check, Film, TriangleAlert } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'

export type ThumbState = 'idle' | 'progress' | 'busy' | 'finishing' | 'paused' | 'done' | 'error'

interface Props {
  src?: string
  state: ThumbState
  /** 0-1, yalnız progress ve paused durumlarında anlamlı. */
  progress?: number
  audio?: boolean
  /** Kesit seçiliyken yalnız bu aralık (0-1) renkli kalır. */
  range?: [from: number, to: number]
  children?: ReactNode
}

/** Yüklenemeyen görselde tarayıcının kırık simgesi yerine sakin boşluk gösterilir. Adres değişirse yeniden denenir. */
function useBroken(src: string | undefined): [broken: boolean, fail: () => void] {
  const [failed, setFailed] = useState<string>()
  return [!!src && failed === src, () => setFailed(src)]
}

export function Still({ src, width, height, fallback }: { src?: string; width?: number; height?: number; fallback: ReactNode }) {
  const [broken, fail] = useBroken(src)
  if (!src || broken) return fallback
  return <img src={src} alt="" width={width} height={height} loading="lazy" decoding="async" onError={fail} />
}

/** İmza öğesi: görsel soluktan soldan sağa renklenir; ayrı ilerleme çubuğu yoktur. */
export function Thumb({ src, state, progress = 0, audio, range, children }: Props) {
  const [broken, fail] = useBroken(src)
  const shown = broken ? undefined : src
  const amount = state === 'done' || state === 'finishing' ? 1 : state === 'progress' || state === 'paused' ? progress : 0
  const Icon = audio ? AudioLines : Film
  // Tamamlanma anı yalnız gerçek geçişte oynar; satır yeniden takıldığında (sanal liste) oynamaz.
  const [previous, setPrevious] = useState(state)
  const [completed, setCompleted] = useState(false)
  if (previous !== state) {
    setPrevious(state)
    setCompleted(state === 'done' && (previous === 'progress' || previous === 'finishing' || previous === 'busy'))
  }
  return (
    <div
      className="thumb"
      data-state={state}
      data-range={range ? true : undefined}
      style={{ '--p': amount, '--from': range?.[0], '--to': range?.[1] } as CSSProperties}
    >
      {shown ? (
        <>
          <img className="thumb-still" src={shown} alt="" loading="lazy" draggable={false} onError={fail} />
          <span className="thumb-window">
            <img src={shown} alt="" loading="lazy" draggable={false} />
          </span>
        </>
      ) : (
        <span className="thumb-blank">
          <Icon size={22} aria-hidden />
          <span className="thumb-window" />
        </span>
      )}
      {completed && <span className="thumb-finish" aria-hidden><Check size={20} strokeWidth={3} /></span>}
      {state === 'error' && <TriangleAlert className="thumb-icon" size={26} aria-hidden />}
      {audio && shown && <AudioLines className="thumb-kind" size={14} aria-hidden />}
      {children}
    </div>
  )
}
