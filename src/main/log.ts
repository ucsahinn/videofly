import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { scrub } from './lib/scrub'

const LIMIT = 1_000_000

export function createLogger(file: string): (message: string) => void {
  mkdirSync(dirname(file), { recursive: true })
  return (message) => {
    try {
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > LIMIT) renameSync(file, `${file}.1`)
      const clean = message.slice(0, 8000).split(/\r?\n/).map((line) => scrub(line)).join('\n')
      appendFileSync(file, `${new Date().toISOString()} ${clean}\n`)
    } catch {
      // Günlük yazılamaması uygulamayı durdurmaz.
    }
  }
}

/** Eski dosya dahil son satırlar. */
export function readLogs(file: string, limit: number): string[] {
  const lines: string[] = []
  for (const name of [`${file}.1`, file]) {
    try {
      for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) if (line) lines.push(line)
    } catch {
      // Dosya henüz yok.
    }
  }
  return lines.slice(-limit)
}

export function clearLogs(file: string): void {
  for (const name of [file, `${file}.1`]) rmSync(name, { force: true })
}
