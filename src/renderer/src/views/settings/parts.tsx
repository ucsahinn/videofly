import { createContext, isValidElement, useContext, type ReactNode } from 'react'
import { Switch } from '../../components/controls'
import { useLang, useT } from '../../i18n'

export type SectionId = 'download' | 'quality' | 'accounts' | 'app' | 'network' | 'update' | 'diagnose' | 'data'

/** Arama metni; boşken bölümler tek tek gösterilir. */
export const SettingsQuery = createContext('')

const textOf = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : ''
}

const SectionName = createContext<SectionId | null>(null)

export function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const t = useT()
  return (
    <section id={`set-${id}`} className="settings-section" aria-labelledby={`set-${id}-title`}>
      <h2 id={`set-${id}-title`} tabIndex={-1}>{t.settings[id]}</h2>
      <div className="settings-panel">
        <SectionName.Provider value={id}>{children}</SectionName.Provider>
      </div>
    </section>
  )
}

export function Advanced({ children }: { children: ReactNode }) {
  const t = useT()
  // Aramada eşleşen ayar kapalı bir bölümün içinde kalmasın.
  if (useContext(SettingsQuery)) return <>{children}</>
  return (
    <details className="settings-advanced disclosure">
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
  children?: ReactNode
  className?: string
}

export function Row({ name, hint, child, off, className, children }: RowProps) {
  const t = useT()
  const lang = useLang()
  const query = useContext(SettingsQuery)
  const section = useContext(SectionName)
  if (query) {
    const text = `${section ? t.settings[section] : ''} ${name} ${textOf(hint)}`
    // Türkçede "Instagram" küçülünce noktasız olur; "instagram" yazan da bulsun diye iki i bir sayılır.
    const fold = (value: string) => value.toLocaleLowerCase(lang).replaceAll('ı', 'i')
    if (!fold(text).includes(fold(query))) return null
  }
  return (
    <div className={['setting', child && 'is-child', className].filter(Boolean).join(' ')} data-off={off || undefined}>
      <div>
        <p className="setting-name">{name}</p>
        {hint && <p className="setting-hint">{hint}</p>}
      </div>
      {children && <div className="setting-control">{children}</div>}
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
