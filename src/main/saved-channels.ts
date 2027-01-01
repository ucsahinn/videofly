/** Kaydedilen kanallar: kendi dosyasında, her alanı doğrulanarak saklanır. Kaydetmek izlemek değildir: ağ isteği yapılmaz. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AppEvent, Result, SavedChannel } from '@shared/types'
import { channelOf, dateOf, NOTE_LIMIT, num, str, tagsOf } from './ideas'
import { isObject } from './settings'

export const SAVED_CHANNEL_LIMIT = 500
const VIDEO_ID = /^[\w-]{11}$/

export interface SavedChannelDeps {
  file: string
  thumbs: { register: (url: string, referer: string) => string }
  emit: (event: AppEvent) => void
  log: (message: string) => void
}

/** Görselsiz kayıt: görsel adresi her seferinde video kimliğinden kurulur. */
type Stored = Omit<SavedChannel, 'thumb'>

/** Güvenilmeyen girdi (arayüz, disk, yedek): adres kanal kimliğinden ya da @addan yeniden kurulur. */
function toChannel(raw: unknown): Stored | undefined {
  if (!isObject(raw)) return undefined
  const url = channelOf(raw.url)
  const title = str(raw.title, 200)
  const name = url?.slice(url.lastIndexOf('/') + 1)
  if (!url || !title || !name || name.length > 200) return undefined
  const channel: Stored = {
    // YouTube @adlarında büyük-küçük harf ayrımı yoktur.
    id: name.startsWith('@') ? name.toLowerCase() : name,
    url,
    title,
    savedAt: dateOf(raw.savedAt) ?? Date.now(),
    note: typeof raw.note === 'string' ? raw.note.slice(0, NOTE_LIMIT) : ''
  }
  const optional = {
    coverId: typeof raw.coverId === 'string' && VIDEO_ID.test(raw.coverId) ? raw.coverId : undefined,
    followers: num(raw.followers), medianViews: num(raw.medianViews), tags: tagsOf(raw.tags)
  }
  return { ...channel, ...Object.fromEntries(Object.entries(optional).filter(([, v]) => v !== undefined)) }
}

const fail = (code: 'unsupported' | 'unavailable' | 'file_access', detail: string): Result<never> => ({ ok: false, error: { code, detail } })

export class SavedChannels {
  private items = new Map<string, Stored>()

  constructor(private readonly deps: SavedChannelDeps) {
    this.load()
  }

  private load(): void {
    if (!existsSync(this.deps.file)) return
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.deps.file, 'utf8'))
      if (!isObject(parsed) || !Array.isArray(parsed.channels)) throw new Error('bozuk')
      for (const raw of parsed.channels) {
        const channel = toChannel(raw)
        if (channel && this.items.size < SAVED_CHANNEL_LIMIT) this.items.set(channel.id, channel)
      }
    } catch (e) {
      // Ayrıştırma hatası not metninden parça taşıyabilir: günlüğe yazılmaz.
      this.deps.log(`kaydedilen kanallar okunamadı: ${e instanceof SyntaxError ? 'bozuk dosya' : e instanceof Error ? e.message : e}`)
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
      writeFileSync(`${this.deps.file}.tmp`, JSON.stringify({ version: 1, channels: [...this.items.values()] }), { encoding: 'utf8', flush: true })
      renameSync(`${this.deps.file}.tmp`, this.deps.file)
      return true
    } catch (e) {
      this.deps.log(`kaydedilen kanallar yazılamadı: ${e instanceof Error ? e.message : e}`)
      return false
    }
  }

  private shown(channel: Stored): SavedChannel {
    const thumb = channel.coverId ? this.deps.thumbs.register(`https://i.ytimg.com/vi/${channel.coverId}/mqdefault.jpg`, 'https://www.youtube.com/') : ''
    return { ...channel, thumb: thumb || undefined }
  }

  private changed(channel: Stored): SavedChannel {
    const item = this.shown(channel)
    this.deps.emit({ type: 'saved-channel', item })
    return item
  }

  list(): SavedChannel[] {
    return [...this.items.values()].map((c) => this.shown(c))
  }

  /** Kayıtlı kanala dokunulmaz: sayılar ve tarih "kaydedildiği an"ı anlatır. */
  save(input: unknown): Result<SavedChannel> {
    const next = toChannel(input)
    if (!next) return fail('unsupported', 'geçersiz kanal')
    const old = this.items.get(next.id)
    if (old) return { ok: true, value: this.shown(old) }
    const { tags: _tags, ...fresh } = next
    return this.add({ ...fresh, note: '', savedAt: Date.now() })
  }

  restore(input: unknown): Result<SavedChannel> {
    const next = toChannel(input)
    if (!next) return fail('unsupported', 'geçersiz kanal')
    const old = this.items.get(next.id)
    return old ? { ok: true, value: this.shown(old) } : this.add(next)
  }

  private add(channel: Stored): Result<SavedChannel> {
    if (this.items.size >= SAVED_CHANNEL_LIMIT) return fail('unsupported', `En çok ${SAVED_CHANNEL_LIMIT} kanal saklanır`)
    this.items.set(channel.id, channel)
    if (!this.persist()) {
      this.items.delete(channel.id)
      return fail('file_access', 'Kanal kaydedilemedi')
    }
    return { ok: true, value: this.changed(channel) }
  }

  update(id: string, patch: Record<string, unknown>): Result<SavedChannel> {
    const old = this.items.get(id)
    if (!old) return fail('unavailable', 'Kanal bulunamadı')
    const channel = { ...old }
    if ('tags' in patch) channel.tags = tagsOf(patch.tags)
    this.items.set(id, channel)
    if (!this.persist()) {
      this.items.set(id, old)
      return fail('file_access', 'Kanal kaydedilemedi')
    }
    return { ok: true, value: this.changed(channel) }
  }

  note(id: string, note: string): void {
    const channel = this.items.get(id)
    if (!channel) return
    const before = channel.note
    channel.note = note.slice(0, NOTE_LIMIT)
    // Yazılamayan not kaydedilmiş sayılmaz: arayüz taslağı elinde tutar.
    if (!this.persist()) {
      channel.note = before
      throw new Error('not kaydedilemedi')
    }
    this.changed(channel)
  }

  remove(id: string): void {
    const before = new Map(this.items)
    if (!this.items.delete(id)) return
    if (!this.persist()) {
      this.items = before
      throw new Error('kayıt silinemedi')
    }
    this.deps.emit({ type: 'saved-channel-removed', id })
  }

  /** Yedekten: var olan kayıt ezilmez. */
  import(list: unknown): void {
    const added: Stored[] = []
    for (const raw of Array.isArray(list) ? list : []) {
      const channel = toChannel(raw)
      if (!channel || this.items.has(channel.id) || this.items.size >= SAVED_CHANNEL_LIMIT) continue
      this.items.set(channel.id, channel)
      added.push(channel)
    }
    if (!added.length) return
    this.persist()
    for (const channel of added) this.changed(channel)
  }
}
