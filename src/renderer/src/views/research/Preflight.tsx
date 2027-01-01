import { useState } from 'react'
import { useT } from '../../i18n'
import { draftAudit, parseTags, TITLE_LIMIT, type DraftFinding } from '../../lib/analysis'
import { countWords, DEFAULT_WPM, HASHTAG_LIMIT, hashtagReport, keywordChecks, MAX_WPM, MIN_WPM, speakingSeconds } from '../../lib/draft'
import { formatDuration } from '../../lib/format'
import { useStore } from '../../store/store'
import { Findings, type Item } from './Audit'
import { Fold } from './Fold'
import { Templates } from './Templates'
import './title.css'

/** Yapıştırılan metin yalnız bu bileşende durur: şablon olarak kaydedilmedikçe saklanmaz, gönderilmez. */
/** flat: katlanır bölüm olmadan, araç seçicinin altında gösterilir. */
export function Preflight({ flat }: { flat?: boolean }) {
  const t = useT()
  const w = t.research.preflight
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  const [keyword, setKeyword] = useState('')
  const [script, setScript] = useState('')
  const [wpm, setWpm] = useState(String(DEFAULT_WPM))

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
  const marks = hashtagReport(title, description)
  const items = filled ? draftAudit(title, description, list).map(item) : []
  if (marks.tooMany) items.push({ id: 'manyHashtags', fact: w.hashtags.tooMany.fact(marks.all.length, HASHTAG_LIMIT), action: w.hashtags.tooMany.action })
  if (marks.repeated.length) items.push({ id: 'repeatedHashtags', fact: w.hashtags.repeated.fact(marks.repeated.join(', ')), action: w.hashtags.repeated.action })
  const checks = keywordChecks(keyword, title, description, list)

  const count = countWords(script)
  const seconds = speakingSeconds(count, Number(wpm))

  const body = (
    <>
      <p className="hint">{w.note}</p>
      <div className="tool-panes preflight-panes">
        <div>
          <div className="preflight-fields">
            <label htmlFor="preflight-title">{w.field}</label>
            <input id="preflight-title" className="input" type="text" maxLength={200} value={title} dir="auto" autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
            <p className="hint">{t.research.trial.chars([...title].length)}{[...title].length > TITLE_LIMIT && `. ${w.over}`}</p>
            <label htmlFor="preflight-description">{w.description}</label>
            <textarea id="preflight-description" className="input chapter-draft" rows={6} maxLength={5000} value={description} dir="auto" onChange={(e) => setDescription(e.target.value)} />
            <Templates kind="description" value={description} onChange={setDescription} />
            <label htmlFor="preflight-tags">{w.tags}</label>
            <input id="preflight-tags" className="input" type="text" maxLength={2000} value={tags} dir="auto" autoComplete="off" onChange={(e) => setTags(e.target.value)} />
            <Templates kind="tags" value={tags} onChange={setTags} />
            <label htmlFor="preflight-keyword">{w.keyword.field}</label>
            <input id="preflight-keyword" className="input" type="text" maxLength={100} value={keyword} dir="auto" autoComplete="off" aria-describedby="preflight-keyword-note" onChange={(e) => setKeyword(e.target.value)} />
            <p id="preflight-keyword-note" className="hint">{w.keyword.note}</p>
          </div>
          {title.trim() && (
            <button type="button" className="button is-small" onClick={() => useStore.setState({ trialTitle: title.trim() })}>{t.cover.tryIt}</button>
          )}
        </div>
        <div className="tool-live">
          {!filled && <p className="hint">{w.empty}</p>}
          <ul className="draft-lines" aria-live="polite">
            {checks.map((check) => (
              <li key={check.field}>{check.state === 'later' ? w.keyword.later : w.keyword.results[check.field][check.state]}</li>
            ))}
          </ul>
          {marks.all.length > 0 && (
            <p className="draft-marks">
              {w.hashtags.list(marks.all.length)} <span dir="auto">{marks.all.join(' ')}</span>
            </p>
          )}
          <p className="hint" role="status">{filled && items.length > 0 && w.count(items.length)}</p>
          {filled && <Findings items={items} />}

        </div>
      </div>

      <h4>{w.script.title}</h4>
      <div className="tool-panes">
        <div className="preflight-fields">
          <label htmlFor="preflight-script">{w.script.field}</label>
          <textarea id="preflight-script" className="input chapter-draft" rows={6} maxLength={100_000} value={script} dir="auto" onChange={(e) => setScript(e.target.value)} />
          <label htmlFor="preflight-wpm">{w.script.wpm}</label>
          <input id="preflight-wpm" className="input draft-wpm" type="number" inputMode="numeric" min={MIN_WPM} max={MAX_WPM} value={wpm} aria-invalid={seconds === undefined || undefined} aria-describedby="preflight-wpm-note" onChange={(e) => setWpm(e.target.value)} />
          <p id="preflight-wpm-note" className="hint">{w.script.assumption(DEFAULT_WPM)}</p>
        </div>
        <div className="tool-live">
          <p>
            {seconds === undefined ? w.script.badWpm(MIN_WPM, MAX_WPM) : w.script.result(count, formatDuration(seconds))}
          </p>
        </div>
      </div>
    </>
  )

  if (!flat) return <Fold title={w.title}>{body}</Fold>
  return (
    <section className="tool" aria-labelledby="preflight-heading">
      <h2 id="preflight-heading">{w.title}</h2>
      {body}
    </section>
  )
}
