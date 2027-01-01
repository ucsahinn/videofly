import { useEffect, useState, type ReactNode } from 'react'
import type { Clip, ErrorCode, Result, VideoflyApi } from '@shared/types'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { errorText, useT } from '../i18n'
import { burnNote, editBlock, editRequest, editRules, GIF_SECONDS, type EditForm, type EditSource } from '../lib/research'
import { useStore } from '../store/store'
import { ClipRange } from './ClipRange'
import './edit.css'

type Info = Extract<Awaited<ReturnType<VideoflyApi['editInfo']>>, { ok: true }>['value']
const close = () => useStore.setState({ dialog: null })

export function EditDialog({ id, clip }: { id: string; clip?: Clip }) {
  const t = useT()
  const item = useStore((s) => s.downloads[id])
  const [reply, setReply] = useState<Result<Info> | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setReply(null)
    api()
      .editInfo(id)
      .catch((): Result<Info> => ({ ok: false, error: { code: 'unknown', detail: '' } }))
      .then((result) => alive && setReply(result))
    return () => {
      alive = false
    }
  }, [id, attempt])

  if (reply?.ok && item) return <Form id={id} title={item.title} info={reply.value} audioOnly={item.preset.kind === 'audio'} initial={clip} />
  const failure = reply && !reply.ok ? failureText(t, reply.error.code) : null

  return (
    <Dialog
      title={t.edit.title}
      onClose={close}
      footer={
        <>
          {failure && <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>{t.update.retry}</button>}
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
        </>
      }
    >
      <p className="dialog-message" role={failure ? 'alert' : 'status'}>{failure ?? t.edit.loading}</p>
    </Dialog>
  )
}

const failureText = (t: ReturnType<typeof useT>, code: ErrorCode): string => {
  if (code === 'unknown') return t.subs.operationFailed
  const message = errorText(t, code)
  return `${message.what} ${message.next}`
}

