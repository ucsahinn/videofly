import { Check, X } from 'lucide-react'
import { useEffect } from 'react'
import { create } from 'zustand'
import { useLang } from '../../i18n'
import { homeText } from '../../i18n/home'
import { welcomeNext, type WelcomeState } from '../../lib/quickLook'
import { useStore } from '../../store/store'

const KEY = 'welcome'

function read(): WelcomeState | undefined {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as WelcomeState) : undefined
  } catch {
    return undefined
  }
}

const useWelcome = create<{ state: WelcomeState | undefined }>(() => ({ state: read() }))

function write(state: WelcomeState): void {
  useWelcome.setState({ state })
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Saklanamazsa kart yalnız bu oturumda hatırlanır.
  }
}

/** Konu araması rapor ekranında ya da rakip aramasında olur; kart o sırada ekranda değildir. */
export function markSearched(): void {
  const { state } = useWelcome.getState()
  if (state && !state.closed && !state.search) write({ ...state, search: true })
}

useStore.subscribe((s) => {
  if (s.research.result?.type === 'keyword') markSearched()
})

/** Kart açık mı: açık değilse Keşfet her zamanki boş ekranını gösterir. */
export function useWelcomeCard(): WelcomeState | undefined {
  const before = useWelcome((s) => s.state)
  const watched = useStore((s) => s.watched.length)
  const ideas = useStore((s) => s.ideas.length)
  const downloads = useStore((s) => Object.keys(s.downloads).length)
  const next = welcomeNext(before, { watched, ideas, downloads })
  useEffect(() => {
    if (next !== before) write(next)
  })
  return next.closed ? undefined : next
}

export function Welcome({ state }: { state: WelcomeState }) {
  const s = homeText[useLang()].welcome
  const type = () => document.getElementById('research-field')?.focus()
  const steps = [
    { key: 'watch', done: state.watch, name: s.watch, hint: s.watchHint, action: s.watchGo },
    { key: 'search', done: state.search, name: s.search, hint: s.searchHint, action: s.searchGo },
    { key: 'save', done: state.save, name: s.save, hint: s.saveHint, action: undefined }
  ]
  const close = () => {
    write({ ...state, closed: true })
    type()
  }
  return (
    <section className="welcome panel" aria-labelledby="welcome-heading">
      <div className="welcome-head">
        <h2 id="welcome-heading">{s.title}</h2>
        <button type="button" className="icon-button" aria-label={s.close} title={s.close} onClick={close}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <ol>
        {steps.map((step, i) => (
          <li key={step.key} data-done={step.done || undefined}>
            <span className="welcome-mark" aria-hidden>{step.done ? <Check size={16} /> : i + 1}</span>
            <strong>{step.name}</strong>
            {step.done ? (
              <span className="welcome-done">{s.done}</span>
            ) : (
              <>
                <p>{step.hint}</p>
                {step.action && <button type="button" className="button is-small" onClick={type}>{step.action}</button>}
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
