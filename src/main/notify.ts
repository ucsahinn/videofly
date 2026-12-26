import { basename } from 'node:path'
import { Notification, shell } from 'electron'
import type { Download, Settings } from '@shared/types'
import { strings } from './strings'

const GROUP_MS = 2000

export function createNotifier(settings: () => Settings, icon: string): (item: Download) => void {
  let batch: Download[] = []
  let timer: NodeJS.Timeout | undefined
  return (item) => {
    batch.push(item)
    clearTimeout(timer)
    timer = setTimeout(() => {
      const items = batch
      batch = []
      const { notifications, language } = settings()
      if (!notifications || !Notification.isSupported()) return
      const t = strings(language)
      const last = items.at(-1)!
      const notification = new Notification({
        title: items.length > 1 ? t.finishedMany(items.length) : t.finishedOne,
        body: items.length > 1 ? last.folder : basename(last.filePath ?? last.title),
        icon
      })
      notification.on('click', () => {
        if (last.filePath) shell.showItemInFolder(last.filePath)
      })
      notification.show()
    }, GROUP_MS)
  }
}
