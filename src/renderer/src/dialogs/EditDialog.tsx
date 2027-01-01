import { useEffect, useState, type ReactNode } from 'react'
import type { Clip, ErrorCode, Result, VideoflyApi } from '@shared/types'
import { api } from '../api'
import { Select } from '../components/controls'
import { Dialog } from '../components/Dialog'
import { errorText, useLang, useT } from '../i18n'
import { cutRequest, keepEdit } from '../lib/captionEdit'
import { burnNote, editBlock, editRequest, editRules, GIF_SECONDS, HEADLINE_LIMIT, type CaptionLook, type EditForm, type EditSource, type Shape } from '../lib/research'
import { useStore } from '../store/store'
import { CaptionReview, useCaptionDraft } from './CaptionReview'
import { ClipRange } from './ClipRange'
import { FramePreview } from './CropPreview'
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
          {/* Yeniden denenirken düğme yerinde kalır: odak gövdeye düşmez. */}
          {(failure || attempt > 0) && <button type="button" className="button" aria-disabled={!failure || undefined} onClick={() => failure && setAttempt((n) => n + 1)}>{t.update.retry}</button>}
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
  const lang = useLang()
  const source: EditSource = { duration: info.duration, hasAudio: info.hasAudio, hasSubtitles: info.hasSubtitles, audioOnly }
  const total = Math.floor(info.duration)
  // Kapatılan pencerenin düzeltmeleri geri gelir; başka bir yerden istenen kesit onun önüne geçer.
  const [restored] = useState(() => useStore.getState().reviews[id])
  const wanted = initial && total > 1 ? { start: Math.max(0, Math.min(initial.start, total - 1)), end: Math.min(initial.end, total) } : null
  const [form, setForm] = useState<EditForm>(() => restored ? { ...restored.form, ...(wanted && { clip: wanted }) } : { clip: wanted, vertical: 'off', position: 0.5, burn: false, captionStyle: 'lines', silence: false, loudness: false, output: audioOnly ? 'mp3' : 'mp4' })
  const [error, setError] = useState<ErrorCode | null>(null)
  const [sending, setSending] = useState(false)
  const set = (patch: Partial<EditForm>) => {
    setError(null)
    setForm((f) => ({ ...f, ...patch }))
  }
  const rules = editRules(form, source)
  const block = editBlock(form, source)
  const note = burnNote(form, source)
  const request = editRequest(id, form, source)
  // Kesme için konuşma, altyazı işlenmese de ve MP3 ya da GIF çıktıda da okunur.
  const cuttable = info.hasAudio
  const review = useCaptionDraft(id, request.clip, { editable: rules.transcribe && form.burn, duration: info.duration, kept: restored?.review })
  useEffect(() => {
    // Yeni okuma bitene kadar eski düzeltmeler durur.
    if (review.draft.status !== 'done') return
    useStore.setState((s) => ({ reviews: keepEdit(s.reviews, id, review.kept && { form, review: review.kept }) }))
  }, [form, review.draft])
  const shape: Shape = form.shape ?? '9:16'
  const cuts = cuttable ? review.drop : undefined
  // Yalnız cümle çıkarmak da bir işlemdir.
  const idle = block === 'nothing' && !!cuts ? null : block
  const stopped = cuttable && (review.allCut || review.blocked)
  const blocked = !!idle || stopped || review.emptied

  const setOutput = (output: EditForm['output']) => {
    // GIF kısa olmalı: uzun videoda kesit kendiliğinden açılır.
    const start = form.clip?.start ?? 0
    const tooLong = (form.clip?.end ?? total) - start > GIF_SECONDS
    set({ output, ...(output === 'gif' && tooLong && { clip: { start, end: Math.min(total, start + GIF_SECONDS) } }) })
  }

  // Yazı düzeltmesi bu çıktıya girmiyorsa saklı kalır.
  const submit = () => (blocked ? undefined : run(() => api().edit(cutRequest(id, form, source, review.words, cuts)), !!review.words || (!!cuts && !review.edited)))
  /** `spent`: saklanan düzeltmeler bu işe girdi; iş başarıyla bitince silinir. */
  const run = async (start: () => ReturnType<VideoflyApi['edit']>, spent = false) => {
    if (sending) return
    setSending(true)
    try {
      const result = await start()
      if (!result.ok) return setError(result.error.code)
      // Olay yanıttan önce gelmiş olabilir: daha yeni durumun üstüne yazılmaz.
      useStore.setState((s) => {
        const edits = { [result.value.id]: result.value, ...s.edits }
        const kept = s.reviews[id]
        const over = edits[result.value.id]!.status === 'done'
        return { edits, dialog: null, ...(spent && kept && { reviews: keepEdit(s.reviews, id, over ? undefined : { ...kept, job: result.value.id }) }) }
      })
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
  /** Tek satırda seçilen değer; başlık bölümde durduğu için açıklama yalnız ekran okuyucuya. */
  const segments = <T extends string>(name: string, legend: string, values: readonly T[], value: T, label: (v: T) => string, onChange: (v: T) => void, off?: (v: T) => boolean) => (
    <fieldset className="segmented">
      <legend className="sr-only">{legend}</legend>
      {values.map((each) => (
        <label key={each}>
          <input type="radio" name={name} disabled={off?.(each)} checked={value === each} onChange={() => onChange(each)} />
          <span>{label(each)}</span>
        </label>
      ))}
    </fieldset>
  )
  const captionLook = rules.burn && form.burn && (
    <div className="edit-under">
      {rules.transcribe && (
        <fieldset className="edit-radios">
          <legend>{t.edit.captionStyle}</legend>
          {(['lines', 'words'] as const).map((style) => (
            <label key={style} className="check">
              <input type="radio" name="captions" checked={form.captionStyle === style} onChange={() => set({ captionStyle: style })} />
              <span>{t.edit.captionStyles[style]}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="edit-field">
        <span>{t.edit.captionSize}</span>
        <Select<CaptionLook['size']> label={t.edit.captionSize} value={form.captionSize ?? 'm'} onChange={(captionSize) => set({ captionSize })} options={(['s', 'm', 'l'] as const).map((value) => ({ value, label: t.edit.captionSizes[value] }))} />
      </div>
      <div className="edit-field">
        <span>{t.edit.captionPlace}</span>
        <Select<CaptionLook['place']> label={t.edit.captionPlace} value={form.captionPlace ?? 'bottom'} onChange={(captionPlace) => set({ captionPlace })} options={(['bottom', 'middle', 'top'] as const).map((value) => ({ value, label: t.edit.captionPlaces[value] }))} />
      </div>
    </div>
  )
  const gap = rules.silence && form.silence && (
    <div className="edit-under edit-field">
      <span>{t.edit.gap}</span>
      <Select<number> label={t.edit.gap} value={form.silenceGap ?? 0} onChange={(value) => set({ silenceGap: value || undefined })} options={[0, 0.3, 0.5, 1, 1.5, 2, 3].map((value) => ({ value, label: value ? t.edit.gapValue(value.toLocaleString(lang)) : t.edit.gapDefault }))} />
    </div>
  )
  const soundReason = !info.hasAudio ? t.edit.noAudio : form.output === 'gif' ? t.edit.gifSilent : undefined
  // Yalnız ses çıkarılırken gösterilecek görüntü yok: tek dar sütun.
  const picture = rules.vertical

  return (
    <Dialog
      title={t.edit.title}
      size={picture ? 'wide' : 'medium'}
      onClose={close}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">
            {error ? failureText(t, error)
              : cuttable && review.allCut ? t.edit.cutAll
              : cuttable && review.blocked ? t.edit.staleBlock
              : idle === 'nothing' ? t.edit.nothing
              : idle === 'gifLength' ? t.edit.gifLength(GIF_SECONDS)
              : cuts ? `${t.edit.removed(review.removed.toLocaleString(lang, { maximumFractionDigits: 1 }))} ${t.edit.keeps}`
              : t.edit.keeps}
          </p>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={blocked} aria-disabled={sending || undefined} onClick={() => void submit()}>{t.edit.start}</button>
        </>
      }
    >
      <div className={picture ? 'dialog-panes' : undefined}>
        {!audioOnly && (
          <div className="dialog-preview edit-preview" hidden={!picture}>
            <p className="edit-name" dir="auto">{title}</p>
            <FramePreview id={id} duration={info.duration} start={form.clip?.start ?? 0} mode={form.vertical} shape={shape} position={form.position} onPosition={(position) => set({ position })} />
          </div>
        )}
        <div className="edit-settings">
          {!picture && <p className="edit-name" dir="auto">{title}</p>}
          <section aria-labelledby="edit-output">
            <h3 id="edit-output">{t.edit.output}</h3>
            {segments('output', t.edit.output, ['mp4', 'mp3', 'gif'] as const, form.output, (v) => t.edit.outputs[v], setOutput, (v) => !rules[v])}
          </section>

          {(total > 1 || !!info.chapters.length) && (
            <section aria-labelledby="edit-range">
              <h3 id="edit-range">{t.edit.sections.range}</h3>
              {total > 1 && (
                <div>
                  <label className="check edit-check">
                    <input type="checkbox" checked={!!form.clip} onChange={(e) => set({ clip: e.target.checked ? ({ start: 0, end: total } satisfies Clip) : null })} />
                    <span>{t.edit.clip}</span>
                  </label>
                  {form.clip && (
                    <div className="edit-under">
                      <ClipRange duration={total} clip={form.clip} onChange={(clip) => set({ clip })} />
                      {!!info.chapters.length && (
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
            </section>
          )}

          <section aria-labelledby="edit-shape">
            <h3 id="edit-shape">{t.edit.vertical}</h3>
            {segments('vertical', t.edit.vertical, ['off', 'blur', 'crop'] as const, rules.vertical ? form.vertical : 'off', (v) => t.edit.verticals[v], (vertical) => set({ vertical }), () => !rules.vertical)}
            {!rules.vertical && <p className="hint">{t.edit.noPicture}</p>}
            {rules.vertical && form.vertical !== 'off' && segments('shape', t.edit.shape, ['9:16', '1:1', '4:5'] as const, shape, (v) => v, (value) => set({ shape: value }))}
          </section>

          <section aria-labelledby="edit-captions">
            <h3 id="edit-captions">{t.edit.sections.captions}</h3>
            {option('burn', t.edit.burn, note ? t.edit[note] : undefined, captionLook)}
            {cuttable && <CaptionReview state={review} />}
          </section>

          <section aria-labelledby="edit-sound">
            <h3 id="edit-sound">{t.edit.sections.sound}</h3>
            {option('silence', t.edit.silence, soundReason, gap)}
            {option('loudness', t.edit.loudness, soundReason)}
          </section>

          {rules.headline && (
            <section aria-labelledby="edit-headline">
              <h3 id="edit-headline">{t.edit.headline}</h3>
              <input className="input" type="text" dir="auto" aria-labelledby="edit-headline" aria-describedby="edit-headline-hint" maxLength={HEADLINE_LIMIT} value={form.headline ?? ''} onChange={(e) => set({ headline: e.target.value })} />
              <p id="edit-headline-hint" className="hint">{t.edit.headlineHint}</p>
            </section>
          )}

          {!audioOnly && (
            <button type="button" className="text-button edit-cover" onClick={() => useStore.setState({ dialog: { type: 'cover', id } })}>{t.cover.title}</button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
