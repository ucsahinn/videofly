import { describe, expect, it } from 'vitest'
import { boardColumns } from '../../src/renderer/src/lib/board'
import { draftChecklist } from '../../src/renderer/src/lib/checklist'
import { addedParts, entryChecks, underFollowers } from '../../src/renderer/src/lib/niche'
import type { Idea, NicheResearch, ResearchVideo } from '../../src/shared/types'

const now = Date.UTC(2027, 0, 1)
const video = (views: number, days: number): ResearchVideo => ({ id: `${views}-${days}`, url: 'u', title: 't', views, publishedAt: now - days * 86_400_000 })
const channel = (title: string, followers: number | undefined, medianViews: number, videos: ResearchVideo[]): NicheResearch['channels'][number] => ({ url: title, title, followers, medianViews, videos })

describe('niş giriş denetimi', () => {
  it('her denetim kendi sayılarını taşır', () => {
    const checks = entryChecks([
      channel('a', 500, 900, [video(900, 10), video(800, 20)]),
      channel('b', 2000, 1100, [video(1100, 500), video(100, 30)]),
      channel('c', 50_000, 3000, [video(9000, 40)])
    ], now)
    expect(checks).toEqual([
      { id: 'small', good: true, small: 2, known: 3 },
      { id: 'smallViews', good: false, small: 1000, large: 3000 },
      { id: 'fresh', good: true, fresh: 4, dated: 5 },
      { id: 'top', good: false, title: 'c', share: 76 }
    ])
  })
  it('veri yetmiyorsa denetim yazılmaz', () => {
    expect(entryChecks([channel('a', undefined, 0, [])], now)).toEqual([])
  })
  it('takipçi sınırı bilinmeyeni almaz', () => {
    const list = [{ followers: 10 }, { followers: 20_000 }, {}]
    expect(underFollowers(list, 0)).toHaveLength(3)
    expect(underFollowers(list, 10_000)).toEqual([{ followers: 10 }])
  })
})

describe('öneride eklenen kısım', () => {
  it('yeni sözcük ve ek ayrılır', () => {
    expect(addedParts('yelken', 'yelken turu')).toEqual([{ text: 'yelken ', added: false }, { text: 'turu', added: true }])
    expect(addedParts('yelken', 'Yelkenli kiralama')).toEqual([{ text: 'Yelken', added: false }, { text: 'li kiralama', added: true }])
  })
})

describe('taslak denetim listesi', () => {
  it('boş taslak bekler, uygulanmayan satır görünmez', () => {
    const list = draftChecklist('', '', [])
    expect(list.map((c) => c.state)).toEqual(list.map(() => 'wait'))
    expect(list.map((c) => c.id)).toEqual(['title', 'caps', 'intro', 'tags', 'repeatedTags', 'hashtags'])
  })
  it('takılan kural işaretlenir, kalanı tamam', () => {
    const state = Object.fromEntries(draftChecklist('MUTLAKA izle', '', ['ev', 'Ev']).map((c) => [c.id, c.state]))
    expect(state).toMatchObject({ title: 'ok', caps: 'warn', intro: 'wait', tags: 'ok', repeatedTags: 'warn', hashtags: 'ok' })
  })
})

describe('fikir panosu', () => {
  it('her aşama bir sütun, aşamasız ilk sütunda', () => {
    const idea = (id: string, stage?: Idea['stage']): Idea => ({ id, url: id, title: id, savedAt: 0, note: '', stage })
    const columns = boardColumns([idea('a'), idea('b', 'filmed')])
    expect(columns.map((c) => [c.stage, c.ideas.map((i) => i.id)])).toEqual([['', ['a']], ['idea', []], ['writing', []], ['filmed', ['b']], ['published', []]])
  })
})
