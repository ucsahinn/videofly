import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, vi } from 'vitest'
import type { AppEvent } from '@shared/types'
import { Queue, type QueueDeps } from '../../src/main/queue'
import { defaultSettings } from '../../src/main/settings'
import { Store, type StoredDownload } from '../../src/main/store'

const dirs: string[] = []
const created: string[] = []
const queues: Queue[] = []
const remove = (d: string): void => rmSync(d, { recursive: true, force: true })
afterEach(() => {
  queues.splice(0).forEach((q) => q.shutdown())
  dirs.splice(0).forEach(remove)
})
// Testten sonra biten bir iş liste dosyasını yeniden yazabilir: en sonda bir kez daha silinir.
afterAll(async () => {
  await new Promise((done) => setTimeout(done, 200))
  created.splice(0).forEach(remove)
})

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vf-t-'))
  dirs.push(dir)
  created.push(dir)
  return dir
}

export function setup(overrides: Partial<QueueDeps> = {}) {
  const dir = tempDir()
  const store = new Store(join(dir, 'state.json'), defaultSettings(join(dir, 'indirilen'), 'tr'), 60_000)
  const events: AppEvent[] = []
  const deps: QueueDeps = {
    store,
    engines: {} as QueueDeps['engines'],
    emit: (e) => events.push(e),
    cookies: async () => ({ args: [], done: async () => undefined }),
    thumbs: { register: (u) => u, prefetch: () => undefined },
    onFinished: () => undefined,
    onActivity: vi.fn(),
    onNotReady: vi.fn(),
    trash: vi.fn(async () => undefined),
    log: () => undefined,
    ...overrides
  }
  const queue = new Queue(deps)
  queues.push(queue)
  return { dir, store, events, deps, queue }
}

export const record = (patch: Partial<StoredDownload> = {}): StoredDownload => ({
  id: 'a1', url: 'https://www.youtube.com/watch?v=aaaaaaa', site: 'youtube', title: 't', status: 'done',
  preset: defaultSettings('C:\\v', 'tr').preset, progress: 1, folder: 'C:\\v', createdAt: 1, ...patch
})
