import { ArrowDownToLine, Bookmark, Compass, FileChartColumn, Gem, Image as ImageIcon, ListChecks, Rss, Settings, TrendingUp, type LucideIcon } from 'lucide-react'
import { useLang, useT } from '../i18n'
import { formatSpeed } from '../lib/format'
import { setTool, showResearchStart, useTool, type Tool } from '../store/research'
import { useStore, type View } from '../store/store'
import { rowTitle } from '../views/downloads/rowText'
import { useGlide } from './motion'
import { Thumb } from './Thumb'
import './sidebar.css'

/** build/icon-small.svg ile aynı çizim. */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 512 512" width="26" height="26" aria-hidden>
      <rect width="512" height="512" rx="96" fill="#FFC542" />
      <g strokeWidth="20" strokeLinejoin="round">
        <path d="M58 98 L168 98 L230 246 L230 430 Z" fill="#0A0A0A" stroke="#0A0A0A" />
        <path d="M454 98 L344 98 L304 194 L404 194 Z M372 256 L286 256 L282 266 L282 430 Z" fill="#4A4336" stroke="#4A4336" />
      </g>
    </svg>
  )
}

const TOOLS: [Tool, LucideIcon][] = [
  ['feed', Compass], ['niche', Gem], ['saved', Bookmark], ['preflight', ListChecks], ['trial', ImageIcon], ['studio', FileChartColumn], ['ranks', TrendingUp]
]

const ACTIVE = ['downloading', 'processing', 'analyzing', 'queued']

function openResearch(tool: Tool): void {
  const { research } = useStore.getState()
  // Açık rapor "Geri"de kalır; başlangıç zaten açıksa yalnız araç değişir.
  if (research.result || research.loading || research.error) showResearchStart()
  setTool(tool)
  useStore.setState({ view: 'research' })
}

/** Bütün ekranlar tek menüde: araçlar sekme arkasında saklanmaz. Dar pencerede simgeye iner, adlar ipucunda kalır. */
export function Sidebar() {
  const t = useT()
  const view = useStore((s) => s.view)
  const tool = useTool((s) => s.tool)
  const atHome = useStore((s) => !s.research.result && !s.research.loading && !s.research.error)
  const active = useStore((s) => Object.values(s.downloads).filter((d) => ACTIVE.includes(d.status)).length)
  const ready = useStore((s) => s.update?.state === 'ready')

  const item = (name: string, Icon: LucideIcon, current: boolean, run: () => void, extra?: { count?: number; className?: string }) => (
    <button key={name} type="button" className={`side-item ${extra?.className ?? ''}`} title={name} aria-current={current ? 'page' : undefined} onClick={run}>
      <Icon size={18} aria-hidden />
      <span className="side-name">{name}</span>
      {!!extra?.count && <span className="side-count" aria-label={t.nav.active(extra.count)}>{extra.count}</span>}
    </button>
  )
  const marker = useGlide<HTMLElement>('.side-item[aria-current]')
  const go = (next: View) => () => useStore.setState({ view: next })

  return (
    <aside ref={marker} className="sidebar">
      <span className="wordmark">
        <Mark />
        <span className="wordmark-text">Videofly</span>
      </span>
      <nav className="side-nav" aria-label={t.nav.main}>
        {item(t.nav.downloads, ArrowDownToLine, view === 'downloads', go('downloads'), { count: active })}
        {item(t.nav.subscriptions, Rss, view === 'subscriptions', go('subscriptions'))}
        <p className="side-group" id="side-research">{t.nav.research}</p>
        <div role="group" aria-labelledby="side-research" className="side-tools">
          {TOOLS.map(([key, Icon]) => item(t.research.home.tools[key], Icon, view === 'research' && atHome && tool === key, () => openResearch(key)))}
        </div>
      </nav>
      <div className="side-end">
        <NowDownloading />
        {item(t.nav.settings, Settings, view === 'settings', () =>
          useStore.setState(view === 'settings' ? { view: 'downloads' } : { view: 'settings', settingsSection: ready ? 'update' : null }), { className: 'settings-toggle' })}
      </div>
    </aside>
  )
}

/** Başka ekrandayken de inen video görünür: kare, indikçe burada da renklenir. */
function NowDownloading() {
  const t = useT()
  const lang = useLang()
  const item = useStore((s) => Object.values(s.downloads).find((d) => d.status === 'downloading'))
  if (!item) return null
  const percent = Math.floor((item.progress ?? 0) * 100)
  return (
    <button type="button" className="side-now" title={rowTitle(item, t)} onClick={() => useStore.setState({ view: 'downloads' })}>
      <Thumb src={item.thumb} state="progress" progress={item.progress ?? 0} audio={item.preset.kind === 'audio'} />
      <span className="side-now-text">
        <strong dir="auto">{rowTitle(item, t)}</strong>
        <small>{lang === 'tr' ? `%${percent}` : `${percent}%`}{item.speed ? `, ${formatSpeed(item.speed, lang)}` : ''}</small>
      </span>
    </button>
  )
}
