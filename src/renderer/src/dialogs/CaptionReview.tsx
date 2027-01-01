import type { CaptionWord, Clip } from '@shared/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useLang, useT } from '../i18n'
import { captionSentences, covers, cutPlan, fillerWords, sentencesIn, sentenceText, type Review } from '../lib/captionEdit'
import { recoverFocus } from '../lib/focus'
import { formatDuration, formatPercent } from '../lib/format'
import { useStore } from '../store/store'

type Draft = { status: 'idle' } | { status: 'error' } | { status: 'reading'; read?: Clip; jobId?: string } | Review

const drop = (jobId: string) => void api().cancelEdit(jobId).catch(() => undefined)

/**
 * Dosya yazmadan döküm çıkarır. Kesit, bölüm ya da çıktı değişince döküm ve düzeltmeler durur;
 * yalnız yeni kesit okunan aralığın dışına çıkarsa kullanılmaz.
 * `editable`: düzeltilen yazı görüntüye işlenecek.
 */
export function useCaptionDraft(id: string, clip: Clip | undefined, { editable, duration, kept }: { editable: boolean; duration: number; kept?: Review }) {
  const [draft, setDraft] = useState<Draft>(kept ?? { status: 'idle' })
  const run = useRef(0)
  const pending = useRef<string | undefined>(undefined)
  const jobId = draft.status === 'reading' ? draft.jobId : undefined
  const job = useStore((s) => (jobId ? s.edits[jobId] : undefined))

  const stop = () => {
    run.current++
    if (pending.current) drop(pending.current)
    pending.current = undefined
    setDraft({ status: 'idle' })
  }

  useEffect(() => () => {
    run.current++
    if (pending.current) drop(pending.current)
  }, [])
  // Süren okuma yeni kesite yetmiyorsa boşuna sürmesin.
  useEffect(() => {
    if (draft.status === 'reading' && !covers(draft.read, clip)) stop()
  }, [clip?.start, clip?.end])

  const start = async () => {
    const current = ++run.current
    const read = clip
    setDraft({ status: 'reading', read })
    // Yanıt gelmeden yayımlanan taslak işi de düzenleme şeridinde görünmez.
    const request = { downloadId: id, known: Object.keys(useStore.getState().edits) }
    useStore.setState((s) => ({ drafting: [...s.drafting, request] }))
    const result = await api().captionDraft(id, read).catch(() => undefined)
    const late = current !== run.current
    useStore.setState((s) => ({
      drafting: s.drafting.filter((each) => each !== request),
      ...(result?.ok && { drafts: [...s.drafts, result.value.id], edits: { [result.value.id]: result.value, ...s.edits } })
    }))
    if (late) {
      if (result?.ok) drop(result.value.id)
      return
    }
    if (!result?.ok) return setDraft({ status: 'error' })
    pending.current = result.value.id
    setDraft({ status: 'reading', read, jobId: result.value.id })
  }

  useEffect(() => {
    if (!job || job.status === 'running' || draft.status !== 'reading') return
    const { read } = draft
    pending.current = undefined
    if (job.status !== 'done') return setDraft({ status: 'error' })
    const current = run.current
    void api()
      .captionWords(job.id)
      .catch(() => undefined)
      .then((result) => {
        if (current !== run.current) return
        if (!result?.ok) return setDraft({ status: 'error' })
        const sentences = captionSentences(result.value)
        setDraft({ status: 'done', read, sentences, texts: sentences.map(sentenceText), cut: [], listed: false, fillers: [] })
        recoverFocus()
      })
  }, [job])

  const patch = (next: (d: Review) => Partial<Review>) => setDraft((d) => (d.status === 'done' ? { ...d, ...next(d) } : d))
  const toggle = <T,>(list: T[], each: T) => (list.includes(each) ? list.filter((x) => x !== each) : [...list, each])

  const done = draft.status === 'done' ? draft : undefined
  const stale = !!done && !covers(done.read, clip)
  const visible = useMemo(() => (done ? sentencesIn(done.sentences, clip) : []), [done?.sentences, clip?.start, clip?.end])
  const fillers = done ? fillerWords(done.sentences.flat()).filter((w) => visible.some((i) => done.sentences[i]!.includes(w))) : []
  const plan = done && !stale
    ? cutPlan({ sentences: done.sentences, texts: done.texts, cut: done.cut, fillers: done.fillers.filter((w) => fillers.includes(w)), clip, duration })
    : undefined
  const edited = !!done && done.texts.some((text, i) => text !== sentenceText(done.sentences[i]!))
  const cutting = !!done && (done.cut.length > 0 || done.fillers.length > 0)
  const words = editable ? plan?.words : undefined

  return {
    draft,
    editable,
    /** Saklanmaya değer: bir düzeltme ya da kesim taşıyan döküm. */
    kept: done && (edited || cutting) ? done : undefined,
    discard: () => {
      patch((d) => ({ texts: d.sentences.map(sentenceText), cut: [], fillers: [] }))
    },
    progress: job?.progress ?? null,
    start,
    stop,
    stale,
    /** Silinecek bir düzeltme ya da seçim var. */
    changed: edited || cutting,
    edited,
    /** Eski düzeltmeler bu kesite uygulanamaz; sessizce atılmadan gönderilmez. */
    blocked: stale && ((editable && edited) || cutting),
    visible,
    fillers,
    words,
    drop: plan?.drop.length ? plan.drop : undefined,
    removed: plan?.removed ?? 0,
    allCut: plan?.all ?? false,
    /** Bütün cümleler boşaltılmış: sözcüksüz istek yazıyı motora yeniden çıkartır. */
    emptied: !!words && !words.length && visible.some((i) => !done!.cut.includes(i)),
    edit: (at: number, text: string) => patch((d) => ({ texts: d.texts.map((old, i) => (i === at ? text : old)) })),
    toggleCut: (at: number) => patch((d) => ({ cut: toggle(d.cut, at) })),
    list: () => patch(() => ({ listed: true })),
    toggleFiller: (word: CaptionWord) => patch((d) => ({ fillers: toggle(d.fillers, word) })),
    allFillers: () => patch((d) => ({ fillers: [...new Set([...d.fillers, ...fillers])] }))
  }
}

