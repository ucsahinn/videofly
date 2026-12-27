import type { ReactNode } from 'react'
import { Switch } from '../../components/controls'
import { useT } from '../../i18n'

export type SectionId = 'download' | 'quality' | 'accounts' | 'app' | 'network' | 'update' | 'diagnose' | 'data'

export function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const t = useT()
  return (
    <section id={`set-${id}`} className="settings-section" aria-labelledby={`set-${id}-title`}>
      <h2 id={`set-${id}-title`} tabIndex={-1}>{t.settings[id]}</h2>
      {children}
    </section>
  )
}

export function Advanced({ children }: { children: ReactNode }) {
  const t = useT()
  return (
    <details className="settings-advanced">
      <summary>{t.settings.advanced}</summary>
      {children}
    </details>
  )
}

export interface RowProps {
  name: string
  hint?: ReactNode
  /** Üstteki ayara bağlı: içeriden başlar, o kapalıyken kullanılamaz. */
  child?: boolean
  off?: boolean
  children: ReactNode
}

export function Row({ name, hint, child, off, children }: RowProps) {
  return (
    <div className={child ? 'setting is-child' : 'setting'} data-off={off || undefined}>
      <div>
        <p className="setting-name">{name}</p>
        {hint && <p className="setting-hint">{hint}</p>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  )
}

export function Toggle({ name, hint, checked, onChange, child, off }: Omit<RowProps, 'children'> & { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <Row name={name} hint={hint} child={child} off={off}>
      <Switch label={name} checked={checked} disabled={off} onChange={onChange} />
    </Row>
  )
}
