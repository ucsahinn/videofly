import { useLang, useT } from '../../i18n'
import type { ChannelFinding, VideoFinding } from '../../lib/analysis'
import { formatNumber } from '../../lib/format'
import { Fold } from './Fold'

export type Item = { id: string; fact: string; action: string }

/** Her satır bir olgu ve bir somut adım; toplam puan yoktur. */
export function Findings({ items }: { items: Item[] }) {
  const t = useT()
  return items.length ? (
    <ul className="traces">
      {items.map((item) => (
        <li key={item.id}>
          <strong>{item.fact}</strong>
          <p className="traces-line">{item.action}</p>
        </li>
      ))}
    </ul>
  ) : (
    <p>{t.research.audit.clean}</p>
  )
}

function Audit({ items, note }: { items: Item[]; note?: string }) {
  const t = useT()
  const w = t.research.audit
  return (
    <Fold title={w.title}>
      <p className="hint">{w.note}</p>
      <Findings items={items} />
      {note && <p className="hint">{note}</p>}
    </Fold>
  )
}

export function ChannelAudit({ found }: { found: ChannelFinding[] }) {
  const t = useT()
  const lang = useLang()
  const w = t.research.audit
  const items = found.map((f) => ({
    id: f.id,
    fact: f.id === 'irregular' ? w.irregular.fact(f.count, f.total, formatNumber(f.typical, lang, 1)) : w[f.id].fact(f.count, f.total),
    action: w[f.id].action
  }))
  // Kanal raporunda bu kendi görünümüdür; katlanmaz.
  return (
    <section aria-label={w.title}>
      <p className="hint">{w.note}</p>
      <Findings items={items} />
    </section>
  )
}

export function VideoAudit({ found, captions }: { found: VideoFinding[]; captions: boolean | undefined }) {
  const t = useT()
  const w = t.research.audit
  return <Audit items={found.map((id) => ({ id, fact: w[id].fact, action: w[id].action }))} note={captions === undefined ? w.captionsUnknown : undefined} />
}
