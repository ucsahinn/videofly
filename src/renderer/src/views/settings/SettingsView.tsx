import { useEffect, useState, type ReactNode } from 'react'
import type { Preset, Result, SiteId } from '@shared/types'
import { api } from '../../api'
import { CommitInput, Select, Switch } from '../../components/controls'
import { siteName, useLang, useT } from '../../i18n'
import { AUDIO_FORMATS, audioLabel, languageName, qualityChoices, qualityLabel } from '../../lib/preset'
import { createShortcut, pickDefaultFolder, reportAdd, toast, updatePreset, updateSettings } from '../../store/actions'
import { useStore } from '../../store/store'
import { SUBTITLE_LANGS } from '../downloads/PresetSentence'

const SECTIONS = ['download', 'quality', 'accounts', 'app', 'network', 'engine', 'data'] as const
type SectionId = (typeof SECTIONS)[number]

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const t = useT()
  return (
    <section id={`set-${id}`} className="settings-section" aria-labelledby={`set-${id}-title`}>
      <h2 id={`set-${id}-title`} tabIndex={-1}>{t.settings[id]}</h2>
      {children}
    </section>
  )
}

interface RowProps {
  name: string
  hint?: ReactNode
  /** Üstteki ayara bağlı: içeriden başlar, o kapalıyken kullanılamaz. */
  child?: boolean
  off?: boolean
  children: ReactNode
}

function Row({ name, hint, child, off, children }: RowProps) {
  return (
    <div className={child ? 'setting is-child' : 'setting'} data-off={off || undefined}>
      <div>
        <p className="setting-name">{name}</p>
        {hint && <p className="setting-hint">{hint}</p>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  )
}

function Toggle({ name, hint, checked, onChange, child, off }: Omit<RowProps, 'children'> & { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <Row name={name} hint={hint} child={child} off={off}>
      <Switch label={name} checked={checked} disabled={off} onChange={onChange} />
    </Row>
  )
}

export function SettingsView() {
  const t = useT()
  const [current, setCurrent] = useState<SectionId>('download')
  const target = useStore((s) => s.settingsSection)

  const jump = (id: SectionId) => {
    setCurrent(id)
    document.getElementById(`set-${id}`)?.scrollIntoView()
    document.getElementById(`set-${id}-title`)?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!target) return
    jump(target as SectionId)
    useStore.setState({ settingsSection: null })
  }, [target])

  return (
    <main className="view">
      <div
        className="scroller"
        onScroll={(event) => {
          const top = event.currentTarget.getBoundingClientRect().top
          const passed = SECTIONS.filter((id) => (document.getElementById(`set-${id}`)?.getBoundingClientRect().top ?? Infinity) - top < 80)
          setCurrent(passed.at(-1) ?? 'download')
        }}
      >
        <div className="column settings">
          <nav className="settings-nav" aria-label={t.settings.sections}>
            <h1>{t.settings.title}</h1>
            {SECTIONS.map((id) => (
              <button key={id} type="button" aria-current={current === id || undefined} onClick={() => jump(id)}>
                {t.settings[id]}
              </button>
            ))}
          </nav>
          <div className="settings-body">
            <Downloading />
            <Quality />
            <Accounts />
            <Application />
            <Connection />
            <Engine />
            <Data />
          </div>
        </div>
      </div>
    </main>
  )
}

