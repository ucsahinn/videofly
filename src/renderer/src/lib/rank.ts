/** Arama sırası geçmişi. null: ilk 50 sonuçta yok. Küçük sayı daha iyidir. */
import type { RankTrack } from '@shared/types'

export const RANK_ABSENT = 51
export const TRACK_LIMIT = 5

type Points = RankTrack['terms'][number]['points']

export const rankValues = (points: Points): number[] => points.map((p) => p.position ?? RANK_ABSENT)

export type RankMove = { kind: 'up' | 'down'; by: number } | { kind: 'same' | 'entered' | 'left' } | null

/** Son ölçüm bir öncekiyle karşılaştırılır; tek ölçümde değişim yoktur. */
export function rankMove(points: Points): RankMove {
  const last = points.at(-1)
  const before = points.at(-2)
  if (!last || !before) return null
  if (last.position === null) return before.position === null ? { kind: 'same' } : { kind: 'left' }
  if (before.position === null) return { kind: 'entered' }
  const by = before.position - last.position
  return by ? { kind: by > 0 ? 'up' : 'down', by: Math.abs(by) } : { kind: 'same' }
}
