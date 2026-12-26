import { AudioLines, Film, Pause, TriangleAlert } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

export type ThumbState = 'idle' | 'progress' | 'busy' | 'paused' | 'done' | 'error'

interface Props {
  src?: string
  state: ThumbState
  /** 0-1, yalnız progress ve paused durumlarında anlamlı. */
  progress?: number
  audio?: boolean
  children?: ReactNode
}

/** İmza öğesi: görsel soluktan soldan sağa renklenir; ayrı ilerleme çubuğu yoktur. */
export function Thumb({ src, state, progress = 0, audio, children }: Props) {
  const amount = state === 'done' ? 1 : state === 'progress' || state === 'paused' ? progress : 0
  const Icon = audio ? AudioLines : Film
  return (
    <div className="thumb" data-state={state} style={{ '--p': amount } as CSSProperties}>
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
      {state === 'paused' && <Pause className="thumb-icon" size={26} fill="currentColor" aria-hidden />}
      {state === 'error' && <TriangleAlert className="thumb-icon" size={26} aria-hidden />}
      {audio && src && <AudioLines className="thumb-kind" size={14} aria-hidden />}
      {children}
    </div>
  )
}
