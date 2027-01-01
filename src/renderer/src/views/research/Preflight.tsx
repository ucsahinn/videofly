import { useState } from 'react'
import { useT } from '../../i18n'
import { draftAudit, parseTags, TITLE_LIMIT, type DraftFinding } from '../../lib/analysis'
import { useStore } from '../../store/store'
import { Findings, type Item } from './Audit'
import { Fold } from './Fold'

/** Yapıştırılan metin yalnız bu bileşende durur: saklanmaz, gönderilmez. */
export function Preflight() {
  const t = useT()
  const w = t.research.preflight
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')

  const item = (f: DraftFinding): Item => {
    switch (f.id) {
      case 'longTitle':
        return { id: f.id, fact: w.longTitle.fact(f.length, f.head), action: w.longTitle.action }
      case 'overLimit':
        return { id: f.id, fact: w.overLimit.fact(f.length), action: w.overLimit.action }
      case 'capsWords':
        return { id: f.id, fact: w.capsWords.fact(f.words.join(', ')), action: w.capsWords.action }
      case 'emptyIntro':
        return { id: f.id, fact: t.research.audit.emptyIntro.fact, action: t.research.audit.emptyIntro.action }
      case 'chapters':
        return { id: f.id, fact: w.chapters.fact, action: t.research.chapters.problems[f.problem] }
      case 'links':
        return { id: f.id, fact: w.links.fact(f.count), action: w.links.action }
      case 'longTags':
        return { id: f.id, fact: w.longTags.fact(f.length), action: w.longTags.action }
      case 'repeatedTags':
        return { id: f.id, fact: w.repeatedTags.fact(f.tags.join(', ')), action: w.repeatedTags.action }
    }
  }

  const list = parseTags(tags)
  const filled = !!(title.trim() || description.trim() || list.length)
  const items = filled ? draftAudit(title, description, list).map(item) : []

  return (
    <Fold title={w.title}>
      <p className="hint">{w.note}</p>
      <div className="preflight-fields">
        <label htmlFor="preflight-title">{w.field}</label>
        <input id="preflight-title" className="input" type="text" maxLength={200} value={title} dir="auto" autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        <p className="hint">{t.research.trial.chars([...title].length)}{[...title].length > TITLE_LIMIT && `. ${w.over}`}</p>
        <label htmlFor="preflight-description">{w.description}</label>
        <textarea id="preflight-description" className="input chapter-draft" rows={6} maxLength={5000} value={description} dir="auto" onChange={(e) => setDescription(e.target.value)} />
        <label htmlFor="preflight-tags">{w.tags}</label>
        <input id="preflight-tags" className="input" type="text" maxLength={2000} value={tags} dir="auto" autoComplete="off" onChange={(e) => setTags(e.target.value)} />
      </div>
      {title.trim() && (
        <button type="button" className="button is-small" onClick={() => useStore.setState({ trialTitle: title.trim() })}>{t.cover.tryIt}</button>
      )}
      <p className="hint" role="status">{filled && items.length > 0 && w.count(items.length)}</p>
      {filled && <Findings items={items} />}
    </Fold>
  )
}
