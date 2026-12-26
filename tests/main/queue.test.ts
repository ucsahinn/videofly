import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { record, setup } from './helpers'

const info = vi.hoisted(() => ({ next: {} as Record<string, unknown>, calls: 0 }))
vi.mock('../../src/main/engine/ytdlp', () => ({ query: async () => (info.calls++, info.next) }))

const LIST = 'https://www.youtube.com/playlist?list=PL1'
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true))

describe('kuyruk', () => {
  it('boş liste hatasından sonra yeniden denemede seçim adımı atlanmaz', async () => {
    const { queue, store } = setup()
    info.next = { _type: 'playlist', title: 'L', entries: [] }
    const [id] = queue.add({ text: LIST }).added
    const item = () => store.state.downloads.find((d) => d.id === id)!
    await until(() => item().status === 'error')
    info.next = { _type: 'playlist', title: 'L', entries: [{ id: 'bbbbbbb', url: 'https://www.youtube.com/watch?v=bbbbbbb' }] }
    queue.retry([id!])
    await until(() => item().status !== 'queued' && item().status !== 'analyzing')
    expect(item().status).toBe('choose')
  })

  it('dosyası silinmiş biten kayıt yeniden indirilebilir', () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    store.state.downloads.push(record({ filePath: 'C:\\yok\\a.mp4', files: ['C:\\yok\\a.mp4'], finishedAt: 5 }))
    queue.retry(['a1'])
    expect(store.state.downloads[0]).toMatchObject({ status: 'queued', progress: null })
    expect(store.state.downloads[0]!.filePath).toBeUndefined()
  })

  it('dosyası duran biten kayda yeniden dene dokunmaz', () => {
    const { queue, store, dir } = setup()
    const file = join(dir, 'a.mp4')
    writeFileSync(file, 'x')
    store.state.downloads.push(record({ filePath: file }))
    queue.retry(['a1'])
    expect(store.state.downloads[0]!.status).toBe('done')
  })

  it('silinemeyen dosyanın kaydı file_access ile kalır', async () => {
    const trash = vi.fn(async () => {
      throw new Error('kilitli')
    })
    const { queue, store, dir } = setup({ trash })
    const file = join(dir, 'a.mp4')
    writeFileSync(file, 'x')
    store.state.downloads.push(record({ filePath: file, files: [file], folder: dir }))
    await queue.remove(['a1'], true)
    expect(store.state.downloads[0]).toMatchObject({ status: 'error', error: { code: 'file_access' } })
    queue.retry(['a1'])
    expect(store.state.downloads[0]!.status).toBe('done')
  })

  it('500 üstü bağlantı sessizce düşmez', () => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    const text = Array.from({ length: 700 }, (_, i) => `https://example.com/v/${i}`).join('\n')
    const result = queue.add({ text })
    expect(result.added.length + result.invalid).toBe(700)
    expect(result.added.length).toBe(700)
  })

  it('yalnız ilerleme durumu diske yazdırmaz', () => {
    const { queue, store } = setup()
    const save = vi.spyOn(store, 'save')
    ;(queue as unknown as { progressed: (i: unknown) => void }).progressed(record({ status: 'downloading' }))
    expect(save).not.toHaveBeenCalled()
  })

  it('takipten gelen ve henüz başlamamış yayın kuyrukta tutulmaz', async () => {
    const { queue, store, deps } = setup()
    info.next = { id: 'ccccccc', title: 'C', live_status: 'is_upcoming' }
    queue.addEntries([{ id: 'ccccccc', url: 'https://www.youtube.com/watch?v=ccccccc', title: 'C', alreadyDownloaded: false }],
      { preset: store.state.settings.preset, folder: store.state.settings.folder, subscriptionId: 's1' })
    await until(() => store.state.downloads.length === 0)
    expect(deps.onNotReady).toHaveBeenCalledWith('s1', 'ccccccc')
  })
})
