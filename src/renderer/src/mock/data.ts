import { DEFAULT_PRESET, type Account, type CollectionEntry, type Download, type ErrorCode, type SavedChannel, type Settings, type SiteId, type Subscription } from '@shared/types'
import { still } from './thumbs'

export const FOLDER = 'C:\\Users\\Deniz\\Downloads\\Videofly'
const MB = 1024 * 1024
const now = Date.now()

export const settings: Settings = {
  language: 'tr', theme: 'system', folder: FOLDER, subfolderPerSite: false, subfolderPerCollection: true, fileName: 'title', keepHistory: true, preset: DEFAULT_PRESET,
  concurrent: 3, speedLimitKBps: 0, proxy: '', watchClipboard: true, autoDownloadClipboard: false, notifications: true,
  closeToTray: false, launchAtLogin: false, preventSleep: true, subscriptionIntervalMin: 60, autoUpdateEngine: true, autoUpdateApp: true,
  watchAlert: { multiple: 3, perHour: 0, words: '' },
  cookieSource: 'none', cookieFile: ''
}

export const accounts: Account[] = (['youtube', 'instagram', 'x', 'tiktok', 'facebook', 'vimeo', 'reddit', 'twitch'] as SiteId[]).map((site) => ({
  site,
  connected: site === 'youtube'
}))

export const TITLES = [
  'Kapadokya’da gün doğumu: balonların arasında 4K uçuş',
  'Ege kıyısında yelkenle bir hafta',
  'İstanbul’un gece ışıkları, Galata’dan Boğaz’a',
  'Karadeniz yaylalarında sabah sisi 🌲🌫️',
  'Stüdyo sohbeti: bir mimar evini nasıl kurar?',
  'Fırında sebzeli güveç, adım adım',
  'Dünya yörüngeden nasıl görünüyor',
  'Açıkhava konseri, sahne arkası dahil tam kayıt',
  'أجمل المناظر الطبيعية في العالم بدقة عالية',
  'Uzun soluklu bir belgesel: Anadolu’nun kaybolmaya yüz tutmuş zanaatları, ustaları ve onların atölyelerinde geçen bir yıl (yönetmen kurgusu, tam sürüm)'
]
const AUTHORS = ['Gezgin Kamera', 'Mavi Rota', 'Şehir Notları', 'Doğa Defteri', 'Atölye Sohbetleri', 'Mutfak Masası', 'Yörünge', 'Sahne', 'طبيعة', 'Belgesel Kulübü']
const SITES = ['youtube', 'youtube', 'vimeo', 'instagram', 'youtube', 'tiktok', 'x', 'youtube', 'facebook', 'youtube']

let serial = 0

export function makeDownload(i: number, patch: Partial<Download> = {}): Download {
  serial++
  return {
    id: `d${serial}`,
    url: `https://www.youtube.com/watch?v=vf${serial}`,
    site: SITES[i % SITES.length],
    title: TITLES[i % TITLES.length],
    author: AUTHORS[i % AUTHORS.length],
    duration: 95 + ((i * 317) % 3400),
    thumb: still(i),
    status: 'done',
    preset: DEFAULT_PRESET,
    progress: 1,
    bytesTotal: (80 + ((i * 131) % 1700)) * MB,
    media: { width: 3840, height: 2160, fps: i % 2 ? 30 : 60, hdr: i % 3 === 0, vcodec: 'av1', acodec: 'opus', container: 'mkv' },
    filePath: `${FOLDER}\\video-${serial}.mkv`,
    folder: FOLDER,
    createdAt: now - i * 60000,
    ...patch
  }
}

const running = (i: number, progress: number, patch: Partial<Download> = {}): Download => {
  const total = (600 + i * 90) * MB
  return makeDownload(i, {
    status: 'downloading', progress, bytesTotal: total, bytesDone: total * progress, speed: (9 + (i % 5) * 3) * MB,
    eta: Math.round((total * (1 - progress)) / (12 * MB)), media: undefined, filePath: undefined, ...patch
  })
}

