import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canMove, move } from '../../components/motion'

/** Bundan çok satır birden değişirse (temizleme, süzme) hiçbiri oynamaz. */
const SMALL = 3

interface Snapshot {
  keys: string[]
  view: unknown
  layout: string
  nodes: Map<string, { node: HTMLElement; x: number; y: number }>
}

/** Satır girer, çıkar ve yer değiştirirken yumuşar. Kaydırma anahtarları değiştirmez, o yüzden orada çalışmaz. */
export function useRowMotion(list: RefObject<HTMLDivElement | null>, keys: string[], view: unknown, layout: string): void {
  const last = useRef<Snapshot | null>(null)
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    const nodes: Snapshot['nodes'] = new Map()
    for (const node of root.querySelectorAll<HTMLElement>(':scope > .row')) {
      nodes.set(node.dataset.id!, { node, x: parseFloat(node.style.left) || 0, y: parseFloat(node.style.top) || 0 })
    }
    const before = last.current
    last.current = { keys, view, layout, nodes }
    if (!before || before.view !== view || before.layout !== layout || !canMove(root)) return
    if (before.keys.length === keys.length && before.keys.every((key, i) => key === keys[i])) return
    const now = new Set(keys)
    const had = new Set(before.keys)
    const added = keys.filter((key) => !had.has(key))
    const removed = before.keys.filter((key) => !now.has(key))
    if (added.length + removed.length > SMALL) return
    for (const [id, { node, x, y }] of nodes) {
      const old = before.nodes.get(id)
      if (!had.has(id)) move(node, [{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1 }])
      else if (old && (old.x !== x || old.y !== y)) move(node, [{ translate: `${old.x - x}px ${old.y - y}px` }, { translate: '0 0' }])
    }
    for (const id of removed) {
      const old = before.nodes.get(id)
      if (!old || old.node.isConnected) continue
      const ghost = old.node
      for (const name of ['data-id', 'role', 'aria-selected']) ghost.removeAttribute(name)
      for (const el of ghost.querySelectorAll('[id], [role]')) {
        el.removeAttribute('id')
        el.removeAttribute('role')
      }
      ghost.tabIndex = -1
      ghost.inert = true
      ghost.setAttribute('aria-hidden', 'true')
      ghost.classList.add('row-ghost')
      root.prepend(ghost)
      const fade = ghost.animate([{ opacity: 1 }, { opacity: 0, scale: 0.97 }], { duration: 140, easing: 'ease-in', fill: 'forwards' })
      fade.onfinish = () => ghost.remove()
      fade.oncancel = () => ghost.remove()
    }
  })
}
