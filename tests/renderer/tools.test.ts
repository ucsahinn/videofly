import { describe, expect, it } from 'vitest'
import type { CaptionWord, Download, Idea, ResearchComment } from '@shared/types'
import { nicheChannels } from '../../src/renderer/src/lib/analysis'
import { captionSentences, editSentence } from '../../src/renderer/src/lib/captionEdit'
import { filterIdeas, ideasCsv, ideaTagList, ideaTags } from '../../src/renderer/src/lib/discover'
import { paceSeries } from '../../src/renderer/src/lib/insights'
import { moveBefore, queuedIds, reordered } from '../../src/renderer/src/lib/queue'
import { rankMove, rankValues } from '../../src/renderer/src/lib/rank'
import { commentAuthors, editRequest, nameExample, randomIndex, type EditForm } from '../../src/renderer/src/lib/research'

const points = (...list: (number | null)[]) => list.map((position, at) => ({ at, position }))
const word = (start: number, text: string): CaptionWord => ({ start, end: start + 0.4, text })

describe('rank history', () => {
  it('reads the latest move, lower being better', () => {
    expect(rankMove(points(9))).toBeNull()
    expect(rankMove(points(9, 4))).toEqual({ kind: 'up', by: 5 })
    expect(rankMove(points(4, 9))).toEqual({ kind: 'down', by: 5 })
    expect(rankMove(points(null, 9))).toEqual({ kind: 'entered' })
    expect(rankMove(points(9, null))).toEqual({ kind: 'left' })
    expect(rankValues(points(null, 3))).toEqual([51, 3])
  })
})

describe('queue order', () => {
  const record = Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, { id, status: id === 'a' ? 'done' : 'queued' } as Download]))
  const queued = queuedIds(record)
  const apply = (id: string, step: 'next' | 'up' | 'down') => {
    const before = moveBefore(queued, id, step)
    return before === undefined ? undefined : queuedIds(reordered(record, [id], before))
  }
  it('moves within the waiting rows', () => {
    expect(apply('d', 'next')).toEqual(['d', 'b', 'c'])
    expect(apply('d', 'up')).toEqual(['b', 'd', 'c'])
    expect(apply('b', 'down')).toEqual(['c', 'b', 'd'])
    expect(apply('b', 'up')).toBeUndefined()
    expect(apply('d', 'down')).toBeUndefined()
  })
})

describe('caption editing', () => {
  const words = [word(0, 'Bu'), word(0.5, 'ilk'), word(1, 'gece.'), word(1.5, 'Sabah'), word(4, 'oldu')]
  it('splits on punctuation and pauses', () => {
    expect(captionSentences(words).map((s) => s.length)).toEqual([3, 1, 1])
  })
  it('keeps times when the count is unchanged and spreads them when it changes', () => {
    const first = words.slice(0, 3)
    expect(editSentence(first, 'Bu son gece.').map((w) => w.start)).toEqual([0, 0.5, 1])
    const two = editSentence(first, ' Son gece. ')
    expect(two.map((w) => w.text)).toEqual(['Son', 'gece.'])
    // Değişmeyen sözcük kendi zamanında kalır.
    expect(two[0]!.start).toBe(0)
    expect(two[1]).toEqual(first[2])
    const longer = editSentence(first, 'Bu ilk gece. Çok soğuktu.')
    expect(longer.slice(0, 2)).toEqual(first.slice(0, 2))
    expect(longer[2]!.start).toBe(1)
    expect(longer).toHaveLength(5)
    expect(editSentence(first, '  ')).toEqual([])
  })
})

describe('edit request extras', () => {
  const source = { duration: 100, hasAudio: true, hasSubtitles: false, audioOnly: false }
  const form: EditForm = { clip: null, vertical: 'crop', position: 0.5, burn: true, captionStyle: 'lines', silence: true, loudness: false, output: 'mp4' }
  it('leaves defaults out', () => {
    expect(editRequest('x', { ...form, shape: '9:16', headline: '  ', captionSize: 'm' }, source)).toEqual({
      id: 'x', output: 'mp4', vertical: { mode: 'crop', position: 0.5 }, burnSubtitles: true, transcribe: true, captionStyle: 'lines', cutSilence: true
    })
  })
  it('sends the chosen ones', () => {
    const words = [word(0, 'Bu')]
    expect(editRequest('x', { ...form, shape: '4:5', headline: ' Kulübe ', captionSize: 'l', silenceGap: 1.5 }, source, words)).toMatchObject({
      vertical: { shape: '4:5' }, headline: 'Kulübe', captionLook: { size: 'l', place: 'bottom' }, silenceGap: 1.5, words
    })
    expect(editRequest('x', { ...form, headline: 'a', output: 'mp3' }, source, words)).toEqual({ id: 'x', output: 'mp3', cutSilence: true })
  })
})

describe('ideas, niche, pace, comments, names', () => {
  const idea = (id: string, more: Partial<Idea>): Idea => ({ id, url: `u/${id}`, title: id, note: '', savedAt: 0, ...more })
  it('filters ideas and writes stage and tags', () => {
    const ideas = [idea('a', { stage: 'writing', tags: ['kış'] }), idea('b', {})]
    expect(filterIdeas(ideas, 'writing', '')).toHaveLength(1)
    expect(filterIdeas(ideas, '', 'yaz')).toHaveLength(0)
    expect(ideaTags(ideas)).toEqual(['kış'])
    expect(ideaTagList('kış, ev,,kış')).toEqual(['kış', 'ev'])
    const csv = ideasCsv(ideas, ['h'], 'tr', { idea: 'Fikir', writing: 'Yazılıyor', filmed: 'Çekildi', published: 'Yayında' })
    expect(csv).toContain('Yazılıyor')
    expect(csv).toContain('kış')
  })
  it('sorts niche channels', () => {
    const c = (title: string, followers: number | undefined, medianViews: number) => ({ title, url: title, followers, medianViews, videos: [] })
    const channels = [c('big', 100_000, 900), c('small', 1000, 500), c('unknown', undefined, 700)]
    expect(nicheChannels(channels, 'views', false).map((x) => x.title)).toEqual(['big', 'unknown', 'small'])
    expect(nicheChannels(channels, 'ratio', false).map((x) => x.title)).toEqual(['small', 'big', 'unknown'])
    expect(nicheChannels(channels, 'views', true).map((x) => x.title)).toEqual(['small'])
  })
  it('measures pace over time', () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({ start: i * 10, text: 'bir iki üç' }))
    expect(paceSeries(lines, 300)?.values).toEqual([18, 18, 18, 18, 18])
    expect(paceSeries(lines, 100)).toBeUndefined()
  })
  it('draws one entry per author without the owner', () => {
    const c = (author: string | undefined, byOwner = false): ResearchComment => ({ text: 't', likes: 0, author, byOwner })
    expect(commentAuthors([c('a'), c('a'), c('me', true), c(undefined), c('b')])).toEqual(['a', 'b'])
    for (let i = 0; i < 50; i++) expect([0, 1, 2]).toContain(randomIndex(3))
  })
  it('shows a file name example', () => {
    const sample = { title: 'Başlık', channel: 'Kanal', date: '2026-03-14' }
    expect(nameExample('title', sample)).toBe('Başlık.mp4')
    expect(nameExample('date-channel', sample)).toBe('2026-03-14 Kanal - Başlık.mp4')
  })
})
