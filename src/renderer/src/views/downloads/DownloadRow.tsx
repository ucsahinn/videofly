import { ArrowDown, ArrowUp, ArrowUpToLine, CalendarClock, Captions, Copy, ExternalLink, FileWarning, Folder, Info, ListVideo, MoreHorizontal, Zap, Pause, Play, RotateCw, Rss, Scissors, Settings2, Stethoscope, Trash2, X, Image as ImageIcon } from 'lucide-react'
import { memo, useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Download, SiteId } from '@shared/types'
import { api } from '../../api'
import { IconButton } from '../../components/controls'
import { Menu, type MenuEntry } from '../../components/Menu'
import { Thumb } from '../../components/Thumb'
import { ScheduleDialog } from '../../dialogs/OptionsDialog'
import { errorText, siteName, useLang, useT } from '../../i18n'
import { schedule as scheduleWords } from '../../i18n/schedule'
import { formatDuration } from '../../lib/format'
import { canRetry } from '../../lib/list'
import { isScheduled, nextTextChange } from '../../lib/schedule'
import { canConnect } from '../../lib/sites'
import { canTranscribe } from '../../lib/captions'
import { add, deleteFiles, openFile, removeItems, runDiagnosis, showInFolder, toast, transcribe, reorder } from '../../store/actions'
import { useStore, type State } from '../../store/store'
import { ChooseActions } from './ChooseActions'
import { queueMoves, queuedIds } from '../../lib/queue'
import { buildRows } from '../../lib/groups'
import { showsQueueOrder } from '../../lib/list'
import { metaParts, thumbState, rowTitle } from './rowText'

/** Satırlar her bekleyen satır için yeniden kurulmasın. */
let shown: { downloads: State['downloads']; list: State['list']; expanded: State['expanded']; rows: ReturnType<typeof buildRows> } | undefined
function shownRows({ downloads, list, expanded }: State) {
  if (shown?.downloads !== downloads || shown.list !== list || shown.expanded !== expanded)
    shown = { downloads, list, expanded, rows: buildRows(Object.values(downloads), list, expanded) }
  return shown.rows
}

/** Saatli satır, metni değişeceği anda (gece yarısı, saatin kendisi) yeniden çizilir. */
export function useTextClock(at: number | undefined) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!at || at <= Date.now()) return
    const timer = setTimeout(() => setTick((n) => n + 1), nextTextChange(at, Date.now()) - Date.now() + 100)
    return () => clearTimeout(timer)
  }, [at, tick])
}

/** Saati değiştirme penceresi ve "Şimdi başlat"; satır menüsü ile grup menüsü ortak kullanır. */
export function useScheduleMenu(items: Download[]) {
  const words = scheduleWords[useLang()]
  const [editing, setEditing] = useState(false)
  const waiting = items.filter((item) => isScheduled(item))
  const ids = waiting.map((item) => item.id)
  const entries: MenuEntry[] = waiting.length
    ? [
        { type: 'item', label: words.startNow, icon: <Zap size={15} />, onSelect: () => void api().schedule(ids, null).catch(() => toast(words.failed)) },
        { type: 'item', label: words.change, icon: <CalendarClock size={15} />, onSelect: () => setEditing(true) },
        { type: 'separator' }
      ]
    : []
  // Pencere satırın içinde çizilemez (görünüm etkisizleşir); tıklama ve tuşlar da listeye sızmamalı.
  const keepKeys = (event: KeyboardEvent) => event.key !== 'Escape' && event.key !== 'Tab' && event.stopPropagation()
  const dialog = editing && waiting.length > 0 && createPortal(
    <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={keepKeys} onPaste={(e) => e.stopPropagation()}>
      <ScheduleDialog ids={ids} startAt={Math.min(...waiting.map((item) => item.startAt!))} onClose={() => setEditing(false)} />
    </div>,
    document.querySelector('.app') ?? document.body
  )
  return { entries, dialog }
}