function Downloading() {
  const t = useT()
  const s = useStore((state) => state.settings)
  const interval = s.subscriptionIntervalMin
  const intervals = [...new Set([15, 30, 60, 180, 360, 720, 1440, interval])].sort((a, b) => a - b)
  return (
    <Section id="download">
      <Row name={t.settings.folder} hint={<bdi>{s.folder}</bdi>}>
        <button type="button" className="button is-small" onClick={() => void pickDefaultFolder()}>{t.settings.change}</button>
      </Row>
      <Toggle name={t.settings.perSite} hint={t.settings.perSiteHint} checked={s.subfolderPerSite} onChange={(subfolderPerSite) => void updateSettings({ subfolderPerSite })} />
      <Toggle name={t.settings.perList} hint={t.settings.perListHint} checked={s.subfolderPerCollection} onChange={(subfolderPerCollection) => void updateSettings({ subfolderPerCollection })} />
      <Row name={t.settings.concurrent} hint={t.settings.concurrentHint}>
        <Select label={t.settings.concurrent} value={s.concurrent} options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))} onChange={(concurrent) => void updateSettings({ concurrent })} />
      </Row>
      <Row name={t.settings.interval} hint={t.settings.intervalHint}>
        <Select label={t.settings.interval} value={interval} options={intervals.map((n) => ({ value: n, label: t.settings.minutes(n) }))} onChange={(subscriptionIntervalMin) => void updateSettings({ subscriptionIntervalMin })} />
      </Row>
    </Section>
  )
}

function Quality() {
  const t = useT()
  const lang = useLang()
  const preset = useStore((s) => s.settings.preset)
  const subs = preset.subtitles
  const setSubs = (patch: Partial<Preset['subtitles']>) => updatePreset({ subtitles: { ...subs, ...patch } })
  const flags = [
    ['embedMetadata', t.settings.metadata, t.settings.metadataHint],
    ['embedThumbnail', t.settings.embedThumb, t.settings.embedThumbHint],
    ['saveThumbnail', t.settings.saveThumb, t.settings.saveThumbHint],
    ['sponsorBlock', t.settings.sponsor, t.settings.sponsorHint]
  ] as const

  return (
    <Section id="quality">
      <Row name={t.settings.kind} hint={t.settings.kindHint}>
        <Select label={t.settings.kind} value={preset.kind} options={[{ value: 'video', label: t.preset.video }, { value: 'audio', label: t.preset.audio }]} onChange={(kind) => updatePreset({ kind })} />
      </Row>
      <Row name={t.settings.resolution} hint={t.settings.resolutionHint}>
        <Select label={t.settings.resolution} value={preset.quality} options={qualityChoices(preset.quality).map((q) => ({ value: q, label: qualityLabel(q, lang) }))} onChange={(quality) => updatePreset({ quality })} />
      </Row>
      <Row name={t.settings.compat} hint={t.settings.compatHint}>
        <Select label={t.settings.compat} value={preset.compat} options={[{ value: 'max', label: t.preset.compatMax }, { value: 'universal', label: t.preset.compatUniversal }]} onChange={(compat) => updatePreset({ compat })} />
      </Row>
      <Row name={t.settings.audioFormat} hint={t.settings.audioHint}>
        <Select label={t.settings.audioFormat} value={preset.audioFormat} options={AUDIO_FORMATS.map((f) => ({ value: f, label: audioLabel(f, lang) }))} onChange={(audioFormat) => updatePreset({ audioFormat })} />
      </Row>
      <Toggle name={t.settings.subs} hint={t.settings.subsHint} checked={subs.enabled} onChange={(enabled) => setSubs({ enabled })} />
      {subs.enabled && (
        <>
        <fieldset className="chips setting-chips is-child">
          <legend>{t.settings.subLangs}</legend>
          {SUBTITLE_LANGS.map((code) => (
            <label key={code} className="chip">
              <input
                type="checkbox"
                checked={subs.langs.includes(code)}
                onChange={(event) => setSubs({ langs: event.target.checked ? [...subs.langs, code] : subs.langs.filter((c) => c !== code) })}
              />
              <span>{languageName(code, lang)}</span>
            </label>
          ))}
        </fieldset>
        <Toggle child name={t.settings.autoSubs} hint={t.settings.autoSubsHint} checked={subs.auto} onChange={(auto) => setSubs({ auto })} />
        <Toggle child name={t.settings.embedSubs} hint={t.settings.embedSubsHint} checked={subs.embed} onChange={(embed) => setSubs({ embed })} />
        </>
      )}
      {flags.map(([key, name, hint]) => (
        <Toggle key={key} name={name} hint={hint} checked={preset[key]} onChange={(value) => updatePreset({ [key]: value })} />
      ))}
    </Section>
  )
}

