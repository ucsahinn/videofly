import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { EditJob } from '@shared/types'
import { api } from '../api'
import { errorText, useLang, useT } from '../i18n'
import { recoverFocus } from '../lib/focus'
import { formatPercent } from '../lib/format'
import { dict, toast } from '../store/actions'
import { useStore } from '../store/store'
import { IconButton } from './controls'
import { Thumb } from './Thumb'
import './edits.css'

const dismiss = (id: string) =>
  useStore.setState((s) => {
    const edits = { ...s.edits }
    delete edits[id]
    return { edits }
  })

async function show(id: string): Promise<void> {
  const result = await api().showEdit(id)
  if (!result.ok) toast(dict().errors[result.error.code].what)
}

/** Düzenleme işleri: pencere kapansa da, sekme değişse de burada durur. */
export function EditJobs() {
  const t = useT()
  const edits = useStore((s) => s.edits)
  const drafts = useStore((s) => s.drafts)
  // Yazı taslağı düzenleme penceresinde izlenir; burada listelenmez.
  const drafting = useStore((s) => s.drafting)
  const jobs = Object.values(edits).filter(
    (job) => !drafts.includes(job.id) && !drafting.some((d) => d.downloadId === job.downloadId && !d.known.includes(job.id))
  )
  const seen = useRef(new Map<string, EditJob['status']>())

  useEffect(() => {
    for (const job of jobs) {
      const before = seen.current.get(job.id)
      seen.current.set(job.id, job.status)
      if (before === job.status) continue
      if (job.status === 'done') useStore.setState({ announcement: dict().edit.doneAnnounce(job.title) })
      else if (job.status === 'error') useStore.setState({ announcement: dict().edit.failedAnnounce(job.title) })
    }
    recoverFocus()
  }, [edits, drafts, drafting])

  if (!jobs.length) return null
  return (
    <section className="edits" aria-label={t.edit.jobs}>
      <ul className="column">
        {jobs.map((job) => (
          <Job key={job.id} job={job} />
        ))}
      </ul>
    </section>
  )
}

function Job({ job }: { job: EditJob }) {
  const t = useT()
  const lang = useLang()
  const thumb = useStore((s) => s.downloads[job.downloadId]?.thumb)
  const running = job.status === 'running'
  const failure = job.status === 'error' ? errorText(t, job.error?.code ?? 'unknown') : null
  const state = running ? (job.progress === null ? 'busy' : 'progress') : job.status === 'done' ? 'done' : job.status === 'error' ? 'error' : 'paused'

  return (
    <li className="edit-job">
      <Thumb src={thumb} state={state} progress={job.progress ?? 0} />
      <div className="edit-job-body">
        <p className="edit-job-title" dir="auto">{job.title}</p>
        <p className="edit-job-status" data-tone={failure ? 'error' : undefined}>
          {running
            ? job.progress === null ? t.edit.waiting : t.edit.running(formatPercent(job.progress, lang))
            : job.status === 'done' ? t.edit.done : failure ? (job.error?.code === 'unknown' ? t.edit.failed : `${failure.what} ${failure.next}`) : t.edit.cancelled}
        </p>
        {running && (
          <span className="sr-only" role="progressbar" aria-label={t.edit.progress(job.title)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progress === null ? undefined : Math.floor(job.progress * 100)} />
        )}
      </div>
      {running && (
        <button type="button" className="button is-small" onClick={() => void api().cancelEdit(job.id)}>{t.edit.cancel}</button>
      )}
      {job.status === 'done' && (
        <button type="button" className="button is-small" onClick={() => void show(job.id)}>{t.row.folder}</button>
      )}
      {!running && (
        <IconButton label={t.edit.dismiss} onClick={() => dismiss(job.id)}>
          <X size={16} />
        </IconButton>
      )}
    </li>
  )
}
