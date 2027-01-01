import { Captions, Download, Music, Ratio, Scissors, Type, Volume2 } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Clip, ErrorCode, Result, VideoflyApi } from '@shared/types'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { errorText, useLang, useT } from '../i18n'
import { cutRequest, keepEdit } from '../lib/captionEdit'
import { formatDuration } from '../lib/format'
import { burnNote, editBlock, editRequest, editRules, GIF_SECONDS, HEADLINE_LIMIT, type EditForm, type EditSource, type Shape } from '../lib/research'
import { useStore } from '../store/store'
import { CaptionReview, useCaptionDraft } from './CaptionReview'
import { ClipRange } from './ClipRange'
import { FramePreview, RATIO } from './CropPreview'
import { Tiles } from './Tiles'
import './tiles.css'
import './edit.css'

type Info = Extract<Awaited<ReturnType<VideoflyApi['editInfo']>>, { ok: true }>['value']
const close = () => useStore.setState({ dialog: null })

const TABS = { cut: Scissors, shape: Ratio, captions: Captions, sound: Volume2, text: Type, output: Download }
type Tab = keyof typeof TABS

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
  const [tab, setTab] = useState<Tab>('cut')
  const [at, setAt] = useState(() => Math.min(Math.max(form.clip?.start ?? 0, Math.floor(info.duration / 10)), total))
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
    <div className="edit-option">
      <label className="check edit-check" data-off={!rules[key] || undefined}>
        <input type="checkbox" disabled={!rules[key]} checked={rules[key] && form[key]} aria-describedby={reason ? `edit-${key}` : undefined} onChange={(e) => set({ [key]: e.target.checked })} />
        <span>{label}</span>
      </label>
      {reason && <p id={`edit-${key}`} className="hint edit-reason">{reason}</p>}
      {extra}
    </div>
  )
  const soundReason = !info.hasAudio ? t.edit.noAudio : form.output === 'gif' ? t.edit.gifSilent : undefined
  // Yalnız ses çıkarılırken gösterilecek görüntü yok.
  const picture = rules.vertical
  const tabs = (Object.keys(TABS) as Tab[]).filter((each) => !audioOnly || (each !== 'shape' && each !== 'text'))

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    const edge = { Home: 0, End: tabs.length - 1 }[event.key]
    if (step === undefined && edge === undefined) return
    event.preventDefault()
    const next = tabs[edge ?? (tabs.indexOf(tab) + step! + tabs.length) % tabs.length]!
    setTab(next)
    event.currentTarget.querySelector<HTMLElement>(`#edit-tab-${next}`)?.focus()
  }

  const panels: Record<Tab, () => ReactNode> = {
    cut: () => (
      <>
        <p className="hint">{total > 1 ? t.edit.cutHint : t.edit.cutShort}</p>
        {cuttable && <CaptionReview state={review} />}
        {!!info.chapters.length && (
          <>
            <div role="group" aria-labelledby="edit-chapters">
              <h4 id="edit-chapters">{t.edit.chapters}</h4>
              <ol className="edit-chapters">
                {info.chapters.map((c) => {
                  const own = { start: Math.floor(c.start), end: Math.min(total, Math.ceil(c.end)) }
                  return (
                    <li key={c.start}>
                      <button type="button" aria-pressed={form.clip?.start === own.start && form.clip.end === own.end} onClick={() => {
                        set({ clip: own })
                        setAt(own.start)
                      }}>
                        <span dir="auto">{c.title}</span>
                        <small>{formatDuration(own.end - own.start)}</small>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
            <div className="edit-split" role="group" aria-labelledby="edit-split">
              <h4 id="edit-split">{t.edit.split}</h4>
              <p className="hint">{t.edit.splitHint(info.chapters.length)}</p>
              <div>
                {(['mp4', 'mp3'] as const).map((output) => (
                  <button key={output} type="button" className="button is-small" disabled={sending || !rules[output]} aria-label={`${t.edit.split}: ${output.toUpperCase()}`} onClick={() => void run(() => api().splitChapters(id, output))}>
                    {output.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </>
    ),
    shape: () => (
      <>
        <Tiles name="vertical" legend={t.edit.vertical} className="tiles-shape" values={['off', 'blur', 'crop'] as const} value={rules.vertical ? form.vertical : 'off'} label={(v) => t.edit.verticals[v]} onChange={(vertical) => set({ vertical })} off={() => !rules.vertical} art={(v) => <span className="art-frame" data-mode={v}><i /></span>} />
        {!rules.vertical && <p className="hint">{t.edit.noPicture}</p>}
        {rules.vertical && form.vertical !== 'off' && (
          <Tiles name="shape" legend={t.edit.shape} values={['9:16', '1:1', '4:5'] as const} value={shape} label={(v) => v} onChange={(value) => set({ shape: value })} art={(v) => <span className="art-ratio" style={{ aspectRatio: RATIO[v] }} />} />
        )}
      </>
    ),
    captions: () => (
      <>
        {option('burn', t.edit.burn, note ? t.edit[note] : undefined)}
        {rules.burn && form.burn && (
          <>
            {rules.transcribe && (
              <Tiles name="captions" legend={t.edit.captionStyle} className="tiles-caption" values={['lines', 'words'] as const} value={form.captionStyle} label={(v) => t.edit.captionStyles[v]} onChange={(captionStyle) => set({ captionStyle })} art={(v) => (
                <span className="art-caption">{t.edit.sample.map((word, i) => <b key={word} data-on={(v === 'words' && i === 1) || undefined}>{word}</b>)}</span>
              )} />
            )}
            <Tiles name="caption-size" legend={t.edit.captionSize} values={['s', 'm', 'l'] as const} value={form.captionSize ?? 'm'} label={(v) => t.edit.captionSizes[v]} onChange={(captionSize) => set({ captionSize })} art={(v) => <span className="art-size" data-size={v}>Aa</span>} />
            <Tiles name="caption-place" legend={t.edit.captionPlace} values={['bottom', 'middle', 'top'] as const} value={form.captionPlace ?? 'bottom'} label={(v) => t.edit.captionPlaces[v]} onChange={(captionPlace) => set({ captionPlace })} art={(v) => <span className="art-place" data-place={v}><i /></span>} />
            {cuttable && rules.transcribe && <CaptionReview state={review} />}
          </>
        )}
      </>
    ),
    sound: () => (
      <>
        {option('silence', t.edit.silence, soundReason, rules.silence && form.silence && (
          <Tiles name="gap" legend={t.edit.gap} className="tiles-compact" values={[0, 0.3, 0.5, 1, 1.5, 2, 3]} value={form.silenceGap ?? 0} label={(v) => (v ? t.edit.gapValue(v.toLocaleString(lang)) : t.edit.gapDefault)} onChange={(value) => set({ silenceGap: value || undefined })} />
        ))}
        {option('loudness', t.edit.loudness, soundReason)}
      </>
    ),
    text: () => (
      <>
        {rules.headline ? (
          <div className="edit-headline">
            <h4 id="edit-headline">{t.edit.headline}</h4>
            <input className="input" type="text" dir="auto" aria-labelledby="edit-headline" aria-describedby="edit-headline-hint" maxLength={HEADLINE_LIMIT} value={form.headline ?? ''} onChange={(e) => set({ headline: e.target.value })} />
            <p id="edit-headline-hint" className="hint">{t.edit.headlineHint}</p>
          </div>
        ) : <p className="hint">{t.edit.noPicture}</p>}
        <button type="button" className="button edit-cover" onClick={() => useStore.setState({ dialog: { type: 'cover', id } })}>{t.cover.title}</button>
      </>
    ),
    output: () => (
      <Tiles name="output" legend={t.edit.output} quiet className="tiles-output" values={['mp4', 'mp3', 'gif'] as const} value={form.output} label={(v) => t.edit.outputs[v]} onChange={setOutput} off={(v) => !rules[v]} art={(v) => <b>{v.toUpperCase()}</b>} />
    )
  }

  // Alt çubuk: ne üretileceği düz cümleyle.
  const summary = [
    t.edit.outputs[form.output],
    request.vertical && `${shape} ${t.edit.verticals[request.vertical.mode].toLocaleLowerCase(lang)}`,
    request.burnSubtitles && t.edit.summary.burn,
    request.headline && t.edit.summary.headline,
    request.cutSilence && t.edit.summary.silence,
    request.loudness && t.edit.summary.loudness
  ].filter(Boolean).join(', ')
  const problem = error ? failureText(t, error)
    : cuttable && review.allCut ? t.edit.cutAll
    : cuttable && review.blocked ? t.edit.staleBlock
    : idle === 'nothing' ? t.edit.nothing
    : idle === 'gifLength' ? t.edit.gifLength(GIF_SECONDS)
    : null

  const clipped = form.clip ? form.clip.end - form.clip.start : total
  const after = Math.max(0, clipped - (cuts ? review.removed : 0))
  const share = (seconds: number) => `${Math.max(0, Math.min(1, seconds / (info.duration || 1))) * 100}%`

  return (
    <Dialog
      title={t.edit.title}
      subtitle={title}
      size="full"
      onClose={close}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">
            {problem ? <strong>{problem}</strong> : (
              <>
                <strong>{summary}</strong>
                <span>{cuts ? `${t.edit.removed(review.removed.toLocaleString(lang, { maximumFractionDigits: 1 }))} ${t.edit.keeps}` : t.edit.keeps}</span>
              </>
            )}
          </p>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={blocked} aria-disabled={sending || undefined} onClick={() => void submit()}>{t.edit.start}</button>
        </>
      }
    >
      <div className="editor">
        <div className="editor-rail" role="tablist" aria-orientation="vertical" aria-label={t.edit.tabsLabel} onKeyDown={onTabKey}>
          {tabs.map((each) => {
            const Icon = TABS[each]
            return (
              <button key={each} type="button" role="tab" id={`edit-tab-${each}`} aria-selected={tab === each} aria-controls="edit-panel" tabIndex={tab === each ? 0 : -1} onClick={() => setTab(each)}>
                <Icon size={19} aria-hidden />
                <span>{t.edit.tabs[each]}</span>
              </button>
            )
          })}
        </div>
        <div key={tab} className="editor-panel" id="edit-panel" role="tabpanel" aria-labelledby={`edit-tab-${tab}`}>
          <h3>{tab === 'output' ? t.edit.output : t.edit.tabs[tab]}</h3>
          {panels[tab]()}
        </div>
        <div className="editor-stage">
          {picture ? (
            <FramePreview id={id} duration={info.duration} mode={form.vertical} shape={shape} position={form.position} onPosition={(position) => set({ position })} at={at} onAt={setAt} />
          ) : (
            <div className="editor-sound">
              <Music size={40} aria-hidden />
              <p dir="auto">{title}</p>
              <p className="hint">{t.edit.noPicture}</p>
            </div>
          )}
        </div>
        <section className="editor-timeline" aria-label={t.edit.timeline}>
          <div className="tl-head">
            {total > 1 && (
              <label className="check edit-check">
                <input type="checkbox" checked={!!form.clip} onChange={(e) => set({ clip: e.target.checked ? ({ start: 0, end: total } satisfies Clip) : null })} />
                <span>{t.edit.clip}</span>
              </label>
            )}
            {total > 0 && (
              <p className="tl-length">
                <span>{t.edit.length} <b>{formatDuration(total)}</b></span>
                {Math.floor(after) < total && <span>{t.edit.lengthOut} <b>{formatDuration(Math.floor(after))}</b></span>}
              </p>
            )}
          </div>
          <div className="tl-lane" data-clip={!!form.clip || undefined}>
            {form.clip && <ClipRange duration={total} clip={form.clip} onChange={(clip) => set({ clip })} />}
            <div className="tl-marks" aria-hidden>
              {info.chapters.slice(1).map((c) => <span key={c.start} className="tl-chapter" style={{ left: share(c.start) }} />)}
              {cuts?.map((c) => <span key={c.start} className="tl-drop" style={{ left: share(c.start), width: share(c.end - c.start) } as CSSProperties} />)}
              {picture && <span className="tl-head-at" style={{ left: share(at) }} />}
            </div>
          </div>
        </section>
      </div>
    </Dialog>
  )
}