function Accounts() {
  const t = useT()
  const accounts = useStore((s) => s.accounts)
  const disconnect = (site: SiteId) =>
    useStore.setState({
      dialog: { type: 'confirm', title: t.confirm.disconnectTitle(siteName(site)), body: t.confirm.disconnectBody, action: t.confirm.disconnectOk, run: () => void api().disconnectAccount(site) }
    })
  return (
    <Section id="accounts">
      <p className="settings-intro">{t.settings.accountsHint}</p>
      {accounts.map(({ site, connected }) => (
        <div key={site} className="setting is-account">
          <p className="setting-name">{siteName(site)}</p>
          <div className="setting-control">
          {connected && <span data-tone="ok">{t.settings.connected}</span>}
          {connected && (
            <button type="button" className="text-button" aria-label={`${siteName(site)}: ${t.settings.disconnect}`} onClick={() => disconnect(site)}>
              {t.settings.disconnect}
            </button>
          )}
          <button type="button" className="button is-small" aria-label={`${siteName(site)}: ${connected ? t.settings.browse : t.settings.connect}`} onClick={() => void api().openSite(site)}>
            {connected ? t.settings.browse : t.settings.connect}
          </button>
          </div>
        </div>
      ))}
    </Section>
  )
}

function Application() {
  const t = useT()
  const s = useStore((state) => state.settings)
  const flags = [
    ['notifications', t.settings.notifications, t.settings.notificationsHint],
    ['closeToTray', t.settings.tray, t.settings.trayHint],
    ['launchAtLogin', t.settings.login, t.settings.loginHint],
    ['preventSleep', t.settings.sleep, t.settings.sleepHint]
  ] as const
  return (
    <Section id="app">
      <Row name={t.settings.language}>
        <Select label={t.settings.language} value={s.language} options={[{ value: 'tr', label: 'Türkçe' }, { value: 'en', label: 'English' }]} onChange={(language) => void updateSettings({ language })} />
      </Row>
      <Row name={t.settings.theme} hint={t.settings.themeHint}>
        <Select label={t.settings.theme} value={s.theme} options={(['system', 'dark', 'light'] as const).map((v) => ({ value: v, label: t.settings.themes[v] }))} onChange={(theme) => void updateSettings({ theme })} />
      </Row>
      <Toggle name={t.settings.clipboard} hint={t.settings.clipboardHint} checked={s.watchClipboard} onChange={(watchClipboard) => void updateSettings({ watchClipboard })} />
      <Toggle child off={!s.watchClipboard} name={t.settings.autoClipboard} hint={t.settings.autoClipboardHint} checked={s.autoDownloadClipboard} onChange={(autoDownloadClipboard) => void updateSettings({ autoDownloadClipboard })} />
      {flags.map(([key, name, hint]) => (
        <Toggle key={key} name={name} hint={hint} checked={s[key]} onChange={(value) => void updateSettings({ [key]: value })} />
      ))}
      <ShortcutRows />
    </Section>
  )
}

function ShortcutRows() {
  const t = useT()
  const shortcuts = useStore((s) => s.shortcuts)
  if (!shortcuts) return null
  return (
    <>
      {(['startMenu', 'desktop'] as const).map((where) => (
        <Row key={where} name={t.settings[where]}>
          {shortcuts[where] && <span data-tone="ok">{t.settings.added}</span>}
          <button type="button" className="button is-small" aria-label={`${t.settings[where]}: ${shortcuts[where] ? t.settings.renew : t.toast.add}`} onClick={() => void createShortcut(where)}>
            {shortcuts[where] ? t.settings.renew : t.toast.add}
          </button>
        </Row>
      ))}
    </>
  )
}

