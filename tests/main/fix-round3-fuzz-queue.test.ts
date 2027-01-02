/**
 * Kuyruk durum makinesi: sabit tohumlu rastgele işlem dizileri, sahte motor ve sahte saat.
 * Her adımda ve sonunda değişmezler denetlenir; tohum hata iletisinde yazar.
 */
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Download } from '@shared/types'
import { EngineError } from '../../src/main/engine/errors'
import { Queue, type QueueDeps } from '../../src/main/queue'
import { defaultSettings } from '../../src/main/settings'
import { Store, type StoredDownload } from '../../src/main/store'
import { tempDir } from './helpers'

interface Call {
  id: string
  url: string
  signal: AbortSignal
  finish: (outcome: string) => void
  progress: () => void
  processing: () => void
}
const engine = vi.hoisted(() => ({ jobs: [] as Call[], queries: [] as Call[] }))

vi.mock('../../src/main/engine/download', async (original) => {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const { EngineError: Failure } = await import('../../src/main/engine/errors')
  const work = (folder: string, id: string) => path.join(folder, '.videofly-temp', id)
  return {
    ...(await original<object>()),
    removeWorkDir: async (folder: string, id: string) => fs.rmSync(work(folder, id), { recursive: true, force: true }),
    download: (_e: unknown, job: any) => new Promise((resolve, reject) => {
      fs.mkdirSync(work(job.folder, job.id), { recursive: true })
      let open = true
      const call: any = {
        id: job.id, url: job.url, signal: job.signal,
        progress: () => job.onProgress({ fraction: 0.5, bytesDone: 5, bytesTotal: 10, speed: 1, eta: 1 }),
        processing: () => job.onProcessing(),
        finish: (outcome: string) => {
          if (!open) return
          open = false
          engine.jobs.splice(engine.jobs.indexOf(call), 1)
          if (outcome !== 'ok') return reject(new Failure(outcome as never, outcome))
          const file = path.join(job.folder, `${job.id}.mp4`)
          fs.writeFileSync(file, 'x')
          fs.rmSync(work(job.folder, job.id), { recursive: true, force: true })
          resolve({ files: [file], extras: [], media: {}, bytes: 1, warnings: [] })
        }
      }
      engine.jobs.push(call)
    })
  }
})

vi.mock('../../src/main/engine/ytdlp', () => ({
  query: (_e: unknown, options: { target: string; signal: AbortSignal }) => new Promise((resolve, reject) => {
    let open = true
    const call: any = {
      id: '', url: options.target, signal: options.signal, progress: () => undefined, processing: () => undefined,
      finish: (outcome: string) => {
        if (!open) return
        open = false
        engine.queries.splice(engine.queries.indexOf(call), 1)
        if (outcome === 'upcoming') return resolve({ id: 'x', title: 'Yakında', live_status: 'is_upcoming' })
        if (outcome !== 'ok') return reject(new EngineError(outcome as never, outcome))
        if (!options.target.includes('list=')) return resolve({ id: options.target.slice(-7), title: 'Video', duration: 10 })
        resolve({
          _type: 'playlist', id: 'PL', title: 'Liste',
          entries: [1, 2, 3].map((n) => ({ id: `vid000${n}`, url: `https://www.youtube.com/watch?v=vid000${n}`, title: `V${n}`, duration: 5 }))
        })
      }
    }
    engine.queries.push(call)
  })
}))

vi.mock('../../src/main/engine/entries', () => ({ details: async () => ({ found: new Map(), blocked: false }) }))

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const url = (n: number) => `https://www.youtube.com/watch?v=vid000${n}`
const playlist = 'https://www.youtube.com/playlist?list=PL1'
const OUTCOMES = ['ok', 'ok', 'ok', 'ok', 'network', 'bot_check', 'disk_full', 'engine_missing', 'unavailable']

function rng(seed: number) {
  let a = seed * 2654435761 >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number) => Math.floor(next() * n)
  return { next, int, pick: <T>(list: readonly T[]): T => list[int(list.length)]! }
}

afterEach(() => {
  vi.useRealTimers()
  engine.jobs.length = engine.queries.length = 0
})

