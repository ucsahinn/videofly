import { ClipboardPaste } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Thumb } from '../../components/Thumb'
import { useT } from '../../i18n'

// Satırlardaki renklenmeyi indirmeden önce gösteren tek çizim.
const STILL = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#e89c0c"/><rect y="52" width="320" height="34" fill="#ffc542"/><rect y="86" width="320" height="30" fill="#ffd97a"/><circle cx="212" cy="108" r="30" fill="#ffffff"/><path d="M0 128l62-38 58 34 52-22 66 34 40-20 42 26v38H0z" fill="#3a3426"/><path d="M0 154l80-22 90 24 72-16 78 18v22H0z" fill="#0a0a0a"/></svg>`
)}`

// Görsel yalnız açılışta bir kez "iner"; sekme değişince yinelenmez.
let developed = false

export function EmptyState() {
  const t = useT()
  const [develop] = useState(() => !developed)
  useEffect(() => {
    developed = true
  }, [])
  const [before, after] = t.empty.body.split('Ctrl+V')
  return (
    <div className={develop ? 'empty is-developing' : 'empty'}>
      <Thumb src={STILL} state="progress" progress={0.62} />
      <div>
        <h1>{t.empty.title}</h1>
        <p>
          {before}
          <span className="keys">
            <kbd>Ctrl</kbd>+<kbd>V</kbd>
            {after.slice(0, 1)}
          </span>
          {after.slice(1)}
        </p>
        {/* Üstteki alanın gönderimiyle aynı yol: panodaki bağlantı okunur. */}
        <button type="button" className="button is-primary empty-go" onClick={() => document.querySelector<HTMLFormElement>('.linkbar')?.requestSubmit()}>
          <ClipboardPaste size={18} aria-hidden /> {t.empty.action}
        </button>
        <p className="empty-more">{t.empty.more}</p>
      </div>
    </div>
  )
}
