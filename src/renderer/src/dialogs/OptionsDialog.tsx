import { useEffect, useState } from 'react'
import type { Clip, LangOption, Preset, Quality, VideoAnalysis, VideoOption, ErrorCode } from '@shared/types'
import { api } from '../api'
import { Select, Switch } from '../components/controls'
import { Dialog } from '../components/Dialog'
import { Thumb } from '../components/Thumb'
import { siteName, useLang, useT } from '../i18n'
import { formatBytes, formatDuration } from '../lib/format'
import { AUDIO_FORMATS, audioLabel, codecLabel } from '../lib/preset'
import { add } from '../store/actions'
import { useStore, type Dialog as DialogState } from '../store/store'
import { ClipRange } from './ClipRange'

type Request = Extract<DialogState, { type: 'options' }>
const close = () => useStore.setState({ dialog: null })

export function OptionsDialog({ request }: { request: Request }) {
  const t = useT()
  const [analysis, setAnalysis] = useState<VideoAnalysis | null>(null)
  const [error, setError] = useState<ErrorCode | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    void api()
      .analyze(request.url)
      .then((result) => {
        if (!alive) return
        if (!result.ok) setError(result.error.code)
        else if (result.value.type === 'video') setAnalysis(result.value)
        else useStore.setState({ dialog: { type: 'collectionPreview', analysis: result.value } })
      })
    return () => {
      alive = false
    }
  }, [request.url, attempt])

  if (analysis) return <Form key={analysis.url} analysis={analysis} request={request} />

  return (
    <Dialog
      title={t.options.title}
      onClose={close}
      footer={
        <>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          {error && <button type="button" className="button is-primary" onClick={() => setAttempt((n) => n + 1)}>{t.row.retry}</button>}
        </>
      }
    >
      {error ? (
        <div className="dialog-message" role="alert">
          <p>{t.errors[error].what}</p>
          <p>{t.errors[error].next}</p>
        </div>
      ) : (
        <div className="options-hero is-loading" role="status">
          <Thumb state="busy" />
          <p>{t.options.loading}</p>
        </div>
      )}
    </Dialog>
  )
}

