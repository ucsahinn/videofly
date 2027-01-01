/** YouTube Studio dışa aktarımı ("Table data.csv"): yalnız bellekte okunur, hiçbir yere gönderilmez. */
import { fold, median } from '@shared/insights'

export const STUDIO_BYTES = 10 * 1024 * 1024
const ROW_LIMIT = 10_000

/** Tırnaklı alan, çift tırnak ve alan içi satır sonu desteklenir. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '')
  const head = body.slice(0, body.search(/\r|\n/) >>> 0).replace(/"[^"]*"/g, '')
  const separator = [',', ';', '\t'].map((s) => ({ s, n: head.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const push = () => {
    row.push(cell)
    cell = ''
    if (row.some((c) => c.trim())) rows.push(row)
    row = []
  }
  for (let i = 0; i < body.length && rows.length <= ROW_LIMIT; i++) {
    const c = body[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (body[i + 1] === '"') cell += body[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator) {
      row.push(cell)
      cell = ''
    } else if (c === '\n') push()
    else if (c !== '\r') cell += c
  }
  push()
  return rows
}

/** Sayım: "1.234", "1,234" ve "1 234" binlik ayraçlıdır. Başka biçim okunmaz. */
export function studioCount(text: string): number | undefined {
  const clean = text.trim()
  return /^(\d+|\d{1,3}([.,\s]\d{3})+)$/.test(clean) ? Number(clean.replace(/\D/g, '')) : undefined
}

/** Yüzde: tek ayraç ondalıktır ("4,5" ve "4.5"). */
export function studioPercent(text: string): number | undefined {
  const clean = text.trim().replace(/\s*%\s*/g, '').replace(',', '.')
  const value = /^\d{1,3}(\.\d+)?$/.test(clean) ? Number(clean) : -1
  return value >= 0 && value <= 100 ? value : undefined
}

/** "0:04:32", "4:32" ya da saniye. */
export function studioSeconds(text: string): number | undefined {
  const clean = text.trim()
  if (!/^(\d+:)?(\d{1,2}:)?\d+([.,]\d+)?$/.test(clean)) return undefined
  return Math.round(clean.replace(',', '.').split(':').reduce((sum, part) => sum * 60 + Number(part), 0))
}

export type StudioColumn = 'title' | 'views' | 'impressions' | 'ctr' | 'duration'

const HEADERS: Record<StudioColumn | 'id', RegExp> = {
  id: /^(content|icerik)$/,
  title: /^(video title|video basligi)$/,
  views: /^(views|goruntuleme(ler| sayisi)?|izlenme(ler| sayisi)?)$/,
  // Google yardımındaki yeni ad "Küçük resim gösterimleri"; eskisi "Gösterimler".
  impressions: /^((thumbnail )?impressions|(kucuk resim )?gosterim(ler|leri| sayisi)?)$/,
  ctr: /(click-through rate|click through rate|tiklama orani)/,
  duration: /^(average view duration|ortalama (goruntuleme|izlenme) suresi)/
}

/** Türkçe harfler düzlenir: başlıklar bu biçimde eşlenir. */
const plain = (text: string): string =>
  fold(text.trim()).replace(/[çğöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u' })[c as 'ç'])

export interface StudioRow { id: string; title: string; views?: number; impressions?: number; ctr?: number; duration?: number }
export interface StudioData { rows: StudioRow[]; missing: StudioColumn[] }

/** Hiçbir sütun tanınmıyorsa ya da satır yoksa null. */
export function parseStudio(text: string): StudioData | null {
  const [header, ...body] = parseCsv(text)
  if (!header) return null
  const names = header.map(plain)
  const at = (key: StudioColumn | 'id') => names.findIndex((n) => HEADERS[key].test(n))
  const columns = { id: at('id'), title: at('title'), views: at('views'), impressions: at('impressions'), ctr: at('ctr'), duration: at('duration') }
  const missing = (['title', 'views', 'impressions', 'ctr', 'duration'] as const).filter((key) => columns[key] < 0)
  if (missing.length === 5) return null
  const rows = body.slice(0, ROW_LIMIT).flatMap((cells): StudioRow[] => {
    const get = (i: number) => (i < 0 ? '' : (cells[i] ?? '').trim())
    const id = get(columns.id)
    // İlk veri satırı toplamdır; videolara karışmaz.
    if (/^(total|toplam)$/.test(plain(cells[0] ?? ''))) return []
    const title = get(columns.title) || id
    if (!title) return []
    return [{ id, title, views: studioCount(get(columns.views)), impressions: studioCount(get(columns.impressions)), ctr: studioPercent(get(columns.ctr)), duration: studioSeconds(get(columns.duration)) }]
  })
  return rows.length ? { rows, missing } : null
}

const RANKED_MIN = 4
const SHOWN = 10

export interface StudioLists { impressions: number; ctr: number; weakCover: StudioRow[]; underShown: StudioRow[] }

/** Dosyanın kendi ortancasına göre: çok gösterilip az tıklanan ve çok tıklanıp az gösterilen. */
export function studioLists(rows: StudioRow[]): StudioLists | undefined {
  const full = rows.filter((r): r is StudioRow & { impressions: number; ctr: number } => r.impressions !== undefined && r.ctr !== undefined)
  if (full.length < RANKED_MIN) return undefined
  const impressions = median(full.map((r) => r.impressions))!
  const ctr = median(full.map((r) => r.ctr))!
  return {
    impressions,
    ctr,
    weakCover: full.filter((r) => r.impressions > impressions && r.ctr < ctr).sort((a, b) => b.impressions - a.impressions).slice(0, SHOWN),
    underShown: full.filter((r) => r.ctr > ctr && r.impressions < impressions).sort((a, b) => b.ctr - a.ctr).slice(0, SHOWN)
  }
}
