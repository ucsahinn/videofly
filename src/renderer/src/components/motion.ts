import { useLayoutEffect, useRef, type RefObject } from 'react'

/** WAAPI CSS'teki hareket azaltma kuralından etkilenmez; ayrıca bakılır. */
const still = () => !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches

const token = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

export const canMove = (node: Element) => typeof node.animate === 'function' && !still()

export function move(node: Element, frames: Keyframe[], options: KeyframeAnimationOptions = {}): void {
  if (!canMove(node)) return
  node.animate(frames, { duration: parseFloat(token('--mid', '220ms')), easing: token('--ease', 'ease'), ...options })
}

/**
 * Kapanış hareketi: React öğeyi hemen söker, yerinde kısa ömürlü bir kopya söner.
 * Ref geri çağrısı olarak bağlanır. Kopya tıklanamaz, okunmaz ve sorgulara yakalanmaz.
 */
export function leaving(node: HTMLElement | null): (() => void) | undefined {
  if (!node) return
  return () => {
    if (!canMove(node) || !node.isConnected) return
    // Kopyalanan oynatıcı dosyayı yeniden açar (silme ve taşıma kilitlenir); çok büyük liste de kapanışı takar.
    if (node.querySelector('video, audio, iframe') || node.getElementsByTagName('*').length > 1500) return
    const rect = node.getBoundingClientRect()
    const copy = node.cloneNode(true) as HTMLElement
    // StrictMode ref'i sök-tak yapar: öğe gerçekten gittiyse kopya gösterilir.
    queueMicrotask(() => {
      if (node.isConnected || !rect.width) return
      for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
        for (const name of ['id', 'role', 'popover', 'autofocus', 'aria-live', 'data-id', 'name']) el.removeAttribute(name)
        // Açık <dialog> odak kurtarma sorgularını yanıltmasın.
        if (el instanceof HTMLDialogElement) {
          el.removeAttribute('open')
          el.style.display = 'block'
        }
      }
      copy.inert = true
      copy.setAttribute('aria-hidden', 'true')
      copy.classList.add('is-leaving')
      Object.assign(copy.style, { position: 'fixed', inset: 'auto', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, margin: '0' })
      document.body.append(copy)
      const done = () => copy.remove()
      const fade = copy.animate([{ opacity: 1 }, { opacity: 0, translate: '0 4px' }], { duration: parseFloat(token('--fast', '140ms')), easing: 'ease-in', fill: 'forwards' })
      fade.onfinish = done
      fade.oncancel = done
    })
  }
}

/**
 * Seçim zemini öğeler arasında kayar. Zemin seçili öğenin ::before'udur (styles/motion.css);
 * seçim değişince eski yerinden yenisine yalnız transform ile gelir.
 */
export function useGlide<T extends HTMLElement>(selector: string, outer?: RefObject<T | null>): RefObject<T | null> {
  const own = useRef<T>(null)
  const root = outer ?? own
  const last = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const next = root.current?.querySelector<HTMLElement>(selector) ?? null
    const previous = last.current
    last.current = next
    if (!next || !previous || previous === next || !previous.isConnected || !canMove(next)) return
    const a = previous.getBoundingClientRect()
    const b = next.getBoundingClientRect()
    if (!a.width || !b.width) return
    next.animate(
      [{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})` }, { transformOrigin: '0 0', transform: 'none' }],
      { duration: parseFloat(token('--mid', '220ms')), easing: token('--ease', 'ease'), pseudoElement: '::before' }
    )
  })
  return root
}
