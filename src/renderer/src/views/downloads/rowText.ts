import type { Download } from '@shared/types'
import type { ThumbState } from '../../components/Thumb'
import { siteName, type Dict } from '../../i18n'
import { formatBytes, formatPercent, formatRemaining, formatSpeed, type Lang } from '../../lib/format'
import { audioLabel } from '../../lib/preset'
import { isScheduled, startsText } from '../../lib/schedule'
import { isUnnamed } from '../../lib/sites'

export function thumbState(item: Download): ThumbState {
  if (item.status === 'done') return item.missing ? 'idle' : 'done'
  if (item.status === 'error') return 'error'
  if (item.status === 'paused') return 'paused'
  if (item.status === 'processing') return 'finishing'
  if (item.status === 'analyzing') return 'busy'
  if (item.status === 'downloading') return item.progress === null ? 'busy' : 'progress'
  return 'idle'
}

/** Başlık henüz okunmadıysa ham adres yerine sitenin adı yazılır. */
export function rowTitle(item: Download, t: Dict): string {
  if (item.status === 'choose' && item.collection) return item.collection.title
  const unread = /^https?:\/\//i.test(item.title) || isUnnamed(item.title, item.url)
  if (unread && item.error?.code === 'profile') return t.row.siteProfile(siteName(item.site))
  return unread ? t.row[item.preset.kind === 'audio' ? 'siteAudio' : 'siteVideo'](siteName(item.site)) : item.title
}

/** Durum satırı; her parça ayrı gösterilir. */
export function metaParts(item: Download, t: Dict, lang: Lang, position = 0): string[] {
  const percent = item.progress === null ? null : formatPercent(item.progress, lang)
  if (item.status === 'downloading') {
    return [
      percent ?? t.status.downloading,
      item.speed ? formatSpeed(item.speed, lang) : '',
      item.eta ? formatRemaining(item.eta, lang) : '',
      item.bytesDone ? [formatBytes(item.bytesDone, lang), item.bytesTotal ? formatBytes(item.bytesTotal, lang) : ''].filter(Boolean).join(' / ') : ''
    ].filter(Boolean)
  }
  if (item.status === 'paused') return [t.status.paused, percent ?? ''].filter(Boolean)
  if (item.status === 'queued' && isScheduled(item)) return [startsText(item.startAt, Date.now(), lang)]
  if (item.status === 'queued' && (item.heldUntil ?? 0) > Date.now()) return [t.row.held(siteName(item.site))]
  if (item.status === 'queued' && position) return [t.row.queuePosition(position)]
  if (item.status !== 'done') return [t.status[item.status]]
  if (item.missing) return [t.status.missing]

  const media = item.media
  const facts: string[] = []
  if (item.preset.kind === 'audio') {
    facts.push(media?.acodec ? media.acodec.toUpperCase() : audioLabel(item.preset.audioFormat, lang))
  } else if (media?.width && media.height) {
    facts.push([`${media.width} × ${media.height}`, media.fps ? `${Math.round(media.fps)} fps` : '', media.hdr ? 'HDR' : ''].filter(Boolean).join(', '))
  }
  const size = item.bytesTotal ?? item.bytesDone
  if (size) facts.push(formatBytes(size, lang))
  if (media?.container) facts.push(media.container.split(',')[0]!.toUpperCase())
  facts.push(siteName(item.site))
  return facts
}
