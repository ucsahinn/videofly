import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { History, HISTORY_LIMIT } from '../../src/main/history'
import { record, setup, tempDir } from './helpers'

vi.mock('../../src/main/engine/ytdlp', () => ({ query: async () => ({ title: 'Video', duration: 5 }) }))
vi.mock('../../src/main/engine/download', async (original) => ({
  ...(await original<typeof import('../../src/main/engine/download')>()),
  download: async (_engines: unknown, job: { id: string }) => ({ files: [`C:\\v\\${job.id}.mp4`], extras: [], media: {}, bytes: 1, warnings: [] })
}))

const URL_A = 'https://www.youtube.com/watch?v=aaaaaaaaaaa'
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true))
const open = (file = join(tempDir(), 'history.json'), log: (m: string) => void = () => undefined) => ({ file, history: new History({ file, log }) })

describe('geçmiş dosyası', () => {
  it('yazar, yeniden açılınca okur; sesi ile görüntüsü ayrıdır', () => {
    const { file, history } = open()
    history.remember('https://youtu.be/aaaaaaaaaaa', 'A', 'video', 5)
    history.flush()
    const again = open(file).history
    expect(again.find(URL_A, 'video')).toEqual({ url: URL_A, title: 'A', at: 5, kind: 'video' })
    expect(again.find(URL_A, 'audio')).toBeUndefined()
    expect(existsSync(`${file}.tmp`)).toBe(false)
  })

  it('bozuk dosya saklanır, boş başlar ve günlüğe adres düşmez', () => {
    const file = join(tempDir(), 'history.json')
    writeFileSync(file, `{"links":[{"url":"${URL_A}"`)
    const logs: string[] = []
    const { history } = open(file, (m) => logs.push(m))
    expect(history.size).toBe(0)
    expect(readFileSync(`${file}.corrupt`, 'utf8')).toContain(URL_A)
    expect(logs).toEqual(['geçmiş okunamadı: bozuk dosya'])
    // Silinince bozuk kopyadaki bağlantılar da gider.
    history.clear()
    expect(existsSync(`${file}.corrupt`)).toBe(false)
  })

  it('geçersiz kayıtlar atılır', () => {
    const file = join(tempDir(), 'history.json')
    writeFileSync(file, JSON.stringify({ version: 1, links: [null, 5, { url: 'file:///c:/x' }, { url: 7 }, { url: URL_A, title: 3, at: 'x' }] }))
    const { history } = open(file)
    expect(history.size).toBe(1)
    expect(history.find(URL_A, 'video')).toMatchObject({ title: URL_A, at: 0 })
  })

  it('sınır aşılınca en eski düşer', () => {
    const file = join(tempDir(), 'history.json')
    const links = Array.from({ length: HISTORY_LIMIT + 1 }, (_, i) => ({ url: `https://vimeo.com/${i + 1}`, title: 't', at: i }))
    writeFileSync(file, JSON.stringify({ version: 1, links }))
    const { history } = open(file)
    expect(history.size).toBe(HISTORY_LIMIT)
    expect(history.find('https://vimeo.com/1', 'video')).toBeUndefined()
    history.remember('https://vimeo.com/2', 'yeni', 'video')
    history.remember('https://vimeo.com/999999', 'son', 'video')
    // Yeniden inen en yeni sayılır.
    expect(history.find('https://vimeo.com/2', 'video')).toBeDefined()
    expect(history.find('https://vimeo.com/3', 'video')).toBeUndefined()
    history.flush()
  })

  it('silinemezse atar ve kayıt kalır', () => {
    const { file, history } = open()
    history.remember(URL_A, 'A', 'video')
    history.flush()
    mkdirSync(`${file}.tmp`)
    expect(() => history.clear()).toThrow()
    expect(history.size).toBe(1)
  })
})

describe('kuyrukta geçmiş', () => {
  const ready = () => {
    const { history } = open()
    const made = setup({ history })
    return { ...made, history }
  }

  it('biten indirme hatırlanır; listeden kaldırılınca eklenmez, istenirse eklenir', async () => {
    const { queue, store, history } = ready()
    const [id] = queue.add({ text: URL_A }).added
    await until(() => store.state.downloads[0]?.status === 'done')
    expect(history.find(URL_A, 'video')?.title).toBe('Video')
    await queue.remove([id!], false)
    const again = queue.add({ text: `https://youtu.be/aaaaaaaaaaa ${URL_A}` })
    expect(again.added).toEqual([])
    expect(again.seen).toEqual([{ url: URL_A, title: 'Video', at: expect.any(Number) }])
    expect(queue.add({ text: URL_A, allowDuplicate: true }).added).toHaveLength(1)
    expect(queue.clearHistory()).toBe(1)
    expect(history.size).toBe(0)
  })

  it('listede duran bağlantı bugünkü gibi kopya sayılır; hatalı satır engellenmez', () => {
    const { queue, store, history } = ready()
    store.state.settings.concurrent = 0
    history.remember(URL_A, 'A', 'video')
    store.state.downloads.push(record({ url: URL_A }))
    const result = queue.add({ text: URL_A })
    expect(result.duplicates).toHaveLength(1)
    expect(result.seen).toBeUndefined()
    store.state.downloads[0]!.status = 'error'
    expect(queue.add({ text: URL_A }).added).toHaveLength(1)
  })

  it('takip, liste girdisi, kesit ve geri yükleme engellenmez', () => {
    const { queue, store, history } = ready()
    store.state.settings.concurrent = 0
    history.remember(URL_A, 'A', 'video')
    const entries = [{ id: 'a', url: URL_A, title: 'A', alreadyDownloaded: false }]
    expect(queue.addEntries(entries, { preset: store.state.settings.preset, folder: 'C:\\v', subscriptionId: 's' }).added).toHaveLength(1)
    store.state.downloads = []
    expect(queue.add({ text: URL_A, clip: { start: 0, end: 2 } }).added).toHaveLength(1)
    store.state.downloads = []
    queue.restore([record({ url: URL_A })])
    expect(store.state.downloads).toHaveLength(1)
  })

  it('kapalıyken ne yazılır ne denetlenir', async () => {
    const { queue, store, history } = ready()
    store.state.settings.keepHistory = false
    history.remember('https://vimeo.com/1', 'eski', 'video')
    expect(queue.add({ text: 'https://vimeo.com/1' }).added).toHaveLength(1)
    queue.add({ text: URL_A })
    await until(() => store.state.downloads.every((d) => d.status === 'done'))
    expect(history.size).toBe(1)
    history.flush()
  })
})
