import { basename } from 'node:path'
import { Notification, shell } from 'electron'
import type { AppUpdate, Download, ResearchVideo, Settings } from '@shared/types'
import { strings } from './strings'

/** Bildirim gösterilince ya da Windows reddedince (error) çağrılır. */
let shown: (error?: string) => void = () => undefined
export const onNotificationShown = (listener: typeof shown): void => void (shown = listener)

const GROUP_MS = 2000

function notify(content: { title: string; body: string; click: () => void }, icon: string): void {
  const notification = new Notification({ title: content.title, body: content.body, icon })
  notification.on('click', content.click)
  notification.on('failed', (_event, error) => shown(error))
  notification.show()
  shown()
}

/** Art arda gelenleri tek bildirimde toplar. */
function grouped(settings: () => Settings, icon: string, present: (items: Download[], t: ReturnType<typeof strings>) => { title: string; body: string; click: () => void } | null) {
  let batch: Download[] = []
  let timer: NodeJS.Timeout | undefined
  return (item: Download): void => {
    batch.push(item)
    clearTimeout(timer)
    timer = setTimeout(() => {
      const items = batch
      batch = []
      const { notifications, language } = settings()
      if (!notifications || !Notification.isSupported()) return
      const content = present(items, strings(language))
      if (!content) return
      notify(content, icon)
    }, GROUP_MS)
  }
}

export function createNotifier(settings: () => Settings, icon: string): (item: Download) => void {
  return grouped(settings, icon, (items, t) => {
    const last = items.at(-1)!
    return {
      title: items.length > 1 ? t.finishedMany(items.length) : t.finishedOne,
      body: items.length > 1 ? last.folder : basename(last.filePath ?? last.title),
      click: () => {
        if (last.filePath) shell.showItemInFolder(last.filePath)
      }
    }
  })
}

/** Başarısızlıklar yalnız pencereye bakılmıyorken bildirilir. */
export function createFailureNotifier(settings: () => Settings, icon: string, focused: () => boolean, show: () => void): (item: Download) => void {
  return grouped(settings, icon, (items, t) => (focused() ? null : {
    title: items.length > 1 ? t.failedMany(items.length) : t.failedOne,
    body: items.at(-1)!.title,
    click: show
  }))
}

/** İzlenen kanalda ortancayı katlayan video; video başına bir kez çağrılır. */
export function createBreakoutNotifier(settings: () => Settings, icon: string, show: () => void): (video: ResearchVideo, channel: string) => void {
  return (video, channel) => {
    const { notifications, language } = settings()
    if (!notifications || !Notification.isSupported()) return
    const t = strings(language)
    const times = (video.multiple ?? 0).toLocaleString(language, { maximumFractionDigits: 1 })
    notify({ title: t.breakoutTitle(channel), body: t.breakoutBody(times, video.title), click: show }, icon)
  }
}

/** Yeni sürüm: pencereye bakılmıyorsa sürüm başına bir bildirim; soru pencerede bekler. */
export function createUpdateNotifier(settings: () => Settings, icon: string, focused: () => boolean, show: () => void): (update: AppUpdate) => void {
  let told: string | undefined
  return ({ state, version }) => {
    if (!version || version === told || (state !== 'available' && state !== 'downloading' && state !== 'ready')) return
    told = version
    const { notifications, language } = settings()
    if (focused() || !notifications || !Notification.isSupported()) return
    const t = strings(language)
    notify({ title: t.updateTitle(version), body: t.updateBody, click: show }, icon)
  }
}