function Form({ analysis, request }: { analysis: VideoAnalysis; request: Request }) {
  const t = useT()
  const lang = useLang()
  const settings = useStore((s) => s.settings)
  const [preset, setPreset] = useState<Preset>(request.preset ?? settings.preset)
  const [folder, setFolder] = useState(settings.folder)
  const [clip, setClip] = useState<Clip | null>(null)
  const set = (patch: Partial<Preset>) => setPreset((p) => ({ ...p, ...patch }))

  const heights = analysis.videoOptions.filter((o, i, all) => all.findIndex((x) => x.height === o.height) === i)
  const qualities = heights.map((option, i): { option: VideoOption; quality: Quality } => ({ option, quality: i === 0 ? 'best' : option.height }))
  const wanted = preset.quality
  // Motorla aynı kural: seçimin altındaki (ya da eşit) en iyisi, yoksa üstündeki en küçüğü.
  const atOrBelow = wanted === 'best' ? 0 : qualities.findIndex((q) => q.option.height <= wanted)
  const picked = atOrBelow < 0 ? qualities.length - 1 : atOrBelow

  // Kesit seçiliyken boyutlar süreyle orantılı tahmin edilir.
  const duration = Math.round(analysis.duration ?? 0)
  const share = clip && duration ? (clip.end - clip.start) / duration : 1
  const sizeText = (bytes: number) => t.options.about(formatBytes(bytes * share, lang))
  const heightLabel = (height: number) => (height >= 4320 ? '8K' : height >= 2160 ? '4K' : `${height}p`)
  const chosen = qualities[picked]?.option
  // Uyumlu modda başka kodekli seçeneğin boyutu inecek dosyayı anlatmaz.
  const chosenBytes = preset.kind === 'audio' ? analysis.audioBytes : preset.compat === 'universal' && chosen?.codec !== 'h264' ? undefined : chosen?.bytes
  const choice = preset.kind === 'audio' ? audioLabel(preset.audioFormat, lang) : chosen && heightLabel(chosen.height)
  const summary = [choice, chosenBytes ? sizeText(chosenBytes) : ''].filter(Boolean).join(', ')

  const offered = new Set(analysis.subtitles.map((s) => s.code))
  const subs = preset.subtitles
  const chosenSubs = subs.enabled ? subs.langs.filter((code) => offered.has(code)) : []
  const toggleSub = (code: string, on: boolean) => {
    const langs = on ? [...chosenSubs, code] : chosenSubs.filter((c) => c !== code)
    const auto = analysis.subtitles.some((s) => s.auto && langs.includes(s.code))
    set({ subtitles: { ...subs, langs, enabled: langs.length > 0, auto } })
  }
  const toggleDub = (code: string, on: boolean) => set({ audioLangs: on ? [...preset.audioLangs, code] : preset.audioLangs.filter((c) => c !== code) })

  const submit = () => {
    close()
    void add({ text: analysis.url, preset, clip: clip ?? undefined, folder, allowDuplicate: request.again })
  }
  const changeFolder = async () => {
    const next = await api().pickFolder()
    if (next) setFolder(next)
  }

  const chips = (title: string, options: LangOption[], selected: string[], toggle: (code: string, on: boolean) => void) => (
    <fieldset className="chips">
      <legend>{title}</legend>
      {options.map((option) => (
        <label key={option.code} className="chip">
          <input type="checkbox" checked={selected.includes(option.code)} onChange={(event) => toggle(option.code, event.target.checked)} />
          <span>
            {option.name}
            {option.auto && <small> {t.options.auto}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  )

  return (
    <Dialog
      title={t.options.title}
      size="large"
      onClose={close}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">{summary}</p>
          <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" onClick={submit}>{t.options.download}</button>
        </>
      }
    >
      <div className="options-hero">
        <Thumb src={analysis.thumb} state="done" range={clip && duration ? [clip.start / duration, clip.end / duration] : undefined}>
          {analysis.duration !== undefined && <span className="thumb-time">{formatDuration(analysis.duration)}</span>}
        </Thumb>
        <div>
          <h3 dir="auto">{analysis.title}</h3>
          <p className="row-meta">
            {analysis.author && <span>{analysis.author}</span>}
            <span>{siteName(analysis.site)}</span>
          </p>
          {analysis.isLive && <p className="hint">{t.options.live}</p>}
          {analysis.listUrl && (
            <p className="hint">
              {t.options.partOfList}{' '}
              <button type="button" className="text-button is-accent" onClick={() => useStore.setState({ dialog: { type: 'options', url: analysis.listUrl ?? analysis.url } })}>
                {t.options.showList}
              </button>
            </p>
          )}
        </div>
      </div>

      <div className="options-columns">
        <div>
          <fieldset className="segmented">
            <legend className="sr-only">{t.options.kind}</legend>
            {(['video', 'audio'] as const).map((kind) => (
              <label key={kind}>
                <input type="radio" name="kind" checked={preset.kind === kind} onChange={() => set({ kind })} />
                <span>{t.options[kind]}</span>
              </label>
            ))}
          </fieldset>

          {preset.kind === 'video' ? (
            <>
              <fieldset className="qualities">
                <legend>{t.options.quality}</legend>
                {qualities.map(({ option, quality }, i) => (
                  <label key={option.height}>
                    <input type="radio" name="quality" checked={picked === i} onChange={() => set({ quality })} />
                    <strong>{heightLabel(option.height)}</strong>
                    <span>{[option.fps ? `${Math.round(option.fps)} fps` : '', option.hdr ? 'HDR' : '', codecLabel(option.codec)].filter(Boolean).join(', ')}</span>
                    <span>{option.bytes ? sizeText(option.bytes) : ''}</span>
                  </label>
                ))}
              </fieldset>
              <label className="check">
                <input type="checkbox" checked={preset.compat === 'universal'} onChange={(e) => set({ compat: e.target.checked ? 'universal' : 'max' })} />
                <span>{t.options.universal}</span>
              </label>
              {preset.compat === 'universal' && <p className="hint check-note" role="status">{t.options.universalNote}</p>}
            </>
          ) : (
            <div className="field-line">
              <span>{t.options.audioFormat}</span>
              <Select label={t.options.audioFormat} value={preset.audioFormat} options={AUDIO_FORMATS.map((f) => ({ value: f, label: audioLabel(f, lang) }))} onChange={(audioFormat) => set({ audioFormat })} />
              {!!analysis.audioBytes && <span className="hint">{sizeText(analysis.audioBytes)}</span>}
            </div>
          )}
        </div>

        <div>
          {!!analysis.duration && !analysis.isLive && (
            <div>
              <div className="field-line is-spread">
                <span>{t.options.clip}</span>
                <Switch label={t.options.clip} checked={!!clip} onChange={(on) => setClip(on ? { start: 0, end: Math.round(analysis.duration ?? 0) } : null)} />
              </div>
              {clip && <ClipRange duration={Math.round(analysis.duration)} clip={clip} onChange={setClip} />}
            </div>
          )}
          {preset.kind === 'video' && analysis.subtitles.length > 0 && chips(t.options.subtitles, analysis.subtitles, chosenSubs, toggleSub)}
          {preset.kind === 'video' && analysis.audioTracks.length > 0 && (
            <div>
              {chips(t.options.dubs, analysis.audioTracks, preset.audioLangs, toggleDub)}
              <p className="hint">{t.options.dubsHint}</p>
            </div>
          )}
          <div className="field-line is-spread">
            <span className="folder-line">
              {t.options.folder}
              <bdi>{folder}</bdi>
            </span>
            <button type="button" className="button is-small" onClick={() => void changeFolder()}>{t.options.change}</button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