const failed = (i: number, code: ErrorCode, patch: Partial<Download> = {}): Download =>
  makeDownload(i, { status: 'error', progress: null, error: { code, detail: `ERROR: [mock] ${code}` }, media: undefined, filePath: undefined, ...patch })

const audio = { ...DEFAULT_PRESET, kind: 'audio' as const, audioFormat: 'mp3' as const }

export function scene(name: string): Download[] {
  serial = 0
  if (name === 'empty') return []
  if (name === 'errors') {
    const codes: ErrorCode[] = ['bot_check', 'login_required', 'private', 'geo', 'unavailable', 'network', 'disk_full', 'no_video', 'unsupported', 'rate_limited', 'drm', 'not_started', 'engine_missing', 'file_access', 'unknown']
    // Sessiz video ses olarak istendi; kapağı olmayan adres kırık görseli dener.
    const extra: Partial<Record<ErrorCode, Partial<Download>>> = {
      login_required: { site: 'instagram', url: 'https://www.instagram.com/reel/mock' },
      bot_check: { thumb: '/yok.jpg' },
      no_video: { preset: audio }
    }
    return codes.map((code, i) => failed(i, code, extra[code]))
  }
  const choose = (title: string, url: string, count: number, kind: 'playlist' | 'channel', patch: Partial<Download> = {}) =>
    makeDownload(0, { status: 'choose', progress: null, title, url, collection: { title, count, kind }, duration: undefined, media: undefined, filePath: undefined, ...patch })
  if (name === 'channel') return [choose('Mavi Rota', 'https://www.youtube.com/@mavirota', 864, 'channel'), makeDownload(2)]
  if (name === 'slow' || name === 'countfail') return [choose('Mavi Rota', 'https://www.youtube.com/@mavirota', 864, 'channel')]
  if (name === 'partfail') return [choose('Yarım Rota', 'https://www.youtube.com/@eksikkanal', 53, 'channel')]
  if (name === 'soundcloud') return [choose('Gece Seansları', 'https://soundcloud.com/atolye/sets/gece', 12, 'playlist', { site: 'soundcloud.com' })]
  if (name === 'sound') {
    return [
      makeDownload(1, { status: 'done', progress: 1, preset: audio, site: 'soundcloud.com', url: 'https://soundcloud.com/atolye/bir', warnings: ['subtitles'], missing: false }),
      makeDownload(2, { status: 'downloading', progress: 0.4, preset: audio, site: 'soundcloud.com', url: 'https://soundcloud.com/atolye/iki' }),
      makeDownload(3, { status: 'queued', progress: 0, preset: audio, site: 'soundcloud.com', url: 'https://soundcloud.com/atolye/2439710028', title: 'soundcloud.com 2439710028' })
    ]
  }
  if (name === 'held') {
    const heldUntil = Date.now() + 55_000
    const batch = (id: string, title: string, running: number): Download[] =>
      Array.from({ length: 42 }, (_, i) =>
        makeDownload(i, {
          status: i < running ? 'downloading' : 'queued', progress: i < running ? 0.3 : 0, heldUntil: running ? undefined : heldUntil, createdAt: 1000 - (running ? 0 : 1),
          group: { id, title, kind: 'playlist', url: 'https://www.youtube.com/playlist?list=h', folder: FOLDER, total: 42 }, groupIndex: i + 1
        })).map((d, i) => ({ ...d, id: `${id}-${i}` }))
    return [makeDownload(1, { status: 'queued', progress: 0, heldUntil }), ...batch('bekleyen', 'Bekleyen liste', 0), ...batch('yuruyen', 'Yürüyen liste', 1)]
  }
  if (name === 'dupes') {
    return Array.from({ length: 12 }, (_, i) =>
      makeDownload(i, { url: `https://www.youtube.com/watch?v=dupe${i}`, ...(i < 9 ? {} : { status: 'queued' as const, progress: null, media: undefined }) }))
  }
  if (name === 'gaps') {
    return [
      failed(1, 'profile', { site: 'x', url: 'https://x.com/atolye' }),
      failed(2, 'not_a_list'),
      failed(3, 'file_missing', { missing: true }),
      makeDownload(4, { missing: true }),
      makeDownload(6),
      failed(7, 'network'),
      failed(8, 'unknown'),
      failed(9, 'engine_missing')
    ]
  }
  if (name === 'single') return [choose('Tek Sekme Atölyesi', 'https://www.youtube.com/@tekkanal', 24, 'channel')]
  if (name === 'listfail') return [choose('Kapalı Liste', 'https://www.instagram.com/playlist/giris', 24, 'playlist', { site: 'instagram' })]
  if (name === 'huge') return [choose('Dev Arşiv', 'https://www.youtube.com/@devarsiv', 10040, 'channel')]
  if (name === 'music') return [choose('Akşam Dinletisi', 'https://www.youtube.com/playlist?list=music', 24, 'playlist', { preset: audio, thumb: still(7) })]
  if (name === 'groups') {
    const member = (id: string, title: string, total: number, i: number, patch: Partial<Download> = {}): Download =>
      makeDownload(i + 2, {
        title: `${i + 1}. bölüm: ${TITLES[(i + 2) % TITLES.length]}`, createdAt: now - 1000, groupIndex: i + 1,
        group: { id, title, kind: 'playlist', url: `https://www.youtube.com/playlist?list=${id}`, folder: FOLDER, total }, ...patch
      })
    const queued = { status: 'queued' as const, progress: null, media: undefined, filePath: undefined }
    return [
      ...Array.from({ length: 42 }, (_, i) =>
        member('g1', 'Anadolu Yolculuğu, tüm bölümler', 42, i,
          i < 12 ? {} : i < 14 ? { status: 'error', progress: null, error: { code: i === 12 ? 'bot_check' : 'network', detail: 'mock' }, filePath: undefined, media: undefined, site: 'youtube' }
            : i < 17 ? { status: 'downloading', progress: 0.2 * (i - 13), bytesTotal: 400 * MB, bytesDone: 80 * (i - 13) * MB, speed: 6 * MB, media: undefined, filePath: undefined } : queued)),
      ...Array.from({ length: 3 }, (_, i) => member('g2', 'Sabah kahvesi sohbetleri', 3, i, { createdAt: now - 60000 })),
      member('g3', 'Tek kalan liste', 1, 0, { title: 'Grupta tek öğe: normal satır', createdAt: now - 120000 }),
      makeDownload(1, { createdAt: now - 180000 })
    ]
  }
  if (name === 'collection') {
    return [
      makeDownload(0, { status: 'choose', progress: null, collection: { title: 'Anadolu Yolculuğu, tüm bölümler', count: 42, kind: 'playlist' }, url: 'https://www.youtube.com/playlist?list=mock' }),
      makeDownload(1, { status: 'choose', progress: null, collection: { title: 'Mavi Rota', count: 864, kind: 'channel' }, url: 'https://www.youtube.com/@mavirota' }),
      makeDownload(2),
      makeDownload(5, { listUrl: 'https://www.youtube.com/playlist?list=mock2' })
    ]
  }
  if (name === 'many') {
    return Array.from({ length: 2000 }, (_, i) => {
      const patch = { title: `${i + 1}. ${TITLES[i % TITLES.length]}` }
      return i < 3 ? running(i, 0.1 + i * 0.2, patch) : makeDownload(i, patch)
    })
  }
  return [
    makeDownload(0, { status: 'analyzing', progress: null, thumb: undefined, title: 'https://youtu.be/q8Zt3x0', duration: undefined, author: undefined }),
    running(1, 0.42),
    running(2, 0.76),
    makeDownload(3, { status: 'processing', progress: null }),
    running(4, 0.55, { status: 'paused', speed: undefined, eta: undefined }),
    makeDownload(5, { status: 'queued', progress: null, media: undefined }),
    makeDownload(6),
    failed(7, 'network'),
    makeDownload(8, { warnings: ['subtitles', 'sponsorblock'] }),
    makeDownload(9, { listUrl: 'https://www.youtube.com/playlist?list=mock2' }),
    makeDownload(10, { preset: audio, media: { acodec: 'mp3' }, bytesTotal: 8.4 * MB, title: 'Sabah dinletisi, ney ve piyano' }),
    makeDownload(11, { missing: true })
  ]
}

