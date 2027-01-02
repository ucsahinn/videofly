import type { ResearchVideo, TranscriptLine } from '@shared/types'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { hook } from '../../lib/insights'

/** null: altyazı yok; undefined: alınamadı. */
type Opening = { url: string; title: string; text: string | null | undefined }

async function lines(url: string): Promise<TranscriptLine[] | null | undefined> {
  try {
    const result = await api().researchTranscript(url)
    return result.ok ? (result.value?.lines ?? null) : undefined
  } catch {
    return undefined
  }
}

/** Dökümler art arda alınır; vazgeçince sıradaki istek yapılmaz. */
export function Hooks({ videos }: { videos: ResearchVideo[] }) {
  const t = useT()
  const text = t.research.hooks
  const [openings, setOpenings] = useState<Opening[]>([])
  const [step, setStep] = useState(0)
  const run = useRef(0)
  useEffect(() => () => void run.current++, [])
  useEffect(recoverFocus, [step])

  const start = async () => {
    const current = ++run.current
    const chosen = [...videos]
    setOpenings([])
    for (const [i, video] of chosen.entries()) {
      setStep(i + 1)
      const found = await lines(video.url)
      if (current !== run.current) return
      const opening = found ? hook(found) || null : found
      setOpenings((list) => [...list, { url: video.url, title: video.title, text: opening }])
    }
    setStep(0)
  }
  const cancel = () => {
    run.current++
    setStep(0)
  }

  return (
    <section className="hooks" aria-labelledby="hooks-heading">
      <h3 id="hooks-heading" className="sr-only">{text.title}</h3>
      <p className="hint">{text.note}</p>
      {!step && (
        <div className="page-empty idle-start">
          <button type="button" className="button is-primary" onClick={() => void start()}>{text.title}</button>
        </div>
      )}
      {step > 0 && (
        <div className="research-loading">
          <p role="status">{text.loading(step, videos.length)}</p>
          <button type="button" className="button is-small" onClick={cancel}>{text.cancel}</button>
        </div>
      )}
      {openings.length > 0 && (
        <ol className="openings">
          {openings.map((item) => (
            <li key={item.url}>
              <h4 dir="auto">{item.title}</h4>
              <p className={item.text ? 'hook' : 'hint'} dir="auto">{item.text ?? (item.text === null ? text.none : text.failed)}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
