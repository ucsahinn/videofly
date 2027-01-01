import { describe, expect, it } from 'vitest'
import type { ChannelResearch, Idea, SavedChannel, WatchedChannel } from '@shared/types'
import { savedChannelsText } from '../../src/renderer/src/i18n/savedChannels'
import { channelFrom, findSaved, listChannels, pickedIdeas, tagGroups, tagsIn, togglePick } from '../../src/renderer/src/lib/savedChannels'

const idea = (id: string, tags?: string[]): Idea => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, savedAt: 1, note: '', tags })
const saved = (id: string, savedAt: number, tags?: string[]): SavedChannel => ({ id, url: `https://www.youtube.com/${id}`, title: id, savedAt, note: '', tags })

describe('kaydedilenler', () => {
  it('etikete göre gruplar: çok etiketli her grupta, etiketsiz sonda; harf farkı tek grup', () => {
    const ideas = [idea('a', ['Kış', 'kamp']), idea('b'), idea('c', ['kış'])]
    expect(tagGroups(ideas).map((g) => [g.tag, g.ideas.map((i) => i.id)])).toEqual([['kamp', ['a']], ['Kış', ['a', 'c']], ['', ['b']]])
    expect(tagGroups(ideas, 'kamp').map((g) => g.tag)).toEqual(['kamp'])
    expect(tagsIn(ideas)).toEqual(['kamp', 'Kış'])
  })

  it('kıyas için en çok 4 seçilir; silinen seçimde kalmaz', () => {
    let picked: string[] = []
    for (const id of ['a', 'b', 'c', 'd', 'e']) picked = togglePick(picked, id)
    expect(picked).toEqual(['a', 'b', 'c', 'd'])
    expect(togglePick(picked, 'b')).toEqual(['a', 'c', 'd'])
    expect(pickedIdeas([idea('c'), idea('a')], picked).map((i) => i.id)).toEqual(['a', 'c'])
  })

  it('kanallar yeniden eskiye ve etikete göre; rapordan kayıt o anki sayıları taşır', () => {
    const list = [saved('@a', 1, ['x']), saved('@b', 2)]
    expect(listChannels(list, '').map((c) => c.id)).toEqual(['@b', '@a'])
    expect(listChannels(list, 'X').map((c) => c.id)).toEqual(['@a'])
    expect(findSaved(list, 'https://youtube.com/@A/videos')?.id).toBe('@a')
    const report: ChannelResearch = {
      type: 'channel', url: 'https://www.youtube.com/@a', title: 'A', medianViews: 9, shorts: [],
      videos: [{ id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'v' }]
    }
    const watched = { followers: [{ at: 1, count: 10 }, { at: 2, count: 12 }] } as WatchedChannel
    expect(channelFrom(report, watched)).toEqual({ url: report.url, title: 'A', coverId: 'abcdefghijk', followers: 12, medianViews: 9 })
    expect(channelFrom({ ...report, followers: 40 }, watched).followers).toBe(40)
    expect(channelFrom(report).followers).toBeUndefined()
  })

  it('tr ve en aynı anahtarları taşır', () => {
    expect(Object.keys(savedChannelsText.en)).toEqual(Object.keys(savedChannelsText.tr))
  })
})
