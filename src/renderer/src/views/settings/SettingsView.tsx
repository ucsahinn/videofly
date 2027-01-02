import { nameExample } from '../../lib/research'
import { ArrowDownToLine, CircleUserRound, FolderArchive, Monitor, RefreshCw, Search, SlidersHorizontal, Stethoscope, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Preset, Result, SiteId } from '@shared/types'
import { api } from '../../api'
import { CommitInput, Select } from '../../components/controls'
import { useGlide } from '../../components/motion'
import { siteName, useLang, useT } from '../../i18n'
import { AUDIO_FORMATS, audioLabel, languageName, qualityChoices, qualityLabel } from '../../lib/preset'
import { createShortcut, pickDefaultFolder, reportAdd, toast, updatePreset, updateSettings } from '../../store/actions'
import { useStore } from '../../store/store'
import { SUBTITLE_LANGS } from '../downloads/PresetSentence'
import { Diagnose } from './DiagnoseSection'
import { Advanced, Row, Section, SettingsQuery, Toggle, type SectionId } from './parts'
import { Updates } from './UpdateSection'

const SECTIONS: SectionId[] = ['download', 'quality', 'update', 'app', 'accounts', 'network', 'diagnose', 'data']

const PANELS = {
  download: Downloading, quality: Quality, update: Updates, app: Application,
  accounts: Accounts, network: Connection, diagnose: Diagnose, data: Data
}
const ICONS = {
  download: ArrowDownToLine, quality: SlidersHorizontal, update: RefreshCw, app: Monitor,
  accounts: CircleUserRound, network: Wifi, diagnose: Stethoscope, data: FolderArchive
}

