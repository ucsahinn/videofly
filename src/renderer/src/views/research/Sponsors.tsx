import { Copy } from 'lucide-react'
import { useEffect } from 'react'
import type { ErrorCode, VideoDetail } from '@shared/types'
import { create } from 'zustand'
import { api } from '../../api'
import { useT } from '../../i18n'
import { recoverFocus } from '../../lib/focus'
import { markdown, sponsorSummary, type Used } from '../../lib/insights'
import { createSequencer } from '../../lib/research'
import { copyText } from '../../store/research'
import { Failed } from './Failed'
import { Fold } from './Fold'

const READ = 10

/** "Geri" ile dönünce okunan sonuç yerinde durur. key: okunan videolar. */
interface State { key: string; open: boolean; loading: boolean; result?: { videos: VideoDetail[]; partial: boolean }; error?: ErrorCode }
const useSponsors = create<State>(() => ({ key: '', open: false, loading: false }))
const next = createSequencer()

async function read(urls: string[]): Promise<void> {
  const current = next()
  useSponsors.setState({ key: urls.join('\n'), loading: true, result: undefined, error: undefined })
  const reply = await api()
    .videoDetails(urls)
    .catch(() => ({ ok: false as const, error: { code: 'unknown' as const, detail: '' } }))
  if (!current()) return
  if (reply.ok) useSponsors.setState({ loading: false, result: reply.value })
  else useSponsors.setState({ loading: false, error: reply.error.detail === 'aborted' ? undefined : reply.error.code })
}

function cancel(): void {
  next()
  useSponsors.setState({ loading: false })
  void api().videoDetails([]).catch(() => undefined)
}

/** flat: kendi görünümündeyse katlanmaz. */
export function Sponsors({ videos, name, flat }: { videos: { url: string }[]; name: string; flat?: boolean }) {
  const t = useT()
  const s = t.research.sponsors
  const urls = videos.slice(0, READ).map((v) => v.url)
  const state = useSponsors()
  const mine = state.key === urls.join('\n')
  const loading = mine && state.loading
  const result = mine ? state.result : undefined
  const error = mine ? state.error : undefined
  useEffect(recoverFocus, [loading, result])
  if (!urls.length) return null

  const summary = result && sponsorSummary(result.videos)
  const line = (used: Used) => `${used.name}: ${s.count(used.count)}`
  const groups: [string, Used[], boolean][] = summary
    ? [
        [s.brands, summary.brands, false],
        [s.codes, summary.codes, false],
        [s.tags, summary.tags, true],
        [s.hashtags, summary.hashtags, true]
      ]
    : []
  const copy = () => {
    if (!summary) return
    const text = markdown(`${name}: ${s.title}`, [
      { lines: [s.basis(summary.total), s.marked(summary.marked, summary.total)] },
      ...groups.map(([heading, list]) => ({ heading, lines: list.map(line) })),
      { heading: s.lines, lines: summary.lines }
    ])
    void copyText(text, s.copied)
  }

  const body = (
    <>
      {!result && !loading && !error && (
        <>
          <div className="page-empty idle-start">
            <p>{s.cost(urls.length)}</p>
            <button type="button" className="button is-primary" onClick={() => void read(urls)}>{s.go(urls.length)}</button>
          </div>
        </>
      )}
      {loading && (
        <div className="research-loading">
          <p role="status">{s.loading(urls.length)}</p>
          <button type="button" className="button is-small" onClick={cancel}>{s.cancel}</button>
        </div>
      )}
      {error && <Failed code={error} retry={() => void read(urls)} />}
      {summary && (
        <>
          <p className="hint">{s.basis(summary.total)}</p>
          {result.partial && (
            <div className="research-failure">
              <p role="status">{s.partial}</p>
              <button type="button" className="button is-small" onClick={() => void read(urls)}>{t.update.retry}</button>
            </div>
          )}
          <p className="summary" role="status">{s.marked(summary.marked, summary.total)}</p>
          <button type="button" className="button is-small" onClick={copy}>
            <Copy size={15} aria-hidden /> {s.copy}
          </button>
          {groups.map(([heading, list, always]) =>
            list.length || always ? (
              <div key={heading}>
                <h4>{heading}</h4>
                {list.length ? (
                  <ul className="counted">
                    {list.map((used) => (
                      <li key={used.name}>
                        <span dir="auto">{used.name}</span> <span className="hint">{s.count(used.count)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="hint">{s.none}</p>
                )}
              </div>
            ) : null
          )}
          {summary.lines.length > 0 && (
            <>
              <h4>{s.lines}</h4>
              <ul className="traces">
                {summary.lines.map((text) => (
                  <li key={text} dir="auto">{text}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  )
  return flat ? (
    <section aria-label={s.title}>
      <h3 className="sr-only">{s.title}</h3>
      {body}
    </section>
  ) : (
    <Fold title={s.title} open={state.open} onToggle={(open) => open !== useSponsors.getState().open && useSponsors.setState({ open })}>
      {body}
    </Fold>
  )
}
