import { homedir, hostname, userInfo } from 'node:os'
import { basename } from 'node:path'
import type { Diagnostic, EngineStatus } from '@shared/types'
import { scrub, secretPatterns } from './lib/scrub'
import type { State } from './store'

export const LOG_LINES = 300

export interface ReportInput {
  state: State
  diagnostics: Diagnostic[]
  logs: string[]
  appVersion: string
  electron: string
  windows: string
  engine: EngineStatus
  accounts: number
  defaultFolder: string
  now?: Date
  /** Testler gerçek kullanıcı adı yerine örnek verir. */
  identity?: string[]
}

function identity(): string[] {
  let user = ''
  try {
    user = userInfo().username
  } catch {
    // Kullanıcı bilgisi okunamayabilir.
  }
  const home = homedir()
  return [home, home.replaceAll('\\', '/'), basename(home), user, process.env.USERNAME ?? '', hostname()]
}

function proxySecrets(proxy: string): string[] {
  if (!proxy) return []
  try {
    const url = new URL(proxy)
    const decoded = [url.username, url.password].map((v) => {
      try {
        return decodeURIComponent(v)
      } catch {
        return v
      }
    })
    return [proxy, url.host, url.hostname, url.username, url.password, ...decoded]
  } catch {
    return [proxy]
  }
}

/** Raporda geçmemesi gereken, uygulamanın bildiği her metin. */
function secrets(input: ReportInput): string[] {
  const { downloads, subscriptions, watched, settings } = input.state
  const titles = [
    ...downloads.flatMap((d) => [d.title, d.author, d.group?.title, d.collection?.title, d.collectionTitle, d.naming?.album?.title, d.naming?.album?.artist]),
    ...subscriptions.map((s) => s.title),
    ...watched.map((w) => w.title)
  ]
  return [...new Set([
    ...(input.identity ?? identity()).filter((v) => v.length >= 2),
    ...proxySecrets(settings.proxy).filter(Boolean),
    // Çok kısa başlıklar sıradan sözcükleri de silerdi.
    ...titles.flatMap((t) => (t ?? '').split(/\r?\n/)).filter((t) => t.trim().length >= 4)
  ])]
}

const tally = (values: string[]): string => {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].map(([name, count]) => `${name}=${count}`).join(', ') || '-'
}

export const reportName = (now = new Date()): string =>
  `videofly-tanilama-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.txt`

export function buildReport(input: ReportInput): string {
  const { settings, downloads, subscriptions } = input.state
  const known = secretPatterns(secrets(input))
  const clean = (line: string) => scrub(line, known)
  const tr = settings.language === 'tr'
  const t = (turkish: string, english: string) => (tr ? turkish : english)
  const preset = settings.preset
  const on = (value: boolean) => (value ? t('açık', 'on') : t('kapalı', 'off'))
  const lines = [
    t('Videofly tanılama raporu', 'Videofly diagnostic report'),
    t(
      'Bu rapor hiçbir yere kendiliğinden gönderilmez. Paylaşmak isterseniz dosyayı siz gönderirsiniz; göndermeden önce göz atabilirsiniz.',
      'This report is never sent automatically. You decide whether to share it, and you can read it first.'
    ),
    t('Kullanıcı adı, dosya yolları, vekil adresi, başlıklar, tam bağlantılar ve oturum bilgileri çıkarılmıştır.',
      'User name, file paths, proxy address, titles, full links and session data have been removed.'),
    '',
    `${t('Tarih', 'Date')}: ${(input.now ?? new Date()).toISOString()}`,
    `Videofly: ${input.appVersion}`,
    `Electron: ${input.electron}`,
    `Windows: ${input.windows}`,
    `${t('Motor', 'Engine')}: yt-dlp ${input.engine.ytdlp ?? '-'}, ffmpeg ${input.engine.ffmpeg ?? '-'}, deno ${input.engine.deno ?? '-'}, ${input.engine.ready ? t('hazır', 'ready') : t('hazır değil', 'not ready')}`,
    `${t('Görüntü dili', 'Display language')}: ${settings.language}`,
    '',
    `[${t('Ayarlar', 'Settings')}]`,
    `theme=${settings.theme}, concurrent=${settings.concurrent}, speedLimitKBps=${settings.speedLimitKBps}`,
    `preset=${preset.kind}/${preset.quality}/${preset.compat}/${preset.audioFormat}`,
    `${t('vekil', 'proxy')}=${settings.proxy ? t('ayarlı', 'set') : t('yok', 'none')}, ${t('çerez', 'cookies')}=${settings.cookieSource}, ${t('klasör', 'folder')}=${settings.folder === input.defaultFolder ? t('varsayılan', 'default') : t('özel', 'custom')}`,
    `autoUpdateApp=${on(settings.autoUpdateApp)}, autoUpdateEngine=${on(settings.autoUpdateEngine)}, notifications=${on(settings.notifications)}, closeToTray=${on(settings.closeToTray)}, launchAtLogin=${on(settings.launchAtLogin)}, preventSleep=${on(settings.preventSleep)}, watchClipboard=${on(settings.watchClipboard)}, autoDownloadClipboard=${on(settings.autoDownloadClipboard)}`,
    '',
    `[${t('Tanılama', 'Diagnostics')}]`,
    ...input.diagnostics.map((d) => clean(`${d.id}: ${d.status}${d.code ? ` (${d.code})` : ''}${d.detail ? ` - ${d.detail}` : ''}`)),
    '',
    `[${t('İndirmeler', 'Downloads')}]`,
    `${t('durum', 'status')}: ${tally(downloads.map((d) => d.status))}`,
    `${t('hata kodu', 'error code')}: ${tally(downloads.flatMap((d) => (d.error ? [d.error.code] : [])))}`,
    `${t('takip', 'subscriptions')}: ${subscriptions.length}, ${t('bağlı hesap', 'connected accounts')}: ${input.accounts}`,
    '',
    `[${t('Günlük', 'Log')}]`,
    ...input.logs.slice(-LOG_LINES).map(clean)
  ]
  return `${lines.join('\r\n')}\r\n`
}
