import { useRef, useState } from 'react'
import { useT } from '../../i18n'
import { addTemplate, insertTemplate, loadTemplates, NAME_MAX, removeTemplate, restoreTemplate, TEMPLATE_LIMIT, type Template, type TemplateError, type TemplateKind, type TemplateResult } from '../../lib/templates'
import { copyText } from '../../store/research'
import './title.css'

const storage = () => localStorage

export function Templates({ kind, value, onChange }: { kind: TemplateKind; value: string; onChange: (next: string) => void }) {
  const t = useT()
  const s = t.research.preflight.templates
  const [loaded] = useState(() => loadTemplates(storage))
  const [list, setList] = useState(loaded.list)
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<TemplateError | 'long' | undefined>(loaded.failed ? 'store' : undefined)
  const [removed, setRemoved] = useState<{ template: Template; at: number }>()
  const [done, setDone] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const undo = useRef<HTMLButtonElement>(null)

  const apply = (result: TemplateResult, said: string): boolean => {
    if (!result.ok) {
      setProblem(result.error)
      setDone('')
      return false
    }
    setList(result.list)
    setProblem(undefined)
    setDone(said)
    return true
  }

  const save = () => {
    if (apply(addTemplate(storage, { id: crypto.randomUUID(), kind, name, text: value }), s.saved(name.trim()))) {
      setName('')
      setRemoved(undefined)
    }
  }
  const remove = (template: Template) => {
    const at = loadTemplates(storage).list.findIndex((x) => x.id === template.id)
    if (!apply(removeTemplate(storage, template.id), s.deleted(template.name))) return
    setRemoved({ template, at })
    requestAnimationFrame(() => undo.current?.focus())
  }
  const restore = () => {
    if (!removed) return
    if (!apply(restoreTemplate(storage, removed.template, removed.at), s.restored(removed.template.name))) return
    setRemoved(undefined)
    field.current?.focus()
  }
  const insert = (template: Template) => {
    const next = insertTemplate(kind, value, template.text)
    if (next === undefined) {
      setProblem('long')
      return setDone('')
    }
    onChange(next)
    setProblem(undefined)
    setDone(s.inserted(template.name))
  }

  const mine = list.filter((x) => x.kind === kind)
  const label = s.kinds[kind]
  return (
    <details className="templates">
      <summary>{s.title(label, mine.length)}</summary>
      {loaded.damaged && <p className="hint" role="alert">{s.damaged}</p>}
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <input ref={field} className="input" type="text" maxLength={NAME_MAX} value={name} dir="auto" autoComplete="off" aria-label={s.name(label)} placeholder={s.name(label)} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="button is-small">{s.save}</button>
      </form>
      {problem && <p className="hint" role="alert">{s.problems[problem](TEMPLATE_LIMIT)}</p>}
      <p className="hint" role="status">{done}</p>
      {removed && (
        <button ref={undo} type="button" className="button is-small" onClick={restore}>{s.undo(removed.template.name)}</button>
      )}
      {mine.length ? (
        <ul className="template-list">
          {mine.map((template) => (
            <li key={template.id}>
              <strong dir="auto">{template.name}</strong>
              <span className="template-text" dir="auto">{template.text}</span>
              <span className="template-actions">
                <button type="button" className="text-button" aria-label={s.insertNamed(template.name)} onClick={() => insert(template)}>{s.insert}</button>
                <button type="button" className="text-button" aria-label={s.copyNamed(template.name)} onClick={() => void copyText(template.text, s.copied)}>{s.copy}</button>
                <button type="button" className="text-button" aria-label={s.deleteNamed(template.name)} onClick={() => remove(template)}>{s.remove}</button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{s.none}</p>
      )}
    </details>
  )
}
