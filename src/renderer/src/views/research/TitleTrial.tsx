import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { ResearchVideo, VideoResearch } from '@shared/types'
import { api } from '../../api'
import { FilePick } from '../../components/FilePick'
import { useLang, useT } from '../../i18n'
import { homeText } from '../../i18n/home'
import { exportCover, readImage } from '../../lib/cover'
import { useKept } from '../../lib/kept'
import { parseDuration } from '../../lib/draft'
import { formatDuration, formatNumber } from '../../lib/format'
import { COVER_TYPES, neighbours, shuffled, type Neighbour } from '../../lib/insights'
import { compact, fileName, formatAge } from '../../lib/research'
import { openTool } from '../../store/research'
import { useStore } from '../../store/store'
import { Examples, ToolHead } from './ToolParts'
import { markSearched } from './Welcome'
import './title.css'

/** Dizilişe giren rakip kapağı sayısı. */
const RIVALS = 11

interface Found { term: string; videos: ResearchVideo[] }

/** Ekrandan çıkmadan konu arar: raporun kullandığı çağrının aynısı, yalnız sonuç burada kalır. */
function RivalSearch({ found, onFound }: { found?: Found; onFound: (next: Found | undefined) => void }) {
  const s = homeText[useLang()].rivals
  const [term, setTerm] = useState(found?.term ?? '')
  const [searching, setSearching] = useState(false)
  const [failed, setFailed] = useState(false)
  const turn = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  const stop = () => {
    turn.current++
    // Boş metin süren isteği durdurur; başka yerde yeni bir araştırma başladıysa ona dokunulmaz.
    if (!useStore.getState().research.loading) void api().research('').catch(() => undefined)
  }
  const pending = useRef(false)
  pending.current = searching
  useEffect(() => () => void (pending.current && stop()), [])

  const search = async (event: FormEvent) => {
    event.preventDefault()
    const query = term.trim()
    if (!query) return input.current?.focus()
    const mine = ++turn.current
    setSearching(true)
    setFailed(false)
    const reply = await api().research(query).catch(() => undefined)
    if (mine !== turn.current) return
    setSearching(false)
    if (reply?.ok) {
      onFound({ term: query, videos: reply.value.type === 'video' ? [] : reply.value.videos.slice(0, RIVALS) })
      markSearched()
    } else if (reply?.error.detail !== 'aborted') setFailed(true)
  }

  return (
    <form className="rival-search" role="search" onSubmit={(event) => void search(event)}>
      <label htmlFor="rival-term">{s.field}</label>
      <div>
        <input ref={input} id="rival-term" className="input" type="text" maxLength={200} value={term} placeholder={s.placeholder} autoComplete="off" onChange={(e) => setTerm(e.target.value)} />
        <button type="submit" className="button is-small" aria-disabled={searching || undefined} onClick={(e) => searching && e.preventDefault()}>{s.go}</button>
        {searching && (
          <button type="button" className="button is-small" onClick={() => { stop(); setSearching(false); input.current?.focus() }}>{s.stop}</button>
        )}
        {found && !searching && (
          <button type="button" className="text-button" onClick={() => { onFound(undefined); setTerm(''); input.current?.focus() }}>{s.clear}</button>
        )}
      </div>
      {failed && <p className="hint" role="alert">{s.failed}</p>}
      <p className="hint" role="status">{searching ? s.searching : found && (found.videos.length ? s.showing(found.term, found.videos.length) : s.none(found.term))}</p>
      {searching && (
        <div className="rival-wait" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="skeleton skeleton-cover" />
          ))}
        </div>
      )}
    </form>
  )
}

type Size = 'large' | 'phone' | 'rail' | 'tv'
type Tone = 'dark' | 'light'

/** line-clamp'in gerçekte nerede kestiği: üç noktaya yer kalacak son karakterin ardı. null: başlık sığıyor. */
function cutIndex(element: HTMLElement): number | null {
  const text = element.firstChild
  if (!(text instanceof Text) || element.scrollHeight <= element.clientHeight + 1) return null
  const box = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  const context = document.createElement('canvas').getContext('2d')!
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  // Liste sığsın diye küçültülmüş olabilir: ekrandaki ölçüler de o oranda küçüktür.
  const scale = box.width / (element.offsetWidth || box.width)
  const dots = context.measureText('…').width * scale
  const lineHeight = (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4) * scale
  const range = document.createRange()
  let index = 0
  for (const char of text.data) {
    range.setStart(text, index)
    range.setEnd(text, index + char.length)
    const rect = range.getBoundingClientRect()
    const lastLine = rect.bottom > box.bottom - lineHeight + 1
    if (rect.top >= box.bottom - 1 || (lastLine && rect.width > 0 && rect.right > box.right - dots)) return index
    index += char.length
  }
  return null
}

