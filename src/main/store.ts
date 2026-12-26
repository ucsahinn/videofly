import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CollectionAnalysis, Download, Settings, Subscription } from '@shared/types'
import { applySettings, isObject } from './settings'

export const SCHEMA_VERSION = 1

/** Arayüze gönderilmeyen alanlar. */
export interface Internal {
  videoId?: string
  analyzed?: boolean
  originalLang?: string
  availableAudio?: string[]
  collectionTitle?: string
  pending?: CollectionAnalysis
  thumbSource?: string
  /** Gönderideki bütün dosyalar ve yan dosyalar (silme için). */
  files?: string[]
  attempts?: number
}
export type StoredDownload = Download & Internal
export type StoredSubscription = Subscription & { seen: string[] }

export interface State {
  version: number
  settings: Settings
  downloads: StoredDownload[]
  subscriptions: StoredSubscription[]
  engineCheckedAt: number
}

export function toPublic(item: StoredDownload): Download {
  const { videoId: _v, analyzed: _a, originalLang: _o, availableAudio: _av, collectionTitle: _c, pending: _p, thumbSource: _t, files: _f, attempts: _n, ...rest } = item
  return rest
}

export function toPublicSub({ seen: _seen, ...rest }: StoredSubscription): Subscription {
  return rest
}

function readState(file: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isObject(data) && typeof data.version === 'number' && isObject(data.settings) ? data : null
  } catch {
    return null
  }
}

/** Kapanışta yarım kalan işler yeniden sıraya girer. */
function revive(item: StoredDownload): StoredDownload {
  const status = item.status === 'downloading' || item.status === 'processing' ? 'queued'
    : item.status === 'analyzing' ? (item.analyzed ? 'queued' : 'analyzing')
    : item.status
  return { ...item, status, speed: undefined, eta: undefined, attempts: 0 }
}

export class Store {
  readonly state: State
  private timer: NodeJS.Timeout | undefined
  /** Diskteki dosya sağlam mı; her yazışta yeniden okuyup ayrıştırmamak için tutulur. */
  private healthy: boolean

  constructor(private readonly file: string, defaults: Settings, private readonly delayMs = 500) {
    const main = readState(file)
    const data = main ?? readState(`${file}.bak`)
    this.healthy = !!main
    // Bozuk dosyayı incelenebilsin diye sakla.
    if (!main && existsSync(file)) copyFileSync(file, `${file}.corrupt`)
    const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter((x) => isObject(x) && typeof x.id === 'string' && typeof x.url === 'string') as T[]) : [])
    this.state = {
      version: SCHEMA_VERSION,
      settings: applySettings(defaults, data?.settings),
      downloads: list<StoredDownload>(data?.downloads).map(revive),
      subscriptions: list<StoredSubscription>(data?.subscriptions).map((s) => ({ ...s, checking: false, seen: Array.isArray(s.seen) ? s.seen : [] })),
      engineCheckedAt: typeof data?.engineCheckedAt === 'number' ? data.engineCheckedAt : 0
    }
  }

  save(): void {
    this.timer ??= setTimeout(() => this.flush(), this.delayMs)
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const temp = `${this.file}.tmp`
      writeFileSync(temp, JSON.stringify(this.state), { encoding: 'utf8', flush: true })
      // Yedek yalnız sağlam dosyadan alınır; bozuk dosya iyi yedeği ezmesin.
      if (this.healthy && existsSync(this.file)) copyFileSync(this.file, `${this.file}.bak`)
      renameSync(temp, this.file)
      this.healthy = true
    } catch (e) {
      console.error('durum yazılamadı', e instanceof Error ? e.message : e)
    }
  }
}
