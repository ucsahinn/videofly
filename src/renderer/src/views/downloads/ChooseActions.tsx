import { useEffect, useState } from 'react'
import type { CollectionChoice, Download, ErrorCode, Preset, Section } from '@shared/types'
import { api } from '../../api'
import { Popover } from '../../components/Popover'
import { errorText, useT } from '../../i18n'
import { SECTION_ORDER, sectionOf } from '../../lib/collection'
import { dict, reportAdd, toast } from '../../store/actions'
import { useStore } from '../../store/store'

const mp3 = (preset: Preset): Preset => ({ ...preset, kind: 'audio', audioFormat: 'mp3' })

async function choose(item: Download, choice: CollectionChoice): Promise<void> {
  const result = await api().chooseEntries(item.id, choice)
  if (result.ok) reportAdd(result.value, { text: item.url })
  else toast(errorText(dict(), result.error.code, item.site).what)
}

type Counts = [Section, number][]

/** Kanalın indirilebilir sekmeleri (oynatma listeleri hariç); satır sayısıyla aynı kaynaktan. */
function useCounts(id: string, wanted: boolean): { counts: Counts | null; error: ErrorCode | null } {
  const [counts, setCounts] = useState<Counts | null>(null)
  const [error, setError] = useState<ErrorCode | null>(null)
  useEffect(() => {
    if (!wanted) return
    let alive = true
    void api()
      .collection(id)
      .then((result) => {
        if (!alive) return
        if (!result.ok) return setError(result.error.code)
        const { entries } = result.value
        setCounts(
          SECTION_ORDER.filter((s) => s !== 'playlists')
            .map((s): [Section, number] => [s, entries.filter((e) => sectionOf(e) === s).length])
            .filter(([, n]) => n > 0)
        )
      })
    return () => {
      alive = false
    }
  }, [id, wanted])
  return { counts, error }
}

/** 'choose' satırının üç yolu: hepsi, MP3 olarak hepsi, seçerek. */
export function ChooseActions({ item, tab }: { item: Download; tab: number }) {
  const t = useT()
  const channel = item.collection?.kind === 'channel'
  const { counts, error } = useCounts(item.id, channel)

  const all = (audio: boolean, className: string) => {
    const label = audio ? t.collection.mp3 : t.collection.all
    const choice: CollectionChoice = { entryIds: null, preset: audio ? mp3(item.preset) : item.preset, asAlbum: audio || undefined }
    // Birden çok sekmede içerik varsa sorulur (Shorts sessizce karışmaz); tek sekmede doğrudan iner.
    if (counts && counts.length > 1) {
      return (
        <Popover trigger={label} label={label} className={className} tabIndex={tab}>
          {(close) => <SectionChooser item={item} counts={counts} choice={choice} onDone={close} />}
        </Popover>
      )
    }
    const run = () => {
      if (!channel) return void choose(item, choice)
      if (counts?.length) return void choose(item, { ...choice, sections: counts.map(([s]) => s) })
      if (error) toast(errorText(dict(), error, item.site).what)
    }
    return (
      <button type="button" className={className} tabIndex={tab} onClick={run}>
        {label}
      </button>
    )
  }

  return (
    <div className="row-choose">
      {all(false, 'button is-small is-outline')}
      {all(true, 'button is-small')}
      <button type="button" className="button is-small" tabIndex={tab} onClick={() => useStore.setState({ dialog: { type: 'collection', id: item.id } })}>
        {t.collection.pick}
      </button>
    </div>
  )
}

function SectionChooser({ item, counts, choice, onDone }: { item: Download; counts: Counts; choice: CollectionChoice; onDone: () => void }) {
  const t = useT()
  const [picked, setPicked] = useState<Set<Section>>(() => new Set<Section>([counts.some(([s]) => s === 'videos') ? 'videos' : counts[0]![0]]))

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
        {counts.map(([section, n]) => (
          <label key={section} className="check">
            <input type="checkbox" checked={picked.has(section)} onChange={() => toggle(section)} />
            <span>{t.collection.sections[section]}</span>
            <small>{n}</small>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="button is-small is-primary" disabled={!total}>
        {total ? t.collection.get(total, 0, audio, audio ? 'MP3' : '') : t.collection.chooseSome}
      </button>
    </form>
  )
}
