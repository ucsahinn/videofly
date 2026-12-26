export interface Selection { ids: string[]; anchor: string | null }

export const EMPTY_SELECTION: Selection = { ids: [], anchor: null }

export function select(current: Selection, order: string[], id: string, mods: { ctrl?: boolean; shift?: boolean }): Selection {
  if (mods.shift && current.anchor) {
    const from = order.indexOf(current.anchor)
    const to = order.indexOf(id)
    if (from >= 0 && to >= 0) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1)
      const ids = mods.ctrl ? [...new Set([...current.ids, ...range])] : range
      return { ids, anchor: current.anchor }
    }
  }
  if (mods.ctrl) {
    const ids = current.ids.includes(id) ? current.ids.filter((x) => x !== id) : [...current.ids, id]
    return { ids, anchor: id }
  }
  return { ids: [id], anchor: id }
}

export function selectAll(order: string[]): Selection {
  return { ids: [...order], anchor: order[0] ?? null }
}
