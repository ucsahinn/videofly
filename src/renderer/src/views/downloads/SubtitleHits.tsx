import { useEffect, useState } from 'react'
import type { SubtitleHit } from '@shared/types'
import { api } from '../../api'
import { useT } from '../../i18n'
import { formatDuration } from '../../lib/format'
import { clipAt } from '../../lib/research'
import { useStore } from '../../store/store'

/** Ana sürecin verdiği en çok satır. */
const HIT_LIMIT = 200

type Found = { query: string; hits: SubtitleHit[] | null }

/** Liste araması altyazılarda da geçenleri gösterir; en az 2 karakterle, yazma durunca. */
export function SubtitleHits({ query }: { query: string }) {
  const t = useT()
  const downloads = useStore((s) => s.downloads)
  const wanted = query.trim().length >= 2 ? query.trim() : ''
  const [found, setFound] = useState<Found | null>(null)

  useEffect(() => {
    if (!wanted) return
    let alive = true
    const timer = setTimeout(() => {
      api()
        .searchSubtitles(wanted)
        .then((result) => (result.ok ? result.value : null))
        .catch(() => null)
        // Geç gelen yanıt, artık aranmayan metne aittir.
        .then((hits) => alive && setFound({ query: wanted, hits }))
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [wanted])

  if (!wanted) return null
  if (found?.query !== wanted) return <p className="hint subtitle-state" role="status">{t.list.searchingSubtitles}</p>
  if (!found.hits) return <p className="hint subtitle-state" role="status">{t.list.subtitlesFailed}</p>
  const hits = found.hits.filter((hit) => downloads[hit.downloadId])
  if (!hits.length) return null

  return (
    <section className="subtitle-hits" aria-labelledby="subtitle-hits-heading">
      <h2 id="subtitle-hits-heading">{t.list.inSubtitles}</h2>
      <ul>
        {hits.map((hit, i) => (
          <li key={`${hit.downloadId}-${hit.start}-${i}`}>
            <button type="button" onClick={() => useStore.setState({ dialog: { type: 'edit', id: hit.downloadId, clip: clipAt(hit.start, downloads[hit.downloadId]?.duration) } })}>
              <span className="subtitle-title" dir="auto">{hit.title}</span>
              <span className="subtitle-time">{formatDuration(hit.start)}</span>
              <span className="subtitle-line" dir="auto">{hit.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.hits.length >= HIT_LIMIT && <p className="hint">{t.list.subtitleLimit(HIT_LIMIT)}</p>}
    </section>
  )
}
