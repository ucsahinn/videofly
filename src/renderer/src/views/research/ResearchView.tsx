import { ArrowLeft, Search, X } from 'lucide-react'
import { useEffect, useRef, type FormEvent, type MouseEvent, type RefObject } from 'react'
import type { ErrorCode, Research } from '@shared/types'
import { api } from '../../api'
import { errorText, useT } from '../../i18n'
import { isTikTok } from '../../lib/insights'
import { extractLinks } from '../../lib/links'
import { canConnect } from '../../lib/sites'
import { backResearch, cancelResearch, resetResearch, runResearch, useTool } from '../../store/research'
import { useStore } from '../../store/store'
import { ChannelReport } from './ChannelReport'
import { Home } from './Home'
import { KeywordReport } from './KeywordReport'
import { Arrive } from './motion'
import { VideoReport } from './VideoReport'
import { shapeOf, Waiting } from './Waiting'
import './research.css'

/** Başlangıç sayfası bir kez "gelir". */
const HOME = {}

/** Bir rapordan ayrılırken bakılan yer; "Geri" ile dönünce oraya gidilir. Başlangıç sayfası kendi yerini tutar (Home). */
const places = new WeakMap<Research, { top: number; open: string | undefined; bars: boolean }>()

export function ResearchView() {
  const t = useT()
  // Alanın metni burada okunmaz: her tuşta rapor (60 video, grafikler) yeniden çizilirdi.
  const query = useStore((s) => s.research.query)
  const loading = useStore((s) => s.research.loading)
  const result = useStore((s) => s.research.result)
  const error = useStore((s) => s.research.error)
  const back = useStore((s) => s.research.back)
  const inTool = useTool((s) => s.tool !== 'feed') && !result && !loading && !error
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const returning = useRef(false)

  // Basılan düğme ekrandan kalktıysa odak raporun başlığına, yoksa alana gider.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (loading) return
    if (result) useStore.setState({ announcement: t.research.ready })
    const place = returning.current ? result && places.get(result) : undefined
    returning.current = false
    if (place) {
      requestAnimationFrame(() => {
        const same = place.open === undefined ? [] : [...(body.current?.querySelectorAll<HTMLElement>(`[data-open="${CSS.escape(place.open)}"]`) ?? [])]
        // Aynı video çubuklarda da listede de durur: odak basılan yere döner.
        const visible = same.filter((el) => el.offsetParent)
        const target = visible.find((el) => !!el.closest('.bars') === place.bars) ?? visible[0] ?? body.current?.querySelector<HTMLElement>('h2[tabindex]') ?? input.current
        target?.focus({ preventScroll: true })
        if (scroller.current) scroller.current.scrollTop = place.top
      })
      return
    }
    if (document.activeElement && document.activeElement !== document.body) return
    // Gizli araç panelindeki başlık odak alamaz.
    const heading = [...(body.current?.querySelectorAll<HTMLElement>('h2[tabindex]') ?? [])].find((el) => !el.closest('[hidden]'))
    ;(heading ?? input.current)?.focus()
  }, [loading, result, error])

  // Kapağa tıklamak da başlığına tıklamak sayılır.
  const remember = (event: MouseEvent) => {
    const at = (event.target as Element).closest<HTMLElement>('button, .cover-open')
    if (!at || at.classList.contains('research-back')) return
    const title = at.classList.contains('cover-open') ? at.parentElement?.querySelector<HTMLElement>('[data-open]') : undefined
    // Kapak odak almaz; Keşfet kalınan yeri odaktan okur.
    title?.focus({ preventScroll: true })
    const open = at.dataset.open ?? title?.dataset.open
    if (result) places.set(result, { top: scroller.current?.scrollTop ?? 0, open, bars: !!at.closest('.bars') })
  }

  const goBack = () => {
    returning.current = true
    backResearch()
  }

  return (
    <main className="view research-view">
      <div ref={scroller} className="scroller">
        <div className="column page">
          <h1 className="sr-only">{t.nav.research}</h1>
          {/* Araçların kendi giriş alanı var: iki arama kutusu üst üste durmasın. */}
          <SearchForm input={input} hidden={inTool} clearable={!!(result || error)} />

          <div ref={body} aria-busy={loading} onClickCapture={remember}>
            {(back.length > 0 || result || error) && !loading && (
              <button type="button" className="text-button research-back" onClick={goBack}>
                <ArrowLeft size={15} aria-hidden /> {t.research.back}
              </button>
            )}
            {loading ? (
              <div className="research-loading">
                <p role="status">{t.research.loading}</p>
                <button type="button" className="button is-small" onClick={() => { returning.current = true; cancelResearch() }}>{t.confirm.cancel}</button>
                <Waiting shape={shapeOf(extractLinks(query)[0] ?? query)} />
              </div>
            ) : error ? (
              <Failure code={error.code} query={query} />
            ) : result?.type === 'channel' ? (
              <Arrive key={result.url} report={result}><ChannelReport data={result} /></Arrive>
            ) : result?.type === 'video' ? (
              <Arrive key={result.url} report={result}><VideoReport data={result} /></Arrive>
            ) : result?.type === 'keyword' ? (
              <Arrive key={result.term} report={result}><KeywordReport data={result} /></Arrive>
            ) : (
              <Arrive report={HOME}><Home /></Arrive>
            )}
          </div>
        </div>
      </div>
    </main>
  )
}

function SearchForm({ input, hidden, clearable }: { input: RefObject<HTMLInputElement | null>; hidden: boolean; clearable: boolean }) {
  const t = useT()
  const field = useStore((s) => s.research.field)
  const setField = (value: string) => useStore.setState((s) => ({ research: { ...s.research, field: value } }))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void runResearch(extractLinks(field)[0] ?? field)
  }

  return (
    <form className="research-form" role="search" hidden={hidden} onSubmit={submit}>
      <Search size={20} aria-hidden />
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
        {(field || clearable) && (
          <button type="button" className="icon-button" aria-label={t.research.clear} onClick={() => { resetResearch(); input.current?.focus() }}>
            <X size={16} />
          </button>
        )}
      </div>
      <button type="submit" className="button is-primary">
        {t.research.go}
      </button>
    </form>
  )
}

function Failure({ code, query }: { code: ErrorCode; query: string }) {
  const t = useT()
  // TikTok araması YouTube'a bağlanmayı önermez.
  const site = isTikTok(extractLinks(query)[0] ?? query) ? 'tiktok' : 'youtube'
  const message = code === 'unsupported' ? t.research.unsupported : code === 'unknown' ? t.analysis.unknown : errorText(t, code, site)
  return (
    <div className="research-failure">
      <p role="alert">
        {message.what} {message.next}
      </p>
      <button type="button" className="button is-small is-primary" onClick={() => void runResearch(query, 'keep')}>{t.update.retry}</button>
      {site === 'youtube' && canConnect(code, 'youtube') && (
        <button type="button" className="button is-small is-outline" onClick={() => void api().openSite('youtube')}>{t.row.connectShort('YouTube')}</button>
      )}
    </div>
  )
}
