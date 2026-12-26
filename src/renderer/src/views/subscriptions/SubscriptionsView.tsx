import { FolderOpen, MoreHorizontal, RefreshCw, UserMinus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { ErrorCode, Preset, SiteId, Subscription } from '@shared/types'
import { api } from '../../api'
import { IconButton, Select, Switch } from '../../components/controls'
import { Menu, type MenuEntry } from '../../components/Menu'
import { Thumb } from '../../components/Thumb'
import { siteName, useLang, useT } from '../../i18n'
import { folderName, formatAgo } from '../../lib/format'
import { extractLinks } from '../../lib/links'
import { AUDIO_FORMATS, audioLabel, presetSummary, qualityChoices, qualityLabel } from '../../lib/preset'
import { CONNECTABLE } from '../../lib/sites'
import { useStore } from '../../store/store'

export function SubscriptionsView() {
  const t = useT()
  const items = useStore((s) => s.subscriptions)
  const [url, setUrl] = useState('')
  const [latest, setLatest] = useState(3)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<ErrorCode | 'invalid' | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const [link] = extractLinks(url)
    if (!link) return setError('invalid')
    setAdding(true)
    setError(null)
    const result = await api().subscribe({ url: link, downloadLatest: latest })
    setAdding(false)
    if (result.ok) setUrl('')
    else setError(result.error.code)
  }

  return (
    <main className="view">
      <div className="scroller">
        <div className="column page">
          <header className="page-head">
            <div>
              <h1>{t.subs.title}</h1>
              <p>{t.subs.intro}</p>
            </div>
            {items.length > 1 && (
              <button type="button" className="text-button" onClick={() => void api().checkSubscriptions()}>
                <RefreshCw size={15} aria-hidden /> {t.subs.checkAll}
              </button>
            )}
          </header>

          <form className="follow-form" onSubmit={(event) => void submit(event)}>
            <input
              id="follow-field"
              className="input"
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
              }}
            />
            <Select
              label={t.subs.latest}
              value={latest}
              onChange={setLatest}
              options={[0, 1, 3, 5, 10].map((n) => ({ value: n, label: n ? t.subs.latestN(n) : t.subs.latestNone }))}
            />
            <button type="submit" className="button is-primary" disabled={adding}>
              {adding ? t.subs.adding : t.subs.add}
            </button>
          </form>
          {error && (
            <p id="follow-error" className="form-error" role="alert">
              {error === 'invalid' ? t.subs.invalid : `${t.errors[error].what} ${t.errors[error].next}`}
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
              <h2>{t.subs.emptyTitle}</h2>
              <p>{t.subs.emptyBody}</p>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}

function Row({ item }: { item: Subscription }) {
  const t = useT()
  const lang = useLang()
  const defaultFolder = useStore((s) => s.settings.folder)
  const needsLogin = item.error?.code === 'login_required'
  const setPreset = (patch: Partial<Preset>) => void api().updateSubscription(item.id, { preset: { ...item.preset, ...patch } })
  const changeFolder = async () => {
    const folder = await api().pickFolder()
    if (folder) await api().updateSubscription(item.id, { folder })
  }
  const unfollow = () =>
    useStore.setState({
      dialog: { type: 'confirm', title: t.confirm.unfollowTitle, body: t.confirm.unfollowBody(item.title), action: t.confirm.unfollowOk, run: () => void api().unsubscribe(item.id) }
    })

  const choices: MenuEntry[] =
    item.preset.kind === 'video'
      ? qualityChoices(item.preset.quality).map((quality) => ({ type: 'item', role: 'radio', label: qualityLabel(quality, lang), checked: item.preset.quality === quality, onSelect: () => setPreset({ quality }) }))
      : AUDIO_FORMATS.map((audioFormat) => ({ type: 'item', role: 'radio', label: audioLabel(audioFormat, lang), checked: item.preset.audioFormat === audioFormat, onSelect: () => setPreset({ audioFormat }) }))

  const entries: MenuEntry[] = [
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
    <li className="sub" data-off={!item.enabled || undefined}>
      <Thumb src={item.thumb} state="done" audio={item.preset.kind === 'audio'} />
      <div className="sub-body">
        <h3 dir="auto">{item.title}</h3>
        <p className="row-meta">
          <span>{siteName(item.site)}</span>
          <span>{presetSummary(item.preset, lang)}</span>
          {item.folder !== defaultFolder && (
            <span>
              <bdi>{folderName(item.folder)}</bdi>
            </span>
          )}
        </p>
        {item.error ? (
          <p className="row-meta" data-tone="error">
            {needsLogin ? t.subs.loginNext : `${t.errors[item.error.code].what} ${t.subs.retryNext}`}
          </p>
        ) : (
          <p className="row-meta">
            <span>{item.checking ? t.subs.checking : item.lastCheckedAt ? t.subs.checked(formatAgo(item.lastCheckedAt, lang)) : t.subs.never}</span>
            <span>{t.subs.downloaded(item.downloadedCount)}</span>
          </p>
        )}
      </div>
      <div className="sub-actions">
        {needsLogin && CONNECTABLE.includes(item.site) && (
          <button type="button" className="button is-small is-outline" onClick={() => void api().openSite(item.site as SiteId)}>
            {t.row.connectShort(siteName(item.site))}
          </button>
        )}
        <Switch checked={item.enabled} label={t.subs.enabled(item.title)} onChange={(enabled) => void api().updateSubscription(item.id, { enabled })} />
        <span className={item.checking ? 'spin' : undefined}>
          <IconButton label={t.subs.check} onClick={() => void api().checkSubscriptions(item.id)}>
            <RefreshCw size={17} />
          </IconButton>
        </span>
        <Menu className="icon-button" label={t.subs.options(item.title)} entries={entries}>
          <MoreHorizontal size={18} />
        </Menu>
      </div>
    </li>
  )
}
