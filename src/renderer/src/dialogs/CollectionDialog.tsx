import { Check, ChevronDown, ListVideo, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { AudioFormat, CollectionAnalysis, CollectionChoice, CollectionEntry, ErrorCode, Preset, Quality, Section } from '@shared/types'
import { api } from '../api'
import { Select } from '../components/controls'
import { Dialog } from '../components/Dialog'
import { useGlide } from '../components/motion'
import { Menu } from '../components/Menu'
import { Still } from '../components/Thumb'
import { errorText, useLang, useT } from '../i18n'
import { availableSorts, latest, replaceIn, sectionOf, setRange, mergeEntries, sortEntries, tabsOf, totals, type SortKey } from '../lib/collection'
import { formatDuration, formatNumber, formatTotal } from '../lib/format'
import { matches } from '../lib/list'
import { isUnnamed } from '../lib/sites'
import { AUDIO_FORMATS, audioLabel, qualityChoices, qualityLabel } from '../lib/preset'
import { add, dict, reportAdd, toast, whenChoosable } from '../store/actions'
import { useStore } from '../store/store'
import { AnalysisFailure } from './AnalysisFailure'
import './collection.css'

const close = () => useStore.setState({ dialog: null })

async function download(analysis: CollectionAnalysis, id: string | null, chosen: CollectionEntry[], choice: CollectionChoice): Promise<void> {
  try {
    let rowId = id
    if (!rowId) {
      // Liste klasörü kuralı işlesin diye önce liste satırı açılır, seçim onun üzerinden yapılır.
      const added = await api().add({ text: analysis.url, allowDuplicate: true })
      rowId = added.added[0] ?? null
      if (!rowId || !(await whenChoosable(rowId))) {
        await add({ text: chosen.map((e) => e.url).join('\n'), preset: choice.preset, allowDuplicate: true })
        return
      }
    }
    const result = await api().chooseEntries(rowId, choice)
    if (result.ok) reportAdd(result.value, { text: analysis.url })
    else {
      const failure = errorText(dict(), result.error.code, analysis.site)
      toast(`${failure.what} ${failure.next}`)
    }
  } catch {
    const failure = errorText(dict(), 'unknown', analysis.site)
    toast(`${failure.what} ${failure.next}`)
  }
}

export function CollectionById({ id }: { id: string }) {
  const t = useT()
  const [analysis, setAnalysis] = useState<CollectionAnalysis | null>(null)
  const [error, setError] = useState<{ code: ErrorCode; detail: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const site = useStore((s) => s.downloads[id]?.site)

  useEffect(() => {
    let alive = true
    setError(null)
    void api()
      .collection(id)
      .then((result) => {
        if (!alive) return
        if (result.ok) setAnalysis(result.value)
        else setError(result.error)
      })
      .catch(() => {
        if (alive) setError({ code: 'unknown', detail: '' })
      })
    return () => {
      alive = false
    }
  }, [id, attempt])

  if (analysis) return <CollectionPicker analysis={analysis} id={id} />
  if (error) return <AnalysisFailure title={t.analysis.listFailed} error={error} site={site ?? ''} onRetry={retry} />
  return (
    <Dialog title={t.collection.loading} onClose={close}>
      <div className="dialog-message" role="status">
        <p>{t.collection.loading}</p>
      </div>
    </Dialog>
  )
}

export function CollectionPicker({ analysis: initial, id }: { analysis: CollectionAnalysis; id: string | null }) {
  const t = useT()
  // Alınamayan sekme yeniden denenince liste yerinde tazelenir; seçim korunur.
  const [fresh, setFresh] = useState<CollectionAnalysis | null>(null)
  const [retrying, setRetrying] = useState(false)
  const loaded = fresh ?? initial
  const late = useStore((s) => s.late[loaded.url])
  const analysis = useMemo(() => ({ ...loaded, entries: mergeEntries(loaded.entries, late) }), [loaded, late])
  const failed = analysis.failedSections ?? []
  const lang = useLang()
  const { kind } = analysis
  const base = useStore((s) => (id ? s.downloads[id]?.preset : undefined) ?? s.settings.preset)
  const sections = useMemo(() => tabsOf(analysis.entries, analysis.sections, analysis.failedSections), [analysis])
  const open = sections.filter((s) => !failed.includes(s))
  const [wantedSection, setSection] = useState<Section | null>(open[0] ?? null)
  // Hiçbir sekme alınamamışken yeniden denenip gelirse ilki seçili olur; yoksa sekmelere klavyeyle ulaşılamazdı.
  const section = wantedSection ?? open[0] ?? null
  const inSection = useMemo(
    () => (section ? analysis.entries.filter((e) => sectionOf(e) === section) : analysis.entries),
    [analysis, section]
  )
  const tabMarker = useGlide<HTMLDivElement>('[aria-selected="true"]')
  const [query, setQuery] = useState('')
  const sorts = useMemo(() => availableSorts(inSection, kind), [inSection, kind])
  const [wanted, setSort] = useState<SortKey>(kind === 'channel' ? 'newest' : 'listed')
  const sort = sorts.includes(wanted) ? wanted : sorts[0]!
  // Sıra, geç gelen ayrıntıyla değişmez: yalnız liste, sekme ya da sıralama değişince yeniden kurulur.
  const order = useMemo(() => sortEntries(inSection, sort, kind).map((e) => e.id), [loaded, section, sort, kind])
  const shown = useMemo(() => {
    const byId = new Map(inSection.map((e) => [e.id, e]))
    const sorted = order.flatMap((id) => byId.get(id) ?? [])
    return query.trim() ? sorted.filter((e) => matches(`${e.title} ${e.author ?? ''}`, query)) : sorted
  }, [inSection, order, query])
  // Oynatma listesinde inmemişler hazır seçili gelir; kanalda seçim boş başlar.
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(kind === 'playlist' ? analysis.entries.filter((e) => !e.alreadyDownloaded).map((e) => e.id) : [])
  )
  const [format, setFormat] = useState<{ kind: Preset['kind']; quality: Quality; audioFormat: AudioFormat }>(() => ({
    kind: initial.audioOnly ? 'audio' : base.kind,
    quality: base.quality,
    audioFormat: base.kind === 'audio' || base.audioFormat !== 'original' ? base.audioFormat : 'mp3'
  }))
  const [numbered, setNumbered] = useState(false)
  // Elle değiştirilene dek: oynatma listesinde ya da bütün bir liste seçiliyken açık.
  const [albumChoice, setAlbum] = useState<boolean | null>(null)

  const chosen = useMemo(() => analysis.entries.filter((e) => picked.has(e.id)), [analysis, picked])
  const sum = totals(chosen)
  const audio = format.kind === 'audio'
  const album = albumChoice ?? (kind === 'playlist' || sum.lists > 0)
  const perSection = useMemo(() => {
    const counts = new Map<Section, { all: number; picked: number }>()
    for (const entry of analysis.entries) {
      const count = counts.get(sectionOf(entry)) ?? { all: 0, picked: 0 }
      count.all++
      if (picked.has(entry.id)) count.picked++
      counts.set(sectionOf(entry), count)
    }
    return counts
  }, [analysis, picked])

  const pick = (entries: CollectionEntry[]) => setPicked((current) => replaceIn(current, shown, entries))
  const quick: [string, () => void][] = [
    ...[10, 25, 50]
      .filter((n) => n < shown.length)
      .map((n): [string, () => void] => [t.collection.last(n), () => pick(latest(sortEntries(shown, kind === 'channel' ? 'newest' : 'listed', kind), n, kind))]),
    ...(section === 'playlists' ? [] : [[t.collection.fresh, () => pick(shown.filter((e) => !e.alreadyDownloaded))] as [string, () => void]]),
    [t.collection.everything, () => pick(shown)],
    [t.collection.selectNone, () => setPicked(new Set())]
  ]

  const retryTabs = async () => {
    setRetrying(true)
    try {
      const result = id ? await api().collection(id, true) : await api().analyze(initial.url)
      if (result.ok && result.value.type === 'collection') setFresh(result.value)
      else {
        const failure = result.ok || result.error.code === 'unknown' ? t.analysis.unknown : errorText(dict(), result.error.code, initial.site)
        toast(`${failure.what} ${failure.next}`)
      }
    } catch {
      toast(`${t.analysis.unknown.what} ${t.analysis.unknown.next}`)
    } finally {
      setRetrying(false)
      // Düğme işi bitince kaybolur ya da kilitliyken odağı bırakır: klavye sekmelerden sürer.
      requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>('.section-tabs [aria-selected="true"], .picker-tools input')?.focus() })
    }
  }

  const submit = () => {
    const choice: CollectionChoice = {
      // Seçim her zaman kimliklerle gider: null, motorda "inmişleri atla" demek; düğme onları da sayıyor.
      entryIds: chosen.map((e) => e.id),
      preset: { ...base, ...format },
      numbered: numbered || undefined,
      asAlbum: (audio && album) || undefined
    }
    close()
    void download(analysis, id, chosen, choice)
  }

  const duration = sum.seconds ? (sum.partial ? t.collection.atLeast : t.collection.total)(formatTotal(sum.seconds, lang)) : ''

  // Başlık bandı listenin bütününü anlatır; bilinmeyen süre yazılmaz.
  const whole = useMemo(() => totals(analysis.entries), [analysis])
  const wholeFacts = [
    whole.videos ? (analysis.site === 'instagram' ? t.collection.profile : kind === 'channel' ? t.collection.channel : t.collection.playlist)(whole.videos) : '',
    whole.seconds ? (whole.partial ? t.collection.atLeast : t.collection.total)(formatTotal(whole.seconds, lang)) : ''
  ].filter(Boolean)
  const cover = analysis.entries.find((e) => e.thumb)?.thumb

  return (
    <Dialog
      title={analysis.title}
      size="wide"
      onClose={close}
      footer={
        <div className="picker-foot">
          <div className="picker-format">
            <div className="segmented" role="radiogroup" aria-label={t.options.kind}>
              {(['video', 'audio'] as const).map((value) => (
                <label key={value}>
                  <input type="radio" name="collection-kind" checked={format.kind === value} onChange={() => setFormat((f) => ({ ...f, kind: value }))} />
                  <span>{value === 'video' ? t.options.video : t.preset.audio}</span>
                </label>
              ))}
            </div>
            {audio ? (
              <Select
                label={t.preset.audioFormat}
                value={format.audioFormat}
                onChange={(audioFormat) => setFormat((f) => ({ ...f, audioFormat }))}
                options={AUDIO_FORMATS.map((value) => ({ value, label: audioLabel(value, lang) }))}
              />
            ) : (
              <Select
                label={t.preset.quality}
                value={format.quality}
                onChange={(quality) => setFormat((f) => ({ ...f, quality }))}
                options={qualityChoices(format.quality).map((value) => ({ value, label: qualityLabel(value, lang) }))}
              />
            )}
            <div className="picker-checks">
              <label className="check">
                <input type="checkbox" checked={numbered} onChange={(e) => setNumbered(e.target.checked)} />
                <span>{t.collection.numbered}</span>
              </label>
              {audio && (
                <label className="check">
                  <input type="checkbox" checked={album} onChange={(e) => setAlbum(e.target.checked)} />
                  <span>{t.collection.album}</span>
                </label>
              )}
            </div>
          </div>
          <div className="picker-submit">
            <p className="dialog-note" aria-live="polite">
              {chosen.length ? [t.collection.summary(sum.videos, sum.lists, audio), duration].filter(Boolean).join(', ') : t.collection.nothing}
            </p>
            <button type="button" className="button" onClick={close}>{t.confirm.cancel}</button>
            <button type="button" className="button is-primary" disabled={!chosen.length} onClick={submit}>
              {chosen.length
                ? t.collection.get(sum.videos, sum.lists, audio, format.audioFormat === 'original' ? '' : audioLabel(format.audioFormat, lang))
                : t.collection.chooseSome}
            </button>
          </div>
        </div>
      }
    >
      <div className="picker">
        <div className="picker-head">
          <span className="picker-cover">
            <Still src={cover} fallback={<span className="entry-blank"><ListVideo size={22} aria-hidden /></span>} />
          </span>
          <p>
            {analysis.author && analysis.author !== analysis.title && <bdi>{analysis.author}</bdi>}
            {wholeFacts.map((fact) => <span key={fact}>{fact}</span>)}
            {analysis.partial && <span role="status">{t.collection.partialList}</span>}
          </p>
        </div>
        {sections.length > 0 && (
          <div className="section-bar">
            <div
              ref={tabMarker}
              className="section-tabs"
              role="tablist"
              aria-label={t.collection.tabs}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                const edge = event.key === 'Home' ? 0 : event.key === 'End' ? open.length - 1 : null
                if ((!step && edge === null) || !section) return
                event.preventDefault()
                const next = open[edge ?? (open.indexOf(section) + step + open.length) % open.length]!
                setSection(next)
                event.currentTarget.querySelector<HTMLElement>(`[data-section="${next}"]`)?.focus()
              }}
            >
              {sections.map((each) => {
                const count = perSection.get(each)
                const gone = failed.includes(each)
                return (
                  <button
                    key={each}
                    type="button"
                    role="tab"
                    id={`tab-${each}`}
                    data-section={each}
                    disabled={gone}
                    aria-selected={section === each}
                    aria-controls="picker-list"
                    tabIndex={section === each ? 0 : -1}
                    onClick={() => setSection(each)}
                  >
                    <span>{t.collection.sections[each]}</span>
                    <small>{gone ? t.collection.tabFailed : formatNumber(count?.all ?? 0, lang)}</small>
                    {!!count?.picked && <em>{t.collection.picked(count.picked)}</em>}
                  </button>
                )
              })}
            </div>
          {failed.length > 0 && (
            <button type="button" className="text-button" disabled={retrying} aria-busy={retrying || undefined} onClick={() => void retryTabs()}>
              {t.row.retry}
            </button>
          )}
          </div>
        )}
        <div className="picker-tools">
          <label className="toolbar-search">
            <Search size={15} aria-hidden />
            <input type="search" data-autofocus autoFocus spellCheck={false} autoComplete="off" aria-label={t.collection.search} placeholder={t.collection.search} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {sorts.length > 1 && (
            <Select label={t.collection.sortBy} value={sort} onChange={setSort} options={sorts.map((value) => ({ value, label: t.collection.sorts[value] }))} />
          )}
          {/* Kısa pencerede hızlı seçimler tek menüye iner. */}
          <div className="picker-quickmenu">
            <Menu className="text-button" entries={quick.map(([label, run]) => ({ type: 'item', label, onSelect: run }))}>
              {t.collection.quick}
              <ChevronDown size={14} aria-hidden />
            </Menu>
          </div>
        </div>
        <div className="picker-quick" role="group" aria-label={t.collection.quick}>
          {quick.map(([label, run]) => (
            <button key={label} type="button" className="text-button" onClick={run}>{label}</button>
          ))}
        </div>
        <Entries
          searching={!!query.trim()}
          key={section ?? 'all'}
          label={section ? t.collection.sections[section] : analysis.title}
          shorts={section === 'shorts'}
          entries={shown}
          kind={kind}
          picked={picked}
          resetKey={`${query} ${sort}`}
          onChange={setPicked}
        />
      </div>
    </Dialog>
  )
}

