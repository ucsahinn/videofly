import { describe, expect, it, vi } from 'vitest'
import { createSearchPage, parseAgo, parseSearchPage } from '../../src/main/search-page'
import { setup } from './helpers'

const now = Date.parse('2026-06-01T00:00:00Z')
const DAY = 86_400
const CHANNEL = 'UC' + 'a'.repeat(22)
const signal = new AbortController().signal
const video = (n: number, extra: Record<string, unknown> = {}) => ({ videoRenderer: {
  videoId: `video${String(n).padStart(6, '0')}`, title: { runs: [{ text: 'Ekmek ' }, { text: `tarifi ${n}` }] },
  viewCountText: { simpleText: '17,430 views' }, publishedTimeText: { simpleText: '3 weeks ago' }, lengthText: { simpleText: '1:02:03' },
  ownerText: { runs: [{ text: 'Kanal', navigationEndpoint: { browseEndpoint: { browseId: CHANNEL } } }] }, ...extra
} })
const html = (...contents: unknown[]) => `<script>var ytInitialData = ${JSON.stringify({ contents: { twoColumnSearchResultsRenderer: { primaryContents: {
  sectionListRenderer: { contents: [{ itemSectionRenderer: { contents } }, { continuationItemRenderer: {} }] } } } } })};</script>`

describe('arama sayfası', () => {
  it('videoyu motorun verdiği alanlarla okur', () => {
    expect(parseSearchPage(html(video(1)), 'ekmek', now)!.entries).toEqual([expect.objectContaining({
      id: 'video000001', url: 'https://www.youtube.com/watch?v=video000001', title: 'Ekmek tarifi 1', channel: 'Kanal',
      channel_url: `https://www.youtube.com/channel/${CHANNEL}`, duration: 3723, view_count: 17_430, timestamp: now / 1000 - 21 * DAY
    })])
  })

  it('raf, yinelenen ve bozuk öğe sonuç değildir; Short ve canlı yayın tanınır; en çok 20', () => {
    const page = html(
      { shelfRenderer: { content: video(9) } }, video(1), video(1), { videoRenderer: { videoId: '../x', title: { simpleText: 'x' } } },
      video(2, { navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: '/shorts/video000002' } } } }),
      video(3, { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW' } }], viewCountText: { runs: [{ text: '1,234' }, { text: ' watching' }] }, publishedTimeText: undefined })
    )
    const entries = parseSearchPage(page, 'x', now)!.entries!
    expect(entries.map((e) => e!.id)).toEqual(['video000001', 'video000002', 'video000003'])
    expect(entries[1]!.url).toContain('/shorts/')
    expect(entries[2]).toMatchObject({ live_status: 'is_live', view_count: undefined })
    expect(parseSearchPage(html(...Array.from({ length: 30 }, (_, i) => video(i))), 'x', now)!.entries).toHaveLength(20)
  })

  it('tanınmayan biçimde sonuç vermez', () => {
    const bare = { viewCountText: undefined, publishedTimeText: undefined }
    for (const page of ['', '<html>onay</html>', 'var ytInitialData = {bozuk;</script>', 'var ytInitialData = {};</script>', html(), html(video(1, bare), video(2, bare), video(3))]) {
      expect(parseSearchPage(page, 'x', now)).toBeUndefined()
    }
  })

  it('sonuç yoksa motor sorar ama kısa yol dinlenmez; ağ hatasında kısa süre dinlenir', async () => {
    let time = now
    const fetchText = vi.fn(async () => html({ didYouMeanRenderer: {} }, { backgroundPromoRenderer: {} }))
    const search = createSearchPage(fetchText, () => undefined, () => time)
    expect(await search('a', signal)).toBeUndefined()
    fetchText.mockRejectedValueOnce(new Error('ağ')).mockResolvedValue(html(video(1)))
    expect(await search('b', signal)).toBeUndefined()
    expect(await search('b', signal)).toBeUndefined()
    expect(fetchText).toHaveBeenCalledTimes(2)
    time += 61_000
    expect(await search('b', signal)).toBeDefined()
  })

  it('sonuçların çoğu tanınmayan türdeyse kalan birkaçı liste sanılmaz', () => {
    expect(parseSearchPage(html(video(1), { lockupViewModel: {} }, { lockupViewModel: {} }), 'x', now)).toBeUndefined()
  })

  it('yaklaşık tarihler: kısa ve uzun yazım', () => {
    const ago = (s: string) => now / 1000 - parseAgo(s, now)!
    expect(['30 seconds ago', '5 minutes ago', '5m ago', '2 hours ago', 'Streamed 1 day ago', '2w ago', '5mo ago', '1 month ago', '1y ago'].map(ago))
      .toEqual([30, 300, 300, 7200, DAY, 14 * DAY, 150 * DAY, 30 * DAY, 365 * DAY])
    expect(parseAgo('dün', now)).toBeUndefined()
  })

  it('okunamayınca bir süre yeniden denenmez, sonra denenir; iptal başarısızlık sayılmaz', async () => {
    let time = now
    const fetchText = vi.fn(async () => '<html></html>')
    const search = createSearchPage(fetchText, () => undefined, () => time)
    expect(await search('a', signal)).toBeUndefined()
    expect(await search('b', signal)).toBeUndefined()
    expect(fetchText).toHaveBeenCalledTimes(1)
    time += 11 * 60_000
    fetchText.mockResolvedValue(html(video(1)))
    expect((await search('a&b', signal))!.entries).toHaveLength(1)
    const url = new URL((fetchText.mock.lastCall as unknown as [string])[0])
    expect([url.hostname, url.searchParams.get('search_query')]).toEqual(['www.youtube.com', 'a&b'])
    fetchText.mockRejectedValueOnce(new Error('aborted'))
    expect(await search('a', AbortSignal.abort())).toBeUndefined()
    expect(await search('a', signal)).toBeDefined()
  })

  it('indirme ekranının araması motoru açmadan aynı satırları verir', async () => {
    const { queue } = setup({ searchPage: async (term) => parseSearchPage(html(video(1)), term, now) })
    expect(await queue.search('ekmek')).toMatchObject({ ok: true, value: [{ id: 'video000001', title: 'Ekmek tarifi 1', author: 'Kanal', views: 17_430, duration: 3723 }] })
  })
})
