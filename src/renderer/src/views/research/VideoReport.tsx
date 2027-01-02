import { LineChart } from './LineChart'
import { Copy, Download, ExternalLink, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { averagePerHour, engagement, peaks, toSrt } from '@shared/insights'
import type { Clip, ErrorCode, ResearchComment, Result, Transcript, VideoResearch } from '@shared/types'
import { api } from '../../api'
import { Menu } from '../../components/Menu'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { chapterDraft, chapterProblem, chapterText, commentRepeats, videoAudit, withPhrase } from '../../lib/analysis'
import { ideaFrom } from '../../lib/discover'
import { barShares, perThousand } from '../../lib/reports'
import { recoverFocus } from '../../lib/focus'
import { formatDuration, formatNumber } from '../../lib/format'
import { clipAt, compact, csvText, filterComments, multipleNumber, opening, percent, promptText, commentAuthors, jsonText, randomIndex, sameChannel, searchLines, type CommentFilter, fileName, transcriptText, recall, remember, running, track } from '../../lib/research'
import { hook, paceSeries, promo, similarQuery, wordsPerMinute } from '../../lib/insights'
import { add, toast } from '../../store/actions'
import { copyText, runResearch, saveFile, unwatchChannel, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'
import { Findings } from './Audit'
import { ClipIdeas } from './ClipIdeas'
import { Failed } from './Failed'
import { Heatmap } from './Heatmap'
import { AgeRank, Explain, Multiple, SaveIdea } from './parts'
import { Stats, type Stat } from './Stats'
import { TitleTrial } from './TitleTrial'
import { ViewPanel, ViewSwitch } from './ViewSwitch'
import { ViewLine, Visibility } from './Visibility'
import './video.css'
import './works.css'

/** İstek üzerine gelen ek bilgi: döküm ve yorumlar. */
type Lazy<T> = { status: 'idle' | 'loading' } | { status: 'done'; value: T } | { status: 'error'; code: ErrorCode }

function useLazy<T>(report: object, name: string, load: () => Promise<Result<T>>) {
  const pending = () => running(report, name).get('') as Promise<Result<T>> | undefined
  const [state, setState] = useState<Lazy<T>>(() => (pending() ? { status: 'loading' } : recall<Lazy<T>>(report, name) ?? { status: 'idle' }))
  const show = (result: Result<T>) => setState(result.ok ? { status: 'done', value: result.value } : { status: 'error', code: result.error.code })
  useEffect(() => {
    // Ekrandan ayrılıp dönülünce süren isteğin yanıtı da gelsin.
    void pending()?.then(show)
  }, [report, name])
  const fetch = async (): Promise<Result<T>> => {
    if (state.status === 'done') return { ok: true, value: state.value }
    const running = pending()
    if (running) return running
    setState({ status: 'loading' })
    recoverFocus()
    const result = await track(report, name, '', async () => {
      const result = await load().catch((): Result<T> => ({ ok: false, error: { code: 'unknown', detail: '' } }))
      // Yalnız alınan yanıt saklanır: hata bir sonraki gelişte kendiliğinden geri gelmez.
      if (result.ok) remember(report, name, { status: 'done', value: result.value })
      return result
    })
    show(result)
    recoverFocus()
    return result
  }
  return { state, fetch }
}

const VIEWS = ['moments', 'transcript', 'comments', 'tags', 'audit', 'rank', 'title'] as const
type View = (typeof VIEWS)[number]

const cut = (url: string, clip: Clip) => useStore.setState({ dialog: { type: 'options', url, clip, again: true } })

export function VideoReport({ data }: { data: VideoResearch }) {
  const t = useT()
  const lang = useLang()
  const watched = useStore((s) => s.watched.find((w) => !!data.channelUrl && sameChannel(w.url, data.channelUrl)))
  const transcript = useLazy<Transcript | null>(data, 'transcript', () => api().researchTranscript(data.url))
  const comments = useLazy<ResearchComment[]>(data, 'comments', () => api().researchComments(data.url))
  const [copying, setCopying] = useState(false)
  const [view, setView] = useState<View>('moments')
  // "Listede dene" başka yerden gelir: deneme görünümü açılmalı.
  const trial = useStore((s) => !!(s.trialCover || s.trialTitle))
  useEffect(() => {
    if (trial) setView('title')
  }, [trial])

  const ranked = watched?.videos.find((v) => v.url === data.url)?.ageRank
  const perHour = averagePerHour(data.views, data.publishedAt, Date.now())
  const ratio = engagement(data)
  const n = (value: number) => formatNumber(value, lang)
  const numbers = [
    data.multiple !== undefined && data.channelMedian !== undefined && t.research.versus(multipleNumber(data.multiple, lang), compact(data.channelMedian, lang)),
    data.views !== undefined && t.research.views(n(data.views)),
    perHour !== undefined && t.research.perHour(n(Math.round(perHour))),
    ratio !== undefined && t.research.engagement(percent(ratio, lang)),
    data.likes !== undefined && t.research.likes(n(data.likes)),
    data.likes !== undefined && !!data.views && t.research.likesPerThousand(formatNumber((data.likes * 1000) / data.views, lang, 1)),
    data.comments !== undefined && t.research.commentCount(n(data.comments)),
    data.comments !== undefined && !!data.views && t.research.commentsPerThousand(formatNumber((data.comments * 1000) / data.views, lang, 1)),
    data.followers !== undefined && t.research.followers(compact(data.followers, lang)),
    data.publishedAt !== undefined && t.research.published(new Date(data.publishedAt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' }))
  ].filter((s): s is string => !!s)
  const moments = peaks(data.heatmap)
  const captions = transcript.state.status === 'done' ? !!transcript.state.value?.lines.length : undefined
  const similar = similarQuery(data.title, data.tags, data.author, lang)
  const [queued, setQueued] = useState<Record<string, boolean>>({})
  const range = (m: Clip): Clip => ({ start: Math.floor(m.start), end: Math.min(Math.ceil(m.end), Math.ceil(data.duration ?? m.end)) })

  // Kesit açık bir istektir: aynı videonun başka kesiti "zaten listede" sayılmaz.
  const queue = async (key: string | string[], clips: Clip[], vertical: boolean, video = vertical) => {
    const keys = [key].flat()
    if (keys.some((k) => queued[k])) return
    const mark = (list: string[], on: boolean) => setQueued((q) => ({ ...q, ...Object.fromEntries(list.map((k) => [k, on])) }))
    mark(keys, true)
    let count = 0
    const failed: string[] = []
    for (const [i, clip] of clips.entries()) {
      const result = await add({
        text: data.url,
        clip: range(clip),
        allowDuplicate: true,
        ...(video && { preset: { ...useStore.getState().settings.preset, kind: 'video' as const } }),
        ...(vertical && {
          then: { output: 'mp4' as const, vertical: { mode: 'blur' as const, position: 0.5 }, burnSubtitles: true, transcribe: true, loudness: true }
        })
      })
      count += result.added.length
      // Anahtar kesit başınaysa yalnız eklenemeyen yeniden denenebilir.
      if (!result.added.length && keys.length === clips.length) failed.push(keys[i]!)
    }
    if (count) toast(vertical ? t.research.verticalQueued : t.research.momentsQueued(count))
    if (count < clips.length) mark(keys.length === clips.length ? failed : keys, false)
  }

  const copyPrompt = async () => {
    if (copying) return
    setCopying(true)
    const result = await transcript.fetch()
    const lines = result.ok ? (result.value?.lines ?? null) : null
    await copyText(promptText(data, numbers, lines, t.research.prompt), lines ? t.research.promptCopied : t.research.promptCopiedBare)
    setCopying(false)
  }

  const r = t.research.report
  const likeRate = perThousand(data.likes, data.views)
  const commentRate = perThousand(data.comments, data.views)
  const stats: Stat[] = [
    { name: r.views, value: data.views === undefined ? undefined : n(data.views) },
    { name: r.perHour, value: perHour === undefined ? undefined : n(Math.round(perHour)) },
    { name: r.engagement, value: ratio === undefined ? undefined : percent(ratio, lang) },
    { name: r.likes, value: data.likes === undefined ? undefined : n(data.likes), note: likeRate === undefined ? undefined : r.perThousand(formatNumber(likeRate, lang, 1)) },
    { name: r.comments, value: data.comments === undefined ? undefined : n(data.comments), note: commentRate === undefined ? undefined : r.perThousand(formatNumber(commentRate, lang, 1)) },
    { name: r.followers, value: data.followers === undefined ? undefined : compact(data.followers, lang) }
  ]
  const published = data.publishedAt === undefined ? undefined : new Date(data.publishedAt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })
  const shares = barShares(data.views, data.channelMedian)
  const bars = shares && [
    { key: 'video', name: r.thisVideo, share: shares.video, value: data.views! },
    { key: 'median', name: r.channelMedian, share: shares.median, value: data.channelMedian! }
  ]
  const found = videoAudit(data, captions)
  const audit = t.research.audit

  return (
    <article className="report">
      <div className="video-report-top">
        <div className="video-hero">
          <Thumb src={data.thumb} state="done">
            {data.duration !== undefined && <span className="thumb-time">{formatDuration(data.duration)}</span>}
          </Thumb>
          <div className="video-head">
            <h2 tabIndex={-1} dir="auto">{data.title}</h2>
            {data.author && (
              <p>
                {data.channelUrl ? (
                  <button type="button" className="link" onClick={() => void runResearch(data.channelUrl!, true)}><bdi>{data.author}</bdi></button>
                ) : (
                  <bdi>{data.author}</bdi>
                )}
                {published && <span className="hint"> {published}</span>}
              </p>
            )}
            <Multiple value={data.multiple} />
            {ranked && <p><AgeRank value={ranked} /></p>}
            {bars && (
              <dl className="median-bars">
                {bars.map((bar) => (
                  <div key={bar.key} data-bar={bar.key}>
                    <dt>{bar.name}</dt>
                    <dd className="median-track" aria-hidden><span style={{ width: `${bar.share * 100}%` }} /></dd>
                    <dd>{compact(bar.value, lang)}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="research-actions">
              <button type="button" className="button is-primary" onClick={() => useStore.setState({ dialog: { type: 'options', url: data.url } })}>{t.search.get}</button>
              <SaveIdea video={ideaFrom(data)} className="button" />
              <button type="button" className="button" aria-disabled={copying || undefined} onClick={() => void copyPrompt()}>
                <Copy size={15} aria-hidden /> {t.research.copyPrompt}
              </button>
              {similar && (
                <button type="button" className="text-button" title={similar} onClick={() => void runResearch(similar, true)}>
                  <Search size={15} aria-hidden /> {t.research.similar}
                </button>
              )}
              {data.thumbUrl && (
                <button type="button" className="text-button" onClick={() => void api().openExternal(data.thumbUrl!)}>
                  <ExternalLink size={15} aria-hidden /> {t.research.cover}
                </button>
              )}
              {data.channelUrl && (watched ? (
                <button type="button" className="text-button" onClick={() => unwatchChannel(watched.id, watched.title)}>{t.research.unwatch}</button>
              ) : (
                <button type="button" className="text-button" onClick={() => void watchChannel(data.channelUrl!)}>{t.research.watch}</button>
              ))}
            </div>
            <p className="hint">{t.research.promptNote}</p>
          </div>
        </div>
      </div>
      <Stats items={stats} />
      {data.partial && (
        <div className="research-failure">
          <p role="status">{t.research.partial}</p>
          <button type="button" className="button is-small" onClick={() => void runResearch(data.url, 'keep')}>{t.update.retry}</button>
        </div>
      )}
      {data.multiple !== undefined && <Explain />}

      {watched && <ViewLine url={data.url} />}

      <ViewSwitch<View> label={r.switch} views={VIEWS.map((key) => ({ key, name: r.viewNames[key] }))} value={view} onChange={setView} />

      <ViewPanel shown={view === 'moments'}>
      <section aria-labelledby="replay-heading">
        <h3 id="replay-heading" className="sr-only">{t.research.replay}</h3>
        {data.heatmap.length ? (
          <>
            <Heatmap data={data} moments={moments} />
            {moments.length ? (
              <>
              <button type="button" className="button is-small moments-all" aria-disabled={queued.all || undefined} onClick={() => void queue('all', moments, false)}>
                {queued.all ? t.search.added : t.research.getAllMoments}
              </button>
              <ul className="moments">
                {moments.map((m) => {
                  const label = `${formatDuration(m.start)} - ${formatDuration(m.end)}`
                  const chapter = data.chapters.filter((c) => c.start <= (m.start + m.end) / 2).at(-1)
                  return (
                    <li key={m.start}>
                      <span>{label}</span>
                      {chapter && <span className="hint" dir="auto">{chapter.title}</span>}
                      <span className="moment-actions">
                        <button type="button" className="button is-small" aria-label={`${t.research.cutMoment}: ${label}`} onClick={() => cut(data.url, { start: m.start, end: m.end })}>
                          {t.research.cutMoment}
                        </button>
                        <button type="button" className="button is-small" aria-label={`${queued[m.start] ? t.search.added : t.research.cutVertical}: ${label}`} aria-disabled={queued[m.start] || undefined} onClick={() => void queue(String(m.start), [m], true)}>
                          {queued[m.start] ? t.search.added : t.research.cutVertical}
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ul>
              </>
            ) : (
              <p className="hint">{t.research.noPeaks}</p>
            )}
          </>
        ) : (
          <p className="hint">{data.partial ? t.research.replayUnknown : t.research.noReplay}</p>
        )}
      </section>
      <ClipIdeas data={data} transcript={transcript} queued={queued} onCut={(keys, clips, vertical) => queue(keys, clips, vertical, true)} />
      </ViewPanel>

      <ViewPanel shown={view === 'transcript'}>
        <TranscriptSection data={data} transcript={transcript} />
      </ViewPanel>
      <ViewPanel shown={view === 'comments'}>
        <CommentSection title={data.title} comments={comments} />
      </ViewPanel>

      <ViewPanel shown={view === 'tags'}>
        {data.tags.length > 0 && (
          <section aria-labelledby="tags-heading">
            <div className="section-head">
              <h3 id="tags-heading">{t.research.tags}</h3>
              <button type="button" className="text-button" onClick={() => void copyText(data.tags.join(', '), t.row.copied)}>
                <Copy size={15} aria-hidden /> {t.research.copyTags}
              </button>
            </div>
            <p className="tags" dir="auto">{data.tags.join(', ')}</p>
          </section>
        )}
        {data.description && (
          <section aria-labelledby="description-heading">
            <h3 id="description-heading">{t.research.description}</h3>
            <p className="description" dir="auto">{data.description}</p>
          </section>
        )}
        {!data.tags.length && !data.description && <p className="nothing">{data.partial ? r.tagsUnknown : r.noTags}</p>}
        {(data.description || !data.partial) && <PromoSection description={data.description} />}
      </ViewPanel>

      <ViewPanel shown={view === 'audit'}>
        <section aria-labelledby="audit-heading">
          <h3 id="audit-heading" className="sr-only">{audit.title}</h3>
          <p className="hint">{audit.note}</p>
          <Findings items={found.map((id) => ({ id, fact: audit[id].fact, action: audit[id].action }))} />
          {captions === undefined && <p className="hint">{audit.captionsUnknown}</p>}
        </section>
      </ViewPanel>

      <ViewPanel shown={view === 'rank'}>
        <Visibility data={data} />
      </ViewPanel>
      <ViewPanel shown={view === 'title'}>
        <TitleTrial current={data} flat />
      </ViewPanel>
    </article>
  )
}

function PromoSection({ description }: { description: string }) {
  const t = useT()
  const found = promo(description)
  const p = t.research.promo
  const empty = !found.links.length && !found.codes.length && !found.sponsors.length
  return (
    <section aria-labelledby="promo-heading">
      <h3 id="promo-heading">{p.title}</h3>
      {empty ? (
        <p className="hint">{p.none}</p>
      ) : (
        <>
          <p className="hint">{p.note}</p>
          {found.codes.length > 0 && (
            <>
              <h4>{p.codes}</h4>
              <ul className="traces">
                {found.codes.map(({ code, line }) => (
                  <li key={code}>
                    <strong dir="auto">{code}</strong>
                    <q dir="auto">{line}</q>
                  </li>
                ))}
              </ul>
            </>
          )}
          {found.sponsors.length > 0 && (
            <>
              <h4>{p.sponsors}</h4>
              <ul className="traces">
                {found.sponsors.map((line) => (
                  <li key={line}><q dir="auto">{line}</q></li>
                ))}
              </ul>
            </>
          )}
          {found.links.length > 0 && (
            <>
              <h4>{p.links}</h4>
              <ul className="traces">
                {found.links.map(({ domain, count, line }) => (
                  <li key={domain}>
                    <strong>{domain}</strong>
                    {count > 1 && <span className="hint">{p.count(count)}</span>}
                    <q dir="auto">{line}</q>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}

function TranscriptSection({ data, transcript }: { data: VideoResearch; transcript: ReturnType<typeof useLazy<Transcript | null>> }) {
  const t = useT()
  const lang = useLang()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const { state, fetch } = transcript
  const value = state.status === 'done' ? state.value : null
  const lines = value ? (query.trim() ? searchLines(value.lines, query) : all ? value.lines : opening(value.lines)) : []

  const pace = value ? wordsPerMinute(value.lines, data.duration) : undefined
  const first = value ? hook(value.lines) : ''
  const series = value?.lines.length ? paceSeries(value.lines, data.duration) : undefined

  return (
    <section aria-labelledby="transcript-heading">
      <h3 id="transcript-heading">{t.research.transcript}</h3>
      {state.status === 'idle' && <button type="button" className="button is-small" onClick={() => void fetch()}>{t.research.getTranscript}</button>}
      {state.status === 'loading' && <p className="hint" role="status">{t.research.loadingTranscript}</p>}
      {state.status === 'error' && <Failed code={state.code} retry={() => void fetch()} />}
      {state.status === 'done' && !value?.lines.length && <p className="hint" role="status">{t.research.noTranscript}</p>}
      {!!value?.lines.length && (
        <>
          {value.auto && <p className="hint">{t.research.autoTranscript}</p>}
          <div className="two-sides">
            <div>
              <input className="input research-search" type="search" value={query} aria-label={t.research.searchTranscript} placeholder={t.research.searchTranscript} onChange={(e) => setQuery(e.target.value)} />
              {!query.trim() && !all && <h4>{t.research.opening}</h4>}
              {query.trim() && <p className="hint" role="status">{t.research.matches(lines.length)}</p>}
              <ol className="lines">
                {lines.map((line, i) => (
                  <li key={`${line.start}-${i}`}>
                    <button type="button" className="link" title={t.research.cutFrom} aria-label={`${t.research.cutFrom}: ${formatDuration(line.start)}`} onClick={() => cut(data.url, clipAt(line.start, data.duration))}>
                      {formatDuration(line.start)}
                    </button>
                    <span dir="auto">{line.text}</span>
                  </li>
                ))}
              </ol>
              {!query.trim() && value.lines.length > opening(value.lines).length && (
                <button type="button" className="text-button is-accent" aria-expanded={all} onClick={() => setAll(!all)}>
                  {all ? t.research.onlyOpening : t.research.allTranscript}
                </button>
              )}
            </div>
            <div className="side-facts">
              {pace !== undefined && <p>{t.research.pace(formatNumber(pace, lang))}</p>}
              {series && (
                <>
                  <h4>{t.research.paceTitle}</h4>
                  <div className="panel"><LineChart values={series.values} label={t.research.paceChart} from={formatDuration(0)} to={formatDuration(series.end)} at={(i) => formatDuration((i * series.end) / series.values.length)} format={(value) => formatNumber(value, lang)} /></div>
                  <p className="hint">{t.research.paceRange(Math.min(...series.values), Math.max(...series.values))}</p>
                </>
              )}
              {first && (
                <>
                  <div className="section-head">
                    <h4>{t.research.hook}</h4>
                    <button type="button" className="text-button" onClick={() => void copyText(first, t.research.hookCopied)}>
                      <Copy size={15} aria-hidden /> {t.research.copyHook}
                    </button>
                  </div>
                  <p className="hint">{t.research.hookNote}</p>
                  <p className="hook" dir="auto">{first}</p>
                </>
              )}
              <div className="research-actions">
                <button type="button" className="button is-small" onClick={() => void saveFile(fileName(data.title, 'txt'), transcriptText(value.lines), t.research.fileSaved)}>{t.research.saveTxt}</button>
                <button type="button" className="button is-small" onClick={() => void saveFile(fileName(data.title, 'srt'), toSrt(value.lines), t.research.fileSaved)}>{t.research.saveSrt}</button>
              </div>
              <Chapters data={data} lines={value.lines} />
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function Chapters({ data, lines }: { data: VideoResearch; lines: Transcript['lines'] }) {
  const t = useT()
  const w = t.research.chapters
  const [draft] = useState(() => chapterDraft(lines, data.duration, w.intro))
  const [text, setText] = useState(() => (draft ? chapterText(draft) : ''))
  const problem = chapterProblem(text, data.duration)
  return (
    <details className="explain disclosure">
      <summary>{w.title}</summary>
      {draft ? (
        <>
          <p>{w.note}</p>
          <textarea className="input chapter-draft" rows={Math.min(12, draft.length + 1)} value={text} aria-label={w.title} onChange={(e) => setText(e.target.value)} />
          {problem && <p role="status">{w.problems[problem]}</p>}
          <button type="button" className="button is-small" onClick={() => void copyText(text, w.copied)}>
            <Copy size={15} aria-hidden /> {w.copy}
          </button>
        </>
      ) : (
        <p>{w.none}</p>
      )}
    </details>
  )
}

function CommentSection({ title, comments }: { title: string; comments: ReturnType<typeof useLazy<ResearchComment[]>> }) {
  const t = useT()
  const lang = useLang()
  const [filter, setFilter] = useState<CommentFilter>('all')
  const [phrase, setPhrase] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const { state, fetch } = comments
  const filtered = state.status === 'done' ? filterComments(state.value, filter) : []
  const shown = phrase ? withPhrase(filtered, phrase) : filtered
  const repeats = state.status === 'done' ? commentRepeats(state.value, lang) : []
  const questions = state.status === 'done' ? filterComments(state.value, 'questions').length : 0
  const authors = state.status === 'done' ? commentAuthors(state.value) : []
  const pick = () => setPicked(authors[randomIndex(authors.length)])
  const json = () => void saveFile(fileName(title, 'json'), jsonText(shown), t.research.jsonSaved)
  const csv = () => {
    const rows = shown.map((c) => [c.text, c.author ?? '', String(c.likes), c.byOwner ? t.research.yes : ''])
    void saveFile(fileName(title), csvText(t.research.commentHeaders, rows, lang), t.research.csvSaved)
  }

  return (
    <section aria-labelledby="comments-heading">
      <h3 id="comments-heading">{t.research.comments}</h3>
      {state.status === 'idle' && <button type="button" className="button is-small" onClick={() => void fetch()}>{t.research.getComments}</button>}
      {state.status === 'loading' && <p className="hint" role="status">{t.research.loadingComments}</p>}
      {state.status === 'error' && <Failed code={state.code} retry={() => void fetch()} />}
      {state.status === 'done' && (
        <>
          <div className="comment-tools">
            <fieldset className="segmented comment-filter">
              <legend className="sr-only">{t.list.filter}</legend>
              {(['all', 'questions', 'likes'] as const).map((id) => (
                <label key={id}>
                  <input type="radio" name="comment-filter" checked={filter === id} onChange={() => setFilter(id)} />
                  <span>{t.research.commentFilters[id]}</span>
                </label>
              ))}
            </fieldset>
            {shown.length > 0 && (
              <Menu className="select" entries={[{ type: 'item', label: t.research.commentCsv, onSelect: csv }, { type: 'item', label: t.research.commentJson, onSelect: json }]}>
                <Download size={15} aria-hidden /> {t.research.exportAs}
              </Menu>
            )}
          </div>
          {(repeats.length > 0 || questions > 0) && (
            <details className="explain disclosure">
              <summary>{t.research.repeats.title}</summary>
              <p>{t.research.repeats.note}</p>
              <ul className="words">
                {repeats.map((r) => (
                  <li key={r.phrase}>
                    <button type="button" className="link" aria-pressed={phrase === r.phrase} onClick={() => { setPhrase(phrase === r.phrase ? undefined : r.phrase); setFilter('all') }}>
                      {r.phrase}
                    </button>{' '}
                    {t.research.repeats.count(r.count)}
                  </li>
                ))}
                {questions > 0 && (
                  <li>
                    <button type="button" className="link" aria-pressed={!phrase && filter === 'questions'} onClick={() => { setPhrase(undefined); setFilter('questions') }}>
                      {t.research.repeats.questions}
                    </button>{' '}
                    {t.research.repeats.count(questions)}
                  </li>
                )}
              </ul>
            </details>
          )}
          {phrase && (
            <p role="status">
              {t.research.repeats.filtered(phrase, shown.length)}{' '}
              <button type="button" className="text-button" onClick={() => setPhrase(undefined)}>{t.research.clearFilters}</button>
            </p>
          )}
          {state.value.length > 0 && (authors.length ? (
            <div className="pick">
              <button type="button" className="button is-small" onClick={pick}>{picked ? t.research.pick.again : t.research.pick.go}</button>
              <p className="pick-result" role="status" dir="auto">{picked && t.research.pick.result(picked)}</p>
              <p className="hint">{t.research.pick.note(authors.length)}</p>
            </div>
          ) : (
            <p className="hint">{t.research.pick.none}</p>
          ))}
          {!shown.length && <p className="hint" role="status">{t.research.noComments}</p>}
          <ul className="comments">
            {shown.map((comment, i) => (
              <li key={i}>
                <p dir="auto">{comment.text}</p>
                <p className="row-meta">
                  {comment.author && <span>{comment.author}</span>}
                  {comment.byOwner && <span>{t.research.byOwner}</span>}
                  <span>{t.research.commentLikes(formatNumber(comment.likes, lang))}</span>
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
