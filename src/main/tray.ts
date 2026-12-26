import { Menu, nativeImage, Tray } from 'electron'
import type { AppEvent } from '@shared/types'
import { strings } from './strings'

export interface TrayActions {
  show: () => void
  navigate: (view: Extract<AppEvent, { type: 'navigate' }>['view']) => void
  pauseAll: () => void
  resumeAll: () => void
  quit: () => void
}

export function createTray(icon: string, actions: TrayActions): (language: 'tr' | 'en') => void {
  const tray = new Tray(nativeImage.createFromPath(icon))
  tray.setToolTip('Videofly')
  tray.on('click', actions.show)
  return (language) => {
    const t = strings(language)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: t.open, click: actions.show },
      { type: 'separator' },
      { label: t.downloads, click: () => actions.navigate('downloads') },
      { label: t.subscriptions, click: () => actions.navigate('subscriptions') },
      { label: t.settings, click: () => actions.navigate('settings') },
      { type: 'separator' },
      { label: t.pauseAll, click: actions.pauseAll },
      { label: t.resumeAll, click: actions.resumeAll },
      { type: 'separator' },
      { label: t.quit, click: actions.quit }
    ]))
  }
}
