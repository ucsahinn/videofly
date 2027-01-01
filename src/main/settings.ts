import { isAbsolute } from 'node:path'
import { DEFAULT_PRESET, type AudioFormat, type Clip, type Preset, type Quality, type Settings, type SubscriptionFilter, type WatchAlert } from '@shared/types'
import { isLangCode } from './engine/args'

type Obj = Record<string, unknown>
export const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const AUDIO: AudioFormat[] = ['original', 'mp3', 'm4a', 'opus', 'wav', 'flac']

const oneOf = <T>(values: readonly T[], v: unknown, fallback: T): T => (values.includes(v as T) ? (v as T) : fallback)
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback
const langs = (v: unknown, fallback: string[]): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((l): l is string => typeof l === 'string' && isLangCode(l)))].slice(0, 30) : [...fallback]

const quality = (v: unknown, fallback: Quality): Quality => (v === 'best' ? v : typeof v === 'number' && Number.isFinite(v) ? int(v, 144, 8640, 0) : fallback)

export const absolutePath = (v: unknown): v is string =>
  typeof v === 'string' && v.length < 200 && isAbsolute(v) && !/[\u0000-\u001f<>"|?*]/.test(v)

export function toPreset(v: unknown, fallback: Preset = DEFAULT_PRESET): Preset {
  const p = isObject(v) ? v : {}
  const s = isObject(p.subtitles) ? p.subtitles : {}
  return {
    kind: oneOf(['video', 'audio'] as const, p.kind, fallback.kind),
    quality: quality(p.quality, fallback.quality),
    compat: oneOf(['max', 'universal'] as const, p.compat, fallback.compat),
    audioFormat: oneOf(AUDIO, p.audioFormat, fallback.audioFormat),
    subtitles: {
      enabled: bool(s.enabled, fallback.subtitles.enabled),
      langs: langs(s.langs, fallback.subtitles.langs),
      auto: bool(s.auto, fallback.subtitles.auto),
      embed: bool(s.embed, fallback.subtitles.embed)
    },
    audioLangs: langs(p.audioLangs, fallback.audioLangs),
    embedMetadata: bool(p.embedMetadata, fallback.embedMetadata),
    embedThumbnail: bool(p.embedThumbnail, fallback.embedThumbnail),
    saveThumbnail: bool(p.saveThumbnail, fallback.saveThumbnail),
    sponsorBlock: bool(p.sponsorBlock, fallback.sponsorBlock),
    // İsteğe bağlı alanlar: yoksa kapalıdır, eski değerden doldurulmaz.
    ...((p.container === 'auto' || p.container === 'mkv') && { container: p.container }),
    ...(typeof p.liveFromStart === 'boolean' && { liveFromStart: p.liveFromStart })
  }
}

export function toClip(v: unknown): Clip | undefined {
  if (!isObject(v)) return undefined
  const { start, end } = v
  return typeof start === 'number' && typeof end === 'number' && Number.isFinite(end) && start >= 0 && end > start
    ? { start, end }
    : undefined
}

export function toProxy(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback
  const value = v.trim()
  if (!value) return ''
  return /^(https?|socks4a?|socks5h?):\/\/[^\s/]+\/?$/i.test(value) && value.length < 500 ? value : fallback
}

export function defaultSettings(folder: string, language: 'tr' | 'en'): Settings {
  return {
    language, theme: 'system', folder,
    subfolderPerSite: false, subfolderPerCollection: true, fileName: 'title', keepHistory: true,
    preset: toPreset(DEFAULT_PRESET),
    concurrent: 3, speedLimitKBps: 0, proxy: '',
    watchClipboard: false, autoDownloadClipboard: false,
    notifications: true, closeToTray: false, launchAtLogin: false, preventSleep: true,
    subscriptionIntervalMin: 60, autoUpdateEngine: true, autoUpdateApp: true,
    watchAlert: { multiple: 3, perHour: 0, words: '' },
    cookieSource: 'none', cookieFile: ''
  }
}

/** Alan alan doğrulanır; eksik alan eski değerde kalır. */
export function toWatchAlert(v: unknown, fallback: WatchAlert): WatchAlert {
  if (!isObject(v)) return fallback
  const { multiple, words } = v
  return {
    multiple: typeof multiple === 'number' && Number.isFinite(multiple) ? Math.min(20, Math.max(1.5, Math.round(multiple * 10) / 10)) : fallback.multiple,
    perHour: int(v.perHour, 0, 100_000_000, fallback.perHour),
    words: typeof words === 'string' ? words.trim().slice(0, 500) : fallback.words
  }
}

/** Arayüzden ya da diskten gelen yamayı alan alan doğrular; geçersiz alan eski değerde kalır. */
export function applySettings(current: Settings, patch: unknown): Settings {
  const p = isObject(patch) ? patch : {}
  return {
    language: oneOf(['tr', 'en'] as const, p.language, current.language),
    theme: oneOf(['system', 'dark', 'light'] as const, p.theme, current.theme),
    folder: absolutePath(p.folder) ? p.folder : current.folder,
    subfolderPerSite: bool(p.subfolderPerSite, current.subfolderPerSite),
    subfolderPerCollection: bool(p.subfolderPerCollection, current.subfolderPerCollection),
    fileName: oneOf(['title', 'channel', 'date', 'date-channel'] as const, p.fileName, current.fileName),
    keepHistory: bool(p.keepHistory, current.keepHistory),
    preset: p.preset === undefined ? current.preset : toPreset(p.preset, current.preset),
    concurrent: int(p.concurrent, 1, 8, current.concurrent),
    speedLimitKBps: int(p.speedLimitKBps, 0, 10_000_000, current.speedLimitKBps),
    proxy: toProxy(p.proxy, current.proxy),
    watchClipboard: bool(p.watchClipboard, current.watchClipboard),
    autoDownloadClipboard: bool(p.autoDownloadClipboard, current.autoDownloadClipboard),
    notifications: bool(p.notifications, current.notifications),
    closeToTray: bool(p.closeToTray, current.closeToTray),
    launchAtLogin: bool(p.launchAtLogin, current.launchAtLogin),
    preventSleep: bool(p.preventSleep, current.preventSleep),
    subscriptionIntervalMin: int(p.subscriptionIntervalMin, 15, 1440, current.subscriptionIntervalMin),
    autoUpdateEngine: bool(p.autoUpdateEngine, current.autoUpdateEngine),
    autoUpdateApp: bool(p.autoUpdateApp, current.autoUpdateApp),
    watchAlert: toWatchAlert(p.watchAlert, current.watchAlert),
    cookieSource: oneOf(['none', 'firefox', 'file'] as const, p.cookieSource, current.cookieSource),
    cookieFile: p.cookieFile === '' || absolutePath(p.cookieFile) ? (p.cookieFile as string) : current.cookieFile
  }
}

/** Pozitif tam sayı; değilse yok. */
export const toCount = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined)

/** Takip süzgeci: tanınmayan ya da bozuk alan atılır, hiçbir şey kalmazsa süzgeç yoktur. */
export function toFilter(v: unknown): SubscriptionFilter | undefined {
  if (!isObject(v)) return undefined
  const words = (value: unknown) => (typeof value === 'string' && value.split(',').some((w) => w.trim()) ? value.trim().slice(0, 500) : undefined)
  const seconds = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(Math.round(value), 1_000_000) : undefined)
  const filter: SubscriptionFilter = {}
  const include = words(v.include), exclude = words(v.exclude), min = seconds(v.minSeconds), max = seconds(v.maxSeconds)
  if (include) filter.include = include
  if (exclude) filter.exclude = exclude
  if (min) filter.minSeconds = min
  if (max) filter.maxSeconds = max
  return Object.keys(filter).length ? filter : undefined
}
