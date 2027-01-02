import type { Idea } from '@shared/types'
import { Bookmark } from 'lucide-react'
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { CommitInput, Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { useSavedText } from '../../i18n/savedChannels'
import { boardColumns } from '../../lib/board'
import { filterIdeas, IDEA_STAGES, ideasCsv, ideaTagList, ideaTags, type IdeaStage } from '../../lib/discover'
import { compact, fileName } from '../../lib/research'
import { useSavedView } from '../../lib/savedChannels'
import { add } from '../../store/actions'
import { commitNote, draftNote, openTool, removeIdea, restoreIdea, runResearch, saveCsv, updateIdea } from '../../store/research'
import { useStore } from '../../store/store'
import { CoverBoard } from './CoverBoard'
import { Multiple } from './parts'
import { SavedChannels } from './SavedChannels'
import { StartCards, ToolHead } from './ToolParts'
import { ViewSwitch } from './ViewSwitch'
import './saved.css'

const DRAG = 'text/x-idea'

/** Kart başka sütunda yeniden kurulur: klavyedeki kullanıcı yerini kaybetmesin. */
async function move(id: string, stage: IdeaStage | ''): Promise<void> {
  await updateIdea(id, { stage: stage || null })
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-idea="${CSS.escape(id)}"] .idea-stage button`)?.focus())
}

export function Saved({ ideas }: { ideas: Idea[] }) {
  const [stage, setStage] = useState<IdeaStage | ''>('')
  const [tag, setTag] = useState('')
  const [over, setOver] = useState<string>()
  const [removed, setRemoved] = useState<Idea>()
  const [status, setStatus] = useState('')
  const undo = useRef<HTMLButtonElement>(null)
  const view = useSavedView((s) => s.view)
  const kind = useSavedView((s) => s.kind)
  const channels = useStore((s) => s.savedChannels)
  const s = useSavedText()
  const t = useT()
  const lang = useLang()
  const w = t.research.savedPage
  const tags = ideaTags(ideas)
  // Süzülen etiket silinirse süzgeç de kalkar.
  const chosenTag = tags.includes(tag) ? tag : ''
  // Panoda aşama süzgeci yoktur: sütunlar zaten aşamadır.
  const listed = filterIdeas(ideas, view === 'list' ? stage : '', chosenTag)
  const exportCsv = () => {
    const { noteDrafts } = useStore.getState()
    const current = listed.map((idea) => ({ ...idea, note: noteDrafts[idea.id] ?? idea.note }))
    void saveCsv(fileName(t.research.ideas), ideasCsv(current, [...t.research.ideaHeaders, ...t.research.ideaExtra], lang, t.research.stages))
  }
  const onRemoved = (idea: Idea) => {
    setRemoved(idea)
    setStatus(s.removed(idea.title))
    requestAnimationFrame(() => undo.current?.focus())
  }
  const restore = async () => {
    if (!removed || !(await restoreIdea(removed))) return
    setRemoved(undefined)
    setStatus(s.restored(removed.title))
    const id = removed.id
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-idea="${CSS.escape(id)}"] .idea-stage button`)?.focus())
  }
  const drag = (event: DragEvent, column: string) => {
    if (!event.dataTransfer.types.includes(DRAG)) return
    event.preventDefault()
    event.stopPropagation()
    setOver(column)
  }

  return (
    <section className="tool-page saved-page" aria-labelledby="ideas-heading">
      <ToolHead id="ideas-heading" title={t.research.ideas} lead={kind === 'channels' ? s.lead : w.lead} />
      <ViewSwitch<'videos' | 'channels'>
        label={s.kind}
        views={[{ key: 'videos', name: `${s.videos} (${ideas.length})` }, { key: 'channels', name: `${s.channels} (${channels.length})` }]}
        value={kind}
        onChange={(next) => useSavedView.setState({ kind: next })}
      />
      {kind === 'videos' && (
        <div className="saved-undo">
          <p role="status">{status}</p>
          {removed && <button ref={undo} type="button" className="button is-small" onClick={() => void restore()}>{s.undo}</button>}
        </div>
      )}
      {kind === 'channels' ? (
        <SavedChannels channels={channels} />
      ) : !ideas.length ? (
        <>
          <div className="panel saved-empty">
            <Bookmark size={32} aria-hidden />
            <p>{w.empty}</p>
            <button type="button" className="button is-primary" onClick={() => openTool('feed')}>{w.find}</button>
          </div>
          <StartCards
            items={w.start.map((card, i) => ({
              ...card,
              visual:
                i === 0 ? <span className="sk-row"><span className="sk-cover"><b>6×</b></span><span className="sk-cover" /></span>
                : i === 1 ? <span className="sk-row">{[0, 1, 2].map((n) => <span key={n} className="sk-cover" />)}</span>
                : <>{[0, 1, 2].map((n) => <span key={n} className="sk-row"><span className="sk-line" /></span>)}</>
            }))}
          />
        </>
      ) : (
        <>
          <div className="saved-bar">
            <ViewSwitch<'board' | 'list' | 'covers'> label={w.view} views={[{ key: 'board', name: w.board }, { key: 'list', name: w.list }, { key: 'covers', name: s.covers }]} value={view} onChange={(next) => useSavedView.setState({ view: next })} />
            {view === 'list' && (
              <Select<IdeaStage | ''>
                label={t.research.stageFilter}
                value={stage}
                onChange={setStage}
                options={[{ value: '', label: t.research.allStages }, ...IDEA_STAGES.map((value) => ({ value, label: t.research.stages[value] }))]}
              />
            )}
            {tags.length > 0 && (
              <Select
                label={t.research.tagFilter}
                value={chosenTag}
                onChange={setTag}
                options={[{ value: '', label: t.research.allTags }, ...tags.map((value) => ({ value, label: value }))]}
              />
            )}
            <p className="saved-count">{w.count(listed.length)}</p>
            <button type="button" className="button is-small" onClick={exportCsv}>{t.research.csv}</button>
          </div>
          {!listed.length && <p className="nothing">{t.research.noIdeas}</p>}
          {view === 'covers' ? (
            <CoverBoard ideas={listed} tag={chosenTag} />
          ) : view === 'board' ? (
            <>
              <p className="hint">{w.move}</p>
              <div className="board">
                {boardColumns(listed).map((column) => {
                  const name = column.stage ? t.research.stages[column.stage] : t.research.stageNone
                  const key = column.stage || 'none'
                  return (
                    <section
                      key={key}
                      className="board-column"
                      aria-label={name}
                      data-over={over === key || undefined}
                      onDragEnter={(e) => drag(e, key)}
                      onDragOver={(e) => drag(e, key)}
                      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(undefined)}
                      onDrop={(e) => {
                        const id = e.dataTransfer.getData(DRAG)
                        if (!id) return
                        drag(e, key)
                        setOver(undefined)
                        if (ideas.find((i) => i.id === id)?.stage !== (column.stage || undefined)) void updateIdea(id, { stage: column.stage || null })
                      }}
                    >
                      <h3>
                        {name} <span>{column.ideas.length}</span>
                      </h3>
                      <ul>
                        {column.ideas.map((idea) => (
                          <SavedIdea key={idea.id} idea={idea} board onRemoved={onRemoved} />
                        ))}
                      </ul>
                    </section>
                  )
                })}
              </div>
            </>
          ) : (
            <ul className="idea-list">
              {listed.map((idea) => (
                <SavedIdea key={idea.id} idea={idea} onRemoved={onRemoved} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

function SavedIdea({ idea, board, onRemoved }: { idea: Idea; board?: boolean; onRemoved: (idea: Idea) => void }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const note = useStore((s) => s.noteDrafts[idea.id]) ?? idea.note
  const [added, setAdded] = useState(false)
  const [kept, setKept] = useState(false)
  const [editing, setEditing] = useState(false)
  // Kaydedilmemiş yazı varsa alanlar açık kalır: başarısız kayıtta gözden kaybolmasın.
  const unsaved = useStore((s) => s.noteDrafts[idea.id] !== undefined)
  const open = editing || unsaved
  const card = useRef<HTMLLIElement>(null)
  const toggle = () => {
    setEditing(!editing)
    if (!editing) requestAnimationFrame(() => card.current?.querySelector<HTMLElement>('.idea-fields input')?.focus())
  }
  const Title = board ? 'h4' : 'h3'

  // Odaktaki alan ekrandan kalkınca ya da pencere kapanınca blur gelmez.
  useEffect(() => {
    const save = () => void commitNote(idea.id)
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [idea.id])

  const get = async () => {
    if (added) return
    setAdded(true)
    const result = await add({ text: idea.url })
    if (!result.added.length) setAdded(false)
  }

  return (
    <li ref={card} className="idea-card" data-idea={idea.id}>
      <div
        className="idea-cover"
        draggable={board || undefined}
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAG, idea.id)
          event.dataTransfer.effectAllowed = 'move'
        }}
      >
        <Thumb src={idea.thumb} state="done">
          <Multiple value={idea.multiple} />
        </Thumb>
      </div>
      <div className="idea-body">
        <Title id={heading} dir="auto">{idea.title}</Title>
        <p className="row-meta">
          {idea.author && <span>{idea.author}</span>}
          {idea.views !== undefined && <span>{t.collection.views(compact(idea.views, lang))}</span>}
        </p>
        <div className="idea-stage">
          <Select<IdeaStage | ''>
            label={`${t.research.stage}: ${idea.title}`}
            value={idea.stage ?? ''}
            onChange={(value) => void (board ? move(idea.id, value) : updateIdea(idea.id, { stage: value || null }))}
            options={[{ value: '', label: board ? t.research.stageUnset : t.research.stageNone }, ...IDEA_STAGES.map((value) => ({ value, label: t.research.stages[value] }))]}
          />
        </div>
        {open ? (
          <div className="idea-fields">
          <CommitInput
            label={`${t.research.tags}: ${idea.title}`}
            placeholder={t.research.tags}
            value={(idea.tags ?? []).join(', ')}
            onCommit={(text) => updateIdea(idea.id, { tags: ideaTagList(text) })}
          />
          <textarea
            className="input idea-note"
            rows={2}
            maxLength={2000}
            value={note}
            aria-label={`${t.research.note}: ${idea.title}`}
            placeholder={t.research.note}
            onChange={(event) => { draftNote(idea.id, event.target.value); setKept(false) }}
            onBlur={() => void commitNote(idea.id).then((saved) => saved && setKept(true))}
          />
          </div>
        ) : (
          <>
            {!!idea.tags?.length && <ul className="idea-tags" aria-label={t.research.tags}>{idea.tags.map((value) => <li key={value} dir="auto">{value}</li>)}</ul>}
            {idea.note && <p className="idea-text" dir="auto">{idea.note}</p>}
          </>
        )}
        <p className="hint" role="status">{kept && t.research.noteSaved}</p>
        <div className="idea-actions">
          <button type="button" className="button is-small" aria-describedby={heading} onClick={() => void runResearch(idea.url, true)}>{t.research.inspect}</button>
          <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={added || undefined} onClick={() => void get()}>{added ? t.search.added : t.search.get}</button>
          <button type="button" className="button is-small" aria-describedby={heading} aria-expanded={open} onClick={toggle}>{t.research.editIdea}</button>
          <button type="button" className="text-button" aria-describedby={heading} onClick={() => removeIdea(idea, onRemoved)}>{t.research.removeIdea}</button>
        </div>
      </div>
    </li>
  )
}
