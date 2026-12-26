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

const collator = new Intl.Collator('tr')

/** Her olayda yalnız değişen öğe yeni nesnedir; katlanmış metin öğe başına bir kez üretilir. */
const haystacks = new WeakMap<Download, string>()
function haystack(item: Download): string {
  let text = haystacks.get(item)
  if (text === undefined) haystacks.set(item, (text = fold(`${item.title} ${item.author ?? ''} ${item.site}`)))
  return text
}

export interface Counts { total: number; running: number; done: number }
const counted = new WeakMap<Record<string, Download>, Counts>()
export function counts(downloads: Record<string, Download>): Counts {
  let result = counted.get(downloads)
  if (!result) {
    result = { total: 0, running: 0, done: 0 }
    for (const id in downloads) {
      const { status } = downloads[id]!
      result.total++
      if (status === 'done') result.done++
      else if (status === 'downloading' || status === 'processing') result.running++
    }
    counted.set(downloads, result)
  }
  return result
}

export function visibleIds(items: Download[], view: ListView): string[] {
  const query = fold(view.query.trim())
  const kept = items.filter((item) => {
    if (view.state === 'active' && !ACTIVE.includes(item.status)) return false
    if ((view.state === 'done' || view.state === 'error') && item.status !== view.state) return false
    if (view.kind !== 'all' && item.preset.kind !== view.kind) return false
    return !query || haystack(item).includes(query)
  })
  const size = (d: Download) => d.bytesTotal ?? d.bytesDone ?? 0
  kept.sort((a, b) => {
    if (view.sort === 'oldest') return a.createdAt - b.createdAt
    if (view.sort === 'title') return collator.compare(a.title, b.title)
    if (view.sort === 'size') return size(b) - size(a)
    return b.createdAt - a.createdAt
  })
  return kept.map((item) => item.id)
}
