import { ArrowDownToLine, ClipboardPaste, Link2, Search, Settings2, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../api'
import { useT } from '../../i18n'
import { extractLinks } from '../../lib/links'
import { add, toast } from '../../store/actions'
import { useStore } from '../../store/store'

let searchRequest = 0

async function runSearch(query: string): Promise<void> {
  const current = useStore.getState().search
  if (current?.query === query && (current.loading || !current.error)) return
  const request = ++searchRequest
  useStore.setState({ search: { query, loading: true, results: [], added: [] } })
  try {
    const result = await api().search(query)
    useStore.setState((s) =>
      request !== searchRequest || s.search?.query !== query
        ? {}
        : { search: { ...s.search, loading: false, results: result.ok ? result.value : [], error: result.ok ? undefined : result.error.code } }
    )
  } catch {
    useStore.setState((s) =>
      request !== searchRequest || s.search?.query !== query
        ? {}
        : { search: { ...s.search, loading: false, results: [], error: 'unknown' } }
    )
  }
}

export function LinkBar() {
  const t = useT()
  const value = useStore((s) => s.field)
  const [busy, setBusy] = useState(false)
  const links = extractLinks(value)
  const query = links.length ? '' : value.trim()
  const setValue = (field: string) => {
    const query = field.trim()
    const hasLinks = extractLinks(field).length > 0
    const { search } = useStore.getState()
    const drop = !!search && (hasLinks || search.query !== query)
    // Boş arama ana süreçteki süren sorguyu durdurur.
    if (drop && search.loading) void api().search('').catch(() => undefined)
    useStore.setState({ field, search: drop ? null : search })
  }

  useEffect(() => {
    if (query.length < 3) return
    const timer = setTimeout(() => void runSearch(query), 550)
    return () => clearTimeout(timer)
  }, [query])

  async function clipboardLinks(): Promise<string[]> {
    try {
      const found = extractLinks(await api().readClipboard())
      if (!found.length) toast(t.link.clipboardEmpty)
      return found
    } catch {
      toast(t.link.clipboardFailed)
      return []
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (query) return runSearch(query)
    if (busy) return
    setBusy(true)
    try {
      const found = links.length ? links : await clipboardLinks()
      if (!found.length) return
      const result = await add({ text: found.join('\n') })
      // Daha önce inmiş bağlantıyı bildirim taşır ("Yine de indir"); alanda kalmaz.
      if ((result.added.length || result.duplicates.length || result.seen?.length) && useStore.getState().field === value) {
        useStore.setState({ field: '' })
      }
    } finally {
      setBusy(false)
    }
  }

  async function openOptions() {
    if (busy) return
    setBusy(true)
    try {
      const [url] = links.length ? links : await clipboardLinks()
      const state = useStore.getState()
      if (url && state.view === 'downloads' && state.field === value && !state.dialog) {
        useStore.setState({ dialog: { type: 'options', url, typed: links.length > 0 }, field: links.slice(1).join(' ') })
      }
    } finally {
      setBusy(false)
    }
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
        <button type="button" aria-disabled={busy || undefined} className="text-button linkbar-options" aria-label={t.link.options} onClick={() => void openOptions()}>
          <Settings2 size={16} aria-hidden />
          <span className="linkbar-options-label">{t.link.options}</span>
        </button>
      )}
      <button
        type="submit"
        aria-disabled={busy || undefined}
        className="button is-primary linkbar-go"
        aria-label={query ? t.link.search : links.length ? t.link.get : t.link.pasteAndGet}
      >
        <Main size={18} aria-hidden />
        <span className="linkbar-go-label">{query ? t.link.search : links.length ? t.link.get : t.link.pasteAndGet}</span>
      </button>
    </form>
  )
}
