import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { redact } from './engine/errors'

const LIMIT = 1_000_000

export function createLogger(file: string): (message: string) => void {
  mkdirSync(dirname(file), { recursive: true })
  return (message) => {
    try {
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > LIMIT) renameSync(file, `${file}.1`)
      appendFileSync(file, `${new Date().toISOString()} ${redact(message)}\n`)
    } catch {
      // Günlük yazılamaması uygulamayı durdurmaz.
    }
  }
}
