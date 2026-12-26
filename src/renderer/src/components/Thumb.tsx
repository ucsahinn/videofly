import { AudioLines, Film, TriangleAlert } from 'lucide-react'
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

/** İmza öğesi: görsel soluktan soldan sağa renklenir; ayrı ilerleme çubuğu yoktur. */
export function Thumb({ src, state, progress = 0, audio, range, children }: Props) {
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
      {src ? (
        <>
          <img className="thumb-still" src={src} alt="" loading="lazy" draggable={false} />
          <span className="thumb-window">
            <img src={src} alt="" loading="lazy" draggable={false} />
          </span>
        </>
      ) : (
        <span className="thumb-blank">
          <Icon size={22} aria-hidden />
          <span className="thumb-window" />
        </span>
      )}
      {completed && <span className="thumb-finish" aria-hidden />}
      {state === 'error' && <TriangleAlert className="thumb-icon" size={26} aria-hidden />}
      {audio && src && <AudioLines className="thumb-kind" size={14} aria-hidden />}
      {children}
    </div>
  )
}
