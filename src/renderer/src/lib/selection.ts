export interface Selection { ids: ReadonlySet<string>; anchor: string | null }

export const EMPTY_SELECTION: Selection = { ids: new Set(), anchor: null }

/**
 * order satır anahtarlarıdır; expand bir satırın kapsadığı indirmeleri verir (grup satırı birden çok öğe taşır).
 * Seçimde her zaman indirme kimlikleri durur, çapa ise satır anahtarıdır.
 */
export function select(
  current: Selection,
  order: string[],
  key: string,
  mods: { ctrl?: boolean; shift?: boolean },
  expand: (key: string) => string[] = (k) => [k]
): Selection {
  if (mods.shift && current.anchor) {
    const from = order.indexOf(current.anchor)
    const to = order.indexOf(key)
    if (from >= 0 && to >= 0) {
      const ids = new Set(mods.ctrl ? current.ids : [])
      for (const each of order.slice(Math.min(from, to), Math.max(from, to) + 1)) for (const id of expand(each)) ids.add(id)
      return { ids, anchor: current.anchor }
    }
  }
  if (mods.ctrl) {
    const ids = new Set(current.ids)
    const own = expand(key)
    const on = own.every((id) => ids.has(id))
    for (const id of own) {
      if (on) ids.delete(id)
      else ids.add(id)
    }
    return { ids, anchor: key }
  }
  return { ids: new Set(expand(key)), anchor: key }
}

export function selectAll(order: string[]): Selection {
  return { ids: new Set(order), anchor: order[0] ?? null }
}