function Connection() {
  const t = useT()
  const s = useStore((state) => state.settings)
  const pick = async () => {
    const cookieFile = await api().pickCookieFile()
    if (cookieFile) await updateSettings({ cookieFile })
  }
  return (
    <Section id="network">
      <Row name={t.settings.speed} hint={t.settings.speedHint}>
        <CommitInput type="number" label={t.settings.speed} placeholder={t.settings.unlimited} value={s.speedLimitKBps ? String(s.speedLimitKBps) : ''} onCommit={(v) => void updateSettings({ speedLimitKBps: Math.max(0, Math.round(Number(v)) || 0) })} />
      </Row>
      <Row name={t.settings.proxy} hint={t.settings.proxyHint}>
        <CommitInput label={t.settings.proxy} value={s.proxy} onCommit={(proxy) => void updateSettings({ proxy })} />
      </Row>
      <Row name={t.settings.cookies} hint={t.settings.cookiesHint}>
        <Select
          label={t.settings.cookies}
          value={s.cookieSource}
          options={[{ value: 'none', label: t.settings.cookieNone }, { value: 'firefox', label: t.settings.cookieFirefox }, { value: 'file', label: t.settings.cookieFile }]}
          onChange={(cookieSource) => void updateSettings({ cookieSource })}
        />
      </Row>
      {s.cookieSource === 'file' && (
        <Row name={t.settings.cookiePath} hint={<bdi>{s.cookieFile || t.settings.noFile}</bdi>}>
          <button type="button" className="button is-small" onClick={() => void pick()}>{t.settings.pickFile}</button>
        </Row>
      )}
    </Section>
  )
}

function Engine() {
  const t = useT()
  const engine = useStore((s) => s.engine)
  const auto = useStore((s) => s.settings.autoUpdateEngine)
  const version = useStore((s) => s.appVersion)
  const update = async () => {
    const result = await api().updateEngine()
    toast(result.ok ? t.settings.updated : `${t.errors[result.error.code].what} ${t.errors[result.error.code].next}`)
  }
  const versions = [['Videofly', version], ['yt-dlp', engine.ytdlp], ['FFmpeg', engine.ffmpeg], ['Deno', engine.deno]] as const
  return (
    <Section id="engine">
      <Row name={engine.ready ? t.settings.ready : t.settings.notReady} hint={engine.error}>
        <button type="button" className="button is-small" disabled={engine.updating} onClick={() => void update()}>
          {engine.updating ? t.settings.updating : t.settings.update}
        </button>
      </Row>
      <dl className="versions" aria-label={t.settings.versions}>
        {versions.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value ?? '?'}</dd>
          </div>
        ))}
      </dl>
      <Toggle name={t.settings.autoUpdate} hint={t.settings.autoUpdateHint} checked={auto} onChange={(autoUpdateEngine) => void updateSettings({ autoUpdateEngine })} />
      <Row name={t.settings.logs} hint={t.settings.logsHint}>
        <button type="button" className="button is-small" onClick={() => void api().openLogs()}>{t.settings.openLogs}</button>
      </Row>
    </Section>
  )
}

function Data() {
  const t = useT()
  const failed = <T,>(result: Result<T>) => {
    if (!result.ok) toast(`${t.errors[result.error.code].what} ${t.errors[result.error.code].next}`)
    return !result.ok
  }
  const exportData = async (kind: 'links' | 'backup') => {
    const result = await api().exportData(kind)
    if (!failed(result) && result.ok && result.value) toast(t.settings.exported)
  }
  const importData = async () => {
    const result = await api().importData()
    if (failed(result) || !result.ok || !result.value) return
    toast(t.settings.imported(result.value.added.length))
    reportAdd({ ...result.value, added: [] }, { text: '' })
  }
  return (
    <Section id="data">
      <Row name={t.settings.links} hint={t.settings.linksHint}>
        <button type="button" className="button is-small" onClick={() => void exportData('links')}>{t.settings.export}</button>
      </Row>
      <Row name={t.settings.backup} hint={t.settings.backupHint}>
        <button type="button" className="button is-small" onClick={() => void exportData('backup')}>{t.settings.backupAction}</button>
      </Row>
      <Row name={t.settings.import} hint={t.settings.importHint}>
        <button type="button" className="button is-small" onClick={() => void importData()}>{t.settings.importAction}</button>
      </Row>
    </Section>
  )
}
