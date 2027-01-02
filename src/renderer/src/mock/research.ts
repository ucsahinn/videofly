/** Araştır ve Düzenle için sahte veri. Sahneler: ?scene=empty, ?scene=error, ?scene=slow; metinde "hata", "yok", "yavas". ?none=1: patlayan video ve sponsor izi yok. */
import { videoIdOf } from '../lib/discover'
import { fold, medianViews, withMultiples } from '@shared/insights'
import type { MediaTracks, RankTrack, AppEvent, EditJob, Idea, Research, ResearchVideo, Result, VideoflyApi, WatchedChannel } from '@shared/types'
import { still } from './thumbs'

const HOUR = 3_600_000
/** 52 nokta dönemi doldursun diye iki nokta arası saat. */
const STEP = { '7d': 3.25, '1m': 14, '3m': 42, '12m': 168, '5y': 840 }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = (code: 'network' | 'unknown' | 'unsupported', detail = 'mock'): Result<never> => ({ ok: false, error: { code, detail } })

const TITLES = [
  'Ormanda tek başıma kulübe kurdum', '-20 derecede çadırda bir gece', 'Kulübe turu: her şey yerli yerinde', 'Göl kıyısında kahvaltı',
  'Yeni balta ile ilk deneme', 'Kulübe için taş ocak yaptım', 'Yağmurda kamp nasıl kurulur?', 'Sessiz bir sabah yürüyüşü',
  'Kışa hazırlık: odun istifi', '=Formül gibi başlayan bir başlık', 'Eski sobayı onardım', 'Nehirden su arıtma denemesi'
]
const VIEWS = [82, 96, 410, 74, 88, 340, 91, 66, 120, 79, 85, 101]

function videos(count: number, short = false): ResearchVideo[] {
  const now = Date.now()
  return withMultiples(
    Array.from({ length: count }, (_, i): ResearchVideo => ({
      id: `${short ? 's' : 'v'}${i}`,
      url: `https://www.youtube.com/watch?v=${short ? 'kisa' : 'arastir'}${i}`,
      title: `${TITLES[(i + (short ? 4 : 0)) % TITLES.length]}${i >= TITLES.length ? ` ${i + 1}` : ''}`,
      thumb: still(i),
      duration: short ? 20 + ((i * 7) % 40) : [190, 420, 840, 1500][i % 4],
      short,
      views: VIEWS[i % VIEWS.length]! * 1000 + i * 137,
      publishedAt: now - (i * 4 + 1) * 24 * HOUR,
      exact: i < 15
    }))
  )
}

const channel = (): Research => {
  const list = videos(36)
  return { type: 'channel', url: 'https://www.youtube.com/@kuzeyatolyesi', title: 'Kuzey Atölyesi', videos: list, shorts: videos(12, true), medianViews: medianViews(list) }
}

const tiktok = (url: string): Research => {
  const sounds = ['original sound - kuzey', 'Sakin Orman', 'Ateş Sesi']
  const list = withMultiples(videos(18).map((v, i) => ({
    ...v, id: `7${300000000000 + i}`, url: `${url.replace(/\/+$/, '')}/video/7${300000000000 + i}`, multiple: undefined, exact: true, duration: 15 + ((i * 11) % 80),
    title: `${v.title} #kulübe ${i % 2 ? '#kamp' : '#doğa'}${i % 5 ? '' : ' #keşfet'}`,
    likes: Math.round(v.views! * 0.08), comments: Math.round(v.views! * 0.004), shares: Math.round(v.views! * 0.006),
    saves: i === 4 ? undefined : Math.round(v.views! * 0.012), sound: sounds[i % 3]
  })))
  return { type: 'channel', site: 'tiktok', url, title: 'Kuzey Atölyesi', videos: list, shorts: [], medianViews: medianViews(list) }
}

