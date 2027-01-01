import type { ErrorCode, KeywordIdea } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import { createSequencer } from '../lib/research'

/** Rapordan "Geri" ile dönünce dallar yerinde durur. */
interface Branches {
  term: string
  loading: boolean
  result?: KeywordIdea[]
  error?: ErrorCode
}

export const useBranches = create<Branches>(() => ({ term: '', loading: false }))

const next = createSequencer()

export async function expandTerm(term: string): Promise<void> {
  const current = next()
  useBranches.setState({ term, loading: true, result: undefined, error: undefined })
  const reply = await api()
    .expandKeyword(term)
    .catch(() => ({ ok: false as const, error: { code: 'unknown' as const, detail: '' } }))
  if (!current()) return
  if (reply.ok) useBranches.setState({ loading: false, result: reply.value })
  else useBranches.setState({ loading: false, error: reply.error.detail === 'aborted' ? undefined : reply.error.code })
}

export function cancelExpand(): void {
  next()
  useBranches.setState({ loading: false })
  void api().expandKeyword('').catch(() => undefined)
}
