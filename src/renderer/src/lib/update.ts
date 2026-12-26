import type { AppUpdate } from '@shared/types'
import type { Dict } from '../i18n'
import { formatAgo, type Lang } from './format'

/** Güncelleme durumunun tek cümlesi. */
export function updateStatus(t: Dict, update: AppUpdate, lang: Lang, now = Date.now()): string {
  const version = update.version ?? ''
  switch (update.state) {
    case 'idle':
      return update.checkedAt ? t.update.checked(formatAgo(update.checkedAt, lang, now)) : t.update.never
    case 'checking':
      return t.update.checking
    case 'available':
      return t.update.available(version)
    case 'downloading':
      return t.update.downloading(version)
    case 'ready':
      return t.update.ready(version)
    case 'error':
      return update.error === 'network' ? t.update.network : update.error === 'disk_full' ? t.update.diskFull : t.update.other
  }
}
