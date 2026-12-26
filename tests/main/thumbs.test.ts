import { beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir } from './helpers'

const replies: (Buffer | number | Error)[] = []
let calls = 0
vi.mock('electron', () => ({ protocol: {}, session: { fromPartition: () => ({}) } }))
vi.mock('../../src/main/lib/http', () => ({
  fetchBuffer: async () => {
    calls++
    const next = replies.shift()!
    if (next instanceof Error) throw next
    return typeof next === 'number' ? { status: next, data: Buffer.alloc(0) } : { status: 200, data: next }
  }
}))
const { Thumbs } = await import('../../src/main/thumbs')

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0])
const URL_A = 'https://i.ytimg.com/vi/a/hq.jpg'
const PAGE = 'https://www.youtube.com/watch?v=a'
beforeEach(() => { replies.length = 0; calls = 0 })

describe('küçük görseller', () => {
  it('ara sıra gelen 404 bir kez daha denenir ve kopya saklanır', async () => {
    const thumbs = new Thumbs(tempDir())
    replies.push(404, jpeg)
    const thumb = thumbs.register(URL_A, PAGE)
    expect(await thumbs.prefetch(thumb)).toBe(true)
    expect(await thumbs.prefetch(thumb)).toBe(true)
    expect(calls).toBe(2)
  })

  it('iki kez yoksa adres bir daha verilmez', async () => {
    const thumbs = new Thumbs(tempDir())
    replies.push(404, 404)
    expect(await thumbs.prefetch(thumbs.register(URL_A, PAGE))).toBe(false)
    expect(thumbs.register(URL_A, PAGE)).toBe('')
  })

  it('ağ hatası adresi ölü saymaz', async () => {
    const thumbs = new Thumbs(tempDir())
    replies.push(new Error('offline'), new Error('offline'))
    expect(await thumbs.prefetch(thumbs.register(URL_A, PAGE))).toBe(true)
    expect(thumbs.register(URL_A, PAGE)).not.toBe('')
  })
})