function Thumbnail({ src, duration }: { src?: string; duration?: number }) {
  return (
    <span className="preview-frame">
      {src ? <img className="preview-thumb" src={src} alt="" /> : <span className="preview-thumb" />}
      {duration !== undefined && <span className="preview-badge">{formatDuration(duration)}</span>}
    </span>
  )
}

interface Extra { id: number; title: string; cover?: string }
const LETTERS = ['A', 'B', 'C']

/** Yan yana 2-3 başlık ve kapak. A, üstteki alanlardır. Videofly bunları izleyicide denemez. */
function Variants({ title, cover, duration, tone, onTitle, keep }: { keep?: string; title: string; cover?: string; duration?: number; tone: Tone; onTitle: (next: string) => void }) {
  const t = useT()
  const lang = useLang()
  const s = t.research.trial.variants
  const [extras, setExtras] = useKept<Extra[]>(keep && `${keep}-extras`, [{ id: 1, title: '' }])
  const [status, setStatus] = useState('')
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const next = useRef(Math.max(1, ...extras.map((x) => x.id)) + 1)
  const add = useRef<HTMLButtonElement>(null)
  const alive = useRef(new Map<number, number>())
  const patch = (id: number, change: Partial<Extra>) => setExtras((old) => old.map((x) => (x.id === id ? { ...x, ...change } : x)))

  const choose = async (id: number, file: File) => {
    const turn = (alive.current.get(id) ?? 0) + 1
    alive.current.set(id, turn)
    setProblem('')
    try {
      const url = await readImage(file)
      if (alive.current.get(id) === turn) patch(id, { cover: url })
    } catch {
      if (alive.current.get(id) === turn) setProblem(t.research.trial.badFile)
    }
  }

  const save = async (source: string, letter: string) => {
    if (saving) return
    setSaving(true)
    setStatus('')
    setProblem('')
    try {
      const made = await exportCover(source)
      if (!made) throw new Error('size')
      const result = await api().saveImage(fileName(`${s.fileName}-${letter}`, 'jpg'), made.url)
      if (!result.ok) throw new Error('save')
      if (result.value) setStatus(s.saved(letter, formatNumber(Math.round(made.bytes / 1024), lang)))
    } catch {
      setProblem(t.cover.problems.save)
    } finally {
      setSaving(false)
    }
  }

  const all: Extra[] = [{ id: 0, title, cover }, ...extras]
  return (
    <div className="panel trial-variants">
      <h3>{s.title}</h3>
      <p className="panel-lead">{s.note}</p>
      <ul className="variants">
        {all.map((variant, i) => {
          const letter = LETTERS[i]!
          return (
            <li key={variant.id}>
              <label htmlFor={`variant-${variant.id}`}>{s.field(letter)}</label>
              <input id={`variant-${variant.id}`} className="input" type="text" maxLength={200} value={variant.title} dir="auto" autoComplete="off" onChange={(e) => (i ? patch(variant.id, { title: e.target.value }) : onTitle(e.target.value))} />
              {i > 0 ? <FilePick label={s.cover(letter)} accept={COVER_TYPES.join(',')} onPick={(file) => void choose(variant.id, file)} /> : <p className="hint">{s.first}</p>}
              <div className="preview" data-theme={tone}>
                <Thumbnail src={variant.cover} duration={duration} />
                <p className="preview-title" dir="auto">{variant.title}</p>
              </div>
              <button type="button" className="button is-small" aria-disabled={!variant.cover || saving || undefined} onClick={() => variant.cover && void save(variant.cover, letter)}>{s.save(letter)}</button>
              {i > 0 && extras.length > 1 ? (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setExtras((old) => old.filter((x) => x.id !== variant.id))
                    add.current?.focus()
                  }}
                >
                  {s.remove(letter)}
                </button>
              ) : (
                <span />
              )}
            </li>
          )
        })}
      </ul>
      <button ref={add} type="button" className="button is-small" aria-disabled={extras.length >= 2 || undefined} onClick={() => extras.length < 2 && setExtras([...extras, { id: next.current++, title: '' }])}>{s.add}</button>
      {problem && <p className="hint" role="alert">{problem}</p>}
      <p className="hint" role="status">{status}</p>
    </div>
  )
}

