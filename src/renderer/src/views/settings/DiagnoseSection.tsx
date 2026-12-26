import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react'
import { api } from '../../api'
import { useT } from '../../i18n'
import { explain, type Fix } from '../../lib/diagnose'
import { clearLogs, copyReport, pickDefaultFolder, runDiagnosis, saveReport, updateEngine } from '../../store/actions'
import { useStore } from '../../store/store'
import { Section } from './parts'

const ICONS = { ok: CircleCheck, warn: TriangleAlert, fail: CircleX }

const FIX: Record<Fix, () => void> = {
  folder: () => void pickDefaultFolder(),
  engine: () => void updateEngine(),
  proxy: () => useStore.setState({ settingsSection: 'network' }),
  youtube: () => void api().openSite('youtube'),
  update: () => useStore.setState({ settingsSection: 'update' })
}

export function Diagnose() {
  const t = useT()
  const diagnosis = useStore((s) => s.diagnosis)
  const proxy = useStore((s) => s.settings.proxy)
  const results = diagnosis?.results ?? []
  const problems = results.filter((r) => r.status !== 'ok').length
  const summary = !diagnosis ? '' : diagnosis.running ? t.diagnose.running : problems ? t.diagnose.found(problems) : t.diagnose.allOk

  return (
    <Section id="diagnose">
      <div className="setting">
        <div>
          <p className="setting-name">{t.diagnose.intro}</p>
          <p className="setting-hint">{t.diagnose.privacy}</p>
        </div>
        <div className="setting-control">
          <button type="button" className="button is-small" aria-disabled={diagnosis?.running || undefined} onClick={() => void runDiagnosis()}>
            {t.diagnose.run}
          </button>
        </div>
      </div>
      <p className="diagnose-status" role="status">{summary}</p>
      {/* Liste hep durur: sonuçlar tek tek eklendikçe okunur. */}
      <ul className="diagnoses" aria-label={t.diagnose.results} aria-live="polite">
        {results.map((result) => {
          const Icon = ICONS[result.status]
          const { what, next, fix } = explain(t, result, proxy)
          return (
            <li key={result.id} data-status={result.status}>
              <Icon size={18} aria-hidden />
              <div>
                <p>
                  {result.status === 'ok' ? <span className="sr-only">{t.diagnose.status.ok}: </span> : <strong>{t.diagnose.status[result.status]}: </strong>}
                  {what}
                </p>
                {next && <p>{next}</p>}
              </div>
              {fix && (
                <button type="button" className="button is-small" onClick={FIX[fix]}>
                  {t.diagnose.fix[fix]}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <div className="report-actions">
        <button type="button" className="button is-small" onClick={() => void saveReport()}>{t.diagnose.save}</button>
        <button type="button" className="button is-small" onClick={() => void copyReport()}>{t.diagnose.copy}</button>
        <button type="button" className="button is-small" onClick={() => void api().openLogs()}>{t.diagnose.logs}</button>
        <button type="button" className="button is-small" onClick={clearLogs}>{t.diagnose.clear}</button>
      </div>
    </Section>
  )
}
