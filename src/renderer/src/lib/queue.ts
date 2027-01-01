/** Bekleyen indirmelerin sırası: sözlüğün anahtar sırası kuyruk sırasıdır. */
import type { Download } from '@shared/types'

export const queuedIds = (downloads: Record<string, Download>): string[] =>
  Object.values(downloads).filter((d) => d.status === 'queued').map((d) => d.id)

export type QueueStep = 'next' | 'up' | 'down'

/** reorder() için `before`; hareket yoksa undefined. */
export function moveBefore(queued: string[], id: string, step: QueueStep): string | null | undefined {
  const at = queued.indexOf(id)
  if (at < 0) return undefined
  if (step === 'down') return at === queued.length - 1 ? undefined : (queued[at + 2] ?? null)
  if (at === 0) return undefined
  return queued[step === 'next' ? 0 : at - 1]
}

export function reordered(downloads: Record<string, Download>, ids: string[], before: string | null): Record<string, Download> {
  const moved = new Set(ids)
  const rest = Object.keys(downloads).filter((id) => !moved.has(id))
  const found = before === null ? -1 : rest.indexOf(before)
  rest.splice(found < 0 ? rest.length : found, 0, ...ids.filter((id) => downloads[id]))
  return Object.fromEntries(rest.map((id) => [id, downloads[id]!]))
}
