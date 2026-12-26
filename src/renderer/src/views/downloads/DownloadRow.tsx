import { Copy, Download as DownloadIcon, ExternalLink, FileWarning, Folder, ListVideo, MoreHorizontal, Pause, Play, RotateCw, Settings2, Trash2, X } from 'lucide-react'
import { memo, type MouseEvent } from 'react'
import type { Download, SiteId } from '@shared/types'
import { api } from '../../api'
import { IconButton } from '../../components/controls'
import { Menu, type MenuEntry } from '../../components/Menu'
import { Thumb } from '../../components/Thumb'
import { siteName, useLang, useT } from '../../i18n'
import { formatDuration } from '../../lib/format'
import { add, deleteFiles, openFile, removeItems, showInFolder, toast } from '../../store/actions'
import { useStore } from '../../store/store'
import { metaParts, thumbState } from './rowText'

const CONNECTABLE: string[] = ['youtube', 'instagram', 'x', 'tiktok', 'facebook', 'vimeo', 'reddit', 'twitch']

interface Props {
  id: string
  active: boolean
  onSelect: (id: string, event: MouseEvent) => void
}

export const DownloadRow = memo(function DownloadRow({ id, active, onSelect }: Props) {
  const item = useStore((s) => s.downloads[id])
  const selected = useStore((s) => s.selection.ids.includes(id))
  const t = useT()
  if (!item) return null

  const tab = active ? 0 : -1
  const done = item.status === 'done' && !item.missing
  const busy = ['downloading', 'queued', 'processing', 'analyzing', 'paused'].includes(item.status)
  const percent = item.progress === null ? undefined : Math.floor(item.progress * 100)

  return (
    <div
      className="row"
      role="row"
      data-id={id}
      data-status={item.status}
      aria-selected={selected}
      tabIndex={tab}
      onClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"]') && onSelect(id, event)}
      onDoubleClick={(event) => !(event.target as HTMLElement).closest('button, [role="menu"]') && done && void openFile(id)}
    >
      <div
        role="gridcell"
        className="row-thumb"
        draggable={done}
        onDragStart={(event) => {
          event.preventDefault()
          api().startDrag(id)
        }}
      >
        <Thumb src={item.thumb} state={thumbState(item)} progress={item.progress ?? 0} audio={item.preset.kind === 'audio'}>
          {item.duration !== undefined && item.status !== 'choose' && <span className="thumb-time">{formatDuration(item.duration)}</span>}
        </Thumb>
        {busy && (
          <span
            className="sr-only"
            role="progressbar"
            aria-label={t.row.progress(item.title)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          />
        )}
      </div>

      <div role="gridcell" className="row-body">
        <h3 dir="auto">{item.status === 'choose' ? (item.collection?.title ?? item.title) : item.title}</h3>
        <Details item={item} tab={tab} />
      </div>

      <div role="gridcell" className="row-actions">
        <Actions item={item} tab={tab} />
      </div>
    </div>
  )
})

function Details({ item, tab }: { item: Download; tab: number }) {
  const t = useT()
  const lang = useLang()
  const followed = useStore((s) => s.subscriptions.some((sub) => sub.url === item.url))

  if (item.status === 'error' && item.error) {
    const message = t.errors[item.error.code]
    return (
      <div className="row-error">
        <p>{message.what}</p>
        <p>{message.next}</p>
      </div>
    )
  }

  if (item.status === 'choose' && item.collection) {
    const { count, kind } = item.collection
    const follow = async () => {
      const result = await api().subscribe({ url: item.url, preset: item.preset, folder: item.folder, downloadLatest: 0 })
      if (!result.ok) return toast(t.errors[result.error.code].what)
      toast(t.collection.followed, { actions: [{ label: t.collection.seeFollowing, run: () => useStore.setState({ view: 'subscriptions' }) }] })
    }
    return (
      <>
        <p className="row-meta">{t.collection[kind](count)}</p>
        <div className="row-choose">
          <button type="button" className="button is-small is-primary" tabIndex={tab} onClick={() => void api().chooseEntries(item.id, null)}>
            {t.collection.all}
          </button>
          <button type="button" className="button is-small" tabIndex={tab} onClick={() => useStore.setState({ dialog: { type: 'collection', id: item.id } })}>
            {t.collection.pick}
          </button>
          <button type="button" className="button is-small" tabIndex={tab} disabled={followed} onClick={() => void follow()}>
            {followed ? t.collection.following : t.collection.follow}
          </button>
        </div>
      </>
    )
  }

  return (
    <p className="row-meta" data-tone={item.missing ? 'warn' : undefined}>
      {item.missing && <FileWarning size={14} aria-hidden />}
      {metaParts(item, t, lang).map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </p>
  )
}

function Actions({ item, tab }: { item: Download; tab: number }) {
  const t = useT()
  const ids = [item.id]
  const done = item.status === 'done' && !item.missing
  const needsLogin = item.status === 'error' && item.error?.code === 'login_required' && CONNECTABLE.includes(item.site)
  const retryable = (item.status === 'error' && item.error?.code !== 'drm') || item.missing

  const entries: MenuEntry[] = [
    { type: 'item', label: t.row.copyLink, icon: <Copy size={15} />, onSelect: () => void api().copyText(item.url).then(() => toast(t.row.copied)) },
    { type: 'item', label: t.row.openInBrowser, icon: <ExternalLink size={15} />, onSelect: () => void api().openExternal(item.url) },
    { type: 'item', label: t.row.again, icon: <Settings2 size={15} />, onSelect: () => useStore.setState({ dialog: { type: 'options', url: item.url, preset: item.preset, again: true } }) }
  ]
  const listUrl = item.listUrl
  if (listUrl) entries.push({ type: 'item', label: t.row.wholeList, icon: <ListVideo size={15} />, onSelect: () => void add({ text: listUrl }) })
  const detail = item.error?.detail
  if (detail) entries.push({ type: 'item', label: t.row.copyError, icon: <FileWarning size={15} />, onSelect: () => void api().copyText(detail).then(() => toast(t.row.copied)) })
  entries.push({ type: 'separator' }, { type: 'item', label: t.row.remove, icon: <X size={15} />, onSelect: () => removeItems(ids) })
  if (done) entries.push({ type: 'item', label: t.row.deleteFile, icon: <Trash2 size={15} />, danger: true, onSelect: () => deleteFiles(ids) })

  return (
    <>
      {needsLogin && (
        <button type="button" className="button is-small is-primary" tabIndex={tab} onClick={() => void api().openSite(item.site as SiteId)}>
          {t.row.connectShort(siteName(item.site))}
        </button>
      )}
      {(item.status === 'downloading' || item.status === 'queued') && (
        <IconButton label={t.row.pause} tabIndex={tab} onClick={() => void api().pause(ids)}>
          <Pause size={17} />
        </IconButton>
      )}
      {item.status === 'paused' && (
        <IconButton label={t.row.resume} tabIndex={tab} onClick={() => void api().resume(ids)}>
          <DownloadIcon size={17} />
        </IconButton>
      )}
      {retryable && (
        <IconButton label={t.row.retry} tabIndex={tab} onClick={() => void api().retry(ids)}>
          <RotateCw size={17} />
        </IconButton>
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
    </>
  )
}
