import { FolderOpen, MoreHorizontal, RefreshCw, Rss, UserMinus } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { ErrorCode, Preset, Section, SiteId, Subscription } from '@shared/types'
import { api } from '../../api'
import { Select, Switch } from '../../components/controls'
import { Dialog } from '../../components/Dialog'
import { Menu, type MenuEntry } from '../../components/Menu'
import { Thumb } from '../../components/Thumb'
import { errorText, siteName, useLang, useT } from '../../i18n'
import { folderName, formatAgo } from '../../lib/format'
import { extractLinks } from '../../lib/links'
import { AUDIO_FORMATS, audioLabel, presetSummary, qualityChoices, qualityLabel } from '../../lib/preset'
import { canConnect } from '../../lib/sites'
import { updateSettings } from '../../store/actions'
import { useStore } from '../../store/store'
import { followSections } from '../../lib/collection'
import { EMPTY_FILTER, filterForm, filterFrom, type FilterForm } from '../../lib/discover'
import './subscriptions.css'

const WATCHABLE: Section[] = ['videos', 'shorts', 'streams']
const isChannel = (url: string) => /youtube\.com\/(@|channel\/|c\/|user\/)/.test(url)
/** En az bir sekme izlenir; sıra sabit kalır. */
const toggled = (current: Section[], section: Section): Section[] => {
  const next = WATCHABLE.filter((s) => (s === section ? !current.includes(s) : current.includes(s)))
  return next.length ? next : current
}