const GAP = 8
const LIST_ROW = 70
/** Dikey karenin altındaki iki satırlık başlık. */
const CAPTION = 40

interface EntriesProps {
  /** Boş listenin nedeni arama mı. */
  searching: boolean
  label: string
  shorts: boolean
  kind: CollectionAnalysis['kind']
  entries: CollectionEntry[]
  picked: ReadonlySet<string>
  resetKey: string
  onChange: (next: ReadonlySet<string>) => void
}

/** Sanal liste; Shorts için dikey kareli ızgara. Aynı seçim kuralları ikisinde de geçerli. */
function Entries({ searching, label, shorts, kind, entries, picked, resetKey, onChange }: EntriesProps) {
  const t = useT()
  const lang = useLang()
  const [active, setActive] = useState(0)
  const [view, setView] = useState({ top: 0, width: 760, height: 360 })
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef(0)

  // Kare, kısa pencerede de bütün görünecek kadar küçülür.
  const wanted = Math.max(72, Math.min(112, ((view.height - CAPTION - GAP) * 9) / 16))
  const columns = shorts ? Math.max(1, Math.ceil((view.width + GAP) / (wanted + GAP))) : 1
  const tile = shorts ? (view.width - GAP * (columns - 1)) / columns : view.width
  const rowHeight = shorts ? Math.round((tile * 16) / 9) + CAPTION + GAP : LIST_ROW
  const rows = Math.ceil(entries.length / columns)

  useEffect(() => {
    const node = list.current
    if (!node) return
    const observer = new ResizeObserver(() => setView({ top: node.scrollTop, width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setActive(0)
    anchor.current = 0
    if (list.current) list.current.scrollTop = 0
  }, [resetKey])

  const first = Math.max(0, Math.floor(view.top / rowHeight) - 3) * columns
  const last = Math.min(entries.length, (Math.ceil((view.top + view.height) / rowHeight) + 3) * columns)

  function move(index: number, shift: boolean) {
    const next = Math.max(0, Math.min(entries.length - 1, index))
    setActive(next)
    if (shift) onChange(setRange(picked, entries, anchor.current, next, true))
    else anchor.current = next
    const node = list.current
    if (!node) return
    const top = Math.floor(next / columns) * rowHeight
    if (top < node.scrollTop) node.scrollTop = top
    else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight
  }

  /** Shift ile çapadan buraya kadar aynı duruma getirilir. */
  function toggle(index: number, shift: boolean) {
    const entry = entries[index]
    if (!entry) return
    setActive(index)
    const on = !picked.has(entry.id)
    onChange(setRange(picked, entries, shift ? anchor.current : index, index, on))
    if (!shift) anchor.current = index
  }

  function onKeyDown(event: KeyboardEvent) {
    const page = Math.max(1, Math.floor(view.height / rowHeight)) * columns
    if (event.key === 'ArrowDown') move(active + columns, event.shiftKey)
    else if (event.key === 'ArrowUp') move(active - columns, event.shiftKey)
    else if (event.key === 'ArrowRight' && shorts) move(active + 1, event.shiftKey)
    else if (event.key === 'ArrowLeft' && shorts) move(active - 1, event.shiftKey)
    else if (event.key === 'PageDown') move(active + page, event.shiftKey)
    else if (event.key === 'PageUp') move(active - page, event.shiftKey)
    else if (event.key === 'Home') move(0, event.shiftKey)
    else if (event.key === 'End') move(entries.length - 1, event.shiftKey)
    else if (event.key === ' ') toggle(active, event.shiftKey)
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') onChange(setRange(picked, entries, 0, entries.length - 1, true))
    else return
    event.preventDefault()
  }

  return (
    <div
      ref={list}
      id="picker-list"
      className={shorts ? 'picker-list is-shorts' : 'picker-list'}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-multiselectable="true"
      aria-activedescendant={entries[active] ? `entry-${active}` : undefined}
      onScroll={(event) => setView((v) => ({ ...v, top: (event.target as HTMLElement).scrollTop }))}
      onKeyDown={onKeyDown}
    >
      {!entries.length && <p className="nothing">{searching ? t.collection.noMatch : t.collection.unloaded}</p>}
      <div style={{ height: rows * rowHeight }} role="presentation">
        {entries.slice(first, last).map((entry, i) => {
          const index = first + i
          const on = picked.has(entry.id)
          const isList = sectionOf(entry) === 'playlists'
          const length = !isList && entry.duration !== undefined ? formatDuration(entry.duration) : ''
          const facts = [
            !shorts && kind === 'playlist' ? (entry.author ?? '') : '',
            isList && entry.count !== undefined ? t.collection.listCount(entry.count) : '',
            !shorts && entry.views !== undefined ? t.collection.views(new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(entry.views)) : ''
          ].filter(Boolean)
          return (
            <div
              key={entry.id}
              id={`entry-${index}`}
              role="option"
              aria-selected={on}
              aria-setsize={entries.length}
              aria-posinset={index + 1}
              className={`${shorts ? 'short' : 'entry'}${index === active ? ' is-active' : ''}`}
              style={
                shorts
                  ? { width: tile, height: rowHeight - GAP, transform: `translate(${(index % columns) * (tile + GAP)}px, ${Math.floor(index / columns) * rowHeight}px)` }
                  : { transform: `translateY(${index * rowHeight}px)` }
              }
              onMouseDown={(event) => event.shiftKey && event.preventDefault()}
              onClick={(event) => {
                list.current?.focus({ preventScroll: true })
                toggle(index, event.shiftKey)
              }}
              title={shorts && !isUnnamed(entry.title, entry.url, entry.id) ? entry.title : undefined}
            >
              {shorts ? (
                <>
                  <span className="short-still">
                    <Still src={entry.thumb} fallback={<span className="entry-blank" />} />
                    <span className="entry-box">{on && <Check size={14} strokeWidth={3} />}</span>
                    {!!(length || facts.length) && <span className="thumb-time">{length || facts[0]}</span>}
                    {entry.alreadyDownloaded && <span className="thumb-time short-have" aria-hidden title={t.collection.downloaded}>{t.collection.saved}</span>}
                  </span>
                  {isUnnamed(entry.title, entry.url, entry.id) ? <span className="entry-unnamed">{t.collection.unnamed}</span> : <bdi>{entry.title}</bdi>}
                  {entry.alreadyDownloaded && <span className="sr-only">{t.collection.downloaded}</span>}
                </>
              ) : (
                <>
                  <span className="entry-box">{on && <Check size={14} strokeWidth={3} />}</span>
                  <span className="entry-still">
                    <Still src={entry.thumb} width={96} height={54} fallback={<span className="entry-blank">{isList && <ListVideo size={18} aria-hidden />}</span>} />
                    {length && <span className="thumb-time">{length}</span>}
                  </span>
                  <span className="entry-text">
                    {isUnnamed(entry.title, entry.url, entry.id) ? <span className="entry-unnamed">{t.collection.unnamed}</span> : <bdi>{entry.title}</bdi>}
                    <small>
                      {facts.map((fact) => <span key={fact}>{fact}</span>)}
                      {entry.alreadyDownloaded && <span data-tone="ok">{t.collection.downloaded}</span>}
                    </small>
                  </span>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
