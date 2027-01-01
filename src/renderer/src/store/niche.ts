import type { ErrorCode, NicheResearch } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import { createSequencer } from '../lib/research'

/** Rapordan "Geri" ile dönünce arama sonucu yerinde durur. */
interface NicheState {
  open: boolean
  term: string
  loading: boolean
  result?: NicheResearch
  error?: ErrorCode
  /** Başka ekrandan başlatıldı: bölüm görünür yere kaydırılır. */
  reveal: boolean
}

export const useNiche = create<NicheState>(() => ({ open: false, term: '', loading: false, reveal: false }))

const next = createSequencer()

export async function findNiche(input: string): Promise<void> {
  const term = input.trim()
  if (!term) return
  const current = next()
  useNiche.setState({ term, loading: true, error: undefined, result: undefined })
  const reply = await api()
    .researchNiche(term)
    .catch(() => ({ ok: false as const, error: { code: 'unknown' as const, detail: '' } }))
  if (!current()) return
  if (reply.ok) useNiche.setState({ loading: false, result: reply.value })
  else useNiche.setState({ loading: false, error: reply.error.detail === 'aborted' ? undefined : reply.error.code })
}

export function cancelNiche(): void {
  next()
  useNiche.setState({ loading: false })
  void api().researchNiche('').catch(() => undefined)
}
