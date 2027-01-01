import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react'
import type { VideoResearch } from '@shared/types'
import { useLang, useT } from '../../i18n'
import { readImage } from '../../lib/cover'
import { COVER_TYPES, neighbours, shuffled, type Neighbour } from '../../lib/insights'
import { compact, formatAge } from '../../lib/research'
import { useStore } from '../../store/store'

type Size = 'large' | 'small' | 'phone'
type Tone = 'dark' | 'light'

/** line-clamp'in gerçekte nerede kestiği: üç noktaya yer kalacak son karakterin ardı. null: başlık sığıyor. */
function cutIndex(element: HTMLElement): number | null {
  const text = element.firstChild
  if (!(text instanceof Text) || element.scrollHeight <= element.clientHeight + 1) return null
  const box = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  const context = document.createElement('canvas').getContext('2d')!
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const dots = context.measureText('…').width
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4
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

export function TitleTrial({ current }: { current?: VideoResearch }) {
  const t = useT()
  const lang = useLang()
  const s = t.research.trial
  const back = useStore((state) => state.research.back)
  const watched = useStore((state) => state.watched)
  const ideas = useStore((state) => state.ideas)
  const appTone = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'

  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(current?.title ?? '')
  const [cover, setCover] = useState<string>()
  const [bad, setBad] = useState(false)
  const [size, setSize] = useState<Size>(() => (window.innerWidth < 760 ? 'phone' : 'large'))
  const [tone, setTone] = useState<Tone>(appTone)
  const [order, setOrder] = useState<string[]>()
  const [reveal, setReveal] = useState(false)
  const [cut, setCut] = useState<number | null>(null)
  const mine = useRef<HTMLParagraphElement>(null)
  const latest = useRef(0)

  const around = neighbours(back, watched, ideas, 6).filter((v) => v.url !== current?.url).slice(0, 4)
  const own: Neighbour = { url: 'mine', title, thumb: cover, author: current?.author ?? s.yourChannel, duration: current?.duration }
  const plain = [...around.slice(0, 2), own, ...around.slice(2)]
  const listed = order ? [...plain].sort((a, b) => order.indexOf(a.url) - order.indexOf(b.url)) : plain
  const marked = !order || reveal

  useLayoutEffect(() => {
    const measure = () => setCut(mine.current ? cutIndex(mine.current) : null)
    measure()
    // Yazı tipi sonradan yüklenirse kesim yeri kayar.
    void document.fonts.ready.then(measure)
  }, [open, title, size, order])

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
    setOpen(true)
    useStore.setState({ trialCover: undefined, trialTitle: undefined })
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: 'start' }))
  }, [made, typed])

  // Yalnız son seçilen dosya gösterilir.
  useEffect(() => () => void latest.current++, [])
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    const turn = ++latest.current
    if (!file) return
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

  const choice = <V extends string>(name: string, legend: string, values: Record<V, string>, value: V, onChange: (next: V) => void) => (
    <fieldset>
      <legend className="hint">{legend}</legend>
      <div className="segmented" style={{ ['--options' as string]: Object.keys(values).length }}>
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

  return (
    <section ref={section} className="fold" aria-labelledby="trial-heading">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          <h3 id="trial-heading">{s.title}</h3>
        </summary>
        <div className="trial-fields">
          <label htmlFor="trial-title">{s.field}</label>
          <input id="trial-title" className="input" type="text" maxLength={200} value={title} dir="auto" autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
          <p className="hint">{s.chars(length)}{length > 100 && `. ${s.tooLong}`}</p>
          <label htmlFor="trial-cover">{s.cover}</label>
          <input id="trial-cover" type="file" accept={COVER_TYPES.join(',')} onChange={(e) => void choose(e)} />
          {bad && <p className="hint" role="alert">{s.badFile}</p>}
          <button type="button" className="button is-small" onClick={() => useStore.setState({ dialog: { type: 'cover' } })}>{t.cover.title}</button>
          <p className="hint">{s.local}</p>
        </div>
        <div className="trial-controls">
          {choice('trial-size', s.size, s.sizes, size, setSize)}
          {choice('trial-tone', s.theme, s.themes, tone, setTone)}
        </div>
        {!around.length && <p className="hint">{s.noNeighbours}</p>}
        {around.length > 0 && (
          <div className="research-actions">
            <button type="button" className="button is-small" onClick={() => { setOrder(shuffled(plain.map((v) => v.url))); setReveal(false) }}>{s.shuffle}</button>
            {order && (
              <button type="button" className="button is-small" aria-pressed={reveal} onClick={() => setReveal(!reveal)}>{s.reveal}</button>
            )}
          </div>
        )}
        <p className="hint" role="status">{order && !reveal && s.shuffled}</p>
        <div className="trial-scroll" tabIndex={0} role="region" aria-label={s.preview}>
          <ul className="preview" data-size={size} data-theme={tone}>
            {listed.map((video) => (
              <li key={video.url} data-mine={(video.url === 'mine' && marked) || undefined}>
                {video.thumb ? <img className="preview-thumb" src={video.thumb} alt="" /> : <span className="preview-thumb" />}
                <div className="preview-text">
                  <p className="preview-title" dir="auto" ref={video.url === 'mine' ? mine : undefined}>{video.title}</p>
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
        {title && (
          <p className="cut" role="status">
            {cut === null ? s.fits : (<>{s.cut} <mark dir="auto">{title.slice(cut)}</mark></>)}
          </p>
        )}
      </details>
    </section>
  )
}
