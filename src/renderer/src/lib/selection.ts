export interface Selection { ids: ReadonlySet<string>; anchor: string | null }

export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null }

export function select(current: Selection, order: string[], id: string, mods: { ctrl?: boolean; shift?: boolean }): Selection {
  if (mods.shift && current.anchor) {
    const from = order.indexOf(current.anchor)
    const to = order.indexOf(id)
    if (from >= 0 && to >= 0) {
      const ids = new Set(mods.ctrl ? current.ids : [])
      for (const each of order.slice(Math.min(from, to), Math.max(from, to) + 1)) ids.add(each)
      return { ids, anchor: current.anchor }
    }
  }
  if (mods.ctrl) {
    const ids = new Set(current.ids)
    if (!ids.delete(id)) ids.add(id)
    return { ids, anchor: id }
  }
  return { ids: new Set([id]), anchor: id }
}

export function selectAll(order: string[]): Selection {
  return { ids: new Set(order), anchor: order[0] ?? null }
}
