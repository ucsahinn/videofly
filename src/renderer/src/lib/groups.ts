import type { Download, Group } from '@shared/types'
import { compareBy, fold, inQueueOrder, passes, queueRanks, showsQueueOrder, sizeOf, type ListView, type SortFields } from './list'

export type ListRow =
  | { type: 'item'; key: string; id: string; child: boolean; groupKey?: string }
  | { type: 'group'; key: string; group: Group; members: Download[]; matched: string[]; open: boolean }

export const groupKey = (groupId: string): string => `g:${groupId}`

/** Üçten çok öğeli grup kapalı başlar. */
export const openByDefault = (count: number): boolean => count <= 3

export const rowIds = (row: ListRow): string[] => (row.type === 'item' ? [row.id] : row.matched)

interface Unit extends SortFields { items: Download[]; group?: Group }

const byIndex = (a: Download, b: Download) => (a.groupIndex ?? 0) - (b.groupIndex ?? 0) || a.createdAt - b.createdAt

/** `stacked`: ızgarada gruplar tek kart olarak kapalı başlar. */
export function buildRows(items: Download[], view: ListView, expanded: Record<string, boolean>, stacked = false): ListRow[] {
  const groups = new Map<string, Download[]>()
  const units: Unit[] = []
  for (const item of items) {
    if (!item.group) continue
    const list = groups.get(item.group.id)
    if (list) list.push(item)
    else groups.set(item.group.id, [item])
  }
  const single = (item: Download): Unit => ({ items: [item], createdAt: item.createdAt, title: item.title, size: sizeOf(item) })
  for (const item of items) if (!item.group || groups.get(item.group.id)!.length < 2) units.push(single(item))
  const ranks = showsQueueOrder(view.sort) ? queueRanks(items) : new Map<string, number>()
  const rankOf = (item: Download) => ranks.get(item.id)
  /** Birimin sırası: en öndeki bekleyeninki. */
  const unitRank = (unit: Unit) => {
    const waiting = unit.items.flatMap((item) => rankOf(item) ?? [])
    return waiting.length ? waiting.reduce((a, b) => Math.min(a, b)) : undefined
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const members = inQueueOrder(list.sort(byIndex), rankOf)
    const group = members[0]!.group!
    let createdAt = Infinity
    let size = 0
    for (const each of members) {
      createdAt = Math.min(createdAt, each.createdAt)
      size += sizeOf(each)
    }
    units.push({ items: members, group, createdAt, size, title: group.title })
  }
  units.sort(compareBy(view.sort))
  const ordered = inQueueOrder(units, unitRank)

  const query = fold(view.query.trim())
  const rows: ListRow[] = []
  for (const unit of ordered) {
    const { group } = unit
    if (!group) {
      const item = unit.items[0]!
      if (passes(item, view, query)) rows.push({ type: 'item', key: item.id, id: item.id, child: false })
      continue
    }
    // Aranan söz grubun adında geçiyorsa bütün öğeler eşleşmiş sayılır.
    const titled = !!query && fold(group.title).includes(query)
    const matched = unit.items.filter((item) => passes(item, view, titled ? '' : query)).map((item) => item.id)
    if (!matched.length) continue
    const key = groupKey(group.id)
    const open = expanded[group.id] ?? (!stacked && openByDefault(unit.items.length))
    rows.push({ type: 'group', key, group, members: unit.items, matched, open })
    // Kapalı grubun içindeki arama eşleşmesi yine görünür.
    if (open || (query && !titled)) for (const id of matched) rows.push({ type: 'item', key: id, id, child: true, groupKey: key })
  }
  return rows
}

export interface GroupSummary {
  total: number
  done: number
  errors: number
  running: number
  queued: number
  paused: number
  speed: number
  eta?: number
  /** 0-1, bütün grubun ilerlemesi. */
  progress: number
  /** Karesi grup satırında görünen öğe. */
  current: Download
}

export function summarize(members: Download[]): GroupSummary {
  let done = 0, errors = 0, running = 0, queued = 0, paused = 0, speed = 0, amount = 0, known = 0, knownBytes = 0
  for (const item of members) {
    if (item.status === 'done') done++
    else if (item.status === 'error') errors++
    else if (item.status === 'paused') paused++
    else if (item.status === 'queued') queued++
    else running++
    speed += item.status === 'downloading' ? (item.speed ?? 0) : 0
    amount += item.status === 'done' ? 1 : item.status === 'error' ? 0 : (item.progress ?? 0)
    if (item.bytesTotal) {
      known++
      knownBytes += item.bytesTotal
    }
  }
  let eta: number | undefined
  if (speed > 0 && known) {
    const average = knownBytes / known
    let remaining = 0
    for (const item of members) {
      if (item.status === 'done' || item.status === 'error' || item.status === 'paused') continue
      remaining += Math.max(0, (item.bytesTotal ?? average) - (item.bytesDone ?? 0))
    }
    eta = remaining / speed
  }
  const by = (status: Download['status']) => members.find((m) => m.status === status)
  const current =
    by('downloading') ?? by('processing') ?? by('analyzing') ?? by('paused') ?? by('queued') ?? members.findLast((m) => m.status === 'done') ?? members[0]!
  return { total: members.length, done, errors, running, queued, paused, speed, eta, progress: amount / members.length, current }
}
