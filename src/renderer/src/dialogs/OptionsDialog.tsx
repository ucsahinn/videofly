import { useCallback, useEffect, useId, useState } from 'react'
import type { Clip, Preset, Quality, Result, VideoAnalysis, VideoOption } from '@shared/types'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { Thumb } from '../components/Thumb'
import { siteName, useLang, useT } from '../i18n'
import { schedule as scheduleWords } from '../i18n/schedule'
import { formatBytes, formatDuration } from '../lib/format'
import { originalLanguages } from '../lib/languages'
import { AUDIO_FORMATS, audioLabel, codecLabel } from '../lib/preset'
import { buttonText, clockText, MAX_LEAD, MIN_LEAD, timeProblem, toLocalInput, tomorrowMorning, tonight, whenTime, type When } from '../lib/schedule'
import { siteOfUrl } from '../lib/sites'
import { add, toast } from '../store/actions'
import { useStore, type Dialog as DialogState } from '../store/store'
import { AnalysisFailure } from './AnalysisFailure'
import { ClipRange } from './ClipRange'
import { LanguagePicker } from './LanguagePicker'
import { Tiles } from './Tiles'
import './tiles.css'
import './options.css'

type Request = Extract<DialogState, { type: 'options' }>
const close = () => useStore.setState({ dialog: null })
/** Vazgeçilince alandan alınan bağlantı yerine döner. */
const giveUp = (request: Request) =>
  useStore.setState((s) => ({ dialog: null, ...(request.typed && { field: [request.url, s.field].filter(Boolean).join(' ') }) }))

export function OptionsDialog({ request }: { request: Request }) {
  const t = useT()
  const [analysis, setAnalysis] = useState<VideoAnalysis | null>(null)
  const [error, setError] = useState<Extract<Result<never>, { ok: false }>['error'] | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    void api()
      .analyze(request.url)
      .then((result) => {
        if (!alive) return
        if (!result.ok) setError(result.error)
        else if (result.value.type === 'video') setAnalysis(result.value)
        else useStore.setState({ dialog: { type: 'collectionPreview', analysis: result.value } })
      })
      .catch(() => {
        if (alive) setError({ code: 'unknown', detail: '' })
      })
    return () => {
      alive = false
    }
  }, [request.url, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  if (analysis) return <Form key={analysis.url} analysis={analysis} request={request} />
  if (error) return <AnalysisFailure title={t.options.title} error={error} site={siteOfUrl(request.url)} onRetry={retry} onClose={() => giveUp(request)} />

  return (
    <Dialog
      title={t.options.title}
      size="large"
      onClose={() => giveUp(request)}
      footer={<button type="button" className="button" onClick={() => giveUp(request)}>{t.confirm.cancel}</button>}
    >
      {/* İskelet, gelecek biçimle aynı iki sütundadır: pencere sıçramaz. */}
      <div className="opt opt-loading" role="status">
        <div className="opt-video">
          <Thumb state="busy" />
          <p>{t.options.loading}</p>
        </div>
        <div className="opt-choices" aria-hidden>
          <i className="skeleton-line is-block" />
          <i className="skeleton-line" />
          <i className="skeleton-line is-block" />
          <i className="skeleton-line is-block" />
        </div>
      </div>
    </Dialog>
  )
}

/** "Ne zaman" seçiminin durumu; pencere açık durdukça geçerlilik saatle birlikte yenilenir. */
function useWhen(initial: When, initialAt?: number) {
  const [when, setWhen] = useState<When>(initial)
  const [custom, setCustom] = useState(() => toLocalInput(initialAt ?? Date.now() + 3_600_000))
  const [, setTick] = useState(0)
  useEffect(() => {
    if (when === 'now') return
    const timer = setInterval(() => setTick((n) => n + 1), 5000)
    return () => clearInterval(timer)
  }, [when])
  const now = Date.now()
  const at = whenTime(when, custom, now)
  const problem = when === 'now' ? null : timeProblem(at, now)
  return { when, setWhen, custom, setCustom, now, at, problem }
}

