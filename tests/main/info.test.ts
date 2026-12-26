import { describe, expect, it } from 'vitest'
import { parseInfo, videoOptions } from '../../src/main/engine/info'

const register = (url: string) => `vf-thumb://c/${url.length}`
const list = { _type: 'playlist', title: 'Liste', entries: [
  { id: 'a', url: 'https://www.youtube.com/watch?v=aaaaaaa', title: 'A' },
  { id: 'b', url: 'https://www.youtube.com/watch?v=bbbbbbb', title: 'B' }
] }

describe('liste tanıma', () => {
  it('playlist ve kanal koleksiyondur', () => {
    const p = parseInfo(list, 'https://www.youtube.com/playlist?list=1', register).analysis
    expect(p.type === 'collection' && [p.kind, p.entries.length]).toEqual(['playlist', 2])
    const c = parseInfo(list, 'https://www.youtube.com/@a/videos', register).analysis
    expect(c.type === 'collection' && c.kind).toBe('channel')
  })
  it('çok videolu gönderi tek videodur', () => {
    const post = { _type: 'playlist', title: 'NASA - iki video', entries: [{ id: '1', duration: 3 }, { id: '2' }] }
    const parsed = parseInfo(post, 'https://x.com/a/status/9', register)
    expect([parsed.analysis.type, parsed.entryCount]).toEqual(['video', 2])
  })
  it('aynı sayfa adresini paylaşan videolar tek gönderidir (seçim döngüsü olmaz)', () => {
    const page = 'https://example.com/sayfa'
    const multi = { _type: 'playlist', title: 'Sayfa', webpage_url: page, entries: [
      { id: 'sayfa-1', webpage_url: page, url: 'https://cdn.example.com/1.mp4' },
      { id: 'sayfa-2', webpage_url: page, url: 'https://cdn.example.com/2.mp4' }
    ] }
    const parsed = parseInfo(multi, page, register)
    expect([parsed.analysis.type, parsed.entryCount]).toEqual(['video', 2])
  })
  it('seçenekler: yükseklik + fps + hdr başına en yüksek bit hızı, büyükten küçüğe', () => {
    const options = videoOptions([
      { vcodec: 'avc1.4', width: 1920, height: 1080, fps: 30, tbr: 5, acodec: 'none', filesize: 10 },
      { vcodec: 'vp09.00', width: 1920, height: 1080, fps: 30, tbr: 9, acodec: 'none', filesize: 20 },
      { vcodec: 'av01.0', width: 1080, height: 1920, fps: 60, tbr: 1, acodec: 'none' },
      { vcodec: 'none', acodec: 'opus' }
    ], 2)
    expect(options).toEqual([
      { height: 1080, fps: 60, hdr: false, codec: 'av1', bytes: undefined },
      { height: 1080, fps: 30, hdr: false, codec: 'vp9', bytes: 22 }
    ])
  })
})
