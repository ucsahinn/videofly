import { dirname, extname } from 'node:path'
import { existsSync } from 'node:fs'
import type { ErrorCode, Result } from '@shared/types'
import { MEDIA_EXTENSIONS } from './lib/filenames'
import type { Queue } from './queue'

export interface FileShell {
  openPath: (path: string) => Promise<string>
  showItemInFolder: (path: string) => void
}

const OPENABLE = new Set(MEDIA_EXTENSIONS)
const fail = (code: ErrorCode, detail: string): Result<null> => ({ ok: false, error: { code, detail } })
const OK: Result<null> = { ok: true, value: null }
const gone = (): Result<null> => fail('file_missing', 'Dosya silinmiş ya da taşınmış')

/** İnen dosyayı açma, klasörde gösterme ve sürükleme. */
export function fileActions(queue: Queue, shell: FileShell) {
  return {
    async open(id: string): Promise<Result<null>> {
      const file = queue.locate(id)
      if (!file) return fail('unavailable', 'Dosya bulunamadı')
      if (!file.present) return gone()
      if (!OPENABLE.has(extname(file.path).toLowerCase())) return fail('file_access', 'Bu dosya türü açılmaz')
      const error = await shell.openPath(file.path)
      return error ? fail('file_access', error) : OK
    },
    async show(id: string): Promise<Result<null>> {
      const file = queue.locate(id)
      if (!file) return fail('unavailable', 'Dosya bulunamadı')
      if (file.present) {
        shell.showItemInFolder(file.path)
        return OK
      }
      const folder = dirname(file.path)
      if (existsSync(folder)) await shell.openPath(folder)
      return gone()
    },
    /** Sürüklenecek dosya; yoksa öğe "eksik" olarak bildirilir. */
    dragPath(id: string): string | undefined {
      const file = queue.locate(id)
      return file?.present ? file.path : undefined
    }
  }
}
