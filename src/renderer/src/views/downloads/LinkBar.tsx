import { ArrowDownToLine, ClipboardPaste, Link2, Search, X } from 'lucide-react'
import { useEffect, type FormEvent } from 'react'
import { api } from '../../api'
import { useT } from '../../i18n'
import { extractLinks } from '../../lib/links'
import { add, toast } from '../../store/actions'
import { useStore } from '../../store/store'

async function runSearch(query: string): Promise<void> {
  if (useStore.getState().search?.query === query) return
  useStore.setState({ search: { query, loading: true, results: [], added: [] } })
  const result = await api().search(query)
  useStore.setState((s) =>
    s.search?.query !== query
      ? {}
      : { search: { ...s.search, loading: false, results: result.ok ? result.value : [], error: result.ok ? undefined : result.error.code } }
  )
}

export function LinkBar() {
  const t = useT()
  const value = useStore((s) => s.field)
  const links = extractLinks(value)
  const query = links.length ? '' : value.trim()
  const setValue = (field: string) => useStore.setState(field.trim() && !extractLinks(field).length ? { field } : { field, search: null })

  useEffect(() => {
    if (query.length < 3) return
    const timer = setTimeout(() => void runSearch(query), 550)
    return () => clearTimeout(timer)
  }, [query])

  async function clipboardLinks(): Promise<string[]> {
    const found = extractLinks(await api().readClipboard())
    if (!found.length) toast(t.link.clipboardEmpty)
    return found
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (query) return runSearch(query)
    const found = links.length ? links : await clipboardLinks()
    if (!found.length) return
    useStore.setState({ field: '' })
    await add({ text: found.join('\n') })
  }

  async function openOptions() {
    const [url] = links.length ? links : await clipboardLinks()
    if (url) useStore.setState({ dialog: { type: 'options', url }, field: '' })
  }

  const Lead = query ? Search : Link2
  const Main = query ? Search : links.length ? ArrowDownToLine : ClipboardPaste

  return (
    <form className="linkbar" onSubmit={(event) => void submit(event)}>
      <Lead className="linkbar-lead" size={20} aria-hidden />
      <input
        id="link-field"
        type="text"
        value={value}
        aria-label={t.link.label}
        placeholder={t.link.placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !value) return
          event.preventDefault()
          setValue('')
        }}
      />
      {value && (
        <button type="button" className="icon-button" aria-label={t.link.clear} onClick={() => setValue('')}>
          <X size={17} />
        </button>
      )}
      {!query && (
        <button type="button" className="text-button linkbar-options" onClick={() => void openOptions()}>
          {t.link.options}
        </button>
      )}
      <button type="submit" className="button is-primary linkbar-go">
        <Main size={18} aria-hidden />
        {query ? t.link.search : links.length ? t.link.get : t.link.pasteAndGet}
      </button>
    </form>
  )
}
