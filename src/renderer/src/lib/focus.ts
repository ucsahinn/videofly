/** Odaktaki öğe ekrandan kalkarsa (satır silindi, liste seçildi) odak body'ye düşmesin. Tek yardımcı. */
let last: HTMLElement | null = null
let lastRow: string | undefined

export function trackFocus(): () => void {
  const remember = (event: FocusEvent) => {
    last = event.target as HTMLElement
    lastRow = last.closest<HTMLElement>('.list > .row')?.dataset.id
  }
  document.addEventListener('focusin', remember)
  return () => document.removeEventListener('focusin', remember)
}

const activeRow = () => document.querySelector<HTMLElement>('.list > .row[tabindex="0"]')

export function focusList(): void {
  ;(activeRow() ?? document.getElementById('link-field'))?.focus()
}

/** Bir kare sonra bakılır; yalnız odaktaki öğe gerçekten kalktıysa odak taşınır. */
export function recoverFocus(): void {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    if (!last || last.isConnected || document.querySelector('dialog[open]')) return
    const same = lastRow && document.querySelector<HTMLElement>(`.list > .row[data-id="${CSS.escape(lastRow)}"]`)
    if (same) same.focus()
    else focusList()
  })
}
