import { Check, Circle, TriangleAlert } from 'lucide-react'
import { useT } from '../../i18n'
import { parseTags, tagsLength, TITLE_LIMIT, type DraftFinding } from '../../lib/analysis'
import { draftChecklist, type DraftCheck } from '../../lib/checklist'
import { countWords, DEFAULT_WPM, HASHTAG_LIMIT, hashtagReport, keywordChecks, MAX_WPM, MIN_WPM, speakingSeconds } from '../../lib/draft'
import { formatDuration } from '../../lib/format'
import { useKept } from '../../lib/kept'
import { useStore } from '../../store/store'
import type { Item } from './Audit'
import { Fold } from './Fold'
import { Templates } from './Templates'
import { ToolHead } from './ToolParts'
import './title.css'

/** Yapıştırılan metin yalnız bellekte durur: şablon olarak kaydedilmedikçe saklanmaz, gönderilmez. */
/** flat: katlanır bölüm olmadan, araç seçicinin altında gösterilir. */
export function Preflight({ flat }: { flat?: boolean }) {
  const t = useT()
  const w = t.research.preflight
  const [title, setTitle] = useKept('preflight-title', '')
  const [description, setDescription] = useKept('preflight-description', '')
  const [tags, setTags] = useKept('preflight-tags', '')
  const [keyword, setKeyword] = useKept('preflight-keyword', '')
  const [script, setScript] = useKept('preflight-script', '')
  const [wpm, setWpm] = useKept('preflight-wpm', String(DEFAULT_WPM))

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
  const rows = draftChecklist(title, description, list)
  const noted = (row: DraftCheck): Item[] => {
    const items = row.findings.map(item)
    if (row.id !== 'hashtags') return items
    if (marks.tooMany) items.push({ id: 'manyHashtags', fact: w.hashtags.tooMany.fact(marks.all.length, HASHTAG_LIMIT), action: w.hashtags.tooMany.action })
    if (marks.repeated.length) items.push({ id: 'repeatedHashtags', fact: w.hashtags.repeated.fact(marks.repeated.join(', ')), action: w.hashtags.repeated.action })
    return items
  }
  /** Satırın yanındaki sayı: kuralın ölçtüğü şey. */
  const measured = (row: DraftCheck): string | undefined => {
    if (row.state === 'wait') return undefined
    if (row.id === 'title') return `${[...title].length}/100`
    if (row.id === 'tags') return `${tagsLength(list)}/500`
    if (row.id === 'hashtags') return String(marks.all.length)
    return undefined
  }
  const notes = rows.reduce((sum, row) => sum + noted(row).length, 0)
  const checks = keywordChecks(keyword, title, description, list)

  const count = countWords(script)
  const seconds = speakingSeconds(count, Number(wpm))
  const length = [...title].length

  const body = (
    <>
      <div className="split preflight-panes">
        <div className="panel preflight-fields">
          <div className="field-head">
            <label htmlFor="preflight-title">{w.field}</label>
            <span className={length > TITLE_LIMIT ? 'is-warn' : undefined}>
              {t.research.trial.chars(length)}
              {length > TITLE_LIMIT && `. ${w.over}`}
            </span>
          </div>
          <input id="preflight-title" className="input" type="text" maxLength={200} value={title} dir="auto" autoComplete="off" placeholder={w.placeholders.title} onChange={(e) => setTitle(e.target.value)} />
          {title.trim() && (
            <button type="button" className="button is-small" onClick={() => useStore.setState({ trialTitle: title.trim() })}>{t.cover.tryIt}</button>
          )}
          <label htmlFor="preflight-description">{w.description}</label>
          <textarea id="preflight-description" className="input chapter-draft" rows={7} maxLength={5000} value={description} dir="auto" placeholder={w.placeholders.description} onChange={(e) => setDescription(e.target.value)} />
          <Templates kind="description" value={description} onChange={setDescription} />
          <label htmlFor="preflight-tags">{w.tags}</label>
          <input id="preflight-tags" className="input" type="text" maxLength={2000} value={tags} dir="auto" autoComplete="off" placeholder={w.placeholders.tags} onChange={(e) => setTags(e.target.value)} />
          <Templates kind="tags" value={tags} onChange={setTags} />
          <label htmlFor="preflight-keyword">{w.keyword.field}</label>
          <input id="preflight-keyword" className="input" type="text" maxLength={100} value={keyword} dir="auto" autoComplete="off" aria-describedby="preflight-keyword-note" onChange={(e) => setKeyword(e.target.value)} />
          <p id="preflight-keyword-note" className="hint">{w.keyword.note}</p>
        </div>

        <div className="panel split-stick preflight-live">
          <h3>{w.listTitle}</h3>
          {/* Boşken de liste durur: neye bakılacağı yazmadan önce görünür. */}
          <p className="panel-lead" role="status">{!filled ? w.empty : notes ? w.count(notes) : t.research.audit.clean}</p>
          {checks.length > 0 && (
            <ul className="check-rows" aria-live="polite">
              {checks.map((check) => {
                const good = check.state === 'together'
                const Icon = good ? Check : TriangleAlert
                return (
                  <li key={check.field}>
                    <Icon size={18} className={good ? 'is-ok' : 'is-warn'} role="img" aria-label={good ? w.states.ok : w.states.warn} />
                    <span>{check.state === 'later' ? w.keyword.later : w.keyword.results[check.field][check.state]}</span>
                  </li>
                )
              })}
            </ul>
          )}
          <ul className="check-rows" aria-live="polite">
            {rows.map((row) => {
              const Icon = row.state === 'ok' ? Check : row.state === 'warn' ? TriangleAlert : Circle
              const value = measured(row)
              return (
                <li key={row.id} data-state={row.state}>
                  <Icon size={18} className={row.state === 'wait' ? 'is-wait' : `is-${row.state}`} role="img" aria-label={w.states[row.state]} />
                  <strong>{w.rules[row.id]}</strong>
                  {value && <span className="check-value">{value}</span>}
                  {noted(row).map((note) => (
                    <p key={note.id}>
                      {note.fact} {note.action}
                    </p>
                  ))}
                </li>
              )
            })}
          </ul>
          {marks.all.length > 0 && (
            <p className="draft-marks">
              {w.hashtags.list(marks.all.length)} <span dir="auto">{marks.all.join(' ')}</span>
            </p>
          )}
        </div>
      </div>

      <div className="split preflight-script">
        <div className="panel preflight-fields">
          <h3>{w.script.title}</h3>
          <label htmlFor="preflight-script">{w.script.field}</label>
          <textarea id="preflight-script" className="input chapter-draft" rows={6} maxLength={100_000} value={script} dir="auto" onChange={(e) => setScript(e.target.value)} />
        </div>
        <div className="panel preflight-fields">
          <label htmlFor="preflight-wpm">{w.script.wpm}</label>
          <input id="preflight-wpm" className="input draft-wpm" type="number" inputMode="numeric" min={MIN_WPM} max={MAX_WPM} value={wpm} aria-invalid={seconds === undefined || undefined} aria-describedby="preflight-wpm-note" onChange={(e) => setWpm(e.target.value)} />
          <p id="preflight-wpm-note" className="hint">{w.script.assumption(DEFAULT_WPM)}</p>
          {count > 0 && seconds !== undefined && <strong className="script-time" aria-hidden>{formatDuration(seconds)}</strong>}
          <p className="script-result">{seconds === undefined ? w.script.badWpm(MIN_WPM, MAX_WPM) : w.script.result(count, formatDuration(seconds))}</p>
        </div>
      </div>
    </>
  )

  if (!flat) return <Fold title={w.title}>{body}</Fold>
  return (
    <section className="tool-page" aria-labelledby="preflight-heading">
      <ToolHead id="preflight-heading" title={w.title} lead={w.note} />
      {body}
    </section>
  )
}
