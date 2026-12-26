import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Result, Shortcuts } from '@shared/types'

export const APP_ID = 'com.videofly.app'

export interface LinkOptions { target: string; cwd: string; icon: string; iconIndex: number; appUserModelId: string }

export interface ShortcutDeps {
  packaged: boolean
  exe: string
  icon: string
  /** Testlerde gerçek Başlat menüsüne ve masaüstüne hiç dokunulmaz. */
  testDir?: string
  startMenuDir: string
  desktopDir: string
  /** Kurucunun herkes için oluşturduğu kısayollar da var sayılır. */
  sharedDirs?: Partial<Record<keyof Shortcuts, string>>
  write: (path: string, operation: 'create' | 'replace', options: LinkOptions) => boolean
}

export interface ShortcutService {
  status: () => Shortcuts | null
  create: (where: keyof Shortcuts) => Result<null>
}

const NAME = 'Videofly.lnk'

export function createShortcuts(deps: ShortcutDeps): ShortcutService {
  const path = (where: keyof Shortcuts): string => {
    if (deps.testDir) return join(deps.testDir, 'shortcuts', where, NAME)
    return join(where === 'desktop' ? deps.desktopDir : deps.startMenuDir, NAME)
  }
  const exists = (where: keyof Shortcuts): boolean => {
    const shared = deps.testDir ? undefined : deps.sharedDirs?.[where]
    return existsSync(path(where)) || (!!shared && existsSync(join(shared, NAME)))
  }
  return {
    status: () => (deps.packaged ? { startMenu: exists('startMenu'), desktop: exists('desktop') } : null),
    create: (where) => {
      if (!deps.packaged) return { ok: false, error: { code: 'unsupported', detail: 'Kısayol yalnız paketli uygulamada oluşturulur' } }
      const file = path(where)
      try {
        mkdirSync(dirname(file), { recursive: true })
        const done = deps.write(file, existsSync(file) ? 'replace' : 'create', {
          target: deps.exe, cwd: dirname(deps.exe), icon: deps.icon, iconIndex: 0, appUserModelId: APP_ID
        })
        if (done) return { ok: true, value: null }
      } catch {
        // Aşağıda tek hata olarak bildirilir.
      }
      return { ok: false, error: { code: 'file_access', detail: 'Kısayol oluşturulamadı' } }
    }
  }
}
