import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { FilePick } from '../components/FilePick'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { useLang, useT } from '../i18n'
import { clamp, COLOURS, COVER_H, COVER_W, drawCover, fitJpeg, LAYER_MAX, LAYER_MIN, layerRect, parseCoverStyle, readImage, START_LAYER, START_TEXT, STYLE_KEY, type Colour, type CoverStyle, type CoverText, type LayerPlace, type Position } from '../lib/cover'
import { formatDuration, formatNumber } from '../lib/format'
import { COVER_TYPES } from '../lib/insights'
import { createSequencer, fileName } from '../lib/research'
import { showResearchStart } from '../store/research'
import { useStore } from '../store/store'
import './cover.css'

const close = () => useStore.setState({ dialog: null })
/** Kaydırıcı sürüklenirken her adımda kare istenmez. */
const FRAME_DELAY = 250

export function CoverDialog({ id }: { id?: string }) {
  const t = useT()
  const lang = useLang()
  const c = t.cover
  const item = useStore((s) => (id ? s.downloads[id] : undefined))

  const [duration, setDuration] = useState(item?.duration)
  const [at, setAt] = useState(() => Math.floor((item?.duration ?? 0) / 3))
  const [local, setLocal] = useState<string>()
  const [frame, setFrame] = useState<string>()
  const [image, setImage] = useState<HTMLImageElement>()
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<'frame' | 'file' | 'save'>()
  const [saved, setSaved] = useState<number>()
  const [text, setText] = useState<CoverText>(START_TEXT)
  const [logo, setLogo] = useState<HTMLImageElement>()
  const [place, setPlace] = useState<LayerPlace>(START_LAYER)
  const [logoBad, setLogoBad] = useState(false)
  const [styleNote, setStyleNote] = useState<'saved' | 'applied' | 'none' | 'failed'>()
  const [saving, setSaving] = useState(false)
  const logoTurn = useRef(0)
  const move = (patch: Partial<LayerPlace>) => {
    setSaved(undefined)
    setStyleNote(undefined)
    setPlace((old) => ({ ...old, ...patch }))
  }
  const canvas = useRef<HTMLCanvasElement>(null)
  const [next] = useState(createSequencer)
  const set = (patch: Partial<CoverText>) => {
    setSaved(undefined)
    setStyleNote(undefined)
    setText((old) => ({ ...old, ...patch }))
  }

  // Süre listede yoksa dosyadan okunur.
  useEffect(() => {
    if (!id || duration !== undefined) return
    let alive = true
    api()
      .editInfo(id)
      .then((r) => alive && r.ok && setDuration(r.value.duration))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [id, duration])

  // Yalnız en son istenen kare gösterilir; geç gelen yanıt atılır.
  useEffect(() => {
    if (!id || local) return
    const current = next()
    setLoading(true)
    const timer = setTimeout(() => {
      api()
        .videoFrame(id, at)
        .catch(() => null)
        .then((r) => {
          if (!current()) return
          setLoading(false)
          if (!r?.ok) return setProblem('frame')
          setProblem(undefined)
          setFrame(r.value)
        })
    }, FRAME_DELAY)
    return () => clearTimeout(timer)
  }, [id, at, local, next])

  const source = local ?? frame
  useEffect(() => {
    if (!source?.startsWith('data:image/')) return setImage(undefined)
    let alive = true
    const picture = new Image()
    picture.onload = () => alive && setImage(picture)
    picture.onerror = () => alive && setProblem(local ? 'file' : 'frame')
    picture.src = source
    return () => {
      alive = false
    }
  }, [source, local])

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    if (!image) return context.clearRect(0, 0, COVER_W, COVER_H)
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font-title').trim() || 'sans-serif'
    const draw = () => {
      drawCover(context, image, text, font)
      if (!logo) return
      const at = layerRect(logo.width, logo.height, place)
      context.drawImage(logo, at.x, at.y, at.width, at.height)
    }
    draw()
    // Başlık yazı tipi ilk çizimden sonra yüklenebilir.
    void document.fonts.load(`700 ${text.size}px ${font}`).then(draw, () => undefined)
  }, [image, text, logo, place])

  const choose = async (file: File) => {
    next()
    setSaved(undefined)
    try {
      setLocal(await readImage(file))
      setLoading(false)
      setProblem(undefined)
    } catch {
      // Beklenen kare yanıtı da geçersiz sayıldı: pencere yüklenir halde kalmasın.
      setLoading(false)
      setProblem('file')
    }
  }

  // Logo yazıdan ve kareden bağımsızdır: onlar değişince yerinde kalır.
  const chooseLogo = async (file: File) => {
    const turn = ++logoTurn.current
    setLogoBad(false)
    try {
      const picture = new Image()
      picture.src = await readImage(file)
      await picture.decode()
      if (turn !== logoTurn.current) return
      setSaved(undefined)
      setLogo(picture)
    } catch {
      if (turn === logoTurn.current) setLogoBad(true)
    }
  }

  const nudge = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1
    const by = { ArrowLeft: ['x', -step], ArrowRight: ['x', step], ArrowUp: ['y', -step], ArrowDown: ['y', step] }[event.key] as ['x' | 'y', number] | undefined
    if (!logo || !by) return
    event.preventDefault()
    move({ [by[0]]: clamp(place[by[0]] + by[1], 0, 100) })
  }

  const keepStyle = () => {
    const style: CoverStyle = { position: text.position, size: text.size, colour: text.colour, style: text.style, layer: place }
    try {
      localStorage.setItem(STYLE_KEY, JSON.stringify(style))
      setStyleNote('saved')
    } catch {
      setStyleNote('failed')
    }
  }

  const applyStyle = () => {
    let raw: string | null
    try {
      raw = localStorage.getItem(STYLE_KEY)
    } catch {
      return setStyleNote('failed')
    }
    const style = parseCoverStyle(raw)
    if (!style) return setStyleNote('none')
    const { layer, ...rest } = style
    set(rest)
    setPlace(layer)
    setStyleNote('applied')
  }

  const render = () => (canvas.current && image ? fitJpeg((quality) => canvas.current!.toDataURL('image/jpeg', quality)) : null)

  const save = async () => {
    if (saving || loading) return
    const made = render()
    if (!made) return setProblem('save')
    setSaving(true)
    try {
      const result = await api().saveImage(fileName(item?.title ?? c.fileName, 'jpg'), made.url)
      if (!result.ok) return setProblem('save')
      setProblem(undefined)
      if (result.value) setSaved(made.bytes)
    } catch {
      setProblem('save')
    } finally {
      setSaving(false)
    }
  }

  const tryInList = () => {
    const made = render()
    if (!made) return setProblem('save')
    useStore.setState({ trialCover: made.url, dialog: null })
    // Video raporu açıksa deneme orada durur; değilse başlangıç sayfasındakine gidilir.
    if (useStore.getState().research.result?.type !== 'video') showResearchStart()
    useStore.setState({ view: 'research' })
  }

  const radios = <V extends string>(name: string, legend: string, values: Record<V, string>, value: V, onChange: (next: V) => void) => (
    <fieldset className="cover-radios">
      <legend>{legend}</legend>
      {(Object.keys(values) as V[]).map((key) => (
        <label key={key} className="check">
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
          <span>{values[key]}</span>
        </label>
      ))}
    </fieldset>
  )
  const colours = Object.fromEntries((Object.keys(COLOURS) as Colour[]).map((k) => [k, c.colours[k]])) as Record<Colour, string>

  return (
    <Dialog
      title={c.title}
      size="wide"
      onClose={close}
      footer={
        <>
          <p className="dialog-note" role="status">
            {problem ? c.problems[problem] : saved !== undefined ? c.saved(formatNumber(Math.round(saved / 1024), lang)) : loading ? c.loading : c.note}
          </p>
          <button type="button" className="button" disabled={!image} onClick={tryInList}>{c.tryIt}</button>
          <button type="button" className="button is-primary" disabled={!image} aria-disabled={loading || saving || undefined} onClick={() => void save()}>{c.save}</button>
        </>
      }
    >
      <div className="dialog-panes cover-panes">
        <div className="dialog-preview">
          <canvas
            ref={canvas}
            className="cover-canvas"
            width={COVER_W}
            height={COVER_H}
            role="img"
            aria-label={logo ? `${c.preview}. ${c.layer.keys}` : c.preview}
            tabIndex={logo ? 0 : undefined}
            onKeyDown={nudge}
          />
          {id && !local && duration !== undefined && (
            <label className="cover-field">
              <span>{c.moment(formatDuration(at))}</span>
              <input type="range" min={0} max={Math.max(0, Math.floor(duration) - 1)} value={at} aria-valuetext={formatDuration(at)} onChange={(e) => { setSaved(undefined); setAt(Number(e.target.value)) }} />
            </label>
          )}
          <FilePick
            label={id ? c.fileInstead : c.file}
            accept={COVER_TYPES.join(',')}
            clear={id ? { label: c.backToFrame, onClear: () => { next(); setSaved(undefined); setProblem(undefined); setLocal(undefined) } } : undefined}
            onPick={(file) => void choose(file)}
          />
        </div>
        <div className="cover-side">
          {text.lines.map((line, i) => (
            <label key={i} className="cover-field">
              <span>{c.line(i + 1)}</span>
              <input className="input" type="text" maxLength={60} value={line} dir="auto" autoComplete="off" onChange={(e) => set({ lines: text.lines.map((l, j) => (j === i ? e.target.value : l)) })} />
            </label>
          ))}
          <div className="cover-options">
            <fieldset className="cover-radios">
              <legend>{c.position}</legend>
              <div className="cover-grid">
                {c.positions.map((name, i) => (
                  <input key={name} type="radio" name="cover-position" aria-label={name} title={name} checked={text.position === i} onChange={() => set({ position: i as Position })} />
                ))}
              </div>
            </fieldset>
            <div className="cover-looks">
              {radios('cover-colour', c.colour, colours, text.colour, (colour) => set({ colour }))}
              {radios('cover-style', c.style, c.styles, text.style, (style) => set({ style }))}
            </div>
          </div>
          <label className="cover-field">
            <span>{c.size}</span>
            <input type="range" min={60} max={200} step={5} value={text.size} onChange={(e) => set({ size: Number(e.target.value) })} />
          </label>
          <details className="cover-layer">
            <summary>{c.layer.title}</summary>
            <FilePick
              label={c.layer.file}
              accept={COVER_TYPES.join(',')}
              clear={{ label: c.layer.remove, onClear: () => { logoTurn.current++; setLogo(undefined); setLogoBad(false); setSaved(undefined) } }}
              onPick={(file) => void chooseLogo(file)}
            />
            {logoBad && <p className="hint" role="alert">{c.problems.file}</p>}
            {logo && (
              <>
                <p className="hint">{c.layer.keys}</p>
                {([['size', c.layer.size, LAYER_MIN, LAYER_MAX], ['x', c.layer.x, 0, 100], ['y', c.layer.y, 0, 100]] as const).map(([key, label, min, max]) => (
                  <label key={key} className="cover-field">
                    <span>{label}</span>
                    <input type="range" min={min} max={max} value={place[key]} aria-valuetext={`%${place[key]}`} onChange={(e) => move({ [key]: Number(e.target.value) })} />
                  </label>
                ))}
              </>
            )}
          </details>
          <label className="check">
            <input type="checkbox" checked={text.mirror} onChange={(e) => set({ mirror: e.target.checked })} />
            <span>{c.mirror}</span>
          </label>
          <div className="cover-style">
            <button type="button" className="text-button" onClick={keepStyle}>{c.keep.save}</button>
            <button type="button" className="text-button" onClick={applyStyle}>{c.keep.apply}</button>
            <p className="hint" role={styleNote === 'failed' ? 'alert' : 'status'}>{styleNote ? c.keep[styleNote] : c.keep.note}</p>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
