import { useId, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from '../../components/Dialog'
import { useLang, useT } from '../../i18n'
import { BOUND_FIELDS, emptyWallForm, readWallForm, wallForm, type BoundField, type ResultFilter, type WallError } from '../../lib/discover'
import './drawer.css'

/** Sağdan açılan ayrıntılı süzgeç. Yazılanlar "Uygula" denene kadar listeye işlemez. */
export function FilterDrawer({ filter, has, onApply, onClose }: {
  filter: ResultFilter
  has: Record<BoundField, boolean>
  onApply: (next: ResultFilter) => void
  onClose: () => void
}) {
  const t = useT()
  const lang = useLang()
  const e = t.explore
  const id = useId()
  const [form, setForm] = useState(() => wallForm(filter))
  const [errors, setErrors] = useState<Partial<Record<BoundField, WallError>>>({})
  const number = new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US')

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const read = readWallForm(form)
    if (read.errors) {
      setErrors(read.errors)
      const first = BOUND_FIELDS.find((field) => read.errors[field])
      event.currentTarget.querySelector<HTMLInputElement>(`input[name="${first}-min"]`)?.focus()
      return
    }
    onApply({ ...filter, ...read.patch })
    onClose()
  }

  // Görünümün dışına çizilir: iletişim kutusu arkasındaki görünümü etkisizleştirir.
  return createPortal(
    <div className="filter-drawer">
      <Dialog
        title={e.title}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="button" onClick={() => { setForm(emptyWallForm()); setErrors({}) }}>{e.clear}</button>
            <button type="submit" form={id} className="button is-primary">{e.apply}</button>
          </>
        }
      >
        <form id={id} noValidate onSubmit={submit}>
          {BOUND_FIELDS.filter((field) => has[field]).map((field) => {
            const error = errors[field]
            return (
              <fieldset key={field} aria-describedby={error ? `${id}-${field}` : undefined}>
                <legend>{e.fields[field]}</legend>
                <div className="drawer-pair">
                  {(['min', 'max'] as const).map((side) => (
                    <label key={side}>
                      <span>{side === 'min' ? e.minLabel : e.maxLabel}</span>
                      <input
                        className="input"
                        name={`${field}-${side}`}
                        inputMode="decimal"
                        autoComplete="off"
                        value={form[field][side]}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `${id}-${field}` : undefined}
                        onChange={(event) => {
                          setForm({ ...form, [field]: { ...form[field], [side]: event.target.value } })
                          setErrors({ ...errors, [field]: undefined })
                        }}
                      />
                    </label>
                  ))}
                </div>
                {error && (
                  <p id={`${id}-${field}`} className="drawer-error" role="alert">
                    {error.kind === 'number' ? e.badNumber : e.badOrder(number.format(error.min), number.format(error.max))}
                  </p>
                )}
              </fieldset>
            )
          })}
          {(['include', 'exclude'] as const).map((key) => (
            <label key={key} className="drawer-words">
              <span>{e[key]}</span>
              <input className="input" autoComplete="off" spellCheck={false} value={form[key]} aria-describedby={`${id}-words`} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
            </label>
          ))}
          <p id={`${id}-words`} className="hint">{e.wordsHint}</p>
        </form>
      </Dialog>
    </div>,
    document.querySelector('.app') ?? document.body
  )
}
