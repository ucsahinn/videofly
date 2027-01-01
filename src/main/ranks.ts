/** Arama sırası geçmişi: her denetimin sonucu saklanır; seçilen videolar günde bir kendiliğinden denetlenir. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fold } from '@shared/insights'
import type { RankTrack, Result } from '@shared/types'
import { parseHttpUrl } from './lib/urls'
import { isObject } from './settings'

export const DAILY_LIMIT = 5
const TRACK_LIMIT = 50
const TERM_LIMIT = 10
const POINT_LIMIT = 120
const HOUR = 3_600_000
const VIDEO_ID = /^[\w-]{11}$/

type Position = { term: string; position: number | null }
export interface RankDeps {
  file: string
  log: (message: string) => void
  search: (url: string, terms: string[]) => Promise<Result<Position[]>>
  now?: () => number
  /** Deneme için; 0 kendiliğinden denetimi kapatır. */
  everyMs?: number
}

const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`
const place = (v: unknown): v is number | null => v === null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 50)

function videoId(link: string): string | undefined {
  const url = parseHttpUrl(link)
  const id = url?.searchParams.get('v') ?? url?.pathname.split('/').filter(Boolean).at(-1)
  return id && VIDEO_ID.test(id) ? id : undefined
}

/** Diskteki dosya da güvenilmeyen girdidir: her alan doğrulanır. */
function toTrack(raw: unknown): RankTrack | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string' || !VIDEO_ID.test(raw.id) || !Array.isArray(raw.terms)) return undefined
  const terms = raw.terms.flatMap((t) => {
    if (!isObject(t) || typeof t.term !== 'string' || !t.term.trim() || !Array.isArray(t.points)) return []
    const points = t.points.flatMap((p) => (isObject(p) && typeof p.at === 'number' && Number.isFinite(p.at) && place(p.position) ? [{ at: p.at, position: p.position }] : []))
    return points.length ? [{ term: t.term.slice(0, 200), points: points.slice(-POINT_LIMIT) }] : []
  })
  if (!terms.length) return undefined
  return { id: raw.id, url: watchUrl(raw.id), title: typeof raw.title === 'string' ? raw.title.slice(0, 300) : '', daily: raw.daily === true, terms: terms.slice(0, TERM_LIMIT) }
}

export class Ranks {
  private items = new Map<string, RankTrack>()
  private readonly now: () => number
  private timer: ReturnType<typeof setInterval> | undefined
  private first: ReturnType<typeof setTimeout> | undefined
  private running = false
  private stopped = false

  constructor(private readonly deps: RankDeps) {
    this.now = deps.now ?? Date.now
    try {
      const parsed: unknown = JSON.parse(readFileSync(deps.file, 'utf8'))
      if (isObject(parsed) && Array.isArray(parsed.tracks)) {
        for (const raw of parsed.tracks.slice(0, TRACK_LIMIT)) {
          const track = toTrack(raw)
          if (track) this.items.set(track.id, track)
        }
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') deps.log('sıra geçmişi okunamadı')
    }
    const every = deps.everyMs ?? HOUR
    if (every) {
      this.timer = setInterval(() => void this.checkDue(), every)
      this.timer.unref()
      // Uygulamayı kısa süre açan da ölçüm alsın; açılışın ilk işleri bitsin diye bir dakika sonra.
      this.first = setTimeout(() => void this.checkDue(), 60_000)
      this.first.unref()
    }
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.first)
  }

  list(): RankTrack[] {
    return structuredClone([...this.items.values()])
  }

  private persist(): boolean {
    try {
      mkdirSync(dirname(this.deps.file), { recursive: true })
      writeFileSync(`${this.deps.file}.tmp`, JSON.stringify({ version: 1, tracks: [...this.items.values()] }), { encoding: 'utf8', flush: true })
      renameSync(`${this.deps.file}.tmp`, this.deps.file)
      return true
    } catch (e) {
      this.deps.log(`sıra geçmişi yazılamadı: ${(e as NodeJS.ErrnoException).code ?? 'bilinmiyor'}`)
      return false
    }
  }

  record(link: string, title: string, found: Position[]): void {
    const id = videoId(link)
    if (!id || !found.length) return
    const track: RankTrack = this.items.get(id) ?? { id, url: watchUrl(id), title: '', daily: false, terms: [] }
    if (title.trim()) track.title = title.trim().slice(0, 300)
    const at = this.now()
    for (const { term, position } of found) {
      const known = track.terms.find((t) => fold(t.term) === fold(term))
      if (known) known.points = [...known.points, { at, position }].slice(-POINT_LIMIT)
      // Yeni sözcük en eskinin yerini alır.
      else track.terms = [...track.terms, { term, points: [{ at, position }] }].slice(-TERM_LIMIT)
    }
    // Yeniden eklenir: en son bakılan sonda durur, sınır aşılınca günlük izlenmeyen en eski düşer.
    this.items.delete(id)
    this.items.set(id, track)
    if (this.items.size > TRACK_LIMIT) {
      const oldest = [...this.items.values()].find((t) => !t.daily && t.id !== id)
      if (oldest) this.items.delete(oldest.id)
    }
    this.persist()
  }

  track(id: string, daily: boolean): Result<RankTrack> {
    const track = this.items.get(id)
    if (!track) return { ok: false, error: { code: 'unavailable', detail: 'Önce sıraya bakın' } }
    if (daily && !track.daily && [...this.items.values()].filter((t) => t.daily).length >= DAILY_LIMIT) {
      return { ok: false, error: { code: 'unsupported', detail: `En çok ${DAILY_LIMIT} video günlük izlenir` } }
    }
    const before = track.daily
    track.daily = daily
    if (!this.persist()) {
      track.daily = before
      return { ok: false, error: { code: 'file_access', detail: 'Kaydedilemedi' } }
    }
    return { ok: true, value: structuredClone(track) }
  }

  remove(id: string): void {
    if (this.items.delete(id)) this.persist()
  }

  /** Son denetimi bir günden eski olanlar; site reddederse bu tur biter. */
  async checkDue(): Promise<void> {
    if (this.running || this.stopped) return
    this.running = true
    try {
      for (const { id, url, terms } of this.list().filter((t) => t.daily)) {
        const last = (t: RankTrack['terms'][number]) => t.points.at(-1)!.at
        // Bir aramada en çok 5 sözcük: en eskiler önce, kalanlar sonraki turda.
        const due = terms.filter((t) => this.now() - last(t) >= 24 * HOUR).sort((a, b) => last(a) - last(b)).slice(0, 5)
        if (!due.length) continue
        const result = await this.deps.search(url, due.map((t) => t.term))
        if (this.stopped) return
        if (!result.ok) return
        // Arama sürerken kaldırılmış ya da kapatılmış olabilir.
        if (this.items.get(id)?.daily) this.record(url, '', result.value)
      }
    } finally {
      this.running = false
    }
  }
}
