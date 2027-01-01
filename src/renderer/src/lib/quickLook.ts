/** Hızlı ayrıntı, saatlik ortalama ve ilk açılış kartının saf hesapları. */
import type { ResearchVideo, WatchedChannel } from '@shared/types'
import { averagePerHour } from '@shared/insights'

const HOUR = 3_600_000

/** Yalnız yayın tarihi kesinse ve en az bir saat geçtiyse: "2 ay önce"den ya da ilk dakikalardan saatlik hız çıkmaz. */
export function hourlyAverage(video: Pick<ResearchVideo, 'views' | 'publishedAt' | 'exact'>, at: number): number | undefined {
  if (!video.exact || video.publishedAt === undefined || at - video.publishedAt < HOUR) return undefined
  const value = averagePerHour(video.views, video.publishedAt, at)
  return value !== undefined && value >= 0.1 ? value : undefined
}

/** İzlenme sayısının okunduğu an: izlenen kanalda son denetim, yoksa şimdi. Eski sayı bugüne bölünmesin. */
export function observedAt(watched: WatchedChannel[], url: string, now: number): number {
  const channel = watched.find((w) => w.videos.some((v) => v.url === url))
  return channel?.checkedAt ?? now
}

export interface WelcomeState {
  closed: boolean
  watch: boolean
  search: boolean
  save: boolean
}
export interface WelcomeFacts {
  watched: number
  ideas: number
  downloads: number
}

/** İlk kez bakıldığında geçmişi olan kullanıcıya kart hiç açılmaz. Yapılan adım geri alınsa da işaretli kalır. */
export function welcomeNext(before: WelcomeState | undefined, facts: WelcomeFacts): WelcomeState {
  if (!before) {
    const used = facts.watched > 0 || facts.ideas > 0 || facts.downloads > 0
    return { closed: used, watch: false, search: false, save: false }
  }
  if (before.closed) return before
  const watch = before.watch || facts.watched > 0
  const save = before.save || facts.ideas > 0
  const closed = watch && save && before.search
  if (watch === before.watch && save === before.save && !closed) return before
  return { ...before, watch, save, closed }
}