const video = (url: string): Research => ({
  type: 'video', url, title: TITLES[0]!, author: 'Kuzey Atölyesi', channelUrl: 'https://www.youtube.com/@kuzeyatolyesi', thumb: still(0),
  thumbUrl: 'https://i.ytimg.com/vi/mock/maxresdefault.jpg', duration: 754, publishedAt: Date.now() - 19 * 24 * HOUR,
  views: 412_300, likes: 21_400, comments: 1_280, followers: 236_000,
  tags: ['kulübe', 'orman', 'kamp', 'tek başına', 'ahşap işçiliği'],
  description: [
    'Bu videoda ormanda küçük bir kulübe kuruyorum.', '',
    'Bu video bir iş birliği içerir. #reklam',
    'Balta: https://ornekmagaza.com/balta?utm_source=youtube',
    'Aynı balta: https://www.ornekmagaza.com/balta?utm_medium=video',
    'ORMAN10 koduyla sepette indirim. Çadır için kod: KAMP15',
    'Takip edin: instagram.com/kuzeyatolyesi', '',
    '00:00 Giriş', '01:40 Temel'
  ].join('\n'),
  chapters: [{ start: 0, title: 'Giriş' }, { start: 100, title: 'Temel' }, { start: 300, title: 'Duvarlar' }, { start: 560, title: 'Çatı' }],
  heatmap: Array.from({ length: 100 }, (_, i) => ({
    start: i * 7.54, end: (i + 1) * 7.54,
    value: Math.min(1, 0.15 + (i < 3 ? 0.7 : 0) + 0.7 * Math.exp(-((i - 42) ** 2) / 14) + 0.55 * Math.exp(-((i - 78) ** 2) / 8))
  })),
  multiple: 4.2, channelMedian: 98_000
})

const keyword = (term: string): Research => ({
  type: 'keyword', term,
  videos: videos(12).map((v, i) => ({ ...v, multiple: undefined, author: ['Kuzey Atölyesi', 'Doğa Defteri', 'Yörünge'][i % 3], title: i % 3 === 0 ? `${term}: ${v.title}` : v.title })),
  suggestions: [`${term} nasıl yapılır`, `${term} fiyatları`, `${term} turu`, `${term} kışın`]
})

export function seedWatched(name: string): WatchedChannel[] {
  if (name === 'empty') return []
  const list = videos(10)
  list[0] = { ...list[0]!, perHour: 1240, coverChanges: [Date.now() - 30 * HOUR], renames: [{ at: Date.now() - 5 * HOUR, from: 'Kulübe yapımı 1. bölüm' }] }
  list[2] = { ...list[2]!, perHour: 3900, speeding: name !== 'quiet', ageRank: { hours: 24, rank: 3, of: 10 } }
  // ?scene=quiet: öne çıkan video yok.
  if (name !== 'quiet') list[1] = { ...list[1]!, multiple: 3.6 }
  if (name !== 'quiet') list[0] = { ...list[0]!, multiple: 5.2, speeding: true, ageRank: { hours: 24, rank: 1, of: 10 } }
  else list.forEach((v, i) => (list[i] = { ...v, multiple: v.multiple && Math.min(v.multiple, 2) }))
  return [
    { id: 'w1', url: 'https://www.youtube.com/@kuzeyatolyesi', title: 'Kuzey Atölyesi', thumb: still(1), addedAt: Date.now() - 90 * HOUR, checkedAt: Date.now() - 12 * 60000, checking: false, medianViews: medianViews(list), videos: list,
      followers: Array.from({ length: 14 }, (_, i) => ({ at: Date.now() - (13 - i) * 24 * HOUR, count: 228_000 + Math.floor(i / 2) * 1000 + (i > 9 ? 2000 : 0) })) },
    { id: 'w2', url: 'https://www.youtube.com/@dogadefteri', title: 'Doğa Defteri', thumb: still(3), addedAt: Date.now() - 2 * HOUR, checking: false, videos: videos(6, true).map((v) => ({ ...v, id: `d${v.id}`, url: `${v.url}d`, multiple: undefined })), error: { code: 'network', detail: 'mock' } }
  ]
}

export function seedIdeas(name: string): Idea[] {
  if (name === 'empty') return []
  return videos(5).slice(3).map((v, i) => ({ id: videoIdOf(v.url)!, url: v.url, title: v.title, thumb: v.thumb, author: 'Kuzey Atölyesi', views: v.views, multiple: v.multiple ?? 2.4, publishedAt: v.publishedAt, savedAt: Date.now() - i * HOUR, note: i ? '' : 'Girişteki soru güzel; benzerini dene.', ...(!i && { stage: 'writing' as const, tags: ['kulübe', 'kış'] }) }))
}

