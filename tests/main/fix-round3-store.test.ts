import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { importData } from '../../src/main/data'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { record, setup, tempDir } from './helpers'

/** Silinemeyen (kilitli) dosyanın yerine, rmSync'in aynı biçimde hata verdiği bir klasör konur. */
function lock(path: string): void {
  rmSync(path, { force: true })
  mkdirSync(path, { recursive: true })
}

const list = { analysis: { type: 'collection', entries: [] }, thumbs: [] } as never

describe('silinemeyen liste dosyası', () => {
  it('satır kaldırmayı yarıda kesmez: arayüze bildirilir ve kaydedilir', async () => {
    const { queue, store, events, dir } = setup()
    store.state.downloads.push(record({ status: 'choose' }))
    store.setList('a1', list)
    lock(join(dir, 'lists', 'a1.json'))
    await queue.remove(['a1'], false)
    expect(events).toContainEqual({ type: 'download-removed', ids: ['a1'] })
    store.flush()
    expect(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).downloads).toEqual([])
  })

  it('uygulamanın açılmasını engellemez', () => {
    const dir = tempDir()
    lock(join(dir, 'lists', 'sahipsiz.json'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => new Store(join(dir, 'state.json'), defaultSettings(dir, 'tr'), 60_000)).not.toThrow()
    log.mockRestore()
  })
})

it('yedekte kimliği olmayan takip, takipsiz indirmeleri kendine bağlamaz', async () => {
  const { queue, store, dir } = setup()
  const file = join(dir, 'yedek.json')
  writeFileSync(file, JSON.stringify({
    videofly: 1,
    subscriptions: [{ url: 'https://www.youtube.com/playlist?list=PLx', title: 'Kimliksiz' }],
    downloads: [{ url: 'https://www.youtube.com/watch?v=vid00000001', status: 'done' }]
  }))
  await importData({ store, queue, emit: () => undefined, updateSettings: () => undefined }, file)
  expect(store.state.subscriptions).toHaveLength(1)
  expect(store.state.downloads[0]!.subscriptionId).toBeUndefined()
})
