import { ArrowLeft, Search, X } from 'lucide-react'
import { useEffect, useRef, type FormEvent } from 'react'
import type { ErrorCode } from '@shared/types'
import { api } from '../../api'
import { errorText, useT } from '../../i18n'
import { extractLinks } from '../../lib/links'
import { canConnect } from '../../lib/sites'
import { backResearch, cancelResearch, resetResearch, runResearch } from '../../store/research'
import { useStore } from '../../store/store'
import { ChannelReport } from './ChannelReport'
import { Home } from './Home'
import { KeywordReport } from './KeywordReport'
import { VideoReport } from './VideoReport'
import './research.css'

export function ResearchView() {
  const t = useT()
  const { field, query, loading, result, error, back } = useStore((s) => s.research)
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const setField = (value: string) => useStore.setState((s) => ({ research: { ...s.research, field: value } }))

  // Basılan düğme ekrandan kalktıysa odak raporun başlığına, yoksa alana gider.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (loading) return
    if (result) useStore.setState({ announcement: t.research.ready })
    if (document.activeElement && document.activeElement !== document.body) return
    ;(body.current?.querySelector<HTMLElement>('h2[tabindex]') ?? input.current)?.focus()
  }, [loading, result, error])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void runResearch(extractLinks(field)[0] ?? field)
  }

  return (
    <main className="view research-view">
      <div className="scroller">
        <div className="column page">
          <h1 className="sr-only">{t.nav.research}</h1>
          <form className="research-form" role="search" onSubmit={submit}>
            <div className="research-field">
              <input
                ref={input}
                id="research-field"
                className="input"
                value={field}
                aria-label={t.research.field}
                placeholder={t.research.placeholder}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setField(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !field) return
                  event.preventDefault()
                  setField('')
                }}
              />
              {(field || result || error) && (
                <button type="button" className="icon-button" aria-label={t.research.clear} onClick={() => { resetResearch(); input.current?.focus() }}>
                  <X size={16} />
                </button>
              )}
            </div>
            <button type="submit" className="button is-primary">
              <Search size={16} aria-hidden /> {t.research.go}
            </button>
          </form>

          <div ref={body} aria-busy={loading}>
            {back.length > 0 && !loading && (
              <button type="button" className="text-button research-back" onClick={backResearch}>
                <ArrowLeft size={15} aria-hidden /> {t.research.back}
              </button>
            )}
            {loading ? (
              <div className="research-loading">
                <p role="status">{t.research.loading}</p>
                <button type="button" className="button is-small" onClick={cancelResearch}>{t.confirm.cancel}</button>
              </div>
            ) : error ? (
              <Failure code={error.code} query={query} />
            ) : result?.type === 'channel' ? (
              <ChannelReport key={result.url} data={result} />
            ) : result?.type === 'video' ? (
              <VideoReport key={result.url} data={result} />
            ) : result?.type === 'keyword' ? (
              <KeywordReport key={result.term} data={result} />
            ) : (
              <Home />
            )}
          </div>
        </div>
      </div>
    </main>
  )
}

function Failure({ code, query }: { code: ErrorCode; query: string }) {
  const t = useT()
  const message = code === 'unsupported' ? t.research.unsupported : code === 'unknown' ? t.analysis.unknown : errorText(t, code, 'youtube')
  return (
    <div className="research-failure">
      <p role="alert">
        {message.what} {message.next}
      </p>
      <button type="button" className="button is-small" onClick={() => void runResearch(query, 'keep')}>{t.update.retry}</button>
      {canConnect(code, 'youtube') && (
        <button type="button" className="button is-small is-outline" onClick={() => void api().openSite('youtube')}>{t.row.connectShort('YouTube')}</button>
      )}
    </div>
  )
}
