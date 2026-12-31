import { Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { LocalModel, Result, Transcript, VideoResearch } from '@shared/types'
import { api } from '../../api'
import { Select } from '../../components/controls'
import { useT } from '../../i18n'
import { LOCAL_TRANSCRIPT_CAP } from '../../lib/discover'
import { recoverFocus } from '../../lib/focus'
import { createSequencer, promptText } from '../../lib/research'
import { copyText } from '../../store/research'

type Action = 'summarize' | 'why' | 'titles'
type Answer = { status: 'running' } | { status: 'done'; text: string; bare: boolean; cut: boolean } | { status: 'error'; tooLong: boolean }

/** Yalnız bilgisayardaki programa (Ollama, LM Studio) sorar; bölüm açılmadan hiçbir çağrı yapılmaz. */
export function LocalAssistant({ data, numbers, transcript }: { data: VideoResearch; numbers: string[]; transcript: () => Promise<Result<Transcript | null>> }) {
  const t = useT()
  const [models, setModels] = useState<LocalModel[] | 'loading' | 'error' | null>(null)
  const [picked, setPicked] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [next] = useState(createSequencer)
  const running = useRef<string | null>(null)
  const list = Array.isArray(models) ? models : []
  const model = list.find((m) => m.id === picked) ?? list[0]

  const stop = () => {
    next()
    const id = running.current
    running.current = null
    if (id) void api().askLocal(id, '').catch(() => undefined)
  }
  // Rapordan çıkılınca süren soru da durur.
  useEffect(() => () => stop(), [])

  const load = async () => {
    setModels('loading')
    recoverFocus()
    const result = await api().localModels().catch(() => null)
    setModels(result?.ok ? result.value : 'error')
    recoverFocus()
  }

  const ask = async (action: Action) => {
    if (!model || answer?.status === 'running') return
    const current = next()
    running.current = model.id
    setAnswer({ status: 'running' })
    const found = await transcript()
    if (!current()) return
    const lines = found.ok ? (found.value?.lines ?? null) : null
    const prompt = promptText(data, numbers, lines, { ...t.research.prompt, intro: t.research.local.prompts[action] }, LOCAL_TRANSCRIPT_CAP)
    const reply = await api().askLocal(model.id, prompt).catch(() => null)
    if (!current()) return
    running.current = null
    if (reply?.ok) setAnswer({ status: 'done', text: reply.value, bare: !lines?.length, cut: prompt.endsWith(t.research.prompt.cut) })
    else setAnswer(reply?.error.detail === 'aborted' ? null : { status: 'error', tooLong: reply?.error.code === 'unsupported' })
    recoverFocus()
  }

  const cancel = () => {
    stop()
    setAnswer(null)
    recoverFocus()
  }

  return (
    <section className="local" aria-labelledby="local-heading">
      <details
        onToggle={(event) => {
          if (event.currentTarget.open && (models === null || models === 'error' || (Array.isArray(models) && !models.length))) void load()
        }}
      >
        <summary>
          <h3 id="local-heading">{t.research.local.title}</h3>
        </summary>
        <p className="hint">{t.research.local.privacy}</p>
        {models === 'loading' && <p className="hint" role="status">{t.research.local.looking}</p>}
        {(models === 'error' || (Array.isArray(models) && !models.length)) && (
          <div className="research-failure">
            <p role="status">{models === 'error' ? t.research.local.listFailed : t.research.local.none}</p>
            <button type="button" className="button is-small" onClick={() => void load()}>{t.update.retry}</button>
          </div>
        )}
        {model && (
          <>
            <div className="local-actions">
              <Select label={t.research.local.model} value={model.id} onChange={setPicked} options={list.map((m) => ({ value: m.id, label: m.name }))} />
              {(['summarize', 'why', 'titles'] as const).map((action) => (
                <button key={action} type="button" className="button is-small" aria-disabled={answer?.status === 'running' || undefined} onClick={() => void ask(action)}>
                  {t.research.local.actions[action]}
                </button>
              ))}
            </div>
            {answer?.status === 'running' && (
              <div className="research-loading">
                <p role="status">{t.research.local.thinking}</p>
                <button type="button" className="button is-small" onClick={cancel}>{t.confirm.cancel}</button>
              </div>
            )}
            {answer?.status === 'error' && <p className="local-error" role="alert">{answer.tooLong ? t.research.local.tooLong : t.research.local.failed}</p>}
            {answer?.status === 'done' && (
              <>
                <p className="hint" role="status">{t.research.local.warning}{answer.bare && ` ${t.research.local.bare}`}{answer.cut && ` ${t.research.local.cut}`}</p>
                <p className="description local-answer" dir="auto">{answer.text}</p>
                <button type="button" className="button is-small" onClick={() => void copyText(answer.text, t.row.copied)}>
                  <Copy size={14} aria-hidden /> {t.research.local.copy}
                </button>
              </>
            )}
          </>
        )}
      </details>
    </section>
  )
}