function WhenField({ state }: { state: ReturnType<typeof useWhen> }) {
  const lang = useLang()
  const words = scheduleWords[lang]
  const reason = useId()
  const { when, setWhen, custom, setCustom, now, problem } = state
  const label = (value: When) =>
    value === 'tonight' ? words.tonight(clockText(tonight(now), lang))
      : value === 'morning' ? words.morning(clockText(tomorrowMorning(now), lang))
        : words[value]
  return (
    <div className="opt-when">
      <Tiles name="when" legend={words.when} values={['now', 'tonight', 'morning', 'pick'] as const} value={when} label={label} onChange={setWhen} />
      {when === 'pick' && (
        <label className="opt-field">
          <span>{words.pickLabel}</span>
          <input
            type="datetime-local"
            className="input"
            value={custom}
            min={toLocalInput(now + MIN_LEAD + 59_999)}
            max={toLocalInput(now + MAX_LEAD)}
            aria-invalid={!!problem}
            aria-describedby={problem ? reason : undefined}
            onChange={(e) => setCustom(e.target.value)}
          />
        </label>
      )}
      {problem && <p id={reason} className="opt-problem" role="alert">{words.problems[problem]}</p>}
    </div>
  )
}

/** Bekleyen indirmelerin saatini değiştirir. */
export function ScheduleDialog({ ids, startAt, onClose }: { ids: string[]; startAt: number; onClose: () => void }) {
  const t = useT()
  const lang = useLang()
  const words = scheduleWords[lang]
  const state = useWhen('pick', startAt)
  const { when, at, now, problem, custom } = state
  const save = () => {
    // Pencere beklerken saat geçmiş olabilir: basıldığı anda yeniden hesaplanır.
    const time = whenTime(when, custom, Date.now())
    if (when !== 'now' && timeProblem(time, Date.now())) return
    onClose()
    void api().schedule(ids, time).catch(() => toast(words.failed))
  }
  return (
    <Dialog
      title={words.change}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={!!problem} onClick={save}>
            {when === 'now' ? words.startNow : at !== null && !problem ? buttonText(at, now, lang) : words.change}
          </button>
          {when !== 'now' && <p className="opt-keep">{words.keepOpen}</p>}
        </>
      }
    >
      <WhenField state={state} />
    </Dialog>
  )
}

