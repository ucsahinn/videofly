import { describe, expect, it } from 'vitest'
import { extractUrls, isPostUrl, normalizeUrl, siteOf, videoSiteLink } from '../../src/main/lib/urls'

describe('bağlantılar', () => {
  it('metinden bağlantıları ayıklar', () => {
    const { urls, invalid } = extractUrls('bak: (https://youtu.be/aqz-KE-bpKQ), x.com/NASA/status/1. https://youtu.be/aqz-KE-bpKQ')
    expect(urls).toEqual(['https://youtu.be/aqz-KE-bpKQ', 'https://x.com/NASA/status/1'])
    expect(invalid).toBe(0)
    expect(extractUrls('merhaba')).toEqual({ urls: [], invalid: 1 })
    expect(extractUrls('file:///c:/a ftp://x').urls).toEqual([])
  })
  it('watch + list tek videodur, liste ayrı tutulur', () => {
    expect(normalizeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PL123&index=2&si=x')).toEqual(
      { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', listUrl: 'https://www.youtube.com/playlist?list=PL123' })
    expect(normalizeUrl('https://youtu.be/aqz-KE-bpKQ?si=abc').url).toBe('https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  })
  it('kanal kökü videolar sekmesine iner', () => {
    expect(normalizeUrl('https://www.youtube.com/@NASA').url).toBe('https://www.youtube.com/@NASA/videos')
  })
  it('izleme parametreleri atılır', () => {
    expect(normalizeUrl('https://x.com/a/status/1?s=20&t=abc').url).toBe('https://x.com/a/status/1')
  })
  it('site ve gönderi tanıma', () => {
    expect(siteOf('https://twitter.com/a')).toBe('x')
    expect(siteOf('https://www.example.org/v')).toBe('example.org')
    expect(siteOf('https://notx.com/a')).toBe('notx.com')
    expect(isPostUrl('https://www.instagram.com/reel/abc/')).toBe(true)
    expect(isPostUrl('https://www.youtube.com/playlist?list=1')).toBe(false)
  })
  it('pano yalnız video sitelerinin içerik bağlantısını alır', () => {
    expect(videoSiteLink('https://youtu.be/abc123def')).toBe('https://youtu.be/abc123def')
    expect(videoSiteLink('https://example.com/a')).toBeNull()
    expect(videoSiteLink('https://youtube.com/')).toBeNull()
  })
})
