/** Fikirler: araştırmada kaydedilen videolar ve notları; kendi dosyasında, her alanı doğrulanarak saklanır. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AppEvent, Idea, IdeaStage, Result } from '@shared/types'
import { fold } from '@shared/insights'
import { parseHttpUrl, onDomain } from './lib/urls'
import { isObject } from './settings'
import { CHANNEL_ID, channelLink } from './store'

export const IDEA_LIMIT = 500
export const NOTE_LIMIT = 2000
const VIDEO_ID = /^[\w-]{11}$/

export interface IdeaDeps {
  file: string
  thumbs: { register: (url: string, referer: string) => string }
  emit: (event: AppEvent) => void
  log: (message: string) => void
}

/** Görselsiz kayıt: görsel adresi her seferinde kimlikten kurulur. */
type Stored = Omit<Idea, 'thumb'>

export const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined)
export const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
/** Takvimin dışına taşan an, tarihi yazıya çeviren her yeri düşürür. */
export const dateOf = (v: unknown): number | undefined => (num(v) !== undefined && (v as number) <= 8.64e15 ? (v as number) : undefined)

const STAGES: readonly unknown[] = ['idea', 'writing', 'filmed', 'published'] satisfies IdeaStage[]
const stageOf = (v: unknown): IdeaStage | undefined => (STAGES.includes(v) ? (v as IdeaStage) : undefined)
/** Yalnız büyük-küçük harfi ayrı olan etiketler tek sayılır. */
export function tagsOf(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  const tags = new Map<string, string>()
  for (const raw of v) {
    const tag = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 40) : ''
    if (tag && !tags.has(fold(tag)) && tags.size < 10) tags.set(fold(tag), tag)
  }
  return tags.size ? [...tags.values()] : undefined
}

/** Yalnız YouTube kanal adresi kalır. */
export function channelOf(v: unknown): string | undefined {
  const url = typeof v === 'string' && v.length <= 300 ? parseHttpUrl(v) : null
  if (!url || !onDomain(url.hostname, 'youtube.com')) return undefined
  const [first, second] = url.pathname.split('/').filter(Boolean)
  if (first === 'channel') return second && CHANNEL_ID.test(second) ? channelLink(second) : undefined
  return first?.startsWith('@') ? `https://www.youtube.com/${first}` : undefined
}

/** Güvenilmeyen girdi (arayüz, disk, yedek): video adresi kimlikten yeniden kurulur. */
function toIdea(raw: unknown): Stored | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string' || !VIDEO_ID.test(raw.id)) return undefined
  const title = str(raw.title, 300)
  if (!title) return undefined
  const short = typeof raw.url === 'string' && raw.url.includes('/shorts/')
  const idea: Stored = {
    id: raw.id,
    url: short ? `https://www.youtube.com/shorts/${raw.id}` : `https://www.youtube.com/watch?v=${raw.id}`,
    title,
    savedAt: dateOf(raw.savedAt) ?? Date.now(),
    note: typeof raw.note === 'string' ? raw.note.slice(0, NOTE_LIMIT) : ''
  }
  const optional = {
    author: str(raw.author, 200), channelUrl: channelOf(raw.channelUrl),
    views: num(raw.views), multiple: num(raw.multiple), publishedAt: dateOf(raw.publishedAt),
    stage: stageOf(raw.stage), tags: tagsOf(raw.tags)
  }
  return { ...idea, ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) }
}

export class Ideas {
  private items = new Map<string, Stored>()

  constructor(private readonly deps: IdeaDeps) {
    this.load()
  }