function Form({ id, title, info, audioOnly, initial }: { id: string; title: string; info: Info; audioOnly: boolean; initial?: Clip }) {
  const t = useT()
  const source: EditSource = { duration: info.duration, hasAudio: info.hasAudio, hasSubtitles: info.hasSubtitles, audioOnly }
  const total = Math.floor(info.duration)
  const [form, setForm] = useState<EditForm>({ clip: initial && total > 1 ? { start: Math.max(0, Math.min(initial.start, total - 1)), end: Math.min(initial.end, total) } : null, vertical: 'off', position: 0.5, burn: false, captionStyle: 'lines', silence: false, loudness: false, output: audioOnly ? 'mp3' : 'mp4' })
  const [error, setError] = useState<ErrorCode | null>(null)
  const [sending, setSending] = useState(false)
  const set = (patch: Partial<EditForm>) => {
    setError(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const rules = editRules(form, source)
  const block = editBlock(form, source)
  const note = burnNote(form, source)

  const setOutput = (output: EditForm['output']) => {
    // GIF kısa olmalı: uzun videoda kesit kendiliğinden açılır.
    const start = form.clip?.start ?? 0
    const tooLong = (form.clip?.end ?? total) - start > GIF_SECONDS
    set({ output, ...(output === 'gif' && tooLong && { clip: { start, end: Math.min(total, start + GIF_SECONDS) } }) })
  }

  const submit = () => (block ? undefined : run(() => api().edit(editRequest(id, form, source))))
  const run = async (start: () => ReturnType<VideoflyApi['edit']>) => {
    if (sending) return
    setSending(true)
    try {
      const result = await start()
      if (!result.ok) return setError(result.error.code)
      // Olay yanıttan önce gelmiş olabilir: daha yeni durumun üstüne yazılmaz.
      useStore.setState((s) => ({ edits: { [result.value.id]: result.value, ...s.edits }, dialog: null }))
    } catch {
      setError('unknown')
    } finally {
      setSending(false)
    }
  }

  const option = (key: 'burn' | 'silence' | 'loudness', label: string, reason?: string, extra?: ReactNode) => (
    <div>
      <label className="check edit-check" data-off={!rules[key] || undefined}>
        <input type="checkbox" disabled={!rules[key]} checked={rules[key] && form[key]} aria-describedby={reason ? `edit-${key}` : undefined} onChange={(e) => set({ [key]: e.target.checked })} />
        <span>{label}</span>
      </label>
      {reason && <p id={`edit-${key}`} className="hint edit-reason">{reason}</p>}
      {extra}
    </div>
  )
  const captionStyles = rules.transcribe && form.burn && (
    <fieldset className="edit-radios edit-captions">
      <legend>{t.edit.captionStyle}</legend>
      {(['lines', 'words'] as const).map((style) => (
        <label key={style} className="check">
          <input type="radio" name="captions" checked={form.captionStyle === style} onChange={() => set({ captionStyle: style })} />
          <span>{t.edit.captionStyles[style]}</span>
        </label>
      ))}
    </fieldset>
  )
  const soundReason = !info.hasAudio ? t.edit.noAudio : form.output === 'gif' ? t.edit.gifSilent : undefined

  return (
    <Dialog
      title={t.edit.title}
      size="large"
      onClose={close}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">
            {error ? failureText(t, error) : block === 'nothing' ? t.edit.nothing : block === 'gifLength' ? t.edit.gifLength(GIF_SECONDS) : t.edit.keeps}
          </p>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={!!block || sending} onClick={() => void submit()}>{t.edit.start}</button>
        </>
      }
    >
      <h3 className="edit-name" dir="auto">{title}</h3>
      <div className="options-columns">
        <div className="edit-group">
          <fieldset className="edit-radios">
            <legend>{t.edit.output}</legend>
            {(['mp4', 'mp3', 'gif'] as const).map((output) => (
              <label key={output} className="check" data-off={!rules[output] || undefined}>
                <input type="radio" name="output" disabled={!rules[output]} checked={form.output === output} onChange={() => setOutput(output)} />
                <span>{t.edit.outputs[output]}</span>
              </label>
            ))}
          </fieldset>
          {total > 1 && (
            <div>
              <label className="check edit-check">
                <input type="checkbox" checked={!!form.clip} onChange={(e) => set({ clip: e.target.checked ? ({ start: 0, end: total } satisfies Clip) : null })} />
                <span>{t.edit.clip}</span>
              </label>
              {form.clip && <ClipRange duration={total} clip={form.clip} onChange={(clip) => set({ clip })} />}
              {form.clip && !!info.chapters.length && (
                <div className="edit-chapters" role="group" aria-label={t.edit.chapters}>
                  {info.chapters.map((c) => (
                    <button key={c.start} type="button" className="text-button" onClick={() => set({ clip: { start: Math.floor(c.start), end: Math.min(total, Math.ceil(c.end)) } })}>
                      {c.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {!!info.chapters.length && (
            <div className="edit-split" role="group" aria-labelledby="edit-split">
              <p id="edit-split">{t.edit.split}</p>
              <p className="hint">{t.edit.splitHint(info.chapters.length)}</p>
              <div>
                {(['mp4', 'mp3'] as const).map((output) => (
                  <button key={output} type="button" className="button is-small" disabled={sending || !rules[output]} aria-label={`${t.edit.split}: ${output.toUpperCase()}`} onClick={() => void run(() => api().splitChapters(id, output))}>
                    {output.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="edit-group">
          <fieldset className="edit-radios" disabled={!rules.vertical}>
            <legend>{t.edit.vertical}</legend>
            {(['off', 'blur', 'crop'] as const).map((mode) => (
              <label key={mode} className="check" data-off={!rules.vertical || undefined}>
                <input type="radio" name="vertical" checked={(rules.vertical ? form.vertical : 'off') === mode} onChange={() => set({ vertical: mode })} />
                <span>{t.edit.verticals[mode]}</span>
              </label>
            ))}
            {!rules.vertical && <p className="hint edit-reason">{t.edit.noPicture}</p>}
            {rules.vertical && form.vertical === 'crop' && (
              <label className="edit-position">
                <span>{t.edit.position}</span>
                <input type="range" min={0} max={100} value={Math.round(form.position * 100)} aria-valuetext={t.edit.positionValue(Math.round(form.position * 100))} onChange={(e) => set({ position: Number(e.target.value) / 100 })} />
              </label>
            )}
          </fieldset>
          {option('burn', t.edit.burn, note ? t.edit[note] : undefined, captionStyles)}
          {option('silence', t.edit.silence, soundReason)}
          {option('loudness', t.edit.loudness, soundReason)}
          {!audioOnly && (
            <button type="button" className="button is-small" onClick={() => useStore.setState({ dialog: { type: 'cover', id } })}>{t.cover.title}</button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
