import type { LangOption } from '@shared/types'
import type { Lang } from './format'

/** Chromium'un kırpılmış ICU verisinde kısa bölge adları yok. */
const SHORT_REGIONS: Record<string, Record<Lang, string>> = { US: { tr: 'ABD', en: 'US' }, GB: { tr: 'BK', en: 'UK' } }

const ORIGINAL = /-orig$/i
const base = (code: string) => code.replace(ORIGINAL, '').split('-')[0]?.toLowerCase() ?? ''

/** Elle hazırlanmış altyazısı çok olan videolarda da etiket duvarı oluşmasın. */
const HUMAN_LIMIT = 8

/** Arayüz dilinde ad; tanınmayan kodda motorun verdiği ad kalır. */
export function languageLabel(option: LangOption, lang: Lang): string {
  const tag = option.code.replace(ORIGINAL, '')
  let name: string | undefined
  try {
    const { language, script, region } = new Intl.Locale(tag)
    const options = { style: 'short', fallback: 'none' } as const
    name = new Intl.DisplayNames([lang], { ...options, type: 'language', languageDisplay: 'standard' }).of(script ? `${language}-${script}` : language)
    // Bölge ayrı okunur; Chromium dil adının içinde kısaltmıyor ("ABD" yerine açık adı yazıyor).
    if (name && region) {
      const place = SHORT_REGIONS[region]?.[lang] ?? new Intl.DisplayNames([lang], { ...options, type: 'region' }).of(region)
      name = place ? `${name} (${place})` : undefined
    }
  } catch {
    // Geçersiz etiket (ör. YouTube'un adlandırılmış parçaları).
  }
  if (!name) {
    if (option.name.toLowerCase() !== tag.toLowerCase()) return option.name
    return lang === 'tr' ? `Bilinmeyen dil (${tag})` : `Unknown language (${tag})`
  }
  return ORIGINAL.test(option.code) ? `${name} (${lang === 'tr' ? 'özgün' : 'original'})` : name
}

/**
 * Baştan görünecek diller: kullanıcının tercihi, Türkçe, İngilizce, videonun özgün dili
 * ve (`human` verilirse) elle hazırlanmış olanlar. Gerisi "Tüm diller" listesine gider.
 */
export function splitLanguages(options: LangOption[], preferred: string[], originals: string[], human: boolean) {
  const rank = (option: LangOption) => {
    if (preferred.includes(option.code)) return 0
    const code = base(option.code)
    if (preferred.some((p) => base(p) === code)) return 1
    if (code === 'tr') return 2
    if (code === 'en') return 3
    return originals.includes(code) ? 4 : 5
  }
  const first = options.filter((o) => rank(o) < 5).sort((a, b) => rank(a) - rank(b))
  const manual = human ? options.filter((o) => rank(o) === 5 && !o.auto).slice(0, HUMAN_LIMIT) : []
  const featured = [...first, ...manual]
  return { featured, rest: options.filter((o) => !featured.includes(o)) }
}

/** yt-dlp özgün dildeki otomatik altyazıyı `-orig` ekiyle verir. */
export const originalLanguages = (subtitles: LangOption[]): string[] => subtitles.filter((s) => ORIGINAL.test(s.code)).map((s) => base(s.code))
