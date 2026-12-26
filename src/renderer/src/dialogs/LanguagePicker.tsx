import { ChevronDown, Search } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import type { LangOption } from '@shared/types'
import { useLang, useT } from '../i18n'
import { languageLabel, splitLanguages } from '../lib/languages'
import { matches } from '../lib/list'

interface Props {
  title: string
  options: LangOption[]
  selected: string[]
  onToggle: (code: string, on: boolean) => void
  preferred: string[]
  originals: string[]
  /** Elle hazırlanmış olanlar da baştan görünsün (altyazı). */
  human?: boolean
  hint?: string
}

export function LanguagePicker({ title, options, selected, onToggle, preferred, originals, human = false, hint }: Props) {
  const t = useT()
  const lang = useLang()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const toggle = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const panel = useId()

  // Sıra seçimle değişmez; listeden seçilenler sona eklenir.
  const [pinned] = useState(preferred)
  const { featured, rest } = splitLanguages(options, pinned, originals, human)
  const chips = [...featured, ...rest.filter((o) => selected.includes(o.code))]
  const collator = new Intl.Collator(lang)
  const named = rest.map((option) => ({ option, name: languageLabel(option, lang) })).sort((a, b) => collator.compare(a.name, b.name))
  const found = query.trim() ? named.filter((n) => matches(`${n.name} ${n.option.name} ${n.option.code}`, query)) : named
  const current = Math.min(active, found.length - 1)

  const focusItem = (index: number) => {
    const next = Math.max(0, Math.min(found.length - 1, index))
    setActive(next)
    list.current?.querySelectorAll('input')[next]?.focus()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const inList = !!list.current?.contains(event.target as Node)
    if (event.key === 'Escape') {
      // İlk Esc aramayı, sonraki listeyi kapatır; diyalog açık kalır.
      if (query) setQuery('')
      else {
        setOpen(false)
        toggle.current?.focus()
      }
    } else if (event.key === 'ArrowDown') focusItem(inList ? current + 1 : 0)
    else if (inList && event.key === 'ArrowUp') focusItem(current - 1)
    else if (inList && event.key === 'Home') focusItem(0)
    else if (inList && event.key === 'End') focusItem(found.length - 1)
    else return
    event.preventDefault()
  }

  const label = (option: LangOption, name: string) => (
    <>
      {name}
      {option.auto && <small> {t.options.auto}</small>}
    </>
  )

  return (
    <div className="lang-group">
      {chips.length > 0 && (
        <fieldset className="chips">
          <legend>{title}</legend>
          {chips.map((option) => (
            <label key={option.code} className="chip">
              <input type="checkbox" checked={selected.includes(option.code)} onChange={(event) => onToggle(option.code, event.target.checked)} />
              <span>{label(option, languageLabel(option, lang))}</span>
            </label>
          ))}
        </fieldset>
      )}
      {!chips.length && <p>{title}</p>}
      {rest.length > 0 && (
        <button
          ref={toggle}
          type="button"
          className="text-button lang-more"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => {
            setOpen(!open)
            setQuery('')
            setActive(0)
          }}
        >
          {t.options.allLanguages(options.length)}
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
      {open && (
        <div id={panel} className="lang-panel" onKeyDown={onKeyDown}>
          <label className="toolbar-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              autoFocus
              spellCheck={false}
              autoComplete="off"
              aria-label={t.options.searchLanguage}
              placeholder={t.options.searchLanguage}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActive(0)
              }}
            />
          </label>
          <div ref={list} className="lang-list" role="group" aria-label={title}>
            {found.map(({ option, name }, i) => (
              <label key={option.code}>
                <input
                  type="checkbox"
                  tabIndex={i === current ? 0 : -1}
                  checked={selected.includes(option.code)}
                  onFocus={() => setActive(i)}
                  onChange={(event) => onToggle(option.code, event.target.checked)}
                />
                <span>{label(option, name)}</span>
              </label>
            ))}
            {!found.length && <p className="hint">{t.options.noLanguage}</p>}
          </div>
        </div>
      )}
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}
