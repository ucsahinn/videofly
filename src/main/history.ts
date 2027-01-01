/** İndirme geçmişi: listeden kaldırılan bağlantı da hatırlansın diye kendi dosyasında saklanır. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Preset } from '@shared/types'
import { normalizeUrl, parseHttpUrl } from './lib/urls'
import { isObject } from './settings'

export const HISTORY_LIMIT = 20_000

export interface HistoryDeps {
  file: string
  log: (message: string) => void
  delayMs?: number
}

export interface HistoryEntry { url: string; title: string; at: number; kind: Preset['kind'] }

/** Kopya denetimiyle aynı ölçü: aynı videonun sesi ile görüntüsü ayrı sayılır. */
const keyOf = (url: string, kind: Preset['kind']) => `${kind} ${url}`

function toEntry(raw: unknown): HistoryEntry | undefined {
  if (!isObject(raw) || typeof raw.url !== 'string' || raw.url.length > 4000 || !parseHttpUrl(raw.url)) return undefined
  const { url } = normalizeUrl(raw.url)
  // Adresin içine yazılmış ad ve parola diskte kalmaz.
  const parsed = parseHttpUrl(url)
  if (parsed?.username || parsed?.password) return undefined
  return {
    url,
    title: typeof raw.title === 'string' && raw.title ? raw.title.slice(0, 300) : url,
    at: typeof raw.at === 'number' && Number.isFinite(raw.at) && raw.at >= 0 ? raw.at : 0,
    kind: raw.kind === 'audio' ? 'audio' : 'video'
  }
}

export class History {
  /** Ekleme sırası eskiden yeniye: sınır aşılınca baştakiler düşer. */
  private items = new Map<string, HistoryEntry>()
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly deps: HistoryDeps) {
    this.load()
  }

  private load(): void {
    if (!existsSync(this.deps.file)) return
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.deps.file, 'utf8'))
      if (!isObject(parsed) || !Array.isArray(parsed.links)) throw new Error('bozuk')
      for (const raw of parsed.links) {
        const entry = toEntry(raw)
        if (entry) this.put(entry)
      }
    } catch (e) {
      // Ayrıştırma hatası bağlantı parçası taşıyabilir: günlüğe yazılmaz.
      this.deps.log(`geçmiş okunamadı: ${(e as NodeJS.ErrnoException).code ?? 'bozuk dosya'}`)
      try {
        copyFileSync(this.deps.file, `${this.deps.file}.corrupt`)
      } catch {
        // Kopyalanamıyorsa yapılacak bir şey yok.
      }
    }
  }

  private put(entry: HistoryEntry): void {
    const key = keyOf(entry.url, entry.kind)
    this.items.delete(key)
    this.items.set(key, entry)
    if (this.items.size > HISTORY_LIMIT) this.items.delete(this.items.keys().next().value!)
  }

  get size(): number {
    return this.items.size
  }

  find(url: string, kind: Preset['kind']): HistoryEntry | undefined {
    return this.items.get(keyOf(url, kind))
  }

  remember(url: string, title: string, kind: Preset['kind'], at = Date.now()): void {
    const entry = toEntry({ url, title, kind, at })
    if (!entry) return
    this.put(entry)
    // Toplu işte her biten videoda bütün dosya yeniden yazılmasın.
    this.timer ??= setTimeout(() => this.flush(), this.deps.delayMs ?? 500)
  }

  /** Bekleyen yazım varsa hemen yapar. */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = undefined
    this.persist()
  }

  private persist(): boolean {
    try {
      mkdirSync(dirname(this.deps.file), { recursive: true })
      writeFileSync(`${this.deps.file}.tmp`, JSON.stringify({ version: 1, links: [...this.items.values()] }), { encoding: 'utf8', flush: true })
      renameSync(`${this.deps.file}.tmp`, this.deps.file)
      return true
    } catch (e) {
      this.deps.log(`geçmiş yazılamadı: ${(e as NodeJS.ErrnoException).code ?? 'hata'}`)
      return false
    }
  }

  /** Silinen kayıt sayısı. Yazılamazsa atar: silinmiş sanılan geçmiş açılışta geri gelmesin. */
  clear(): number {
    const before = this.items
    clearTimeout(this.timer)
    this.timer = undefined
    this.items = new Map()
    if (!this.persist()) {
      this.items = before
      throw new Error('geçmiş silinemedi')
    }
    // Bozuk kopya ve yarım yazım da bağlantı taşır.
    for (const suffix of ['.corrupt', '.tmp']) rmSync(`${this.deps.file}${suffix}`, { force: true })
    return before.size
  }
}
