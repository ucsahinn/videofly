import { useState } from 'react'
import { add } from '../../store/actions'

/** Listeden ve duvardan indirme: basılan düğme sonucu kendisi söyler. */
export function useGet(url: string) {
  const [state, setState] = useState<'idle' | 'adding' | 'added'>('idle')
  async function get() {
    if (state !== 'idle') return
    setState('adding')
    try {
      setState((await add({ text: url })).added.length ? 'added' : 'idle')
    } catch {
      setState('idle')
    }
  }
  return { state, get }
}
