/** Bekleyen indirmelerin sırası: sözlüğün anahtar sırası kuyruk sırasıdır. */
import type { Download } from '@shared/types'
import type { ListRow } from './groups'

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

/**
 * Bekleyen satırın menü hareketleri, ekranda görünen sıraya göre: her biri için reorder() `before` değeri.
 * Grup satırı komşu için tek bloktur; grubun içindeki satır yalnız kardeşleri arasında yukarı/aşağı gider.
 */
export function queueMoves(rows: ListRow[], downloads: Record<string, Download>, id: string): Partial<Record<QueueStep, string | null>> {
  const queued = queuedIds(downloads)
  const rank = new Map(queued.map((each, i) => [each, i]))
  const row = rows.find((r) => r.type === 'item' && r.id === id)
  if (!rank.has(id) || row?.type !== 'item') return {}
  const blocks: string[][] = []
  for (const each of rows) {
    if (row.child ? each.type !== 'item' || each.groupKey !== row.groupKey : each.type === 'item' && each.child) continue
    const ids = (each.type === 'item' ? [each.id] : each.members.map((m) => m.id)).filter((m) => rank.has(m))
    if (ids.length) blocks.push(ids.sort((a, b) => rank.get(a)! - rank.get(b)!))
  }
  const at = blocks.findIndex((block) => block.includes(id))
  const moves: Partial<Record<QueueStep, string | null>> = {}
  if (queued[0] !== id) moves.next = queued[0]!
  if (at > 0) moves.up = blocks[at - 1]![0]!
  const below = blocks[at + 1]
  if (at >= 0 && below) moves.down = queued[rank.get(below.at(-1)!)! + 1] ?? null
  return moves
}

export function reordered(downloads: Record<string, Download>, ids: string[], before: string | null): Record<string, Download> {
  const moved = new Set(ids)
  const rest = Object.keys(downloads).filter((id) => !moved.has(id))
  const found = before === null ? -1 : rest.indexOf(before)
  rest.splice(found < 0 ? rest.length : found, 0, ...ids.filter((id) => downloads[id]))
  return Object.fromEntries(rest.map((id) => [id, downloads[id]!]))
}