export function SubscriptionsView() {
  const t = useT()
  const items = useStore((s) => s.subscriptions)
  const [url, setUrl] = useState('')
  const [latest, setLatest] = useState(3)
  const [picked, setPicked] = useState<Section[] | null>(null)
  const { shown: sections } = followSections(url, picked)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<ErrorCode | 'invalid' | 'failed' | null>(null)
  const [checkingAll, setCheckingAll] = useState(false)
  const [checkError, setCheckError] = useState(false)
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [badFilter, setBadFilter] = useState(false)
  const checkAllPending = useRef(false)
  const submitPending = useRef(false)

  async function checkAll() {
    if (checkAllPending.current) return
    checkAllPending.current = true
    setCheckingAll(true)
    setCheckError(false)
    try {
      await api().checkSubscriptions()
    } catch {
      setCheckError(true)
    } finally {
      checkAllPending.current = false
      setCheckingAll(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitPending.current) return
    const wanted = filterFrom(filter)
    setBadFilter(wanted === 'invalid')
    const [link] = extractLinks(url)
    if (!link) return setError('invalid')
    if (wanted === 'invalid') return
    submitPending.current = true
    setAdding(true)
    setError(null)
    try {
      const result = await api().subscribe({ url: link, downloadLatest: latest, sections: isChannel(link) ? followSections(link, picked).send : undefined, filter: wanted ?? undefined })
      if (result.ok) {
        setUrl('')
        setPicked(null)
        setFilter(EMPTY_FILTER)
      } else {
        setError(result.error.code)
      }
    } catch {
      setError('failed')
    } finally {
      submitPending.current = false
      setAdding(false)
    }
  }

  return (
    <main className="view subscriptions-view">
      <div className="scroller">
        <div className="column page">
          <header className="page-head">
            <div>
              <h1>{t.subs.title}</h1>
              <p>{t.subs.intro}</p>
            </div>
            {items.length > 0 && (
              <button type="button" className="text-button" onClick={() => !checkingAll && void checkAll()} aria-disabled={checkingAll || undefined}>
                <span className={checkingAll ? 'spin' : undefined} aria-hidden><RefreshCw size={15} /></span> {checkingAll ? t.subs.checking : t.subs.checkAll}
              </button>
            )}
          </header>

          <OpenOnly />

          <form id="follow-form" className="follow-form" onSubmit={(event) => void submit(event)}>
            <Rss className="follow-lead" size={20} aria-hidden />
            <input
              id="follow-field"
              readOnly={adding}
              value={url}
              aria-label={t.subs.link}
              aria-invalid={!!error}
              aria-describedby={error ? 'follow-error' : undefined}
              placeholder={t.subs.placeholder}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => {
                setUrl(event.target.value)
                setError(null)
                setPicked(null)
              }}
            />
            <Select
              label={t.subs.latest}
              value={latest}
              onChange={setLatest}
              options={[0, 1, 3, 5, 10].map((n) => ({ value: n, label: n ? t.subs.latestN(n) : t.subs.latestNone }))}
            />
            <button type="submit" className="button is-primary" aria-disabled={adding || undefined}>
              {adding ? t.subs.adding : t.subs.add}
            </button>
          </form>
          {isChannel(url) && (
            <div className="follow-tabs" role="group" aria-labelledby="follow-tabs-label">
              <span id="follow-tabs-label">{t.subs.watch}</span>
              {WATCHABLE.map((section) => (
                <label key={section} className="check">
                  <input type="checkbox" checked={sections.includes(section)} onChange={() => setPicked(toggled(sections, section))} />
                  <span>{t.collection.sections[section]}</span>
                </label>
              ))}
            </div>
          )}
          <details className="follow-filter disclosure">
            <summary>{t.subs.filter}</summary>
            <FilterFields form="follow-form" value={filter} onChange={(next) => { setFilter(next); setBadFilter(false) }} />
          </details>
          {badFilter && <p className="form-error" role="alert">{t.subs.filterInvalid}</p>}
          {error && (
            <p id="follow-error" className="form-error" role="alert">
              {error === 'invalid' ? t.subs.invalid : error === 'failed' ? t.subs.operationFailed : `${t.errors[error].what} ${t.errors[error].next}`}
            </p>
          )}
          {checkError && (
            <p className="form-error" role="alert">
              {t.subs.operationFailed}
            </p>
          )}

          {items.length ? (
            <ul className="subs">
              {items.map((item) => (
                <Row key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            <div className="page-empty">
              <Rss size={28} aria-hidden />
              <h2>{t.subs.emptyTitle}</h2>
              <p>{t.subs.emptyBody}</p>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}

/** Denetim yalnız uygulama açıkken yapılır; tepside kalma kapalıysa anahtarı burada durur. */
function OpenOnly() {
  const t = useT()
  const tray = useStore((s) => s.settings.closeToTray)
  // Açınca anahtar kaybolmasın: odak ve geri alma yolu kalır.
  const [offered] = useState(!tray)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const savePending = useRef(false)

  async function changeTray(closeToTray: boolean) {
    if (savePending.current) return
    savePending.current = true
    setSaving(true)
    setSaveError(false)
    try {
      await updateSettings({ closeToTray })
    } catch {
      setSaveError(true)
    } finally {
      savePending.current = false
      setSaving(false)
    }
  }

  return (
    <div className="follow-note">
      <p>{tray ? t.subs.openTray : t.subs.openOnly}</p>
      {(offered || !tray) && (
        <span>
          <span aria-hidden>{t.settings.tray}</span>
          <Switch checked={tray} label={t.settings.tray} disabled={saving} onChange={(closeToTray) => void changeTray(closeToTray)} />
        </span>
      )}
      {saveError && <p className="form-error" role="alert">{t.subs.operationFailed}</p>}
    </div>
  )
}

function FilterFields({ value, form, onChange }: { value: FilterForm; form?: string; onChange: (next: FilterForm) => void }) {
  const t = useT()
  const field = (key: keyof FilterForm, label: string, numeric = false) => (
    <label>
      <span>{label}</span>
      <input className="input" form={form} value={value[key]} inputMode={numeric ? 'decimal' : undefined} spellCheck={false} autoComplete="off" onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
    </label>
  )
  return (
    <div className="filter-fields">
      {field('include', t.subs.include)}
      {field('exclude', t.subs.exclude)}
      {field('min', t.subs.minMinutes, true)}
      {field('max', t.subs.maxMinutes, true)}
      <p className="hint">{t.subs.filterHint}</p>
    </div>
  )
}

function Row({ item }: { item: Subscription }) {
  const t = useT()
  const lang = useLang()
  const defaultFolder = useStore((s) => s.settings.folder)
  const connectable = canConnect(item.error?.code, item.site)
  const watched = item.sections?.length ? item.sections : (['videos'] as Section[])
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState(false)
  const actions = useRef<Promise<void>>(Promise.resolve())
  const waiting = useRef(0)
  const [draft, setDraft] = useState<FilterForm | null>(null)
  const [badDraft, setBadDraft] = useState(false)
  const filterId = useId()

  const closeFilter = () => {
    setDraft(null)
    setBadDraft(false)
  }
  const saveFilter = (event: FormEvent) => {
    event.preventDefault()
    if (!draft) return
    const filter = filterFrom(draft)
    if (filter === 'invalid') return setBadDraft(true)
    // Kaydedilemezse yazılanlar formda kalır.
    void runAction(async () => {
      await api().updateSubscription(item.id, { filter })
      closeFilter()
    })
  }

  /** Seçimler sırayla uygulanır; süren bir işlem yüzünden hiçbiri sessizce düşmez. */
  function runAction(action: () => Promise<unknown>): Promise<void> {
    waiting.current++
    setPending(true)
    setActionError(false)
    actions.current = actions.current
      .then(action)
      .then(() => undefined, () => setActionError(true))
      .finally(() => { if (!--waiting.current) setPending(false) })
    return actions.current
  }
  /** Uzun süren denetim ve oturum penceresi sırayı tutmaz. */
  const runLong = (action: () => Promise<unknown>) => {
    setActionError(false)
    action().catch(() => setActionError(true))
  }

  const setPreset = (patch: Partial<Preset>) => runAction(() => api().updateSubscription(item.id, { preset: { ...item.preset, ...patch } }))
  const changeFolder = () => runAction(async () => {
    const folder = await api().pickFolder()
    if (folder) await api().updateSubscription(item.id, { folder })
  })
  const unfollow = () =>
    useStore.setState({
      dialog: { type: 'confirm', title: t.confirm.unfollowTitle, body: t.confirm.unfollowBody(item.title), action: t.confirm.unfollowOk, run: () => void runAction(() => api().unsubscribe(item.id)) }
    })

  const choices: MenuEntry[] =
    item.preset.kind === 'video'
      ? qualityChoices(item.preset.quality).map((quality) => ({ type: 'item', role: 'radio', label: qualityLabel(quality, lang), checked: item.preset.quality === quality, onSelect: () => setPreset({ quality }) }))
      : AUDIO_FORMATS.map((audioFormat) => ({ type: 'item', role: 'radio', label: audioLabel(audioFormat, lang), checked: item.preset.audioFormat === audioFormat, onSelect: () => setPreset({ audioFormat }) }))

  const tabs: MenuEntry[] =
    item.kind === 'channel'
      ? [
          { type: 'heading', label: t.subs.watch },
          ...WATCHABLE.map((section): MenuEntry => ({
            type: 'item', role: 'checkbox', keepOpen: true, label: t.collection.sections[section], checked: watched.includes(section),
            onSelect: () => void runAction(() => api().updateSubscription(item.id, { sections: toggled(watched, section) }))
          })),
          { type: 'separator' }
        ]
      : []

  const entries: MenuEntry[] = [
    ...tabs,
    { type: 'heading', label: t.preset.kind },
    ...(['video', 'audio'] as const).map((kind): MenuEntry => ({ type: 'item', role: 'radio', label: t.preset[kind], checked: item.preset.kind === kind, onSelect: () => setPreset({ kind }) })),
    { type: 'separator' },
    { type: 'heading', label: item.preset.kind === 'video' ? t.preset.quality : t.preset.audioFormat },
    ...choices,
    { type: 'separator' },
    { type: 'item', label: t.subs.changeFolder, icon: <FolderOpen size={15} />, onSelect: () => void changeFolder() },
    { type: 'item', label: t.subs.remove, icon: <UserMinus size={15} />, danger: true, onSelect: unfollow }
  ]

  return (
    <li className="sub" data-off={!item.enabled || undefined} aria-busy={pending || undefined}>
      <Thumb src={item.thumb} state="done" audio={item.preset.kind === 'audio'} />
      <div className="sub-body">
        <h3 dir="auto">{item.title}</h3>
        <p className="sub-chips">
          <span>{siteName(item.site)}</span>
          <span>{item.kind === 'channel' ? t.subs.channel(watched.map((s) => t.collection.sections[s]).join(', ')) : t.subs.playlist}</span>
          <span>{presetSummary(item.preset, lang)}</span>
          {item.folder !== defaultFolder && (
            <span>
              <bdi>{folderName(item.folder)}</bdi>
            </span>
          )}
        </p>
        {item.error ? (
          <p className="row-meta" data-tone="error">
            {item.error.code === 'login_required'
              ? t.subs.loginNext
              : item.error.code === 'bot_check'
                // Takip kendi saatinde yine denetlenir; satırdaki "yeniden deneyin" sözü burada geçmez.
                ? [errorText(t, 'bot_check', item.site).what, t.subs.retryNext, connectable && t.botCheck.connect].filter(Boolean).join(' ')
                : `${t.errors[item.error.code].what} ${t.subs.retryNext}`}
          </p>
        ) : (
          <p className="sub-stats">
            <span>{item.checking ? t.subs.checking : item.lastCheckedAt ? t.subs.checked(formatAgo(item.lastCheckedAt, lang)) : t.subs.never}</span>
            <span>{t.subs.downloaded(item.downloadedCount)}</span>
          </p>
        )}
        {!!(item.filter || item.skippedCount) && <p className="row-meta"><span>{t.subs.skipped(item.skippedCount ?? 0)}</span></p>}
        <button type="button" className="text-button sub-filter-toggle" aria-expanded={!!draft} aria-label={`${t.subs.filter}: ${item.title}`} onClick={() => (draft ? closeFilter() : setDraft(filterForm(item.filter)))}>
          {t.subs.filter}
        </button>
        {actionError && <p className="row-meta" data-tone="error" role="alert">{t.subs.operationFailed}</p>}
      </div>
      <div className="sub-actions">
        {connectable && (
          <button type="button" className="button is-small is-outline" onClick={() => runLong(() => api().openSite(item.site as SiteId))}>
            {t.row.connectShort(siteName(item.site))}
          </button>
        )}
        <Switch checked={item.enabled} label={t.subs.enabled(item.title)} disabled={pending} onChange={(enabled) => void runAction(() => api().updateSubscription(item.id, { enabled }))} />
        <button type="button" className={`icon-button${item.checking ? ' spin' : ''}`} aria-label={`${t.subs.check}: ${item.title}`} data-tip={t.subs.check} aria-disabled={item.checking || undefined} onClick={() => !item.checking && runLong(() => api().checkSubscriptions(item.id))}>
          <RefreshCw size={17} aria-hidden />
        </button>
        <Menu className="icon-button" label={t.subs.options(item.title)} entries={entries}>
          <MoreHorizontal size={18} />
        </Menu>
      </div>
      {/* Süzgeç pencerede açılır: kart uzayıp ızgarada boşluk bırakmaz. Görünümün dışına çizilir, yoksa o da etkisizleşirdi. */}
      {draft && createPortal(
        <Dialog
          size="small"
          title={t.subs.filter}
          subtitle={item.title}
          onClose={closeFilter}
          footer={
            <>
              <button type="button" className="button" onClick={closeFilter}>{t.confirm.cancel}</button>
              <button type="submit" form={filterId} className="button is-primary" aria-disabled={pending || undefined}>{t.subs.saveFilter}</button>
            </>
          }
        >
          <form id={filterId} className="sub-filter" aria-label={`${t.subs.filter}: ${item.title}`} onSubmit={saveFilter}>
            <FilterFields value={draft} onChange={(next) => { setDraft(next); setBadDraft(false) }} />
            {badDraft && <p className="form-error" role="alert">{t.subs.filterInvalid}</p>}
            {actionError && <p className="form-error" role="alert">{t.subs.operationFailed}</p>}
          </form>
        </Dialog>,
        document.querySelector('.app') ?? document.body
      )}
    </li>
  )
}
