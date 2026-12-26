import type { Download, Status } from '@shared/types'

export type StateFilter = 'all' | 'active' | 'done' | 'error'
export type KindFilter = 'all' | 'video' | 'audio'
export type Sort = 'newest' | 'oldest' | 'title' | 'size'
export interface ListView { query: string; state: StateFilter; kind: KindFilter; sort: Sort }

export const ACTIVE: Status[] = ['analyzing', 'choose', 'queued', 'downloading', 'processing', 'paused']

const fold = (text: string) => text.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '')

export function matches(text: string, query: string): boolean {
  return fold(text).includes(fold(query.trim()))
}

export function visibleIds(items: Download[], view: ListView): string[] {
  const kept = items.filter((item) => {
    if (view.state === 'active' && !ACTIVE.includes(item.status)) return false
    if ((view.state === 'done' || view.state === 'error') && item.status !== view.state) return false
    if (view.kind !== 'all' && item.preset.kind !== view.kind) return false
    return !view.query.trim() || matches(`${item.title} ${item.author ?? ''} ${item.site}`, view.query)
  })
  const size = (d: Download) => d.bytesTotal ?? d.bytesDone ?? 0
  kept.sort((a, b) => {
    if (view.sort === 'oldest') return a.createdAt - b.createdAt
    if (view.sort === 'title') return a.title.localeCompare(b.title, 'tr')
    if (view.sort === 'size') return size(b) - size(a)
    return b.createdAt - a.createdAt
  })
  return kept.map((item) => item.id)
}
