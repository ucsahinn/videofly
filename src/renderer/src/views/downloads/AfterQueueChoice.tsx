import type { AfterQueue } from '@shared/types'
import { Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../api'
import { Menu } from '../../components/Menu'
import { useT } from '../../i18n'
import { ACTIVE } from '../../lib/list'
import { dict, toast } from '../../store/actions'
import { useStore } from '../../store/store'

async function choose(action: AfterQueue['action']): Promise<void> {
  const result = await api().setAfterQueue(action).catch(() => undefined)
  if (result?.ok) useStore.setState({ after: result.value })
  else toast(dict().list.afterFailed)
}

/** Araç çubuğundaki seçim: yalnız süren ya da bekleyen iş varken. */
export function AfterQueueMenu() {
  const t = useT()
  const action = useStore((s) => s.after.action)
  const busy = useStore((s) => Object.values(s.downloads).some((d) => d.status !== 'choose' && d.status !== 'paused' && ACTIVE.includes(d.status)))
  if (!busy) return null
  return (
    <Menu
      className={action === 'none' ? 'text-button' : 'text-button is-on'}
      label={`${t.list.afterQueue}: ${t.list.afterQueues[action]}`}
      entries={(['none', 'sleep', 'shutdown'] as const).map((value) => ({ type: 'item', role: 'radio', label: t.list.afterQueues[value], checked: action === value, onSelect: () => void choose(value) }))}
    >
      <Power size={15} aria-hidden /> {action === 'none' ? t.list.afterQueue : t.list.afterQueues[action]}
    </Menu>
  )
}

/** Seçim yapılınca ne olacağı; sayım başlayınca kalan saniye ve vazgeçme. */
export function AfterQueueNotice() {
  const t = useT()
  const after = useStore((s) => s.after)
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (!after.at) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [after.at])

  if (after.action === 'none') return null
  const left = after.at ? Math.max(0, Math.ceil((after.at - now) / 1000)) : null
  return (
    <div className="after-queue" data-counting={left !== null || undefined}>
      {/* Her saniye okunmasın: ekran okuyucuya yalnız başlangıç duyurulur. */}
      <p role="alert" className="sr-only">{left === null ? '' : t.list.countdown[after.action](60)}</p>
      <p aria-hidden={left !== null || undefined}>{left === null ? t.list.afterWaiting[after.action] : t.list.countdown[after.action](left)}</p>
      <button type="button" className="button is-small" onClick={() => void choose('none')}>{t.list.countdownCancel}</button>
    </div>
  )
}
