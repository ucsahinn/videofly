import { describe, expect, it } from 'vitest'
import { decodeXml, parseFeed, parseTrends } from '../../src/main/feed'

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
 <title>Videos</title>
 <author><name>Ay &amp; Yıldız</name></author>
 <entry>
  <yt:videoId>aaaaaaaaaaa</yt:videoId>
  <yt:channelId>UCaaaaaaaaaaaaaaaaaaaaaa</yt:channelId>
  <title>&lt;Bir&gt; &quot;iki&quot; &#39;üç&#x27; &amp;lt;</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=aaaaaaaaaaa"/>
  <published>2026-01-02T03:04:05+00:00</published>
  <media:group>
   <media:thumbnail url="https://i1.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg" width="480" height="360"/>
   <media:community><media:statistics views="1234"/></media:community>
  </media:group>
 </entry>
 <entry>
  <yt:videoId>bbbbbbbbbbb</yt:videoId>
  <link rel="alternate" href="https://www.youtube.com/shorts/bbbbbbbbbbb"/>
 </entry>
 <entry><title>kimliksiz</title></entry>
</feed>`

describe('feed', () => {
  it('videoları, kanal adını ve varlıkları çözer', () => {
    const { title, videos } = parseFeed(XML)
    expect(title).toBe('Ay & Yıldız')
    expect(videos[0]).toEqual({
      id: 'aaaaaaaaaaa', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: `<Bir> "iki" 'üç' &lt;`,
      thumb: 'https://i1.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg', channelUrl: 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa',
      short: false, views: 1234, publishedAt: Date.parse('2026-01-02T03:04:05Z'), exact: true
    })
  })

  it('eksik alanı boş bırakır, /shorts/ bağlantısını Short sayar, kimliksiz girdiyi atar', () => {
    const { videos } = parseFeed(XML)
    expect(videos).toHaveLength(2)
    expect(videos[1]).toMatchObject({ short: true, url: 'https://www.youtube.com/shorts/bbbbbbbbbbb', title: 'bbbbbbbbbbb' })
    expect(videos[1]!.views).toBeUndefined()
    expect(videos[1]!.publishedAt).toBeUndefined()
    expect(parseFeed('<html>hata</html>').videos).toEqual([])
  })

  it('Trends RSS ve CDATA', () => {
    const rss = '<rss><channel><title>Daily</title><item><title><![CDATA[a & b]]></title><ht:approx_traffic>2000+</ht:approx_traffic></item><item></item></channel></rss>'
    expect(parseTrends(rss)).toEqual([{ term: 'a & b', traffic: '2000+' }])
    expect(decodeXml('&#1114112; &bilinmeyen;')).toBe('&#1114112; &bilinmeyen;')
  })
})