/** flat: katlanır bölüm olmadan, araç seçicinin altında gösterilir. */
export function TitleTrial({ current, flat }: { current?: VideoResearch; flat?: boolean }) {
  const t = useT()
  const lang = useLang()
  const s = t.research.trial
  const back = useStore((state) => state.research.back)
  const watched = useStore((state) => state.watched)
  const ideas = useStore((state) => state.ideas)
  const appTone = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'

  const [open, setOpen] = useState(false)
  // Video raporundaki deneme o videonundur; yalnız aracın kendi taslağı saklanır.
  const keep = current ? undefined : 'trial'
  const [title, setTitle] = useKept(keep && `${keep}-title`, current?.title ?? '')
  const [cover, setCover] = useKept<string | undefined>(keep && `${keep}-cover`, undefined)
  const [bad, setBad] = useState(false)
  const [size, setSize] = useState<Size>(() => (window.innerWidth < 760 ? 'phone' : 'large'))
  const [time, setTime] = useKept(keep && `${keep}-time`, current?.duration === undefined ? '' : formatDuration(current.duration))
  const duration = parseDuration(time)
  const [tone, setTone] = useState<Tone>(appTone)
  const [order, setOrder] = useState<string[]>()
  const [reveal, setReveal] = useState(false)
  const [cut, setCut] = useState<number | null>(null)
  const mine = useRef<HTMLParagraphElement>(null)
  const latest = useRef(0)
  const region = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const [found, setFound] = useKept<Found | undefined>(keep && `${keep}-rivals`, undefined)
  // Aranan konunun kapakları varsa dizilişte yerel komşuların yerini alır.
  const rivals: Neighbour[] | undefined = found?.videos.length ? found.videos.filter((v) => v.url !== current?.url) : undefined
  const around: Neighbour[] = rivals ?? neighbours(back, watched, ideas, 6).filter((v) => v.url !== current?.url).slice(0, 4)
  const own: Neighbour = { url: 'mine', title, thumb: cover, author: current?.author ?? s.yourChannel, duration }
  const plain = [...around.slice(0, 2), own, ...around.slice(2)]
  const listed = order ? [...plain].sort((a, b) => order.indexOf(a.url) - order.indexOf(b.url)) : plain
  const marked = !order || reveal

  useLayoutEffect(() => {
    // Yan yana düzende geniş yerleşim sütuna sığmaz: dizilişi bozmadan küçültülür. Tek sütunda yana kaydırılır.
    const fit = () => {
      const box = region.current
      const ul = list.current
      if (!box?.clientWidth || !ul) return
      const scale = window.innerWidth <= 760 ? 1 : Math.min(1, box.clientWidth / ul.offsetWidth)
      ul.style.transform = scale < 1 ? `scale(${scale})` : ''
      ul.style.marginBottom = scale < 1 ? `${(scale - 1) * ul.offsetHeight}px` : ''
    }
    const measure = () => {
      fit()
      setCut(mine.current ? cutIndex(mine.current) : null)
    }
    measure()
    // Gizli panelde ölçü alınamaz; görünür olunca yeniden ölçülür.
    // Ölçü listenin boyunu değiştirir: aynı karede yapılırsa gözlemci döngü hatası verir.
    let frame = 0
    const seen = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    for (const element of [region.current, list.current, mine.current]) if (element) seen.observe(element)
    // Yazı tipi sonradan yüklenirse kesim yeri kayar.
    void document.fonts.ready.then(measure)
    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
    }
  }, [open, flat, title, size, order, found])

  // "Listede dene": kapak yapıcıdan görsel, yükleme denetiminden başlık gelir.
  const made = useStore((state) => state.trialCover)
  const typed = useStore((state) => state.trialTitle)
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!made && !typed) return
    if (made) {
      latest.current++
      setBad(false)
      setCover(made)
    }
    if (typed) setTitle(typed)
    useStore.setState({ trialCover: undefined, trialTitle: undefined })
    // Video raporu kendi sekmesini açar; başlangıç ekranının aracı değişmez.
    if (flat) return current ? undefined : openTool('trial')
    setOpen(true)
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: 'start' }))
  }, [made, typed, flat])

  // Yalnız son seçilen dosya gösterilir.
  useEffect(() => () => void latest.current++, [])
  const choose = async (file: File) => {
    const turn = ++latest.current
    setBad(false)
    try {
      const url = await readImage(file)
      if (turn === latest.current) setCover(url)
    } catch {
      if (turn !== latest.current) return
      setCover(undefined)
      setBad(true)
    }
  }

  const choice = <V extends string>(name: string, legend: string, values: Record<V, string>, value: V, onChange: (next: V) => void, wrap?: boolean) => (
    <fieldset>
      <legend className="hint">{legend}</legend>
      <div className={wrap ? 'segmented is-wrap' : 'segmented'} style={{ ['--options' as string]: Object.keys(values).length }}>
        {(Object.keys(values) as V[]).map((key) => (
          <label key={key}>
            <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
            <span>{values[key]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
  const length = [...title].length

  const body = (
    <>
      <div className="split trial-panes">
        <div className="panel trial-fields">
          <div className="field-head">
            <label htmlFor="trial-title">{s.field}</label>
            <span className={length > 100 ? 'is-warn' : undefined}>
              {s.chars(length)}
              {length > 100 && `. ${s.tooLong}`}
            </span>
          </div>
          <input id="trial-title" className="input" type="text" maxLength={200} value={title} dir="auto" autoComplete="off" placeholder={s.placeholder} onChange={(e) => setTitle(e.target.value)} />
          {!title && <Examples label={s.examplesLabel} items={s.examples} onPick={setTitle} />}
          <label htmlFor="trial-duration">{s.duration}</label>
          <input id="trial-duration" className="input" type="text" inputMode="numeric" maxLength={8} value={time} autoComplete="off" aria-invalid={(!!time.trim() && duration === undefined) || undefined} aria-describedby="trial-duration-note" onChange={(e) => setTime(e.target.value)} />
          <p id="trial-duration-note" className="hint">{time.trim() && duration === undefined ? s.badDuration : s.durationNote}</p>
          <FilePick label={s.cover} accept={COVER_TYPES.join(',')} onPick={(file) => void choose(file)} />
          {bad && <p className="hint" role="alert">{s.badFile}</p>}
          <button type="button" className="button is-small" onClick={() => useStore.setState({ dialog: { type: 'cover' } })}>{t.cover.title}</button>
          <p className="hint">{s.local}</p>
        </div>
        <div className="panel split-stick trial-live">
          <div className="trial-controls">
            {choice('trial-size', s.size, s.sizes, size, setSize)}
            {choice('trial-tone', s.theme, s.themes, tone, setTone)}
          </div>
          <RivalSearch found={found} onFound={(next) => { setFound(next); setOrder(undefined) }} />
          {around.length > 0 && (
            <div className="research-actions">
              <button type="button" className="button is-small" onClick={() => { setOrder(shuffled(plain.map((v) => v.url))); setReveal(false) }}>{s.shuffle}</button>
              {order && (
                <button type="button" className="button is-small" aria-pressed={reveal} onClick={() => setReveal(!reveal)}>{s.reveal}</button>
              )}
            </div>
          )}
          <p className="hint" role="status">{order && !reveal && s.shuffled}</p>
          {title && (
            <p className="cut" role="status">
              {cut === null ? s.fits : (<>{s.cut} <mark dir="auto">{title.slice(cut)}</mark></>)}
            </p>
          )}
          <div ref={region} className="trial-scroll" tabIndex={0} role="region" aria-label={s.preview}>
            <ul ref={list} className="preview" data-size={size} data-theme={tone}>
              {listed.map((video) => (
                <li key={video.url} data-mine={(video.url === 'mine' && marked) || undefined}>
                  <Thumbnail src={video.thumb} duration={video.duration} />
                  <div className="preview-text">
                    <p className="preview-title" dir="auto" data-empty={video.url === 'mine' ? s.placeholder : undefined} ref={video.url === 'mine' ? mine : undefined}>{video.title}</p>
                    <p className="preview-meta">
                      {video.url === 'mine' && marked && <span className="sr-only">{s.mine}</span>}
                      {video.author && <span>{video.author}</span>}
                      {video.views !== undefined && <span>{t.collection.views(compact(video.views, lang))}</span>}
                      {video.publishedAt !== undefined && <span>{formatAge(video.publishedAt, lang)}</span>}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {!around.length && <p className="hint">{s.noNeighbours}</p>}
        </div>
      </div>
      <Variants keep={keep} title={title} cover={cover} duration={duration} tone={tone} onTitle={setTitle} />
    </>
  )

  if (flat) {
    return (
      <section ref={section} className="tool-page" aria-labelledby="trial-heading">
        <ToolHead id="trial-heading" title={s.title} lead={s.lead} />
        {body}
      </section>
    )
  }

  return (
    <section ref={section} className="fold" aria-labelledby="trial-heading">
      <details className="disclosure" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <h3 id="trial-heading">{s.title}</h3>
        </summary>
        {body}
      </details>
    </section>
  )
}
