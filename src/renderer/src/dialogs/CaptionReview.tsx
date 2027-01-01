import type { CaptionWord, Clip } from '@shared/types'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useLang, useT } from '../i18n'
import { captionSentences, editSentence, sentenceText } from '../lib/captionEdit'
import { recoverFocus } from '../lib/focus'
import { formatDuration, formatPercent } from '../lib/format'
import { useStore } from '../store/store'

type Draft =
  | { status: 'idle' | 'error'; key?: string }
  | { status: 'reading'; key: string; jobId?: string }
  | { status: 'done'; key: string; sentences: CaptionWord[][]; texts: string[] }

const drop = (jobId: string) => void api().cancelEdit(jobId).catch(() => undefined)

/** Dosya yazmadan döküm çıkarır. Kesit değişirse eski döküm kullanılmaz. */
export function useCaptionDraft(id: string, clip: Clip | undefined) {
  const key = clip ? `${clip.start}-${clip.end}` : ''
  const [draft, setDraft] = useState<Draft>({ status: 'idle' })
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
  useEffect(() => {
    if (draft.status !== 'idle' && draft.key !== key) stop()
  }, [key])

  const start = async () => {
    const current = ++run.current
    setDraft({ status: 'reading', key })
    const result = await api().captionDraft(id, clip).catch(() => undefined)
    if (current !== run.current) {
      if (result?.ok) drop(result.value.id)
      return
    }
    if (!result?.ok) return setDraft({ status: 'error', key })
    const made = result.value
    pending.current = made.id
    useStore.setState((s) => ({ drafts: [...s.drafts, made.id], edits: { [made.id]: made, ...s.edits } }))
    setDraft({ status: 'reading', key, jobId: made.id })
  }

  useEffect(() => {
    if (!job || job.status === 'running') return
    pending.current = undefined
    if (job.status !== 'done') return setDraft({ status: 'error', key })
    const current = run.current
    void api()
      .captionWords(job.id)
      .catch(() => undefined)
      .then((result) => {
        if (current !== run.current) return
        if (!result?.ok) return setDraft({ status: 'error', key })
        const sentences = captionSentences(result.value)
        setDraft({ status: 'done', key, sentences, texts: sentences.map(sentenceText) })
        recoverFocus()
      })
  }, [job])

  const edit = (at: number, text: string) =>
    setDraft((d) => (d.status === 'done' ? { ...d, texts: d.texts.map((old, i) => (i === at ? text : old)) } : d))
  const words = draft.status === 'done' && draft.key === key ? draft.sentences.flatMap((s, i) => editSentence(s, draft.texts[i] ?? '')) : undefined

  return { draft, progress: job?.progress ?? null, start, stop, edit, words }
}

export function CaptionReview({ state }: { state: ReturnType<typeof useCaptionDraft> }) {
  const t = useT()
  const lang = useLang()
  const e = t.edit
  const { draft, progress, start, stop, edit } = state

  return (
    <div className="edit-review">
      {(draft.status === 'idle' || draft.status === 'error') && (
        <button type="button" className="button is-small" onClick={() => void start()}>{e.review}</button>
      )}
      {draft.status === 'error' && <p className="hint" role="alert">{e.reviewFailed}</p>}
      {draft.status === 'reading' && (
        <div className="research-loading">
          <p role="status">{e.reviewing} {progress !== null && formatPercent(progress, lang)}</p>
          <button type="button" className="button is-small" onClick={stop}>{e.reviewCancel}</button>
        </div>
      )}
      {draft.status === 'done' && (
        <>
          <p className="hint" role="status">{draft.sentences.length ? e.reviewNote : e.reviewNone}</p>
          {draft.sentences.length > 0 && state.words?.length === 0 && <p className="hint" role="alert">{e.reviewEmpty}</p>}
          <ol className="edit-sentences">
            {draft.sentences.map((sentence, i) => (
              <li key={i}>
                <span aria-hidden>{formatDuration(sentence[0]!.start)}</span>
                <input className="input" type="text" dir="auto" value={draft.texts[i] ?? ''} aria-label={e.sentence(formatDuration(sentence[0]!.start))} onChange={(event) => edit(i, event.target.value)} />
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}
