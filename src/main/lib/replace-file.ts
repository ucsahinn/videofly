import { rename, rm, writeFile } from 'node:fs/promises'

/** Üstüne yazılan dosya, yazım yarıda kalırsa (dolu disk, kapanma) bozulmasın. */
export async function replaceFile(file: string, content: string | Uint8Array): Promise<void> {
  const temp = `${file}.${process.pid}.tmp`
  try {
    await writeFile(temp, content, { encoding: 'utf8', flush: true })
    await rename(temp, file)
  } catch (e) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw e
  }
}
