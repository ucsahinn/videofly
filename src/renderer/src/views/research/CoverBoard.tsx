/** Kapak panosu: yalnız kapaklar büyük dizilir; etikete göre gruplanır, 2-4'ü yan yana kıyaslanır. */
import type { Idea } from '@shared/types'
import { useEffect, useRef, useState } from 'react'
import { Thumb } from '../../components/Thumb'
import { useLang, useT } from '../../i18n'
import { useSavedText } from '../../i18n/savedChannels'
import { compact } from '../../lib/research'
import { COMPARE_MAX, COMPARE_MIN, pickedIdeas, tagGroups, togglePick, useSavedView } from '../../lib/savedChannels'
import { runResearch } from '../../store/research'
import { Multiple } from './parts'

export function CoverBoard({ ideas, tag }: { ideas: Idea[]; tag: string }) {
  const s = useSavedText()
  const grouped = useSavedView((v) => v.grouped)
  const [picked, setPicked] = useState<string[]>([])
  const [comparing, setComparing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const chosen = pickedIdeas(ideas, picked)
  const ids = chosen.map((i) => i.id)
  const open = comparing && chosen.length >= COMPARE_MIN
  const full = chosen.length >= COMPARE_MAX
  const close = () => {
    setComparing(false)
    requestAnimationFrame(() => button.current?.focus())
  }
  const grid = (list: Idea[]) => (
    <ul className="board-grid">
      {list.map((idea) => (
        <Cover key={idea.id} idea={idea} picked={ids.includes(idea.id)} full={full} onPick={() => setPicked(togglePick(ids, idea.id))} />
      ))}
    </ul>
  )

  return (
    <>
      <div className="saved-bar board-bar">
        <button type="button" className="chip" aria-pressed={grouped} onClick={() => useSavedView.setState({ grouped: !grouped })}>{s.group}</button>
        <p className="hint" role="status">{full ? s.full : chosen.length ? s.picked(chosen.length) : s.pickHint}</p>
        <button
          ref={button}
          type="button"
          className="button is-small is-primary"
          aria-disabled={chosen.length < COMPARE_MIN || undefined}
          aria-expanded={open}
          onClick={() => chosen.length >= COMPARE_MIN && setComparing(true)}
        >
          {s.compare}
        </button>
        {chosen.length > 0 && <button type="button" className="text-button" onClick={() => { setPicked([]); close() }}>{s.clear}</button>}
      </div>
      {open && <Compare ideas={chosen} onClose={close} />}
      {grouped
        ? tagGroups(ideas, tag).map((group) => (
            <section key={group.tag || ' '} className="board-group" aria-label={group.tag || s.untagged}>
              <h3 dir="auto">{group.tag || s.untagged} <span>{group.ideas.length}</span></h3>
              {grid(group.ideas)}
            </section>
          ))
        : grid(ideas)}
    </>
  )
}

function Cover({ idea, picked, full, onPick }: { idea: Idea; picked: boolean; full: boolean; onPick: () => void }) {
  const s = useSavedText()
  const blocked = full && !picked
  return (
    <li className="board-item" data-picked={picked || undefined}>
      <label>
        <input type="checkbox" checked={picked} aria-disabled={blocked || undefined} aria-label={s.pick(idea.title)} onChange={() => !blocked && onPick()} />
        <Thumb src={idea.thumb} state="done">
          <Multiple value={idea.multiple} />
        </Thumb>
      </label>
      <p dir="auto" title={idea.title}>{idea.title}</p>
    </li>
  )
}

function Compare({ ideas, onClose }: { ideas: Idea[]; onClose: () => void }) {
  const t = useT()
  const s = useSavedText()
  const lang = useLang()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  return (
    <section className="panel board-compare" aria-labelledby="board-compare-title" onKeyDown={(e) => {
      if (e.key !== 'Escape') return
      // Uygulamanın Escape'i ekran değiştirir.
      e.stopPropagation()
      onClose()
    }}>
      <div className="board-compare-head">
        <h3 id="board-compare-title" ref={heading} tabIndex={-1}>{s.compareTitle}</h3>
        <button type="button" className="button is-small" onClick={onClose}>{s.close}</button>
      </div>
      <ul data-count={ideas.length}>
        {ideas.map((idea) => (
          <li key={idea.id}>
            <Thumb src={idea.thumb} state="done" />
            <h4 dir="auto">{idea.title}</h4>
            <p className="row-meta">
              {idea.author && <span>{idea.author}</span>}
              {idea.views !== undefined && <span>{t.collection.views(compact(idea.views, lang))}</span>}
              <Multiple value={idea.multiple} />
            </p>
            <p className="hint">{s.small}</p>
            <div className="board-small"><Thumb src={idea.thumb} state="done" /></div>
            <button type="button" className="button is-small" onClick={() => void runResearch(idea.url, true)}>{t.research.inspect}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