function Form({ analysis, request }: { analysis: VideoAnalysis; request: Request }) {
  const t = useT()
  const lang = useLang()
  const settings = useStore((s) => s.settings)
  const [preset, setPreset] = useState<Preset>(request.preset ?? settings.preset)
  const [folder, setFolder] = useState(settings.folder)
  const [clip, setClip] = useState<Clip | null>(() => {
    // Araştır ekranından gelen an, videonun süresine sığdırılır.
    const total = Math.round(analysis.duration ?? 0)
    if (!request.clip || !total || analysis.isLive) return null
    const end = Math.min(total, request.clip.end)
    return { start: Math.max(0, Math.min(request.clip.start, end - 1)), end }
  })
  const [fileTitle, setFileTitle] = useState('')
  const time = useWhen('now')
  const words = scheduleWords[lang]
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
  const summary = chosenBytes ? [choice, sizeText(chosenBytes)].filter(Boolean).join(', ') : ''

  const originals = originalLanguages(analysis.subtitles)
  const offered = new Set(analysis.subtitles.map((s) => s.code))
  const subs = preset.subtitles
  const chosenSubs = subs.enabled ? subs.langs.filter((code) => offered.has(code)) : []
  const toggleSub = (code: string, on: boolean) => {
    const langs = on ? [...chosenSubs, code] : chosenSubs.filter((c) => c !== code)
    const auto = analysis.subtitles.some((s) => s.auto && langs.includes(s.code))
    set({ subtitles: { ...subs, langs, enabled: langs.length > 0, auto } })
  }
  const toggleDub = (code: string, on: boolean) => set({ audioLangs: on ? [...preset.audioLangs, code] : preset.audioLangs.filter((c) => c !== code) })

  const [submitting, setSubmitting] = useState(false)
  const submit = async () => {
    if (submitting) return
    // Pencere açık beklerken saat geçmiş olabilir: basıldığı anda yeniden hesaplanır.
    const startAt = whenTime(time.when, time.custom, Date.now())
    if (time.when !== 'now' && timeProblem(startAt, Date.now())) return
    setSubmitting(true)
    try {
      const result = await add({ text: analysis.url, preset, clip: clip ?? undefined, folder, allowDuplicate: request.again, startAt: startAt ?? undefined, fileTitle: fileTitle.trim() || undefined })
      if ((result.added.length || result.duplicates.length) && useStore.getState().dialog === request) close()
    } finally {
      setSubmitting(false)
    }
  }
  const changeFolder = async () => {
    try {
      const next = await api().pickFolder()
      if (next) setFolder(next)
    } catch {
      toast(t.subs.operationFailed)
    }
  }

  // Katlı bölümde neyin seçili olduğu kapalıyken de okunur.
  const extras = preset.kind === 'video' && [
    chosenSubs.length ? t.options.subCount(chosenSubs.length) : '',
    preset.audioLangs.length && analysis.audioTracks.length ? t.options.dubCount(preset.audioLangs.length) : '',
    preset.compat === 'universal' ? t.options.compatible : ''
  ].filter(Boolean).join(', ')

  return (
    <Dialog
      title={t.options.title}
      size="large"
      onClose={() => giveUp(request)}
      footer={
        <>
          <p className="dialog-note" aria-live="polite">{summary}</p>
          <button type="button" className="button" onClick={() => giveUp(request)}>{t.confirm.cancel}</button>
          <button type="button" className="button is-primary" disabled={submitting || !!time.problem} onClick={() => void submit()}>
            {time.at !== null && !time.problem ? buttonText(time.at, time.now, lang) : t.options.download}
          </button>
          {time.when !== 'now' && <p className="opt-keep">{words.keepOpen}</p>}
        </>
      }
    >
      <div className="opt">
        <div className="opt-video">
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

        <div className="opt-choices">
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
            <fieldset className="tiles opt-qualities">
              <legend>{t.options.quality}</legend>
              <div>
                {qualities.map(({ option, quality }, i) => (
                  <label key={option.height} className="tile">
                    <input type="radio" name="quality" checked={picked === i} onChange={() => set({ quality })} />
                    <span className="tile-face">
                      <strong>{heightLabel(option.height)}</strong>
                      <small>{[option.fps ? `${Math.round(option.fps)} fps` : '', option.hdr ? 'HDR' : '', codecLabel(option.codec)].filter(Boolean).join(', ')}</small>
                      {!!option.bytes && <small className="opt-size">{sizeText(option.bytes)}</small>}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <>
              <Tiles name="audio-format" legend={t.options.audioFormat} values={AUDIO_FORMATS} value={preset.audioFormat} label={(f) => audioLabel(f, lang)} onChange={(audioFormat) => set({ audioFormat })} />
              {!!analysis.audioBytes && <p className="hint">{sizeText(analysis.audioBytes)}</p>}
            </>
          )}

          {!!analysis.duration && !analysis.isLive && (
            <div className="opt-box">
              <label className="check is-flush">
                <input type="checkbox" checked={!!clip} onChange={(e) => setClip(e.target.checked ? { start: 0, end: Math.round(analysis.duration ?? 0) } : null)} />
                <span>{t.options.clip}</span>
              </label>
              {clip && <ClipRange duration={Math.round(analysis.duration)} clip={clip} onChange={setClip} />}
            </div>
          )}

          {preset.kind === 'video' && (
            <details className="opt-box opt-more">
              <summary>
                <span>{t.options.more}</span>
                {extras && <small>{extras}</small>}
              </summary>
              <div>
                <label className="check">
                  <input type="checkbox" checked={preset.compat === 'universal'} onChange={(e) => set({ compat: e.target.checked ? 'universal' : 'max' })} />
                  <span>{t.options.universal}</span>
                </label>
                {preset.compat === 'universal' && <p className="hint" role="status">{t.options.universalNote}</p>}
                {analysis.subtitles.length > 0 && (
                  <LanguagePicker title={t.options.subtitles} options={analysis.subtitles} selected={chosenSubs} onToggle={toggleSub} preferred={settings.preset.subtitles.langs} originals={originals} human />
                )}
                {analysis.audioTracks.length > 0 && (
                  <LanguagePicker title={t.options.dubs} options={analysis.audioTracks} selected={preset.audioLangs} onToggle={toggleDub} preferred={settings.preset.audioLangs} originals={originals} hint={t.options.dubsHint} />
                )}
              </div>
            </details>
          )}

          <div className="opt-folder">
            <span>
              {t.options.folder}
              <bdi>{folder}</bdi>
            </span>
            <button type="button" className="button is-small" onClick={() => void changeFolder()}>{t.options.change}</button>
          </div>

          <label className="opt-field">
            <span>{words.fileName}</span>
            <input type="text" className="input" dir="auto" maxLength={150} placeholder={analysis.title} value={fileTitle} onChange={(e) => setFileTitle(e.target.value)} />
          </label>

          <WhenField state={time} />
        </div>
      </div>
    </Dialog>
  )
}