export function entries(count: number): CollectionEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `e${i}`,
    url: `https://www.youtube.com/watch?v=entry${i}`,
    title: `${i + 1}. bölüm: ${TITLES[i % TITLES.length]}`,
    duration: 180 + ((i * 97) % 2400),
    thumb: still(i + 3),
    author: AUTHORS[i % AUTHORS.length],
    alreadyDownloaded: i % 9 === 2
  }))
}

/** Kanal sekmeleri: videolar, dikey Shorts, canlı yayınlar ve listeler. */
export function channelEntries(counts: { videos: number; shorts: number; streams: number; playlists: number }): CollectionEntry[] {
  return (Object.keys(counts) as (keyof typeof counts)[]).flatMap((section) =>
    entries(counts[section]).map((e, i): CollectionEntry => ({
      ...e,
      id: `${section}-${i}`,
      url: section === 'playlists' ? `https://www.youtube.com/playlist?list=p${i}` : `https://www.youtube.com/watch?v=${section}${i}`,
      title: section === 'playlists' ? `${TITLES[(i + 1) % TITLES.length]}: seçki ${i + 1}` : `${TITLES[(i * 3 + 1) % TITLES.length]} ${i + 1}`,
      section,
      duration: section === 'playlists' ? undefined : section === 'shorts' ? 15 + ((i * 7) % 45) : section === 'streams' ? 3600 + i * 311 : e.duration,
      count: section === 'playlists' ? 8 + i * 5 : undefined,
      views: section === 'playlists' ? undefined : 900 + ((i * 7919) % 2_400_000),
      publishedAt: section === 'playlists' ? undefined : now - i * 86_400_000,
      alreadyDownloaded: section !== 'playlists' && i % 9 === 2
    }))
  )
}

