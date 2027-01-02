import { Fragment, useEffect, useState } from 'react'
import type { CollectionChoice, Download, ErrorCode, Preset, Section } from '@shared/types'
import { api } from '../../api'
import { Popover } from '../../components/Popover'
import { errorText, useT } from '../../i18n'
import { SECTION_ORDER, tabCounts } from '../../lib/collection'
import { dict, reportAdd, toast } from '../../store/actions'
import { useStore } from '../../store/store'

const mp3 = (preset: Preset): Preset => ({ ...preset, kind: 'audio', audioFormat: 'mp3' })

/** Yanıtı beklenen satırlar: çift tıklama ikinci isteği göndermez. */
const choosing = new Set<string>()

async function choose(item: Download, choice: CollectionChoice): Promise<void> {
  if (choosing.has(item.id)) return
  choosing.add(item.id)
  const result = await api().chooseEntries(item.id, choice).finally(() => choosing.delete(item.id))
  if (result.ok) reportAdd(result.value, { text: item.url })
  else toast(errorText(dict(), result.error.code, item.site).what)
}

type Counts = [Section, number][]
interface Listing { counts: Counts; failed: Section[]; audioOnly: boolean; partial: boolean }
type Key = 'all' | 'mp3'

/** Kanalın indirilebilir sekmeleri; satır sayısıyla aynı kaynaktan. Yeniden denerken eldeki sayılar kalır. */
function useListing(id: string) {
  const [data, setData] = useState<Listing | null>(null)
  const [error, setError] = useState<ErrorCode | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    void api()
      .collection(id, attempt > 0)
      .then((result) => {
        if (!alive) return
        setLoading(false)
        if (!result.ok) return setError(result.error.code)
        const { entries, failedSections, audioOnly, partial } = result.value
        setData({ counts: tabCounts(entries), failed: failedSections ?? [], audioOnly: !!audioOnly, partial: !!partial })
      })
    return () => {
      alive = false
    }
  }, [id, attempt])
  const reload = () => {
    setLoading(true)
    setError(null)
    setAttempt((n) => n + 1)
  }
  return { data, error, loading, reload }
}

/** Tek ve eksiksiz sekme: sorulacak bir şey yok. */
const isPlain = (data: Listing) => data.counts.length === 1 && !data.failed.length && !data.partial

/** 'choose' satırının üç yolu: hepsi, MP3 olarak hepsi, seçerek. */
export function ChooseActions({ item, tab }: { item: Download; tab: number }) {
  const t = useT()
  const channel = item.collection?.kind === 'channel'
  const { data, error, loading, reload } = useListing(item.id)
  // Sayılar gelmeden basılan düğme: tıklama unutulmaz, sonuç gelince uygulanır.
  const [waiting, setWaiting] = useState<Key | null>(null)
  const [open, setOpen] = useState<Key | null>(null)

  const choiceFor = (key: Key): CollectionChoice => ({
    entryIds: null, preset: key === 'mp3' ? mp3(item.preset) : item.preset, asAlbum: key === 'mp3' || undefined
  })
  const openPicker = () => useStore.setState({ dialog: { type: 'collection', id: item.id } })

  useEffect(() => {
    if (!waiting || loading) return
    setWaiting(null)
    // Birden çok sekmede içerik varsa sorulur (Shorts sessizce karışmaz); tek sekmede doğrudan iner.
    if (error || !data) setOpen(waiting)
    else if (isPlain(data)) void choose(item, { ...choiceFor(waiting), sections: data.counts.map(([s]) => s) })
    else if (data.counts.length) setOpen(waiting)
    else openPicker()
  }, [waiting, loading])

  const all = (key: Key, className: string) => {
    const label = key === 'mp3' ? t.collection.mp3 : t.collection.all
    if (!channel) {
      return (
        <button type="button" className={className} tabIndex={tab} onClick={() => void choose(item, choiceFor(key))}>
          {label}
        </button>
      )
    }
    return (
      <Popover
        trigger={label}
        label={label}
        className={className}
        tabIndex={tab}
        open={open === key}
        onOpenChange={(next) => setOpen(next ? key : null)}
        onTrigger={() => (open === key ? setOpen(null) : setWaiting(key))}
        busy={waiting === key}
        popup={!data || !isPlain(data)}
      >
        {(close) =>
          data && !error ? (
            <SectionChooser item={item} listing={data} choice={choiceFor(key)} retrying={loading} onRetry={reload} onDone={close} />
          ) : (
            <div className="popbox-error" role="alert">
              <p>{errorText(t, error ?? 'unknown', item.site).what}</p>
              <button
                type="button"
                className="button is-small"
                onClick={() => {
                  setOpen(null)
                  reload()
                  setWaiting(key)
                }}
              >
                {t.row.retry}
              </button>
            </div>
          )
        }
      </Popover>
    )
  }

  return (
    <div className="row-choose">
      {/* Yalnız ses sunan sitede ilk ve öne çıkan yol MP3. */}
      {(data?.audioOnly ? (['mp3', 'all'] as const) : (['all', 'mp3'] as const)).map((key, i) => (
        <Fragment key={key}>{all(key, i ? 'button is-small' : 'button is-small is-outline')}</Fragment>
      ))}
      <button type="button" className="button is-small" tabIndex={tab} onClick={openPicker}>
        {t.collection.pick}
      </button>
    </div>
  )
}

interface ChooserProps {
  item: Download
  listing: Listing
  choice: CollectionChoice
  retrying: boolean
  onRetry: () => void
  onDone: () => void
}

function SectionChooser({ item, listing: { counts, failed, partial }, choice, retrying, onRetry, onDone }: ChooserProps) {
  const t = useT()
  const [picked, setPicked] = useState<Set<Section>>(
    () => new Set<Section>(counts.some(([s]) => s === 'videos') ? ['videos'] : counts.slice(0, 1).map(([s]) => s))
  )
  const sections = counts.filter(([s]) => picked.has(s)).map(([s]) => s)
  const total = counts.reduce((sum, [s, n]) => sum + (picked.has(s) ? n : 0), 0)
  const audio = choice.preset?.kind === 'audio'
  const toggle = (section: Section) =>
    setPicked((current) => {
      const next = new Set(current)
      if (!next.delete(section)) next.add(section)
      return next
    })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onDone()
        void choose(item, { ...choice, sections })
      }}
    >
      <fieldset>
        <legend>{t.collection.whichTabs}</legend>
        {SECTION_ORDER.map((section) => {
          const n = counts.find(([s]) => s === section)?.[1]
          const gone = failed.includes(section)
          if (n === undefined && !gone) return null
          return (
            <label key={section} className={gone ? 'check is-failed' : 'check'}>
              <input type="checkbox" disabled={gone} checked={!gone && picked.has(section)} onChange={() => toggle(section)} />
              <span>{t.collection.sections[section]}</span>
              <small>{gone ? t.collection.tabFailed : n}</small>
            </label>
          )
        })}
      </fieldset>
      {partial && <p role="status">{t.collection.partialList}</p>}
      {failed.length > 0 && (
        <button type="button" className="text-button popbox-retry" disabled={retrying} onClick={onRetry}>
          {t.row.retry}
        </button>
      )}
      <button type="submit" className="button is-small is-primary" disabled={!total}>
        {total ? t.collection.get(total, 0, audio, audio ? 'MP3' : '') : t.collection.chooseSome}
      </button>
    </form>
  )
}
