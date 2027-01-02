import { ChevronRight, Copy, ExternalLink, Folder, MoreHorizontal, Pause, Play, X } from 'lucide-react'
import { useId, type MouseEvent } from 'react'
import type { SiteId } from '@shared/types'
import { api } from '../../api'
import { IconButton } from '../../components/controls'
import { Menu, type MenuEntry } from '../../components/Menu'
import { Thumb, type ThumbState } from '../../components/Thumb'
import { siteName, useLang, useT } from '../../i18n'
import { formatRemaining, formatSpeed } from '../../lib/format'
import { summarize, type GroupSummary, type ListRow } from '../../lib/groups'
import { canRetry } from '../../lib/list'
import { isScheduled, startsText } from '../../lib/schedule'
import { canConnect } from '../../lib/sites'
import { removeItems, showInFolder, toast } from '../../store/actions'
import { useStore } from '../../store/store'
import { toggleGroup } from './DownloadList'
import { useScheduleMenu, useTextClock } from './DownloadRow'

interface Props {
  row: Extract<ListRow, { type: 'group' }>
  index: number
  top: number
  left?: number
  width?: number
  height?: number
  active: boolean
  onSelect: (key: string, event: MouseEvent) => void
}

function stillState(s: GroupSummary): ThumbState {
  if (s.done === s.total) return 'done'
  if (s.running) return 'progress'
  if (s.paused || (s.errors && s.done)) return 'paused'
  return s.errors ? 'error' : 'idle'
}

export function GroupRow({ row, index, top, left, width, height, active, onSelect }: Props) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const { group, members, open, matched, key } = row
  const selected = useStore((s) => matched.every((id) => s.selection.ids.has(id)))
  const summary = summarize(members)
  const tab = active ? 0 : -1
  const audio = members.every((m) => m.preset.kind === 'audio')
  const percent = Math.floor(summary.progress * 100)
  const downloading = members.filter((m) => m.status === 'downloading' || m.status === 'processing').length
  // Kalanların hepsi bilerek bekletiliyorsa "sırada" yerine nedeni yazılır.
  const remaining = members.filter((m) => !['done', 'error', 'paused'].includes(m.status))
  const held = remaining.length > 0 && remaining.every((m) => m.status === 'queued' && (m.heldUntil ?? 0) > Date.now())

  // Kalanların hepsi saatini bekliyorsa en erken saat yazılır.
  const startAt = remaining.length > 0 && remaining.every((m) => m.status === 'queued' && isScheduled(m)) ? Math.min(...remaining.map((m) => m.startAt!)) : undefined
  const waiting = held || startAt !== undefined
  useTextClock(startAt)
  const timed = useScheduleMenu(members)

  const of = (...statuses: string[]) => members.filter((m) => statuses.includes(m.status)).map((m) => m.id)
  const finished = members.find((m) => m.status === 'done' && !m.missing)
  const connect = members.find((m) => m.status === 'error' && canConnect(m.error?.code, m.site))
  const toggle = () => toggleGroup(group.id, !open)

  const entries: MenuEntry[] = [
    ...timed.entries,
    { type: 'item', label: t.row.copyLink, icon: <Copy size={15} />, onSelect: () => void api().copyText(group.url).then(() => toast(t.row.copied)) },
    { type: 'item', label: t.row.openInBrowser, icon: <ExternalLink size={15} />, onSelect: () => void api().openExternal(group.url) },
    { type: 'separator' },
    { type: 'item', label: t.group.remove, icon: <X size={15} />, onSelect: () => removeItems(members.map((m) => m.id)) }
  ]

  return (
    <div
      className="row is-group"
      role="row"
      aria-labelledby={heading}
      aria-rowindex={index + 1}
      aria-level={1}
      aria-expanded={open}
      aria-selected={selected}
      style={{ top, left, width, height }}
      data-id={key}
      tabIndex={tab}
      onClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"], [data-opens]') && onSelect(key, event)}
      onDoubleClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"], [data-opens]') && toggle()}
    >
      <div
        role="gridcell"
        className="row-thumb"
        data-opens
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return onSelect(key, event)
          if (event.detail < 2) toggle()
        }}
      >
        <Thumb src={summary.current.thumb} state={stillState(summary)} progress={summary.progress} audio={audio}>
          <span className="thumb-time">{summary.total}</span>
        </Thumb>
        {summary.running > 0 && (
          <span className="sr-only" role="progressbar" aria-label={t.row.progress(group.title)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} />
        )}
      </div>

      <div role="gridcell" className="row-body">
        <h3 dir="auto">
          <button
            type="button"
            className="group-toggle"
            tabIndex={tab}
            aria-expanded={open}
            aria-label={open ? t.group.collapse(group.title) : t.group.expand(group.title)}
            onClick={toggle}
          >
            <ChevronRight size={16} aria-hidden />
          </button>
          <span id={heading}>{group.title}</span>
        </h3>
        <p className="row-meta">
          <span>{t.group.progress(summary.done, summary.total, audio, downloading ? 'running' : summary.queued && !waiting ? 'queued' : 'idle', downloading)}</span>
          {summary.speed > 0 && <span>{formatSpeed(summary.speed, lang)}</span>}
          {summary.eta !== undefined && <span>{formatRemaining(summary.eta, lang)}</span>}
          {!summary.running && summary.paused > 0 && <span>{t.status.paused}</span>}
          {held && startAt === undefined && <span>{t.row.held(siteName(remaining[0]!.site))}</span>}
          {!waiting && !summary.running && !summary.paused && summary.queued > 0 && <span>{t.status.queued}</span>}
        </p>
        {/* Kendi satırında: dar kartta sayıların yanında kırpılıp kaybolmasın. */}
        {startAt !== undefined && (
          <p className="row-meta" data-tone="wait">
            <span>{startsText(startAt, Date.now(), lang)}</span>
          </p>
        )}
        {summary.errors > 0 && (
          <p className="group-failed">
            <span data-tone="error">{t.group.errors(summary.errors)}</span>
            {members.some(canRetry) && (
              <button type="button" className="text-button is-accent" tabIndex={tab} onClick={() => void api().retry(members.filter(canRetry).map((m) => m.id))}>
                {t.row.retry}
              </button>
            )}
            {connect && (
              <button type="button" className="text-button is-accent" tabIndex={tab} onClick={() => void api().openSite(connect.site as SiteId)}>
                {t.row.connectShort(siteName(connect.site))}
              </button>
            )}
          </p>
        )}
      </div>

      <div role="gridcell" className="row-actions">
        {summary.running + summary.queued > 0 && (
          <IconButton label={t.group.pause} tabIndex={tab} onClick={() => void api().pause(of('downloading', 'queued', 'analyzing'))}>
            <Pause size={17} />
          </IconButton>
        )}
        {summary.paused > 0 && (
          <button type="button" className="button is-small" tabIndex={tab} onClick={() => void api().resume(of('paused'))}>
            <Play size={14} aria-hidden /> {t.group.resume}
          </button>
        )}
        {finished && (
          <IconButton label={t.group.folder} tabIndex={tab} onClick={() => void showInFolder(finished.id)}>
            <Folder size={17} />
          </IconButton>
        )}
        <Menu className="icon-button" label={t.row.more} tip={t.row.more} tabIndex={tab} entries={entries}>
          <MoreHorizontal size={18} />
        </Menu>
        {timed.dialog}
      </div>
    </div>
  )
}
