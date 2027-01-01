import type { ErrorCode, NicheResearch } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import type { NicheSort } from '../lib/analysis'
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

export type Limit = 'minSubs' | 'maxSubs' | 'minViews'
export type NicheViewKey = 'channels' | 'map' | 'place' | 'outliers' | 'terms'

interface NicheView extends Record<Limit, string> {
  view: NicheViewKey
  sort: NicheSort
  /** 0: sınır yok. */
  lastDays: number
  perWeek: number
  /** Haritada açılan hücre. */
  cell?: { url: string; term: string }
  /** "Siz nerede olurdunuz" alanları, yazıldığı gibi; own: izlenen kanaldan dolduruldu. */
  me: { subs: string; views: string; own: string }
}

/** İncele'den dönünce görünüm, sıralama ve süzgeç yerinde kalsın. Sınırlar yazıldığı gibi durur; boş: sınır yok. */
export const useNicheView = create<NicheView>(() => ({ view: 'channels', sort: 'views', minSubs: '', maxSubs: '', minViews: '', lastDays: 0, perWeek: 0, me: { subs: '', views: '', own: '' } }))

const next = createSequencer()

export async function findNiche(input: string): Promise<void> {
  const term = input.trim()
  if (!term) return
  const current = next()
  // Açık hücre ve haftalık sayı önceki aramaya aittir.
  useNicheView.setState({ cell: undefined, perWeek: 0 })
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
