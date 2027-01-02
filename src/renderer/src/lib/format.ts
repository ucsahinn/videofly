export type Lang = 'tr' | 'en'

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US')

export function formatNumber(value: number, lang: Lang, digits = 0): string {
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: digits }).format(value)
}

export function formatBytes(bytes: number, lang: Lang): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${formatNumber(value, lang, unit >= 2 && value < 100 ? 1 : 0)} ${units[unit]}`
}

export function formatSpeed(bytesPerSecond: number, lang: Lang): string {
  return `${formatBytes(bytesPerSecond, lang)}/${lang === 'tr' ? 'sn' : 's'}`
}

export function formatPercent(ratio: number, lang: Lang): string {
  const value = Math.floor(Math.min(1, Math.max(0, ratio)) * 100)
  return lang === 'tr' ? `%${value}` : `${value}%`
}

export function formatRemaining(seconds: number, lang: Lang): string {
  const s = Math.max(1, Math.round(seconds))
  let text: string
  if (s < 60) text = `${s} ${lang === 'tr' ? 'sn' : 's'}`
  else if (s < 3570) text = `${Math.round(s / 60)} ${lang === 'tr' ? 'dk' : 'min'}`
  else {
    // Önce toplam dakikaya yuvarlanır: "1 sa 60 dk" çıkmasın.
    const total = Math.round(s / 60)
    const h = Math.floor(total / 60)
    const m = total % 60
    text = lang === 'tr' ? `${h} sa ${m} dk` : `${h} h ${m} min`
  }
  return lang === 'tr' ? `${text} kaldı` : `${text} left`
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Bir seçimin toplam süresi: okunacak kadar kaba, saat damgası değil. */
export function formatTotal(seconds: number, lang: Lang): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  const [h, m] = lang === 'tr' ? ['sa', 'dk'] : ['h', 'min']
  if (minutes < 60) return `${minutes} ${m}`
  if (minutes < 6000) return [`${Math.floor(minutes / 60)} ${h}`, minutes % 60 ? `${minutes % 60} ${m}` : ''].filter(Boolean).join(' ')
  return `${formatNumber(Math.round(minutes / 60), lang)} ${lang === 'tr' ? 'saat' : 'hours'}`
}

/** "1:02:03", "2:05" ya da "90" biçimini saniyeye çevirir. */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(':')
  if (parts.length > 3 || !parts.every((p) => /^\d+$/.test(p))) return null
  return parts.reduce((total, part) => total * 60 + Number(part), 0)
}

export function formatAgo(timestamp: number, lang: Lang, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' })
  const minutes = Math.round((timestamp - now) / 60000)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}

export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}