export function subscriptions(name: string): Subscription[] {
  if (name === 'empty') return []
  const base = { site: 'youtube', kind: 'playlist' as const, preset: DEFAULT_PRESET, folder: FOLDER, enabled: true, checking: false }
  return [
    { ...base, kind: 'channel', sections: ['videos', 'shorts'], id: 's1', url: 'https://www.youtube.com/@mavirota', title: 'Mavi Rota', thumb: still(1), lastCheckedAt: now - 7 * 60000, downloadedCount: 34 },
    { ...base, id: 's2', url: 'https://www.youtube.com/playlist?list=a', title: 'Anadolu Yolculuğu, tüm bölümler', thumb: still(0), lastCheckedAt: now - 3 * 3600000, downloadedCount: 12, preset: { ...DEFAULT_PRESET, quality: 1080 }, folder: `${FOLDER}\\Gezi` },
    { ...base, id: 's3', url: 'https://vimeo.com/sahne', site: 'vimeo', title: 'Sahne Kayıtları 🎻', thumb: still(7), enabled: false, downloadedCount: 3, preset: audio },
    { ...base, kind: 'channel', sections: ['videos'], id: 's4', url: 'https://www.instagram.com/atolye', site: 'instagram', title: 'atolye.sohbetleri', downloadedCount: 0, lastCheckedAt: now - 26 * 3600000, error: { code: 'login_required', detail: '' } }
  ]
}

export function seedSavedChannels(name: string): SavedChannel[] {
  if (name === 'empty') return []
  const day = 86_400_000
  return [
    { id: '@kuzeyatolyesi', url: 'https://www.youtube.com/@kuzeyatolyesi', title: 'Kuzey Atölyesi', thumb: still(3), followers: 48_200, medianViews: 91_000, savedAt: now - 2 * day, note: 'Açılışta sonucu gösteriyor, sonra başa dönüyor.', tags: ['kulübe', 'açılış'] },
    { id: 'UCaaaaaaaaaaaaaaaaaaaaaa', url: 'https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Ege’de Yelken Günlüğü', thumb: still(1), medianViews: 12_400, savedAt: now - 40 * day, note: '' }
  ]
}
