import { DEFAULT_PRESET, type Account, type CollectionEntry, type Download, type ErrorCode, type Settings, type SiteId, type Subscription } from '@shared/types'
import { still } from './thumbs'

export const FOLDER = 'C:\\Users\\Deniz\\Downloads\\Videofly'
const MB = 1024 * 1024
const now = Date.now()

export const settings: Settings = {
  language: 'tr', theme: 'system', folder: FOLDER, subfolderPerSite: false, subfolderPerCollection: true, preset: DEFAULT_PRESET,
  concurrent: 3, speedLimitKBps: 0, proxy: '', watchClipboard: true, autoDownloadClipboard: false, notifications: true,
  closeToTray: false, launchAtLogin: false, preventSleep: true, subscriptionIntervalMin: 60, autoUpdateEngine: true,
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
    const codes: ErrorCode[] = ['login_required', 'private', 'geo', 'unavailable', 'network', 'disk_full', 'no_video', 'unsupported', 'rate_limited', 'drm', 'not_started', 'engine_missing', 'file_access', 'unknown']
    return codes.map((code, i) => failed(i, code, code === 'login_required' ? { site: 'instagram', url: 'https://www.instagram.com/reel/mock' } : {}))
  }
  if (name === 'collection') {
    return [
      makeDownload(0, { status: 'choose', progress: null, collection: { title: 'Anadolu Yolculuğu, tüm bölümler', count: 42, kind: 'playlist' }, url: 'https://www.youtube.com/playlist?list=mock' }),
      makeDownload(1, { status: 'choose', progress: null, collection: { title: 'Mavi Rota', count: 318, kind: 'channel' }, url: 'https://www.youtube.com/@mavirota' }),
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

export function subscriptions(name: string): Subscription[] {
  if (name === 'empty') return []
  const base = { site: 'youtube', preset: DEFAULT_PRESET, folder: FOLDER, enabled: true, checking: false }
  return [
    { ...base, id: 's1', url: 'https://www.youtube.com/@mavirota', title: 'Mavi Rota', thumb: still(1), lastCheckedAt: now - 7 * 60000, downloadedCount: 34 },
    { ...base, id: 's2', url: 'https://www.youtube.com/playlist?list=a', title: 'Anadolu Yolculuğu, tüm bölümler', thumb: still(0), lastCheckedAt: now - 3 * 3600000, downloadedCount: 12, preset: { ...DEFAULT_PRESET, quality: 1080 }, folder: `${FOLDER}\\Gezi` },
    { ...base, id: 's3', url: 'https://vimeo.com/sahne', site: 'vimeo', title: 'Sahne Kayıtları 🎻', thumb: still(7), enabled: false, downloadedCount: 3, preset: audio },
    { ...base, id: 's4', url: 'https://www.instagram.com/atolye', site: 'instagram', title: 'atolye.sohbetleri', downloadedCount: 0, lastCheckedAt: now - 26 * 3600000, error: { code: 'login_required', detail: '' } }
  ]
}
