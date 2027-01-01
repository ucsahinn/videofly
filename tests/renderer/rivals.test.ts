import { describe, expect, it } from 'vitest'
import type { Idea, NicheOutliers, ResearchVideo, VideoDetail, VideoflyApi } from '@shared/types'
import { setApi } from '../../src/renderer/src/api'
import { compareSummary, compareTerms } from '../../src/renderer/src/lib/analysis'
import { filterOutliers, outliersCsv } from '../../src/renderer/src/lib/discover'
import { hashtags, isTikTok, mostUsed, neighbours, postEngagement, sponsorSummary } from '../../src/renderer/src/lib/insights'
import { postCsv } from '../../src/renderer/src/lib/research'
import { updateIdea } from '../../src/renderer/src/store/research'
import { useStore } from '../../src/renderer/src/store/store'
import { removeTrack } from '../../src/renderer/src/store/tracks'

const video = (id: string, patch: Partial<ResearchVideo> = {}): ResearchVideo => ({ id, url: `https://www.youtube.com/watch?v=${id}`, title: id, ...patch })

describe('TikTok sayıları', () => {
  it('etkileşim dört sayı da bilinince hesaplanır', () => {
    const post = video('a', { views: 1000, likes: 80, comments: 10, shares: 5, saves: 5 })
    expect(postEngagement(post)).toBe(0.1)
    expect(postEngagement({ ...post, saves: undefined })).toBeUndefined()
    expect(postEngagement({ ...post, views: 0 })).toBeUndefined()
  })
  it('etiketler başlıktan okunur, adres parçası ve çıplak sayı sayılmaz', () => {
    expect(hashtags('Bir #Kamp #kamp #doğa #1 https://a.com/#bolum')).toEqual(['#Kamp', '#doğa'])
  })
  it('en çok kullanılan: videoda bir kez, ortanca izlenmeyle, tek geçen dışarıda', () => {
    const list = [video('a', { views: 10, sound: 'x' }), video('b', { views: 30, sound: 'X' }), video('c', { sound: 'y' })]
    expect(mostUsed(list, (v) => (v.sound ? [v.sound, v.sound] : []))).toEqual([{ name: 'x', count: 2, median: 20 }])
  })
  it('CSV sayıları yazar, TikTok raporu önizleme komşusu olmaz', () => {
    expect(postCsv([video('a', { likes: 3, sound: '=ses' })], ['h'], 'en')).toContain(`"3","","","","","","'=ses"`)
    expect(isTikTok('https://www.tiktok.com/@a/video/1')).toBe(true)
    expect(isTikTok('https://www.youtube.com/watch?v=tiktok')).toBe(false)
    expect(neighbours([{ type: 'channel', site: 'tiktok', url: 'u', title: 't', videos: [video('a')], shorts: [] }], [], [])).toEqual([])
  })
})

describe('sponsor özeti', () => {
  const detail = (description: string, tags: string[] = []): VideoDetail => ({ url: 'u', title: 'b', tags, description })
  it('yalnız tanıtım izi olan videoların adresleri, sosyal hesaplar hariç', () => {
    const found = sponsorSummary([
      detail('Sponsor: https://marka.com/a\nhttps://instagram.com/ben', ['Kamp', 'orman']),
      detail('Bu video reklam içerir https://www.marka.com/b', ['kamp']),
      detail('Dükkânım https://benim.com', [])
    ])
    expect(found.marked).toBe(2)
    expect(found.brands.map((b) => [b.name, b.count])).toEqual([['marka.com', 2]])
    expect(found.tags.map((t) => [t.name, t.count])).toEqual([['Kamp', 2]])
  })
})

describe('patlayan videolar', () => {
  const data: NicheOutliers = {
    partial: false,
    channels: [{ url: 'a', title: 'A', perWeek: 0.5 }, { url: 'b', title: 'B' }],
    videos: [video('1', { multiple: 6, channelUrl: 'a' }), video('2', { multiple: 3, channelUrl: 'b' })]
  }
  it('kat ve haftalık yükleme süzgeci; sıklığı bilinmeyen sınırda dışarıda', () => {
    expect(filterOutliers(data, 2, undefined).map((v) => v.id)).toEqual(['1', '2'])
    expect(filterOutliers(data, 5, undefined).map((v) => v.id)).toEqual(['1'])
    expect(filterOutliers(data, 2, 1).map((v) => v.id)).toEqual(['1'])
    expect(outliersCsv(data, data.videos, ['h'], 'tr')).toContain('"0,50"')
  })
})

describe('sözcük karşılaştırma', () => {
  it('yinelenen atılır, en çok 5 sözcük', () => {
    expect(compareTerms('kamp', 'KAMP, orman,, çadır,a,b,c')).toEqual(['KAMP', 'orman', 'çadır', 'a', 'b'])
    expect(compareTerms('kamp', ' ')).toEqual(['kamp'])
  })
  it('özet ortalamaya göre sıralanır', () => {
    const rows = compareSummary([{ values: [10, 90] }, { values: [20, 100] }], ['a', 'b'])
    expect(rows[0]).toEqual({ term: 'b', index: 1, mean: 95, peak: 100, last: 100 })
    expect(compareSummary([], ['a'])).toEqual([])
  })
})

describe('kayıt güncelleme ve sıra takibi', () => {
  const idea: Idea = { id: 'i', url: 'u', title: 'b', savedAt: 0, note: '' }
  it('ok:false eski değeri korur ve bildirir; başarıda ana sürecin kaydı yazılır', async () => {
    useStore.setState({ ideas: [idea], toasts: [] })
    setApi({ updateIdea: async () => ({ ok: false, error: { code: 'unknown', detail: '' } }) } as unknown as VideoflyApi)
    await updateIdea('i', { stage: 'writing' })
    expect(useStore.getState().ideas).toEqual([idea])
    expect(useStore.getState().toasts).toHaveLength(1)
    setApi({ updateIdea: async () => ({ ok: true, value: { ...idea, tags: ['ana'] } }) } as unknown as VideoflyApi)
    await updateIdea('i', { tags: ['ana', 'ANA'] })
    expect(useStore.getState().ideas[0]!.tags).toEqual(['ana'])
  })
  it('sıra geçmişi sorulmadan silinmez', () => {
    let removed = false
    setApi({ removeRank: async () => void (removed = true) } as unknown as VideoflyApi)
    useStore.setState({ dialog: null })
    removeTrack({ id: 'x', url: 'u', title: 'b', daily: false, terms: [] })
    expect(useStore.getState().dialog?.type).toBe('confirm')
    expect(removed).toBe(false)
  })
})
