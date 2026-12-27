import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { record, setup } from './helpers'

const info = vi.hoisted(() => ({ next: {} as Record<string, unknown>, calls: 0, signal: undefined as AbortSignal | undefined }))
vi.mock('../../src/main/engine/ytdlp', () => ({
  query: async (_engines: unknown, options: { signal?: AbortSignal }) => {
    info.calls++
    info.signal = options.signal
    return info.next
  }
}))

const LIST = 'https://www.youtube.com/playlist?list=PL1'
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true))

describe('kuyruk', () => {
  it('liste önizlemesini yeniden çözmeden seçim sırasını ve kapakları korur', async () => {
    const { queue, store } = setup()
    const start = info.calls
    const thumbnail = 'https://i.ytimg.com/vi/abcdefghijk/default.jpg'
    info.next = { _type: 'playlist', title: 'Liste', entries: [
      { id: 'abcdefghijk', title: 'İlk', url: 'https://www.youtube.com/watch?v=abcdefghijk', thumbnail }
    ] }
    expect((await queue.analyze(LIST)).ok).toBe(true)
    const [id] = queue.add({ text: LIST, allowDuplicate: true }).added
    await until(() => store.state.downloads[0]?.status === 'choose')
    expect(info.calls - start).toBe(1)
    expect(store.list(id!)?.entries[0]?.id).toBe('abcdefghijk')
    expect(store.listThumbs(id!)?.[0]?.[0]).toBe(thumbnail)
  })

  it('yeni arama önceki motor işini, kapanış son aramayı iptal eder', async () => {
    const { queue } = setup()
    const first = queue.search('ilk')
    const old = info.signal
    const second = queue.search('ikinci')
    expect(old?.aborted).toBe(true)
    expect(info.signal?.aborted).toBe(false)
    queue.shutdown()
    expect(info.signal?.aborted).toBe(true)
    await Promise.all([first, second])
  })

  it.each(['same', 'account', 'live', 'expired'])('seçeneklerden indirme öncesi çözümleme (%s)', async (scenario) => {
    const { queue, store } = setup()
    store.state.settings.concurrent = 0
    const url = 'https://vimeo.com/1234567'
    const start = info.calls
    info.next = { title: 'Önizleme', duration: 12, is_live: scenario === 'live' }
    expect((await queue.analyze(url)).ok).toBe(true)
    if (scenario === 'account') queue.unthrottle(['vimeo'])
    const clock = vi.spyOn(Date, 'now')
    if (scenario === 'expired') clock.mockReturnValue(Date.now() + 180_000)
    try {
      info.next = { title: 'Yeni', duration: 24 }
      queue.add({ text: url })
      await until(() => store.state.downloads[0]?.status === 'queued')
      expect(info.calls - start).toBe(scenario === 'same' ? 1 : 2)
      expect(store.state.downloads[0]?.duration).toBe(scenario === 'same' ? 12 : 24)
    } finally {
      clock.mockRestore()
    }
  })

  it('toplu eklemede eşdeğer bağlantı aynı satırı gösterir', () => {
    const { queue } = setup()
    const result = queue.add({ text: 'https://youtu.be/abcdefghijk\nhttps://www.youtube.com/watch?v=abcdefghijk' })
    expect(result.added).toHaveLength(1)
    expect(result.duplicates[0]?.existingId).toBe(result.added[0])
  })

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
