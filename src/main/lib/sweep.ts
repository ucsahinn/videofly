import { existsSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const erase = (path: string) => rmSync(path, { recursive: true, force: true })

/** Geçici çerez dosyaları ve PyInstaller klasörleri. Kilitli bir öğe diğerlerinin silinmesini engellemez. */
export function sweep(dir: string, remove: (path: string) => void = erase): void {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    try {
      remove(join(dir, name))
    } catch {
      // Sonraki açılışta yeniden denenir.
    }
  }
}

/** Eski sürümün geçici klasörü (çerez artıkları kalmış olabilir) bir kez temizlenip kaldırılır. */
export function retireTemp(old: string, current: string): void {
  if (old.toLowerCase() === current.toLowerCase() || !existsSync(old)) return
  sweep(old)
  try {
    rmdirSync(old)
  } catch {
    // Kilitli dosya kaldıysa sonraki açılışta yeniden denenir.
  }
}