interface Props {
  id: string
  /** Açık bir grubun içindeki satır. */
  child: boolean
  index: number
  top: number
  /** Yalnız ızgarada: kartın yeri ve boyu. */
  left?: number
  width?: number
  height?: number
  active: boolean
  onSelect: (id: string, event: MouseEvent) => void
}

export const DownloadRow = memo(function DownloadRow({ id, child, index, top, left, width, height, active, onSelect }: Props) {
  const item = useStore((s) => s.downloads[id])
  const selected = useStore((s) => s.selection.ids.has(id))
  const t = useT()
  const heading = useId()
  if (!item) return null

  const tab = active ? 0 : -1
  const done = item.status === 'done' && !item.missing
  const busy = ['downloading', 'queued', 'processing', 'analyzing', 'paused'].includes(item.status)
  const percent = item.progress === null ? undefined : Math.floor(item.progress * 100)

  const title = rowTitle(item, t)

  return (
    <div
      className={child ? 'row is-child' : 'row'}
      role="row"
      aria-labelledby={heading}
      aria-level={child ? 2 : undefined}
      aria-rowindex={index + 1}
      style={{ top, left, width, height }}
      data-id={id}
      data-status={item.status}
      aria-selected={selected}
      tabIndex={tab}
      onClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"]') && onSelect(id, event)}
      onDoubleClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"], [data-opens]') && done && void openFile(id)}
    >
      <div
        role="gridcell"
        className="row-thumb"
        data-opens={done || undefined}
        draggable={done}
        onClick={(event) => {
          // Ctrl ve Shift seçim için satıra bırakılır; çift tıklamanın ikinci vuruşu yeniden açmaz.
          if (!done || event.ctrlKey || event.metaKey || event.shiftKey) return
          event.stopPropagation()
          if (event.detail < 2) void openFile(id)
        }}
        onDragStart={(event) => {
          event.preventDefault()
          api().startDrag(id)
        }}
      >
        <Thumb src={item.thumb} state={thumbState(item)} progress={item.progress ?? 0} audio={item.preset.kind === 'audio'}>
          {item.duration !== undefined && item.status !== 'choose' && <span className="thumb-time">{formatDuration(item.clip ? item.clip.end - item.clip.start : item.duration)}</span>}
        </Thumb>
        {done && (
          <span className="thumb-play" aria-hidden>
            <Play size={28} fill="currentColor" />
          </span>
        )}
        {busy && (
          <span
            className="sr-only"
            role="progressbar"
            aria-label={t.row.progress(title)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          />
        )}
      </div>

      <div role="gridcell" className="row-body">
        <h3 id={heading} dir="auto">{title}</h3>
        {item.author && item.status !== 'error' && item.status !== 'choose' && <p className="row-author" dir="auto">{item.author}</p>}
        <Details item={item} tab={tab} />
        {item.editPending && <p className="row-meta row-then"><span>{t.row.verticalFollows}</span></p>}
        {item.status === 'done' && !item.missing && !!item.warnings?.length && (
          <p className="row-warning">
            <Info size={14} aria-hidden />
            {item.warnings.map((warning) => (
              <span key={warning} title={t.warnings[warning]}>{t.warnings[warning]}</span>
            ))}
          </p>
        )}
      </div>

      <div role="gridcell" className="row-actions">
        <Actions item={item} tab={tab} />
      </div>
    </div>
  )
})

function Details({ item, tab }: { item: Download; tab: number }) {
  useTextClock(item.startAt)
  const position = useStore((s) => {
    if (item.status !== 'queued') return 0
    // Saatini bekleyenler sıradakilerin numarasını kaydırmaz.
    const queued = queuedIds(s.downloads).filter((id) => !isScheduled(s.downloads[id]!))
    return queued.length > 1 ? queued.indexOf(item.id) + 1 : 0
  })
  const t = useT()
  const lang = useLang()

  if (item.status === 'error' && item.error) {
    const message = errorText(t, item.error.code, item.site, item.preset.kind === 'audio')
    return (
      <div className="row-error">
        <p>{message.what}</p>
        <p>{message.next}</p>
      </div>
    )
  }

  if (item.status === 'choose' && item.collection) {
    const { count, kind, audioOnly } = item.collection
    return (
      <>
        <p className="row-meta">{t.collection[audioOnly ? 'music' : kind](count)}</p>
        <ChooseActions item={item} tab={tab} />
      </>
    )
  }

  return (
    // 'wait' renk vermez; dar kartta saatin kırpılmayıp alt satıra geçmesini sağlar.
    <p className="row-meta" data-tone={item.missing ? 'warn' : item.status === 'queued' && isScheduled(item) ? 'wait' : undefined}>
      {item.missing && <FileWarning size={14} aria-hidden />}
      {metaParts(item, t, lang, position).map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </p>
  )
}

function Actions({ item, tab }: { item: Download; tab: number }) {
  const t = useT()
  const ids = [item.id]
  const done = item.status === 'done' && !item.missing
  const needsLogin = item.status === 'error' && canConnect(item.error?.code, item.site)
  const followed = useStore((s) => s.subscriptions.some((sub) => sub.url === item.url))
  const gone = item.status === 'error' && item.error?.code === 'file_missing'
  const retryable = canRetry(item) && !gone

  const entries: MenuEntry[] = [
    { type: 'item', label: t.row.copyLink, icon: <Copy size={15} />, onSelect: () => void api().copyText(item.url).then(() => toast(t.row.copied)) },
    { type: 'item', label: t.row.openInBrowser, icon: <ExternalLink size={15} />, onSelect: () => void api().openExternal(item.url) },
    { type: 'item', label: t.row.again, icon: <Settings2 size={15} />, onSelect: () => useStore.setState({ dialog: { type: 'options', url: item.url, preset: item.preset, again: true } }) }
  ]
  const timed = useScheduleMenu([item])
  // Ada ve boyuta göre sıralamada sıra ekranda görünmez; hareketler orada sunulmaz.
  const targets = useStore((s) => (item.status === 'queued' && !isScheduled(item) && showsQueueOrder(s.list.sort) ? JSON.stringify(queueMoves(shownRows(s), s.downloads, item.id)) : ''))
  const movable: Partial<Record<'next' | 'up' | 'down', string | null>> = targets ? JSON.parse(targets) : {}
  const moves = ([['next', t.row.next, ArrowUpToLine], ['up', t.row.up, ArrowUp], ['down', t.row.down, ArrowDown]] as const).flatMap(([step, label, Icon]): MenuEntry[] => {
    const before = movable[step]
    return before === undefined ? [] : [{ type: 'item', label, icon: <Icon size={15} />, onSelect: () => void reorder([item.id], before) }]
  })
  if (moves.length) entries.unshift(...moves, { type: 'separator' })
  entries.unshift(...timed.entries)
  // Liste satırında yeniden indirme seçenekleri anlamsız; yerine takip durur.
  if (item.status === 'choose' && item.collection) {
    entries.pop()
    const follow = async () => {
      // Sekme gönderilmez: motor adresten çıkarır, /shorts satırı Shorts'u izler.
      const result = await api().subscribe({ url: item.url, preset: item.preset, folder: item.folder, downloadLatest: 0 })
      if (!result.ok) return toast(errorText(t, result.error.code, item.site).what)
      toast(t.collection.followed, { actions: [{ label: t.collection.seeFollowing, run: () => useStore.setState({ view: 'subscriptions' }) }] })
    }
    // Instagram profili takip edilemez: her denetimde bütün profili çekmek hesabı zorlar.
    if (item.site !== 'instagram') entries.unshift({ type: 'item', label: followed ? t.collection.following : t.collection.follow, icon: <Rss size={15} />, onSelect: () => !followed && void follow() })
  }
  if (done) entries.push({ type: 'item', label: t.row.edit, icon: <Scissors size={15} />, onSelect: () => useStore.setState({ dialog: { type: 'edit', id: item.id } }) })
  if (done && item.preset.kind !== 'audio') entries.push({ type: 'item', label: t.cover.title, icon: <ImageIcon size={15} />, onSelect: () => useStore.setState({ dialog: { type: 'cover', id: item.id } }) })
  if (canTranscribe(item)) entries.push({ type: 'item', label: t.row.transcribe, icon: <Captions size={15} />, onSelect: () => void transcribe(item.id) })
  const listUrl = item.listUrl
  if (listUrl) entries.push({ type: 'item', label: t.row.wholeList, icon: <ListVideo size={15} />, onSelect: () => void add({ text: listUrl }) })
  if (item.status === 'error' && (item.error?.code === 'unknown' || item.error?.code === 'engine_missing')) {
    const check = () => {
      useStore.setState({ view: 'settings', settingsSection: 'diagnose' })
      void runDiagnosis()
    }
    entries.push({ type: 'item', label: t.row.diagnose, icon: <Stethoscope size={15} />, onSelect: check })
  }
  const detail = item.error?.detail
  const copyDetail = () => void api().copyText(detail ?? '').then(() => toast(t.row.copied))
  if (detail) entries.push({ type: 'item', label: t.row.copyError, icon: <FileWarning size={15} />, onSelect: copyDetail })
  entries.push({ type: 'separator' }, { type: 'item', label: t.row.remove, icon: <X size={15} />, onSelect: () => removeItems(ids) })
  if (done) entries.push({ type: 'item', label: t.row.deleteFile, icon: <Trash2 size={15} />, danger: true, onSelect: () => deleteFiles(ids) })

  return (
    <>
      {needsLogin && (
        <button type="button" className="button is-small is-outline" tabIndex={tab} onClick={() => void api().openSite(item.site as SiteId)}>
          {t.row.connectShort(siteName(item.site))}
        </button>
      )}
      {item.status === 'error' && item.error?.code === 'unknown' && detail && (
        <button type="button" className="button is-small" tabIndex={tab} onClick={copyDetail}>{t.analysis.copyDetail}</button>
      )}
      {(item.status === 'downloading' || item.status === 'queued') && (
        <IconButton label={t.row.pause} tabIndex={tab} onClick={() => void api().pause(ids)}>
          <Pause size={17} />
        </IconButton>
      )}
      {/* Yazılı düğme: tek başına üçgen, "dosyayı aç" düğmesiyle karışırdı. */}
      {item.status === 'paused' && (
        <button type="button" className="button is-small" tabIndex={tab} onClick={() => void api().resume(ids)}>
          <Play size={14} aria-hidden /> {t.row.resume}
        </button>
      )}
      {retryable && (
        <IconButton label={t.row.retry} tabIndex={tab} onClick={() => void api().retry(ids)}>
          <RotateCw size={17} />
        </IconButton>
      )}
      {(item.missing || gone) && (
        <button type="button" className="button is-small" tabIndex={tab} onClick={() => void api().retry(ids)}>
          <RotateCw size={14} aria-hidden /> {t.toast.again}
        </button>
      )}
      {done && (
        <>
          <IconButton label={t.row.open} tabIndex={tab} onClick={() => void openFile(item.id)}>
            <Play size={17} />
          </IconButton>
          <IconButton label={t.row.folder} tabIndex={tab} onClick={() => void showInFolder(item.id)}>
            <Folder size={17} />
          </IconButton>
        </>
      )}
      <Menu className="icon-button" label={t.row.more} tip={t.row.more} tabIndex={tab} entries={entries}>
        <MoreHorizontal size={18} />
      </Menu>
      {timed.dialog}
    </>
  )
}