export function SettingsView() {
  const t = useT()
  const [current, setCurrent] = useState<SectionId>('download')
  const [search, setSearch] = useState('')
  const query = search.trim()
  const target = useStore((s) => s.settingsSection)
  const Panel = PANELS[current]
  const marker = useGlide<HTMLDivElement>('[aria-current]')

  useEffect(() => {
    if (!target) return
    const next = SECTIONS.find((id) => id === target)
    if (next) {
      setSearch('')
      setCurrent(next)
    }
    useStore.setState({ settingsSection: null })
  }, [target])

  useEffect(() => {
    const heading = document.getElementById('set-' + current + '-title')
    heading?.closest('.scroller')?.scrollTo(0, 0)
    heading?.focus({ preventScroll: true })
  }, [current])

  return (
    <main className="view">
      <div className="scroller">
        <div className="column settings">
          <nav className="settings-nav" aria-label={t.settings.sections}>
            <h1>{t.settings.title}</h1>
            <div ref={marker} className="settings-nav-links">
              {SECTIONS.map((id) => {
                const Icon = ICONS[id]
                return (
                  <button key={id} type="button" aria-current={!query && current === id ? 'page' : undefined} onClick={() => { setSearch(''); setCurrent(id) }}>
                    <Icon size={16} aria-hidden />
                    {t.settings[id]}
                  </button>
                )
              })}
            </div>
          </nav>
          <div className={query ? 'settings-body is-search' : 'settings-body'}>
            <label className="settings-search">
              <Search size={18} aria-hidden />
              <input type="search" aria-label={t.settings.search} placeholder={t.settings.search} value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <SettingsQuery.Provider value={query}>
              {query
                ? SECTIONS.map((id) => {
                  const Match = PANELS[id]
                  return <Match key={id} />
                })
                : <Panel />}
            </SettingsQuery.Provider>
            {query && <p className="page-empty settings-none" role="status">{t.settings.noMatch}</p>}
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
      <Row name={t.settings.concurrent} hint={t.settings.concurrentHint}>
        <Select label={t.settings.concurrent} value={s.concurrent} options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))} onChange={(concurrent) => void updateSettings({ concurrent })} />
      </Row>
      <Row name={t.settings.fileName} hint={t.settings.nameExample(nameExample(s.fileName, { title: t.settings.sampleTitle, channel: t.settings.sampleChannel, date: '2026-03-14' }))}>
        <Select label={t.settings.fileName} value={s.fileName} options={(['title', 'channel', 'date', 'date-channel'] as const).map((value) => ({ value, label: t.settings.fileNames[value] }))} onChange={(fileName) => void updateSettings({ fileName })} />
      </Row>
      <Advanced>
        <Toggle name={t.settings.perSite} hint={t.settings.perSiteHint} checked={s.subfolderPerSite} onChange={(subfolderPerSite) => void updateSettings({ subfolderPerSite })} />
        <Toggle name={t.settings.perList} hint={t.settings.perListHint} checked={s.subfolderPerCollection} onChange={(subfolderPerCollection) => void updateSettings({ subfolderPerCollection })} />
        <Row name={t.settings.interval} hint={t.settings.intervalHint}>
          <Select label={t.settings.interval} value={interval} options={intervals.map((n) => ({ value: n, label: t.settings.minutes(n) }))} onChange={(subscriptionIntervalMin) => void updateSettings({ subscriptionIntervalMin })} />
        </Row>
      </Advanced>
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
      {preset.kind === 'video' ? (
        <Row name={t.settings.resolution} hint={t.settings.resolutionHint}>
          <Select label={t.settings.resolution} value={preset.quality} options={qualityChoices(preset.quality).map((q) => ({ value: q, label: qualityLabel(q, lang) }))} onChange={(quality) => updatePreset({ quality })} />
        </Row>
      ) : (
        <Row name={t.settings.audioFormat} hint={t.settings.audioHint}>
          <Select label={t.settings.audioFormat} value={preset.audioFormat} options={AUDIO_FORMATS.map((f) => ({ value: f, label: audioLabel(f, lang) }))} onChange={(audioFormat) => updatePreset({ audioFormat })} />
        </Row>
      )}
      <Advanced>
        {preset.kind === 'video' && (
          <Row name={t.settings.compat} hint={t.settings.compatHint}>
            <Select label={t.settings.compat} value={preset.compat} options={[{ value: 'max', label: t.preset.compatMax }, { value: 'universal', label: t.preset.compatUniversal }]} onChange={(compat) => updatePreset({ compat })} />
          </Row>
        )}
        {preset.kind === 'video' && (
          <Toggle name={t.settings.subs} hint={t.settings.subsHint} checked={subs.enabled} onChange={(enabled) => setSubs({ enabled })} />
        )}
        {preset.kind === 'video' && subs.enabled && (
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
        {preset.kind === 'video' && (
          <>
            <Toggle name={t.settings.mkv} hint={preset.compat === 'universal' ? t.settings.mkvUniversal : t.settings.mkvHint} off={preset.compat === 'universal'} checked={preset.compat !== 'universal' && preset.container === 'mkv'} onChange={(mkv) => updatePreset({ container: mkv ? 'mkv' : 'auto' })} />
            <Toggle name={t.settings.fromStart} hint={t.settings.fromStartHint} checked={!!preset.liveFromStart} onChange={(liveFromStart) => updatePreset({ liveFromStart })} />
          </>
        )}
        {flags.map(([key, name, hint]) => (
          <Toggle key={key} name={name} hint={hint} checked={preset[key]} onChange={(value) => updatePreset({ [key]: value })} />
        ))}
      </Advanced>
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
        <Row key={site} className="is-account" name={siteName(site)}>
          {connected && <span data-tone="ok">{t.settings.connected}</span>}
          {connected && (
            <button type="button" className="text-button" aria-label={`${siteName(site)}: ${t.settings.disconnect}`} onClick={() => disconnect(site)}>
              {t.settings.disconnect}
            </button>
          )}
          <button type="button" className="button is-small" aria-label={`${siteName(site)}: ${connected ? t.settings.browse : t.settings.connect}`} onClick={() => void api().openSite(site)}>
            {connected ? t.settings.browse : t.settings.connect}
          </button>
        </Row>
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
      <Advanced>
        <Toggle name={t.settings.clipboard} hint={t.settings.clipboardHint} checked={s.watchClipboard} onChange={(watchClipboard) => void updateSettings({ watchClipboard })} />
        <Toggle child off={!s.watchClipboard} name={t.settings.autoClipboard} hint={t.settings.autoClipboardHint} checked={s.autoDownloadClipboard} onChange={(autoDownloadClipboard) => void updateSettings({ autoDownloadClipboard })} />
        {flags.map(([key, name, hint]) => (
          <Toggle key={key} name={name} hint={hint} checked={s[key]} onChange={(value) => void updateSettings({ [key]: value })} />
        ))}
        <ShortcutRows />
      </Advanced>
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
  const keepHistory = useStore((s) => s.settings.keepHistory)
  const clear = () =>
    useStore.setState({
      dialog: {
        type: 'confirm', title: t.settings.historyClearTitle, body: t.settings.historyClearBody, action: t.settings.historyClear,
        run: () => void api().clearHistory().then((n) => toast(t.settings.historyCleared(n)), () => toast(t.subs.operationFailed))
      }
    })
  const importData = async () => {
    const result = await api().importData()
    if (failed(result) || !result.ok || !result.value) return
    toast(t.settings.imported(result.value.added.length))
    reportAdd({ ...result.value, added: [] }, { text: '' })
    const ids = result.value.pausedSubscriptions
    if (!ids.length) return
    useStore.setState({
      dialog: {
        type: 'confirm', title: t.confirm.resumeTitle(ids.length), body: t.confirm.resumeBody, action: t.confirm.resumeOk,
        run: () => ids.forEach((id) => void api().updateSubscription(id, { enabled: true }))
      }
    })
  }
  return (
    <Section id="data">
      <Toggle name={t.settings.history} hint={t.settings.historyHint} checked={keepHistory} onChange={(value) => void updateSettings({ keepHistory: value })} />
      <Row name={t.settings.historyClear}>
        <button type="button" className="button is-small" onClick={clear}>{t.settings.historyClear}</button>
      </Row>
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
