/** Odaktaki öğe ekrandan kalkarsa (satır silindi, liste seçildi) odak body'ye düşmesin. Tek yardımcı. */
let last: HTMLElement | null = null
let lastRow: string | undefined
/** Araştır ekranında ve düzenleme şeridinde öğenin içinde durduğu bölümler, içten dışa. */
let homes: HTMLElement[] = []

const HOME = '.research-view section, .research-view article, .edits'

export function trackFocus(): () => void {
  const remember = (event: FocusEvent) => {
    // Onay penceresi geçicidir: odak, onu açan düğmenin bölümüne dönmeli.
    if ((event.target as HTMLElement).closest('dialog')) return
    last = event.target as HTMLElement
    lastRow = last.closest<HTMLElement>('.list > .row')?.dataset.id
    homes = []
    for (let el = last.closest<HTMLElement>(HOME); el; el = el.parentElement?.closest<HTMLElement>(HOME) ?? null) homes.push(el)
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
    if (same) return same.focus()
    // Düğme yerini sonuca bıraktı (döküm geldi, izleme bırakıldı): odak aynı bölümün başlığında kalır.
    const home = homes.find((el) => el.isConnected)
    const target = home?.querySelector<HTMLElement>('h2, h3') ?? home ?? document.getElementById('research-field')
    if (!target) return focusList()
    if (target.tabIndex < 0) target.tabIndex = -1
    target.focus()
  })
}