export function CaptionReview({ state }: { state: ReturnType<typeof useCaptionDraft> }) {
  const t = useT()
  const lang = useLang()
  const e = t.edit
  const { draft, editable, progress, start, stop, stale } = state
  const root = useRef<HTMLDivElement>(null)
  const shown = useRef(draft.status)

  // Odaktaki düğme aşama değişince kalkar: odak gövdeye düşmesin, panelde kalsın.
  useEffect(() => {
    if (shown.current === draft.status) return
    shown.current = draft.status
    if (!document.activeElement || document.activeElement === document.body) root.current?.querySelector<HTMLElement>('input, button')?.focus()
  }, [draft.status])

  const readLabel = editable ? e.review : e.cutRead

  return (
    <div className="edit-review" ref={root}>
      {(draft.status === 'idle' || draft.status === 'error') && (
        <button type="button" className="button is-small" onClick={() => void start()}>{readLabel}</button>
      )}
      {draft.status === 'error' && <p className="hint" role="alert">{e.reviewFailed}</p>}
      {draft.status === 'reading' && (
        <div className="research-loading">
          <p role="status">{e.reviewing} {progress !== null && formatPercent(progress, lang)}</p>
          <button type="button" className="button is-small" onClick={stop}>{e.reviewCancel}</button>
        </div>
      )}
      {draft.status === 'done' && stale && (
        <>
          {state.changed && <p className="hint" role="alert">{e.stale}</p>}
          <button type="button" className="button is-small" onClick={() => void start()}>{state.changed ? e.reread : readLabel}</button>
        </>
      )}
      {draft.status === 'done' && !stale && (
        <>
          <p className="hint" role="status">{!state.visible.length ? e.reviewNone : editable ? e.reviewNote : e.cutNote}</p>
          {state.changed && <button type="button" className="text-button" onClick={() => {
            // Düğme kalkacak: odak önce panelde kalan ilk denetime geçer.
            root.current?.querySelector<HTMLElement>('.button, input')?.focus()
            state.discard()
          }}>{e.discard}</button>}
          {state.emptied && <p className="hint" role="alert">{e.reviewEmpty}</p>}
          {state.visible.length > 0 && (
            <>
              <button type="button" className="button is-small" aria-expanded={draft.listed} onClick={state.list}>{e.fillers}</button>
              {draft.listed && !state.fillers.length && <p className="hint" role="status">{e.fillersNone}</p>}
              {draft.listed && state.fillers.length > 0 && (
                <fieldset className="edit-fillers">
                  <legend>{e.fillersPick}</legend>
                  {state.fillers.map((word) => (
                    <label key={word.start} className="check">
                      <input type="checkbox" checked={draft.fillers.includes(word)} onChange={() => state.toggleFiller(word)} />
                      <span dir="auto">{word.text} ({formatDuration(word.start)})</span>
                    </label>
                  ))}
                  <button type="button" className="text-button" onClick={state.allFillers}>{e.fillersAll}</button>
                </fieldset>
              )}
            </>
          )}
          <ol className="edit-sentences">
            {state.visible.map((i) => {
              const time = formatDuration(draft.sentences[i]![0]!.start)
              const cut = draft.cut.includes(i)
              return (
                <li key={i} data-cut={cut || undefined}>
                  <span aria-hidden>{time}</span>
                  {editable ? (
                    <input className="input" type="text" dir="auto" value={draft.texts[i] ?? ''} aria-label={e.sentence(time)} onChange={(event) => state.edit(i, event.target.value)} />
                  ) : (
                    <p dir="auto">{draft.texts[i]}</p>
                  )}
                  <label className="check">
                    <input type="checkbox" checked={cut} aria-label={`${e.cut}: ${time}`} onChange={() => state.toggleCut(i)} />
                    <span>{e.cut}</span>
                  </label>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </div>
  )
}
