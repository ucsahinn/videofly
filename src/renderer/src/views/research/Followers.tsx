import type { WatchedChannel } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { compact } from '../../lib/research'
import { LineChart } from './LineChart'

export function Followers({ channel }: { channel: WatchedChannel }) {
  const t = useT()
  const lang = useLang()
  const f = t.research.followerHistory
  const points = channel.followers ?? []
  if (points.length < 2) return <p className="hint">{f.one}</p>
  const first = points[0]!
  const last = points.at(-1)!
  const values = points.map((p) => p.count)
  const flat = values.every((v) => v === first.count)
  const day = (at: number) => new Date(at).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short' })
  return (
    <details className="explain followers">
      <summary>{f.title}</summary>
      <p>{flat ? f.flat(compact(first.count, lang)) : f.change(compact(first.count, lang), compact(last.count, lang))}</p>
      {!flat && <LineChart fit values={values} label={`${f.chart}: ${channel.title}`} from={day(first.at)} to={day(last.at)} />}
      <p className="hint">{f.rounds}</p>
    </details>
  )
}
