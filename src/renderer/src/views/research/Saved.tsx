import type { Idea } from '@shared/types'
import { useEffect, useId, useState } from 'react'
import { api } from '../../api'
import { CommitInput, Select } from '../../components/controls'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { filterIdeas, IDEA_STAGES, ideasCsv, ideaTagList, ideaTags, type IdeaStage } from '../../lib/discover'
import { compact, fileName, multipleNumber } from '../../lib/research'
import { add, dict, toast } from '../../store/actions'
import { commitNote, draftNote, removeIdea, runResearch, saveCsv } from '../../store/research'
import { useStore } from '../../store/store'

/** Başlangıç ekranı uzamasın: önce bu kadarı görünür. */
const IDEAS_SHOWN = 5

export function Saved({ ideas }: { ideas: Idea[] }) {
  const [all, setAll] = useState(false)
  const [stage, setStage] = useState<IdeaStage | ''>('')
  const [tag, setTag] = useState('')
  const t = useT()
  const lang = useLang()
  const tags = ideaTags(ideas)
  // Süzülen etiket silinirse süzgeç de kalkar.
  const chosenTag = tags.includes(tag) ? tag : ''
  const listed = filterIdeas(ideas, stage, chosenTag)
  const exportCsv = () => {
    const { noteDrafts } = useStore.getState()
    const current = listed.map((idea) => ({ ...idea, note: noteDrafts[idea.id] ?? idea.note }))
    void saveCsv(fileName(t.research.ideas), ideasCsv(current, [...t.research.ideaHeaders, ...t.research.ideaExtra], lang, t.research.stages))
  }
  return (
    <section aria-labelledby="ideas-heading">
      <div className="section-head">
        <h2 id="ideas-heading">{t.research.ideas}</h2>
        <button type="button" className="text-button" onClick={exportCsv}>{t.research.csv}</button>
      </div>
      <div className="research-filters">
        <Select<IdeaStage | ''>
          label={t.research.stageFilter}
          value={stage}
          onChange={setStage}
          options={[{ value: '', label: t.research.allStages }, ...IDEA_STAGES.map((value) => ({ value, label: t.research.stages[value] }))]}
        />
        {tags.length > 0 && (
          <Select
            label={t.research.tagFilter}
            value={chosenTag}
            onChange={setTag}
            options={[{ value: '', label: t.research.allTags }, ...tags.map((value) => ({ value, label: value }))]}
          />
        )}
      </div>
      {!listed.length && <p className="nothing">{t.research.noIdeas}</p>}
      <ul className="ideas">
        {(all ? listed : listed.slice(0, IDEAS_SHOWN)).map((idea) => (
          <SavedIdea key={idea.id} idea={idea} />
        ))}
      </ul>
      {listed.length > IDEAS_SHOWN && (
        <button type="button" className="text-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t.research.showLess : t.research.showAll(listed.length)}</button>
      )}
    </section>
  )
}

async function updateIdea(id: string, patch: Parameters<ReturnType<typeof api>['updateIdea']>[1], apply: Partial<Idea>): Promise<void> {
  try {
    await api().updateIdea(id, patch)
    useStore.setState((s) => ({ ideas: s.ideas.map((i) => (i.id === id ? { ...i, ...apply } : i)) }))
  } catch {
    toast(dict().subs.operationFailed)
  }
}

function SavedIdea({ idea }: { idea: Idea }) {
  const t = useT()
  const lang = useLang()
  const heading = useId()
  const note = useStore((s) => s.noteDrafts[idea.id]) ?? idea.note
  const [added, setAdded] = useState(false)
  const [kept, setKept] = useState(false)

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
    <li className="watch">
      <Thumb src={idea.thumb} state="done" />
      <div className="watch-body">
        <h3 id={heading} dir="auto">{idea.title}</h3>
        <p className="row-meta">
          {idea.author && <span>{idea.author}</span>}
          {idea.views !== undefined && <span>{t.collection.views(compact(idea.views, lang))}</span>}
          {idea.multiple !== undefined && <span>{t.research.times(multipleNumber(idea.multiple, lang))}</span>}
        </p>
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
        <p className="hint" role="status">{kept && t.research.noteSaved}</p>
        <div className="idea-meta">
          <Select<IdeaStage | ''>
            label={`${t.research.stage}: ${idea.title}`}
            value={idea.stage ?? ''}
            onChange={(value) => void updateIdea(idea.id, { stage: value || null }, { stage: value || undefined })}
            options={[{ value: '', label: t.research.stageNone }, ...IDEA_STAGES.map((value) => ({ value, label: t.research.stages[value] }))]}
          />
          <CommitInput
            label={`${t.research.tags}: ${idea.title}`}
            placeholder={`${t.research.tags} (${t.research.tagsHint})`}
            value={(idea.tags ?? []).join(', ')}
            onCommit={(text) => { const tags = ideaTagList(text); void updateIdea(idea.id, { tags }, { tags }) }}
          />
        </div>
        <div className="watch-actions">
          <button type="button" className="button is-small" aria-describedby={heading} onClick={() => void runResearch(idea.url, true)}>{t.research.inspect}</button>
          <button type="button" className="button is-small" aria-describedby={heading} aria-disabled={added || undefined} onClick={() => void get()}>{added ? t.search.added : t.search.get}</button>
          <button type="button" className="text-button" aria-describedby={heading} onClick={() => removeIdea(idea)}>{t.research.removeIdea}</button>
        </div>
      </div>
    </li>
  )
}
