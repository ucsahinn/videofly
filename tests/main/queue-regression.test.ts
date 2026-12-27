import { describe, expect, it, vi } from 'vitest'
import { record, setup } from './helpers'

const controlled = vi.hoisted(() => ({ started: undefined as (() => void) | undefined, calls: 0 }))

vi.mock('../../src/main/engine/download', () => ({
  TEMP_DIR: '.videofly-temp',
  removeWorkDir: async (_folder: string, _id: string): Promise<void> => undefined,
  download: (_engines: unknown, request: { signal: AbortSignal }): Promise<never> =>
    new Promise((_resolve, reject) => {
      controlled.calls++
      controlled.started?.()
      request.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
}))

describe('kuyruk yarış regresyonları', () => {
  it('dosyası eksik bitmiş kayıt yeniden denenirken eski deneme sayaçlarını sıfırlar', () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    const item = record({
      status: 'done',
      filePath: 'C:\\yok\\yeniden-indir.mp4',
      finishedAt: 5,
      attempts: 3,
      botRetried: true,
      netRetried: true
    })
    store.state.downloads.push(item)

    queue.retry([item.id])

    expect(item).toMatchObject({
      status: 'queued',
      progress: null,
      attempts: 0,
      botRetried: false,
      netRetried: false
    })
    expect(item.filePath).toBeUndefined()
  })

  it('duraklatma temizliği sürerken gelen devam etme isteğini korur', async () => {
    const { queue, store } = setup()
    const item = record({ status: 'queued', analyzed: true })
    store.state.downloads.push(item)
    controlled.calls = 0

    let markStarted!: () => void
    const started = new Promise<void>((resolve) => { markStarted = resolve })
    controlled.started = markStarted
    queue.pump()
    await started

    const pausing = queue.pause([item.id])
    queue.resume([item.id])
    await pausing

    await vi.waitFor(() => expect(controlled.calls).toBe(2))
    expect(item.status).toBe('downloading')
  })
})