function world(seed: number) {
  const r = rng(seed)
  const dir = tempDir()
  const file = join(dir, 'state.json')
  const folder = join(dir, 'indirilen')
  mkdirSync(folder)
  const history: string[] = []
  const ui = new Map<string, Download>()
  const removed = new Set<string>()
  const edits: (() => void)[] = []
  const drops: (() => void)[] = []
  let online = true
  let trashFails = false
  let queue!: Queue
  let store!: Store
  let generation = 0

  const boot = () => {
    store = new Store(file, defaultSettings(folder, 'tr'), 100)
    // Kapatılan kuyruk süreçle birlikte ölür: geç kalan olayları sayılmaz.
    const mine = ++generation
    const deps: QueueDeps = {
      store,
      engines: {} as QueueDeps['engines'],
      emit: (e) => {
        if (mine !== generation) return
        if (e.type === 'download') ui.set(e.item.id, e.item)
        if (e.type === 'download-removed') for (const id of e.ids) { ui.delete(id); removed.add(id) }
      },
      cookies: async () => {
        if (r.next() < 0.03) throw Object.assign(new Error('EBUSY: kilitli'), { code: 'EBUSY' })
        return { args: [], done: async () => undefined }
      },
      thumbs: { register: (u) => u, prefetch: () => undefined },
      onFinished: () => undefined,
      onActivity: () => undefined,
      onNotReady: () => undefined,
      online: () => online,
      after: () => new Promise<void>((done) => edits.push(done)),
      dropEdits: () => (r.next() < 0.3 ? new Promise<void>((done) => drops.push(done)) : Promise.resolve()),
      trash: async (path) => {
        if (trashFails) throw Object.assign(new Error('kilitli'), { code: 'EBUSY' })
        rmSync(path, { force: true })
      },
      log: () => undefined,
      pacing: { batchMs: [100, 300], botRetryMs: 2_000, botDelayMs: 500, netPollMs: 1_000 }
    }
    queue = new Queue(deps)
    ui.clear()
    for (const item of queue.list()) ui.set(item.id, item)
  }
  boot()

  const items = () => store.state.downloads
  const inner = () => queue as unknown as { jobs: Map<string, unknown>; analyses: Map<string, unknown>; waiting: Map<string, unknown>; following: Set<string> }
  const some = (): string[] => {
    if (!items().length) return []
    if (r.next() < 0.1) return items().map((i) => i.id)
    return Array.from({ length: 1 + r.int(2) }, () => r.pick(items()).id)
  }
  const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms) }
  const fail = (message: string): never => {
    throw new Error(`tohum ${seed}: ${message}\n${history.slice(-25).join('\n')}\n${JSON.stringify(items().map((i) => ({ id: i.id, s: i.status, a: i.analyzed, at: i.startAt, e: i.error?.code, u: i.url.slice(-10) })))}`)
  }

  const note = (line: string) => history.push(line)
  const ops: [number, () => unknown][] = [
    [14, () => {
      const text = r.next() < 0.15 ? playlist : [url(r.int(6)), ...(r.next() < 0.3 ? [url(r.int(6))] : [])].join('\n')
      const req = {
        text, allowDuplicate: r.next() < 0.3,
        ...(r.next() < 0.15 && { startAt: Date.now() + r.pick([2_000, 10 * MINUTE, 2 * DAY]) }),
        ...(r.next() < 0.25 && { then: { output: 'mp4' as const, loudness: true } }),
        ...(r.next() < 0.1 && { clip: { start: 1, end: 5 } })
      }
      note(`add ${JSON.stringify(req)}`)
      queue.add(req)
    }],
    [2, () => {
      note('addEntries (oynatma listesi satırı)')
      queue.addEntries([{ id: 'p', url: playlist, title: 'Liste', section: 'playlists', alreadyDownloaded: false }], { preset: store.state.settings.preset, folder })
    }],
    [4, () => {
      const pending = items().filter((i) => i.status === 'choose')
      if (!pending.length) return
      const id = r.pick(pending).id
      const choice = { entryIds: r.next() < 0.5 ? ['vid0001', 'vid0002'] : null }
      note(`choose ${JSON.stringify(choice)}`)
      queue.chooseEntries(id, choice)
    }],
    [7, () => { const ids = some(); note(`pause ${ids}`); void queue.pause(ids) }],
    [8, () => { const ids = some(); note(`resume ${ids}`); queue.resume(ids) }],
    [7, () => { const ids = some(); note(`retry ${ids}`); queue.retry(ids) }],
    [5, () => {
      const ids = some()
      const files = r.next() < 0.5
      trashFails = r.next() < 0.25
      note(`remove ${ids} files=${files} trashFails=${trashFails}`)
      void queue.remove(ids, files).catch((e) => note(`remove attı ${e}`))
    }],
    [5, () => {
      const ids = some()
      const at = r.next() < 0.3 ? null : Date.now() + r.pick([2_000, 10 * MINUTE, 2 * DAY])
      note(`schedule ${ids} ${at}`)
      queue.schedule(ids, at)
    }],
    [4, () => {
      if (!items().length) return
      const ids = some()
      const before = r.next() < 0.3 ? null : r.pick(items()).id
      note(`reorder ${ids} < ${before}`)
      queue.reorder(ids, before)
    }],
    [3, () => {
      store.state.settings.concurrent = 1 + r.int(4)
      store.state.settings.speedLimitKBps = r.next() < 0.3 ? 100 : 0
      note(`ayar ${store.state.settings.concurrent} ${store.state.settings.speedLimitKBps}`)
      queue.applyLimit()
      queue.pump()
    }],
    [28, () => {
      const all = [...engine.jobs, ...engine.queries]
      if (!all.length) return
      const call = r.pick(all)
      const outcome = call.id ? r.pick(OUTCOMES) : r.pick([...OUTCOMES, 'upcoming'])
      note(`bitir ${call.id || call.url.slice(-10)} ${outcome}${call.signal.aborted ? ' (iptal)' : ''}`)
      call.finish(outcome)
    }],
    [4, () => {
      if (!engine.jobs.length) return
      const call = r.pick(engine.jobs)
      note(`ilerleme ${call.id}`)
      if (r.next() < 0.7) call.progress()
      else call.processing()
    }],
    [4, () => { const done = edits.shift(); if (done) { note('düzenleme bitti'); done() } }],
    [4, () => { const done = drops.shift(); if (done) { note('düzenleme durdu'); done() } }],
    [10, () => { const ms = r.pick([50, 400, 3_000, 40_000, 3 * MINUTE]); note(`bekle ${ms}`); return flush(ms) }],
    [2, () => {
      const shift = r.pick([-DAY, -60 * MINUTE, 60 * MINUTE, DAY])
      note(`saat ${shift / MINUTE} dk`)
      vi.setSystemTime(Date.now() + shift)
    }],
    [3, () => { online = !online; note(`ağ ${online}`) }],
    [3, () => {
      const done = items().filter((i) => i.status === 'done' && i.filePath)
      if (!done.length) return
      const item = r.pick(done)
      note(`dosya sil ${item.id}`)
      rmSync(item.filePath!, { force: true })
    }],
    [1, () => { note('eksik denetimi'); return queue.refreshMissing() }],
    [3, async () => {
      note('yeniden açılış')
      queue.shutdown()
      // Kapanırken süren işler de sonuçlanır (süreç öldürülür); düzenleme ve kaldırma sözü kalmaz.
      for (const call of [...engine.jobs, ...engine.queries]) call.finish(call.signal.aborted ? 'unknown' : 'ok')
      edits.length = drops.length = 0
      await flush()
      store.flush()
      const before = items().map((i) => ({ ...i }))
      boot()
      const now = items()
      const closed = before.filter((b) => now.some((n) => n.id === b.id))
      if (now.map((i) => i.id).join() !== closed.map((i) => i.id).join() || now.length !== before.length) {
        fail(`açılışta liste değişti: ${before.map((i) => i.id)} -> ${now.map((i) => i.id)}`)
      }
      for (const [i, item] of now.entries()) {
        const old = closed[i]!
        const stopped = ['downloading', 'processing', 'analyzing'].includes(old.status)
        if (!stopped && item.status !== old.status) fail(`açılışta durum değişti ${item.id}: ${old.status} -> ${item.status}`)
        if (stopped && !['queued', 'analyzing'].includes(item.status)) fail(`açılışta iş sıraya dönmedi ${item.id}: ${item.status}`)
        if (item.filePath !== old.filePath || item.thenDone !== (old.thenDone || undefined)) fail(`açılışta kayıt değişti ${item.id}`)
      }
      queue.pump()
      void queue.resumeThen()
    }]
  ]
  const total = ops.reduce((sum, [weight]) => sum + weight, 0)

  const check = () => {
    const rows = items()
    if (new Set(rows.map((i) => i.id)).size !== rows.length) fail('yinelenen kimlik')
    for (const row of rows) if (removed.has(row.id)) fail(`kaldırılan satır geri geldi ${row.id}`)
    const live = engine.jobs.filter((c) => !c.signal.aborted)
    for (const call of live) {
      const row = rows.find((i) => i.id === call.id)
      if (!row) fail(`listede olmayan satır iniyor ${call.id}`)
      else if (!['downloading', 'processing'].includes(row.status)) fail(`iptal edilmemiş iş "${row.status}" satırında ${call.id}`)
      if (live.filter((c) => c.id === call.id).length > 1) fail(`aynı satır iki kez iniyor ${call.id}`)
    }
    if (engine.queries.filter((c) => !c.signal.aborted).length > 8) fail('çözümleme sınırı aşıldı')
    for (const row of rows) {
      if (['downloading', 'processing'].includes(row.status) && !inner().jobs.has(row.id)) fail(`işi olmayan "${row.status}" satırı ${row.id}`)
      if (!ui.has(row.id)) fail(`arayüzde olmayan satır ${row.id}`)
    }
    for (const id of ui.keys()) if (!rows.some((i) => i.id === id)) fail(`arayüzde hayalet satır ${id}`)
  }

  const waits = (item: StoredDownload) => ['queued', 'analyzing', 'downloading', 'processing'].includes(item.status)

  /** Her iş sonuçlanana kadar motoru olumlu yanıtlatır; saat yalnız zamanlayıcılarla ilerler. */
  const drain = async () => {
    online = true
    for (let round = 0; round < 200; round++) {
      for (const call of [...engine.jobs, ...engine.queries]) call.finish(call.signal.aborted ? 'unknown' : 'ok')
      edits.splice(0).forEach((done) => done())
      drops.splice(0).forEach((done) => done())
      await flush(2_000)
      const open = engine.jobs.length + engine.queries.length + edits.length + drops.length + inner().waiting.size
      if (!open && !items().some((i) => waits(i) && !i.startAt)) break
    }
  }

  return {
    async run(steps: number) {
      for (let step = 0; step < steps; step++) {
        let roll = r.next() * total
        const [, op] = ops.find(([weight]) => (roll -= weight) < 0)!
        await op()
        await flush()
        await flush()
        check()
      }
      await drain()
      check()
      const stuck = items().filter((i) => waits(i) && !i.startAt)
      if (stuck.length) fail(`takılan satır: ${stuck.map((i) => `${i.id} ${i.status}`)}`)
      // Saatli işler de saati gelince sonuçlanır.
      vi.setSystemTime(Math.max(Date.now(), ...items().map((i) => i.startAt ?? 0)) + MINUTE)
      await flush(2 * MINUTE)
      await drain()
      await flush(MINUTE)
      check()
      if (items().some(waits)) fail('saatli satır sonuçlanmadı')
      const { jobs, analyses, waiting, following } = inner()
      if (jobs.size || analyses.size || waiting.size || following.size) fail(`artık iş ${jobs.size}/${analyses.size}/${waiting.size}/${following.size}`)
      if (queue.busy()) fail('kuyruk boşken meşgul')
      for (const row of items()) {
        const shown = ui.get(row.id)!
        if (shown.status !== row.status) fail(`arayüz eski durumda ${row.id}: ${shown.status} / ${row.status}`)
        if (row.status === 'done' && existsSync(join(row.folder, '.videofly-temp', row.id))) fail(`biten satırın geçici klasörü duruyor ${row.id}`)
      }
      for (const sub of [folder, ...new Set(items().map((i) => i.folder))]) {
        const temp = join(sub, '.videofly-temp')
        if (!existsSync(temp)) continue
        const orphans = readdirSync(temp).filter((id) => !items().some((i) => i.id === id))
        if (orphans.length) fail(`sahipsiz geçici klasör ${orphans}`)
      }
      queue.shutdown()
      store.flush()
      const saved = items().map((i) => `${i.id} ${i.status} ${i.filePath ?? ''}`)
      const again = new Store(file, defaultSettings(folder, 'tr'), 100).state.downloads.map((i) => `${i.id} ${i.status} ${i.filePath ?? ''}`)
      if (saved.join('\n') !== again.join('\n')) fail('kayıt aynı listeyi vermedi')
    }
  }
}

describe('kuyruk rastgele diziler', () => {
  const from = Number(process.env.VF_SEED_FROM ?? 0)
  const count = Number(process.env.VF_SEEDS ?? 250)
  it(`${count} tohumda değişmezler korunur`, async () => {
    const failures: string[] = []
    for (let seed = from; seed < from + count && failures.length < 4; seed++) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: 1_800_000_000_000 })
      engine.jobs.length = engine.queries.length = 0
      try {
        await world(seed).run(90)
      } catch (e) {
        failures.push((e as Error).message)
      }
      vi.clearAllTimers()
      vi.useRealTimers()
    }
    expect(failures).toEqual([])
  }, 240_000)
})
