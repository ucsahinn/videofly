import { useLang, useT } from '../../i18n'
import { formatPercent } from '../../lib/format'
import { updateStatus } from '../../lib/update'
import { checkUpdate, installUpdate, updateEngine, updateSettings } from '../../store/actions'
import { useStore } from '../../store/store'
import { Row, Section, Toggle } from './parts'

export function Updates() {
  const t = useT()
  const engine = useStore((s) => s.engine)
  const autoEngine = useStore((s) => s.settings.autoUpdateEngine)
  const versions = [['yt-dlp', engine.ytdlp], ['FFmpeg', engine.ffmpeg], ['Deno', engine.deno]]
    .flatMap(([name, value]) => (value ? [`${name} ${value}`] : []))
    .join(', ')
  return (
    <Section id="update">
      <AppRows />
      <Row
        name={t.settings.engineName}
        hint={
          <>
            {engine.ready ? t.settings.engineReady : t.settings.engineBroken}
            {versions && <span className="engine-versions">{versions}</span>}
          </>
        }
      >
        <button type="button" className="button is-small" aria-disabled={engine.updating || undefined} onClick={() => !engine.updating && void updateEngine()}>
          {engine.updating ? t.settings.updating : t.settings.updateEngine}
        </button>
      </Row>
      <Toggle name={t.settings.autoUpdate} hint={t.settings.autoUpdateHint} checked={autoEngine} onChange={(autoUpdateEngine) => void updateSettings({ autoUpdateEngine })} />
    </Section>
  )
}

function AppRows() {
  const t = useT()
  const lang = useLang()
  const update = useStore((s) => s.update)
  const version = useStore((s) => s.appVersion)
  const auto = useStore((s) => s.settings.autoUpdateApp)
  const running = useStore((s) => Object.values(s.downloads).some((d) => d.status === 'downloading' || d.status === 'processing' || d.status === 'queued'))
  const name = `Videofly ${version}`
  if (!update) return <div className="setting"><p className="setting-name">{name}</p></div>

  const { state } = update
  // Düğme durum değişince yerinde kalır; klavye odağı yitmez.
  const busy = state === 'checking' || state === 'downloading'
  const label = state === 'ready' ? t.update.install : state === 'available' ? t.update.get : state === 'error' ? t.update.retry : t.update.check
  const act = () => {
    if (busy) return
    if (state === 'ready') void installUpdate()
    else void checkUpdate()
  }
  return (
    <>
      <Row
        name={name}
        hint={
          <>
            <span role="status">{updateStatus(t, update, lang)}</span>
            {state === 'downloading' && (
              <>
                {update.progress !== undefined && <span> {formatPercent(update.progress, lang)}</span>}
                <progress className="update-progress" aria-label={t.update.progress} max={1} value={update.progress} />
              </>
            )}
            {state === 'ready' && running && <span className="engine-versions">{t.update.resumes}</span>}
          </>
        }
      >
        <button type="button" className={state === 'ready' ? 'button is-small is-primary' : 'button is-small'} aria-disabled={busy || undefined} onClick={act}>
          {label}
        </button>
      </Row>
      {state === 'ready' && update.notes && (
        <details className="update-notes">
          <summary>{t.update.notes}</summary>
          <p>{update.notes}</p>
        </details>
      )}
      <Toggle name={t.update.auto} hint={t.update.autoHint} checked={auto} onChange={(autoUpdateApp) => void updateSettings({ autoUpdateApp })} />
    </>
  )
}