function drawStrip(count: number): { image: string; width: number; height: number } {
  const width = 160, height = 90
  const canvas = document.createElement('canvas')
  canvas.width = width * count
  canvas.height = height
  const context = canvas.getContext('2d')!
  for (let i = 0; i < count; i++) {
    context.fillStyle = `hsl(${200 + Math.floor(i / 4) * 35} 45% ${28 + (i % 4) * 4}%)`
    context.fillRect(i * width, 0, width, height)
    context.fillStyle = `hsl(${30 + Math.floor(i / 4) * 35} 70% 65%)`
    context.fillRect(i * width + 30 + (i % 4) * 14, 34, 46, 56)
  }
  return { image: canvas.toDataURL('image/jpeg'), width, height }
}

type ResearchApi = Pick<
  VideoflyApi,
  | 'research' | 'trends' | 'researchTranscript' | 'researchComments' | 'saveText' | 'watchChannel' | 'unwatchChannel' | 'checkWatched'
  | 'editInfo' | 'mediaTrack' | 'cancelTracks' | 'mediaUrl' | 'edit' | 'transcribe' | 'captionDraft' | 'captionWords' | 'cancelEdit' | 'showEdit' | 'splitChapters'
  | 'expandKeyword' | 'rankTracks' | 'trackRank' | 'removeRank'
  | 'saveIdea' | 'noteIdea' | 'updateIdea' | 'removeIdea' | 'restoreIdea' | 'searchSubtitles'
  | 'nicheOutliers' | 'videoDetails' | 'compareInterest'
  | 'researchNiche' | 'keywordInterest' | 'searchRank' | 'showsAds' | 'viewHistory' | 'videoFrame' | 'saveImage'
>