  private load(): void {
    if (!existsSync(this.deps.file)) return
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.deps.file, 'utf8'))
      if (!isObject(parsed) || !Array.isArray(parsed.ideas)) throw new Error('bozuk')
      for (const raw of parsed.ideas) {
        const idea = toIdea(raw)
        if (idea && this.items.size < IDEA_LIMIT) this.items.set(idea.id, idea)
      }
    } catch (e) {
      // Üzerine yazılmadan önce incelenebilsin diye saklanır.
      // Ayrıştırma hatası not metninden parça taşıyabilir: günlüğe yazılmaz.
      this.deps.log(`fikirler okunamadı: ${e instanceof SyntaxError ? 'bozuk dosya' : e instanceof Error ? e.message : e}`)
      try {
        copyFileSync(this.deps.file, `${this.deps.file}.corrupt`)
      } catch {
        // Kopyalanamıyorsa yapılacak bir şey yok.
      }
    }
  }

  private persist(): boolean {
    try {
      mkdirSync(dirname(this.deps.file), { recursive: true })
      writeFileSync(`${this.deps.file}.tmp`, JSON.stringify({ version: 1, ideas: [...this.items.values()] }), { encoding: 'utf8', flush: true })
      renameSync(`${this.deps.file}.tmp`, this.deps.file)
      return true
    } catch (e) {
      this.deps.log(`fikirler yazılamadı: ${e instanceof Error ? e.message : e}`)
      return false
    }
  }

  private shown(idea: Stored): Idea {
    const thumb = this.deps.thumbs.register(`https://i.ytimg.com/vi/${idea.id}/mqdefault.jpg`, 'https://www.youtube.com/')
    return { ...idea, thumb: thumb || undefined }
  }

  private changed(idea: Stored): Idea {
    const item = this.shown(idea)
    this.deps.emit({ type: 'idea', item })
    return item
  }

  list(): Idea[] {
    return [...this.items.values()].map((i) => this.shown(i))
  }

  save(video: unknown): Result<Idea> {
    const next = toIdea(video)
    if (!next) return { ok: false, error: { code: 'unsupported', detail: 'geçersiz video' } }
    const old = this.items.get(next.id)
    if (!old && this.items.size >= IDEA_LIMIT) return { ok: false, error: { code: 'unsupported', detail: `En çok ${IDEA_LIMIT} fikir saklanır` } }
    // Not ve kayıt anı korunur; sayılar yenilenir.
    const idea: Stored = old ? { ...old, ...next, note: old.note, savedAt: old.savedAt } : { ...next, note: '', savedAt: Date.now() }
    this.items.set(idea.id, idea)
    if (!this.persist()) {
      if (old) this.items.set(old.id, old)
      else this.items.delete(idea.id)
      return { ok: false, error: { code: 'file_access', detail: 'Fikir kaydedilemedi' } }
    }
    return { ok: true, value: this.changed(idea) }
  }

  update(id: string, patch: Record<string, unknown>): Result<Idea> {
    const old = this.items.get(id)
    if (!old) return { ok: false, error: { code: 'unavailable', detail: 'Fikir bulunamadı' } }
    const idea = { ...old }
    if ('stage' in patch) idea.stage = stageOf(patch.stage)
    if ('tags' in patch) idea.tags = tagsOf(patch.tags)
    this.items.set(id, idea)
    if (!this.persist()) {
      this.items.set(id, old)
      return { ok: false, error: { code: 'file_access', detail: 'Fikir kaydedilemedi' } }
    }
    return { ok: true, value: this.changed(idea) }
  }

  note(id: string, note: string): void {
    const idea = this.items.get(id)
    if (!idea) return
    const before = idea.note
    idea.note = note.slice(0, NOTE_LIMIT)
    // Yazılamayan not kaydedilmiş sayılmaz: arayüz taslağı elinde tutar.
    if (!this.persist()) {
      idea.note = before
      throw new Error('not kaydedilemedi')
    }
    this.changed(idea)
  }

  remove(id: string): void {
    const before = new Map(this.items)
    if (!this.items.delete(id)) return
    if (!this.persist()) {
      this.items = before
      throw new Error('kayıt silinemedi')
    }
    this.deps.emit({ type: 'idea-removed', id })
  }

  /** Silmeyi geri alır; bu arada yeniden kaydedilen video ezilmez. */
  restore(input: unknown): Result<Idea> {
    const idea = toIdea(input)
    if (!idea) return { ok: false, error: { code: 'unsupported', detail: 'geçersiz video' } }
    const old = this.items.get(idea.id)
    if (old) return { ok: true, value: this.shown(old) }
    if (this.items.size >= IDEA_LIMIT) return { ok: false, error: { code: 'unsupported', detail: `En çok ${IDEA_LIMIT} fikir saklanır` } }
    this.items.set(idea.id, idea)
    if (!this.persist()) {
      this.items.delete(idea.id)
      return { ok: false, error: { code: 'file_access', detail: 'Fikir kaydedilemedi' } }
    }
    return { ok: true, value: this.changed(idea) }
  }

  /** Yedekten: var olan kayıt ezilmez. */
  import(list: unknown): void {
    const added: Stored[] = []
    for (const raw of Array.isArray(list) ? list : []) {
      const idea = toIdea(raw)
      if (!idea || this.items.has(idea.id) || this.items.size >= IDEA_LIMIT) continue
      this.items.set(idea.id, idea)
      added.push(idea)
    }
    if (!added.length) return
    this.persist()
    for (const idea of added) this.changed(idea)
  }
}
