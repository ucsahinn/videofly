import type { SavedChannel } from '@shared/types'
import { Bookmark } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { CommitInput, Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { useSavedText } from '../../i18n/savedChannels'
import { ideaTagList } from '../../lib/discover'
import { compact, sameChannel } from '../../lib/research'
import { listChannels, tagsIn } from '../../lib/savedChannels'
import { channelDraft, commitChannelNote, draftNote, openTool, removeChannel, restoreChannel, runResearch, tagChannel, watchChannel } from '../../store/research'
import { useStore } from '../../store/store'

export function SavedChannels({ channels }: { channels: SavedChannel[] }) {
  const [tag, setTag] = useState('')
  const [removed, setRemoved] = useState<SavedChannel>()
  const [status, setStatus] = useState('')
  const undo = useRef<HTMLButtonElement>(null)
  const t = useT()
  const s = useSavedText()
  const tags = tagsIn(channels)
  const chosen = tags.includes(tag) ? tag : ''
  const listed = listChannels(channels, chosen)

  const remove = async (channel: SavedChannel) => {
    const gone = await removeChannel(channel)
    if (!gone) return
    setRemoved(gone)
    setStatus(s.removed(gone.title))
    requestAnimationFrame(() => undo.current?.focus())
  }
  const restore = async () => {
    if (!removed || !(await restoreChannel(removed))) return
    setRemoved(undefined)
    setStatus(s.restored(removed.title))
    const id = removed.id
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-channel="${CSS.escape(id)}"] button`)?.focus())
  }

  return (
    <>
      <div className="saved-undo">
        <p role="status">{status}</p>
        {removed && <button ref={undo} type="button" className="button is-small" onClick={() => void restore()}>{s.undo}</button>}
      </div>
      {!channels.length ? (
        <div className="panel saved-empty">
          <Bookmark size={32} aria-hidden />
          <p>{s.empty}</p>
          <button type="button" className="button is-primary" onClick={() => openTool('feed')}>{s.find}</button>
        </div>
      ) : (
        <>
          <div className="saved-bar">
            {tags.length > 0 && (
              <Select
                label={t.research.tagFilter}
                value={chosen}
                onChange={setTag}
                options={[{ value: '', label: t.research.allTags }, ...tags.map((value) => ({ value, label: value }))]}
              />
            )}
            <p className="saved-count">{s.count(listed.length)}</p>
          </div>
          {!listed.length && <p className="nothing">{s.noTagged}</p>}
          <ul className="saved-channels">
            {listed.map((channel) => (
              <ChannelCard key={channel.id} channel={channel} onRemove={() => void remove(channel)} />
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function ChannelCard({ channel, onRemove }: { channel: SavedChannel; onRemove: () => void }) {
  const t = useT()
  const s = useSavedText()
  const lang = useLang()
  const heading = useId()
  const note = useStore((state) => state.noteDrafts[channelDraft(channel.id)]) ?? channel.note
  const watched = useStore((state) => state.watched.some((w) => sameChannel(w.url, channel.url)))
  const [adding, setAdding] = useState(false)
  const [kept, setKept] = useState(false)
  const count = (value: number | undefined) => (value === undefined ? s.unknown : compact(value, lang))

  // Odaktaki alan ekrandan kalkınca ya da pencere kapanınca blur gelmez.
  useEffect(() => {
    const save = () => void commitChannelNote(channel.id)
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [channel.id])

  const watch = async () => {
    if (adding || watched) return
    setAdding(true)
    await watchChannel(channel.url)
    setAdding(false)
  }

  return (
    <li className="channel-card" data-channel={channel.id}>
      <div className="channel-card-head">
        <Thumb src={channel.thumb} state="done" />
        <h3 id={heading} dir="auto">{channel.title}</h3>
      </div>
      <p className="hint">{s.atSave(new Date(channel.savedAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }))}</p>
      <dl className="channel-facts">
        <div><dt>{s.followers}</dt><dd>{count(channel.followers)}</dd></div>
        <div><dt>{s.median}</dt><dd>{count(channel.medianViews)}</dd></div>
      </dl>
      <CommitInput
        label={`${t.research.tags}: ${channel.title}`}
        placeholder={t.research.tags}
        value={(channel.tags ?? []).join(', ')}
        onCommit={(text) => void tagChannel(channel.id, ideaTagList(text))}
      />
      <textarea
        className="input idea-note"
        rows={2}
        maxLength={2000}
        value={note}
        aria-label={`${t.research.note}: ${channel.title}`}
        placeholder={t.research.note}
        onChange={(event) => { draftNote(channelDraft(channel.id), event.target.value); setKept(false) }}
        onBlur={() => void commitChannelNote(channel.id).then((saved) => saved && setKept(true))}
      />
      <p className="hint" role="status">{kept && t.research.noteSaved}</p>
      <div className="idea-actions">
        <button type="button" className="button is-small" aria-describedby={heading} onClick={() => void runResearch(channel.url, true)}>{s.report}</button>
        <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={watched || adding || undefined} onClick={() => void watch()}>{watched ? s.watching : s.watch}</button>
        <button type="button" className="text-button" aria-describedby={heading} onClick={onRemove}>{s.remove}</button>
      </div>
    </li>
  )
}