export function researchMock(params: URLSearchParams, emit: (e: AppEvent) => void, language: () => 'tr' | 'en', titleOf: (id: string) => string): ResearchApi {
  const name = params.get('scene') ?? 'busy'
  let watched = seedWatched(name)
  const jobs = new Map<string, EditJob>()
  let tracks: RankTrack[] = [{
    id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Ormanda tek başıma kulübe kurdum', daily: true,
    terms: [
      { term: 'kulübe yapımı', points: [31, 24, 18, 19, 12, 9].map((position, i) => ({ at: Date.now() - (5 - i) * 24 * HOUR, position })) },
      { term: 'ahşap ev', points: [null, null, 44].map((position, i) => ({ at: Date.now() - (2 - i) * 24 * HOUR, position })) }
    ]
  }]
  let abort: (() => void) | undefined
  let stopNiche: (() => void) | undefined
  let stopRank: (() => void) | undefined
  const push = (item: WatchedChannel) => {
    watched = watched.map((w) => (w.id === item.id ? item : w))
    emit({ type: 'watched', item })
  }
  const job = (next: EditJob) => {
    jobs.set(next.id, next)
    emit({ type: 'edit', job: next })
  }
  const start = (first: EditJob, filePath: string): Result<EditJob> => {
    job(first)
    let progress = 0
    const timer = setInterval(() => {
      if (jobs.get(first.id)?.status !== 'running') return clearInterval(timer)
      progress += name === 'slow' ? 0.02 : 0.12
      if (progress < 1) return job({ ...first, progress })
      clearInterval(timer)
      job({ ...first, status: 'done', progress: 1, filePath })
    }, 500)
    return ok(first)
  }
  let ideas = seedIdeas(name)
  const keep = (idea: Idea) => {
    ideas = ideas.some((i) => i.id === idea.id) ? ideas.map((i) => (i.id === idea.id ? idea : i)) : [idea, ...ideas]
    emit({ type: 'idea', item: idea })
  }

  return {
    research: async (text) => {
      abort?.()
      if (!text) return fail('unknown', 'aborted')
      const stopped = new Promise<null>((resolve) => (abort = () => resolve(null)))
      const done = await Promise.race([wait(name === 'slow' || text.includes('yavas') ? 4000 : 600).then(() => true), stopped])
      if (!done) return fail('unknown', 'aborted')
      if (name === 'error' || text.includes('hata')) return fail('network')
      const account = /^https?:\/\/(www\.)?tiktok\.com\/@[\w.]+\/?$/.test(text)
      if (/^https?:/.test(text) && !/youtu/.test(text) && !account) return fail('unsupported')
      if (name === 'empty' || text.includes('yok')) {
        return ok<Research>(/\/@|\/channel\//.test(text) ? { type: 'channel', ...(account && { site: 'tiktok' as const }), url: text, title: 'Boş kanal', videos: [], shorts: [] } : { type: 'keyword', term: text, videos: [], suggestions: [] })
      }
      if (account) return ok(tiktok(text))
      if (/watch\?v=|youtu\.be\/|\/shorts\//.test(text)) return ok(video(text))
      if (/\/@|\/channel\//.test(text)) return ok(channel())
      return ok(keyword(text))
    },
    trends: async () => {
      await wait(400)
      if (name === 'error') return fail('network')
      const terms = language() === 'tr' ? ['kar tatili', 'yılbaşı sofrası', 'milli takım', 'deprem çantası', 'yeni yıl mesajları'] : ['snow day', 'new year recipes', 'transfer news', 'meteor shower']
      return ok(name === 'empty' ? [] : terms.map((term, i) => ({ term, traffic: `${(5 - i) * 1000}+` })))
    },
    researchTranscript: async (url) => {
      await wait(name === 'slow' ? 4000 : 500)
      if (name === 'error') return fail('network')
      if (url.includes('altyazisiz')) return ok(null)
      return ok({
        lang: 'tr', auto: true,
        lines: Array.from({ length: 90 }, (_, i) => ({ start: i * 8, text: i === 0 ? 'Bugün ormanda tek başıma bir kulübe kuracağım.' : `${i % 7 === 0 ? 'Burada çatı için' : 'Sonra'} tahtaları sırayla yerleştiriyorum, ${i}. adım.` }))
      })
    },
    researchComments: async () => {
      await wait(name === 'slow' ? 4000 : 500)
      if (name === 'error') return fail('network')
      return ok(name === 'empty' ? [] : [
        { text: 'Bu çatı kışın kar yükünü taşır mı?', likes: 812, author: 'Ayşe', byOwner: false },
        { text: 'Harika olmuş, emeğine sağlık.', likes: 2400, author: 'Mert', byOwner: false },
        { text: 'Teşekkürler, ikinci bölüm haftaya.', likes: 390, author: 'Kuzey Atölyesi', byOwner: true },
        { text: 'Hangi baltayı kullandın, link atar mısın', likes: 57, author: 'Deniz', byOwner: false },
        { text: 'Çatı işçiliği çok temiz, kar yükünü de anlatır mısın?', likes: 41, author: 'Ece', byOwner: false },
        { text: 'Kar yükünü hesapladın mı', likes: 18, author: 'Ali', byOwner: false },
        { text: 'Çatı için hangi tahtayı aldın?', likes: 9, author: 'Su', byOwner: false }
      ])
    },
    saveText: async (fileName) => ok(`D:\\${fileName}`),
    watchChannel: async (url) => {
      await wait(500)
      const found = watched.find((w) => w.url === url)
      if (found) return ok(found)
      const item: WatchedChannel = { id: `w${Date.now()}`, url, title: 'Kuzey Atölyesi', thumb: still(2), addedAt: Date.now(), checking: false, checkedAt: Date.now(), videos: videos(8) }
      watched = [item, ...watched]
      emit({ type: 'watched', item })
      return ok(item)
    },
    unwatchChannel: async (id) => {
      watched = watched.filter((w) => w.id !== id)
      emit({ type: 'watched-removed', id })
    },
    checkWatched: async (id) => {
      const picked = watched.filter((w) => !id || w.id === id)
      picked.forEach((w) => push({ ...w, checking: true }))
      await wait(1200)
      picked.forEach((w) => push({ ...w, checking: false, checkedAt: Date.now() }))
    },
    // ?media=fail: zaman çizgisi verileri okunamaz. Oynatma yalnız gerçek uygulamada vardır.
    mediaUrl: async () => ok(null),
    cancelTracks: async () => undefined,
    mediaTrack: async (_id, part, gap = 0.6) => {
      await wait(name === 'slow' ? 4000 : part === 'scenes' ? 1500 : 400)
      if (name === 'error' || params.get('media') === 'fail') return fail('unknown')
      const silences = Array.from({ length: 14 }, (_, i) => ({ start: 30 + i * 50, end: 30.4 + i * 50 + (i % 5) * 0.7 })).filter((s) => s.end - s.start >= gap)
      const tracks: MediaTracks = {
        sound: { peaks: Array.from({ length: 1000 }, (_, i) => (silences.some((s) => i * 0.754 >= s.start && i * 0.754 <= s.end) ? 0.02 : Math.abs(Math.sin(i / 9) * Math.sin(i / 37)) * 0.8 + 0.12)), silences },
        strip: { ...drawStrip(24), count: 24 },
        scenes: { at: [42, 100, 171, 236, 300, 352, 418, 505, 590, 677] }
      }
      return ok(tracks[part])
    },
    editInfo: async () => {
      await wait(name === 'slow' ? 4000 : 300)
      if (name === 'error') return fail('unknown')
      // ?subs=none altyazısız dosya, ?sound=none sessiz dosya.
      const hasSubtitles = name !== 'empty' && params.get('subs') !== 'none'
      return ok({ duration: 754, hasAudio: params.get('sound') !== 'none', hasSubtitles, chapters: [{ start: 0, end: 100, title: 'Giriş' }, { start: 100, end: 300, title: 'Temel' }] })
    },
    transcribe: async (id) => {
      return start({ id: `j${Date.now()}`, downloadId: id, title: titleOf(id), status: 'running', progress: 0 }, 'D:\\altyazi.srt')
    },
    edit: async (request) =>
      start({ id: `j${Date.now()}`, downloadId: request.id, title: `Düzenlenen dosya (${request.output.toUpperCase()})`, status: 'running', progress: 0 }, 'D:\\duzenlenen.mp4'),
    splitChapters: async (id, output) => {
      if (name === 'error') return fail('unknown')
      return start({ id: `j${Date.now()}`, downloadId: id, title: `Bölümler (${output.toUpperCase()})`, status: 'running', progress: 0 }, 'D:\\Bolumler')
    },
    captionDraft: async (id) => start({ id: `j${Date.now()}`, downloadId: id, title: 'Altyazı taslağı', status: 'running', progress: 0 }, ''),
    captionWords: async () => ok('Ormanda tek başıma bir kulübe kurdum. Bu ilk gece çok soğuktu.'.split(' ').map((text, i) => ({ start: i * 0.5, end: i * 0.5 + 0.4, text }))),
    nicheOutliers: async (channels) => {
      await wait(name === 'slow' ? 4000 : 700)
      if (!channels.length) return fail('unknown', 'aborted')
      if (name === 'error') return fail('network')
      return ok({
        partial: channels.length > 3,
        channels: channels.slice(0, 12).map((url, i) => ({ url, title: `Kanal ${i + 1}`, medianViews: 12_000 * (i + 1), perWeek: 0.5 + i })),
        videos: name === 'empty' || params.has('none') ? [] : videos(12).map((v, i) => ({ ...v, multiple: 9.4 - i * 0.6, author: `Kanal ${(i % channels.slice(0, 12).length) + 1}`, channelUrl: channels[i % channels.slice(0, 12).length] }))
      })
    },
    videoDetails: async (urls) => {
      await wait(name === 'slow' ? 4000 : 700)
      if (!urls.length) return fail('unknown', 'aborted')
      if (name === 'error') return fail('network')
      return ok({
        partial: false,
        videos: urls.slice(0, 10).map((url, i) => ({
          url, title: `Ormanda ${i + 1}. gece`, author: 'Kuzey Atölyesi', views: 40_000 * (i + 1), publishedAt: Date.now() - i * 240 * HOUR,
          tags: name === 'empty' || params.has('none') ? [] : ['kulübe', 'orman', ...(i % 2 ? ['kamp'] : ['ahşap'])],
          description: name === 'empty' || params.has('none') ? '' : i % 3 ? '#kulübe #doğa\nYeni video her pazar.' : 'Bu video Ornek Alet sponsorluğundadır: https://ornekalet.com/kuzey\n#kulübe #işbirliği'
        }))
      })
    },
    compareInterest: async (terms, _geo, period = '12m') => {
      await wait(name === 'slow' ? 4000 : 500)
      if (name === 'error') return fail('network')
      if (name === 'empty') return ok(null)
      return ok(Array.from({ length: 52 }, (_, i) => ({ at: Date.now() - (51 - i) * STEP[period] * HOUR, values: terms.map((_t, k) => Math.round(45 + 35 * Math.sin(i / 6 + k * 1.7))) })))
    },
    expandKeyword: async (term) => {
      await wait(name === 'slow' ? 4000 : 600)
      if (name === 'error') return fail('network')
      if (name === 'empty' || !term) return ok([])
      return ok([
        ...['nasıl yapılır', 'neden pahalı', 'kaç liraya çıkar'].map((s) => ({ term: `${term} ${s}`, group: 'question' as const })),
        ...['ahşap', 'bahçe', 'çatı', 'doğa', 'ev', 'fiyat', 'izolasyon', 'plan', 'soba', 'zemin'].map((s) => ({ term: `${term} ${s}`, group: 'letter' as const }))
      ])
    },
    rankTracks: async () => ok(name === 'empty' ? [] : tracks),
    trackRank: async (id, daily) => {
      tracks = tracks.map((t) => (t.id === id ? { ...t, daily } : t))
      const track = tracks.find((t) => t.id === id)
      return track ? ok(track) : fail('unknown')
    },
    removeRank: async (id) => {
      tracks = tracks.filter((t) => t.id !== id)
    },
    updateIdea: async (id, patch) => {
      const old = ideas.find((i) => i.id === id)
      if (!old || name === 'error') return fail('unknown')
      const idea: Idea = { ...old, stage: patch.stage === null ? undefined : patch.stage ?? old.stage, tags: patch.tags ? patch.tags.map((tag) => tag.trim()).filter((tag, i, all) => tag && all.findIndex((other) => fold(other.trim()) === fold(tag)) === i).slice(0, 10) : old.tags }
      keep(idea)
      return ok(idea)
    },
    saveIdea: async (video) => {
      await wait(name === 'slow' ? 2000 : 150)
      if (name === 'error') return fail('unknown')
      const old = ideas.find((i) => i.id === video.id)
      const idea: Idea = { ...video, savedAt: old?.savedAt ?? Date.now(), note: old?.note ?? '' }
      keep(idea)
      return ok(idea)
    },
    noteIdea: async (id, note) => {
      if (name === 'error') throw new Error('mock')
      const old = ideas.find((i) => i.id === id)
      if (old) keep({ ...old, note })
    },
    restoreIdea: async (idea) => {
      if (name === 'error') return fail('unknown')
      keep(idea)
      return ok(idea)
    },
    removeIdea: async (id) => {
      ideas = ideas.filter((i) => i.id !== id)
      emit({ type: 'idea-removed', id })
    },
    searchSubtitles: async (query) => {
      await wait(name === 'slow' ? 4000 : 250)
      if (name === 'error') return fail('unknown')
      if (name === 'empty' || query.includes('yok')) return ok([])
      return ok([
        { downloadId: 'd7', title: 'İndirilen video', start: 95, text: `Burada ${query} sözcüğü geçiyor, ardından anlatım sürüyor.` },
        { downloadId: 'd9', title: 'Stüdyo sohbeti: bir mimar evini nasıl kurar?', start: 312, text: `Sonra ${query} konusuna dönüyoruz.` }
      ])
    },
    researchNiche: async (term) => {
      stopNiche?.()
      if (!term) return fail('unknown', 'aborted')
      const stopped = new Promise<false>((resolve) => (stopNiche = () => resolve(false)))
      if (!(await Promise.race([wait(name === 'slow' ? 6000 : 900).then(() => true), stopped]))) return fail('unknown', 'aborted')
      if (name === 'error') return fail('network')
      const channels = ['Kuzey Atölyesi', 'Doğa Defteri', 'Yörünge', 'Küçük Tezgâh'].map((title, i) => {
        // Harita ve "son yükleme" süzgeci için: konulu başlıklar ve kanala göre farklı tarih.
        const titles = [`${term}: ilk adımlar`, `${term} nasıl yapılır, baştan sona`, `${term} fiyatları ne kadar oldu`]
        const list = videos(Math.max(2, 4 - i)).map((v, j) => ({
          ...v, id: `n${i}${v.id}`, author: title, multiple: undefined,
          title: j < 3 - (i % 2) ? titles[(i + j) % titles.length]! : v.title,
          publishedAt: v.publishedAt! - [0, 12, 45, 200][i]! * 24 * HOUR
        }))
        return { url: i ? `https://www.youtube.com/@kanal${i}` : 'https://www.youtube.com/@kuzeyatolyesi', title, followers: i === 2 ? undefined : i === 3 ? 6400 : 236_000 >> i, videos: list, medianViews: medianViews(list) ?? 0 }
      })
      return ok({
        term,
        partial: true,
        branches: [term, `${term} nasıl yapılır`, `${term} fiyatları`].map((t, i) => ({ term: t, medianViews: i === 2 ? undefined : 91_000 - i * 20_000, recent: i === 2 ? undefined : 6 - i, results: 20 })),
        channels: name === 'empty' ? [] : channels
      })
    },
    keywordInterest: async (term, geo, period = '12m') => {
      await wait(name === 'slow' ? 4000 : 500)
      if (name === 'error') return fail('network')
      if (name === 'empty' || term.includes('yok')) return ok(null)
      return ok({
        geo,
        points: Array.from({ length: 52 }, (_, i) => ({ at: Date.now() - (51 - i) * STEP[period] * HOUR, value: Math.min(100, Math.round(30 + 12 * Math.sin(i / 5) + (i > 46 ? (i - 46) * 9 : 0) + (geo ? 6 : 0))) })),
        related: [`${term} kışın`, `${term} turu`, `${term} maliyeti`, `${term} 2027`],
        rising: [`${term} 2027`, `${term} hazır paket`]
      })
    },
    // İkinci sözcük bulunamadı, dördüncüsü okunamadı.
    searchRank: async (url, terms, title) => {
      stopRank?.()
      const stopped = new Promise<false>((resolve) => (stopRank = () => resolve(false)))
      if (!(await Promise.race([wait(name === 'slow' ? 4000 : 600).then(() => true), stopped]))) return fail('unknown', 'aborted')
      if (name === 'error') return fail('network')
      const found = terms.flatMap((term, i) => (i === 3 ? [] : [{ term, position: i === 1 ? null : 3 + i * 7 }]))
      const id = videoIdOf(url)
      if (id && found.length) {
        const old = tracks.find((t) => t.id === id)
        const merged = [...(old?.terms ?? [])]
        for (const { term, position } of found) {
          const at = merged.findIndex((t) => t.term === term)
          const points = [...(merged[at]?.points ?? []), { at: Date.now(), position }]
          if (at < 0) merged.push({ term, points })
          else merged[at] = { term, points }
        }
        const next: RankTrack = { id, url, title: title ?? old?.title ?? url, daily: old?.daily ?? false, terms: merged }
        tracks = old ? tracks.map((t) => (t.id === id ? next : t)) : [...tracks, next]
      }
      return ok(found)
    },
    showsAds: async () => {
      await wait(400)
      if (name === 'error') return fail('network')
      return ok(name === 'empty' ? null : true)
    },
    viewHistory: async () => {
      if (name === 'empty') return ok([])
      return ok(Array.from({ length: 12 }, (_, i) => ({ at: Date.now() - (11 - i) * 6 * HOUR, views: 310_000 + i * i * 850 })))
    },
    videoFrame: async (_id, at) => {
      await wait(name === 'slow' ? 2000 : 200)
      if (name === 'error') return fail('unknown')
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 360
      const context = canvas.getContext('2d')!
      context.fillStyle = `hsl(${(at * 7) % 360} 30% 35%)`
      context.fillRect(0, 0, 640, 360)
      context.fillStyle = '#d9c7a3'
      context.fillRect(60 + (at % 200), 120, 180, 240)
      return ok(canvas.toDataURL('image/jpeg'))
    },
    saveImage: async (fileName) => ok(`D:\\${fileName}`),
    cancelEdit: async (id) => {
      const current = jobs.get(id)
      if (current) job({ ...current, status: 'cancelled' })
    },
    showEdit: async () => ok(null)
  }
}
