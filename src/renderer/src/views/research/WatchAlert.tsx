import { BellRing } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import type { WatchAlert as Alert } from '@shared/types'
import { Popover } from '../../components/Popover'
import { useLang, useT } from '../../i18n'
import { alertSentence, parseAlert, type AlertDraft } from '../../lib/followers'
import { toast, updateSettings } from '../../store/actions'
import { useStore } from '../../store/store'

/** Ölçüt penceresini açan düğme. */
export function WatchAlert() {
  const t = useT()
  return (
    <Popover className="button is-small" label={t.finds.alert.open} trigger={<><BellRing size={15} aria-hidden /> {t.finds.alert.open}</>}>
      {(close) => <AlertForm close={close} />}
    </Popover>
  )
}

/** Kayıtlı ölçütün cümlesi; bildirimler kapalıysa onu da söyler. */
export function WatchAlertNote() {
  const t = useT()
  const { watchAlert, notifications } = useStore((s) => s.settings)
  return (
    <p className="hint alert-note">
      {notifications ? alertSentence(watchAlert, t.finds.alert.sentence) : t.finds.alert.off}
    </p>
  )
}

const draftOf = (alert: Alert, lang: 'tr' | 'en'): AlertDraft => ({
  multiple: lang === 'tr' ? String(alert.multiple).replace('.', ',') : String(alert.multiple),
  perHour: String(alert.perHour),
  words: alert.words
})

function AlertForm({ close }: { close: () => void }) {
  const t = useT()
  const a = t.finds.alert
  const lang = useLang()
  const { watchAlert, notifications } = useStore((s) => s.settings)
  const [draft, setDraft] = useState(() => draftOf(watchAlert, lang))
  const { value, errors } = parseAlert(draft)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!value) return
    await updateSettings({ watchAlert: value })
    toast(a.saved)
    close()
  }

  const problems = {
    multiple: errors.multiple && (errors.multiple === 'number' ? a.number : a.multipleRange),
    perHour: errors.perHour && (errors.perHour === 'number' ? a.number : a.perHourRange),
    words: undefined
  }

  return (
    <form className="alert-form" onSubmit={(event) => void submit(event)} noValidate>
      <Field name="multiple" label={a.multiple} hint={a.multipleHint} error={problems.multiple} mode="decimal" draft={draft} onChange={setDraft} />
      <Field name="perHour" label={a.perHour} hint={a.perHourHint} error={problems.perHour} mode="numeric" draft={draft} onChange={setDraft} />
      <Field name="words" label={a.words} hint={a.wordsHint} mode="text" draft={draft} onChange={setDraft} />
      <p className="alert-sentence" role="status">{value ? alertSentence(value, a.sentence) : a.invalid}</p>
      {!notifications && <p className="alert-off">{a.off}</p>}
      <div className="alert-actions">
        <button type="submit" className="button is-small is-primary" aria-disabled={!value || undefined}>{a.save}</button>
        <button type="button" className="button is-small" onClick={close}>{a.cancel}</button>
      </div>
    </form>
  )
}

function Field({ name, label, hint, error, mode, draft, onChange }: {
  name: keyof AlertDraft
  label: string
  hint: string
  error?: string
  mode: 'decimal' | 'numeric' | 'text'
  draft: AlertDraft
  onChange: (draft: AlertDraft) => void
}) {
  const id = useId()
  return (
    <div className="alert-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type="text"
        inputMode={mode}
        maxLength={name === 'words' ? 500 : 12}
        autoComplete="off"
        value={draft[name]}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange({ ...draft, [name]: event.target.value })}
      />
      <small id={`${id}-hint`} data-tone={error ? 'error' : undefined}>{error ?? hint}</small>
    </div>
  )
}
