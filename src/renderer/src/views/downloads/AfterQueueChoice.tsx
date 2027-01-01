import type { AfterQueue } from '@shared/types'
import { Power } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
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

/** Araç çubuğundaki seçim: yalnız süren ya da bekleyen indirme veya düzenleme varken. */
export function AfterQueueMenu() {
  const t = useT()
  const action = useStore((s) => s.after.action)
  const busy = useStore((s) =>
    Object.values(s.downloads).some((d) => d.status !== 'choose' && d.status !== 'paused' && ACTIVE.includes(d.status)) ||
    Object.values(s.edits).some((job) => job.status === 'running' && !s.drafts.includes(job.id)))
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

/** Vazgeçince düğme kalkar: odak önceki yerine, yoksa açık pencereye ya da başlık çubuğuna döner. */
function restoreFocus(previous: HTMLElement | null): void {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    if (previous?.isConnected && previous !== document.body && !previous.closest('[inert]')) return previous.focus()
    const dialog = document.querySelector('dialog[open]')
    if (dialog) dialog.querySelector<HTMLElement>('button')?.focus()
    else (document.querySelector<HTMLElement>('.list > .row[tabindex="0"]') ?? document.getElementById('link-field') ?? document.querySelector<HTMLElement>('.titlebar .tab'))?.focus()
  })
}

/** Seçim yapılınca ne olacağı; sayım başlayınca kalan saniye ve vazgeçme. Her görünümde, pencerelerin de üstünde. */
export function AfterQueueNotice() {
  const t = useT()
  const after = useStore((s) => s.after)
  const [now, setNow] = useState(Date.now)
  const cancel = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!after.at) return
    // Sayım başlayınca vazgeçme düğmesi odağı alır: pencere açıkken de klavyeyle ulaşılır.
    previous.current = document.activeElement as HTMLElement | null
    cancel.current?.focus()
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => {
      clearInterval(timer)
      restoreFocus(previous.current)
    }
  }, [after.at])

  // Bildirim satıra taşabilir: açık pencere gerçek yüksekliğin altından başlar.
  const measure = useCallback((bar: HTMLDivElement | null) => {
    if (!bar) return
    const observer = new ResizeObserver(() => document.documentElement.style.setProperty('--after-queue-h', `${bar.offsetHeight}px`))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  const left = after.action !== 'none' && after.at ? Math.max(0, Math.ceil((after.at - now) / 1000)) : null
  return (
    <>
      {/* Her saniye okunmasın: ekran okuyucuya yalnız başlangıç duyurulur. */}
      <p role="alert" className="sr-only">{after.action !== 'none' && left !== null ? t.list.countdown[after.action](60) : ''}</p>
      {after.action !== 'none' && (
        <div ref={measure} className="after-queue" data-counting={left !== null || undefined}>
          <p aria-hidden={left !== null || undefined}>{left === null ? t.list.afterWaiting[after.action] : t.list.countdown[after.action](left)}</p>
          <button
            ref={cancel}
            type="button"
            className="button is-small"
            onClick={() => {
              if (left === null) restoreFocus(null)
              void choose('none')
            }}
          >
            {t.list.countdownCancel}
          </button>
        </div>
      )}
    </>
  )
}
