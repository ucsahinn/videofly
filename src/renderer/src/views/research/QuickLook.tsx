import { createPortal, flushSync } from 'react-dom'
import { useId } from 'react'
import type { ResearchVideo } from '@shared/types'
import { Dialog } from '../../components/Dialog'
import { Thumb } from '../../components/Thumb'
import { useLang } from '../../i18n'
import { homeText } from '../../i18n/home'
import { ideaFrom } from '../../lib/discover'
import { formatDuration } from '../../lib/format'
import { isTikTok } from '../../lib/insights'
import { hourlyAverage, observedAt } from '../../lib/quickLook'
import { compact, formatAge, multipleNumber } from '../../lib/research'
import { runResearch } from '../../store/research'
import { useStore } from '../../store/store'
import { AgeRank, SaveIdea } from './parts'
import { Stats } from './Stats'

/** Kapağa basmadan ayrıntı. İndirme durumu karttakiyle ortaktır: iki düğme aynı şeyi söyler. */
export function QuickLook({ video, state, get, onClose }: { video: ResearchVideo; state: 'idle' | 'adding' | 'added'; get: () => Promise<void>; onClose: () => void }) {
  const lang = useLang()
  const s = homeText[lang].quick
  const heading = useId()
  const watched = useStore((st) => st.watched)
  const tiktok = isTikTok(video.url)
  const hourly = hourlyAverage(video, observedAt(watched, video.url) ?? Date.now())
  const published = video.publishedAt === undefined
    ? undefined
    : video.exact
      ? new Date(video.publishedAt).toLocaleDateString(lang === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })
      : s.about(formatAge(video.publishedAt, lang))
  const { views, multiple } = video
  const report = () => {
    // Önce pencere kapanır: odak karttaki düğmeye döner, dönülecek yer orası olur.
    flushSync(onClose)
    void runResearch(video.url, true)
  }

  // İletişim kutusu arkadaki görünümü etkisizleştirir; bu yüzden görünümün dışında çizilir.
  return createPortal(
    <Dialog
      title={s.title}
      onClose={onClose}
      size="medium"
      // Düğmeler altta sabit: alçak pencerede de kaydırmadan basılır.
      footer={
        <div className="quick-actions">
          <button type="button" className="button is-primary" aria-describedby={heading} aria-disabled={state !== 'idle' || undefined} onClick={() => void get()}>
            {state === 'added' ? s.added : s.get}
          </button>
          {!tiktok && <SaveIdea video={ideaFrom(video)} className="button" describedBy={heading} />}
          {!tiktok && (
            <button type="button" className="button" data-open={video.url} aria-describedby={heading} onClick={report}>
              {s.report}
            </button>
          )}
        </div>
      }
    >
      <div className="quick-look">
        <Thumb src={video.thumb} state="done">
          {video.duration !== undefined && <span className="thumb-time">{formatDuration(video.duration)}</span>}
        </Thumb>
        <h3 id={heading} dir="auto">{video.title}</h3>
        {video.author && <p className="quick-author" dir="auto">{video.author}</p>}
        <Stats
          items={[
            { name: s.views, value: views === undefined ? undefined : compact(views, lang) },
            {
              name: s.multiple,
              value: multiple === undefined ? undefined : s.times(multipleNumber(multiple, lang)),
              note: multiple && views !== undefined ? s.proof(compact(views, lang), compact(views / multiple, lang)) : undefined
            },
            { name: s.hourly, value: hourly === undefined ? undefined : compact(hourly, lang) },
            { name: s.published, value: published }
          ]}
        />
        {video.ageRank && <p><AgeRank value={video.ageRank} /></p>}
      </div>
    </Dialog>,
    document.body
  )
}
