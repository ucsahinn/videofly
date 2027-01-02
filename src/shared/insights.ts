import type { ResearchVideo } from './types'

/**
 * Araştırma hesapları. Hepsi Videofly'ın kendi tahminidir; YouTube'un ya da başka bir aracın puanı değildir.
 * Dayanağı olmayan sayı üretilmez: veri yetmiyorsa undefined döner.
 */

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Karşılaştırmada her iki yandan alınan komşu ve gereken en az komşu sayısı. */
const NEIGHBOURS = 10
const MIN_PEERS = 5
/** Bundan yeni videonun izlenmesi henüz oturmamıştır: başkasının ölçüsüne katılmaz, kendi katı da olduğundan düşük çıkar. */
export const SETTLED_MS = 3 * DAY

export function median(values: number[]): number | undefined {
  if (!values.length) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2
}

export const medianViews = (videos: Pick<ResearchVideo, 'views'>[]): number | undefined =>
  median(videos.flatMap((v) => v.views ?? []))

/**
 * Her videonun, listede kendisine en yakın (dolayısıyla yakın tarihli) komşularının ortancasının kaç katı izlendiği.
 * Ortanca kullanılır: tek bir patlayan video ölçüyü kaydırmaz. Yakın komşu, eski videoların birikmiş izlenmesini dengeler.
 */
export function withMultiples<T extends Pick<ResearchVideo, 'views' | 'publishedAt'>>(videos: T[], now = Date.now()): (T & { multiple?: number })[] {
  return videos.map((video, i) => {
    if (video.views === undefined) return { ...video, multiple: undefined }
    const known = (list: T[]) => list.flatMap((v) => (v.publishedAt !== undefined && now - v.publishedAt < SETTLED_MS ? [] : v.views ?? []))
    const peers = [...known(videos.slice(0, i)).slice(-NEIGHBOURS), ...known(videos.slice(i + 1)).slice(0, NEIGHBOURS)]
    const base = peers.length >= MIN_PEERS ? median(peers) : undefined
    return { ...video, multiple: base ? video.views / base : undefined }
  })
}

/** İzlenme başına beğeni ve yorum oranı (0-1). */
export function engagement(video: { views?: number; likes?: number; comments?: number }): number | undefined {
  // Yorum sayısı bilinmiyorsa sıfır sayılmaz.
  if (!video.views || video.likes === undefined || video.comments === undefined) return undefined
  return (video.likes + video.comments) / video.views
}

/** Yayından bugüne ortalama saatlik izlenme. Yalnız kesin yayın tarihiyle anlamlıdır. */
export function averagePerHour(views: number | undefined, publishedAt: number | undefined, now: number): number | undefined {
  if (views === undefined || publishedAt === undefined || now <= publishedAt) return undefined
  return views / Math.max(1, (now - publishedAt) / HOUR)
}

export type Sample = [at: number, views: number]

const WINDOW = 48 * HOUR

/** Son 48 saatteki kesin kayıtlardan saatlik izlenme; bir saatten kısa arada sayı verilmez. */
export function measuredPerHour(samples: Sample[]): number | undefined {
  const last = samples.at(-1)
  if (!last) return undefined
  const first = samples.find(([at]) => last[0] - at <= WINDOW)!
  const hours = (last[0] - first[0]) / HOUR
  // YouTube geçersiz izlenmeleri geri alabilir: azalan sayı hız değildir.
  return hours < 1 || last[1] < first[1] ? undefined : (last[1] - first[1]) / hours
}

/** Son yarı pencerenin hızı öncekinin 1,5 katını aşıyor ve kazanç sayım gürültüsünden büyük (en az 250 izlenme). */
export function speedingUp(samples: Sample[]): boolean {
  const last = samples.at(-1)
  if (!last) return false
  const recent = samples.filter(([at]) => last[0] - at <= WINDOW)
  const middle = recent.findLast(([at]) => last[0] - at >= (last[0] - recent[0]![0]) / 2)!
  const speed = (from: Sample, to: Sample) => (to[0] - from[0] < 2 * HOUR ? undefined : (to[1] - from[1]) / (to[0] - from[0]))
  const before = speed(recent[0]!, middle)
  const now = speed(middle, last)
  return before !== undefined && now !== undefined && before > 0 && now >= before * 1.5 && last[1] - middle[1] >= 250
}

/** İzlenmenin not edildiği yaşlar (saat): aynı yaştaki videolar kıyaslanabilsin. */
export const AGES = [1, 3, 6, 12, 24, 48, 72, 168, 336, 672]
export type Marks = Record<number, number>

/** Bu denetimde geçilen yaşların izlenmesi; iki kayıt arasında doğrusal sayılır. Aralık çok genişse yaş boş kalır. */
export function markAges(marks: Marks, publishedAt: number, previous: Sample | undefined, current: Sample): Marks {
  const found = { ...marks }
  for (const age of AGES) {
    const due = publishedAt + age * HOUR
    if (found[age] !== undefined || current[0] < due) continue
    const slack = Math.max(HOUR, age * HOUR * 0.1)
    if (previous && previous[0] < due && current[0] - previous[0] <= slack * 3) {
      found[age] = Math.round(previous[1] + ((current[1] - previous[1]) * (due - previous[0])) / (current[0] - previous[0]))
    } else if (current[0] - due <= slack / 4) found[age] = current[1]
  }
  return found
}

export interface AgeRank { hours: number; rank: number; of: number }

/** Videonun ulaştığı en ileri yaşta, kendinden önceki en çok 9 videoyla birlikte sırası; en az 3 video kıyaslanabiliyorsa. */
export function ageRank(id: string, videos: { id: string; publishedAt?: number }[], marks: Record<string, Marks>): AgeRank | undefined {
  const mine = marks[id]
  const at = videos.find((v) => v.id === id)?.publishedAt
  if (!mine || at === undefined) return undefined
  const older = videos.filter((v) => v.publishedAt !== undefined && v.publishedAt < at).sort((a, b) => b.publishedAt! - a.publishedAt!)
  for (const hours of AGES.toReversed()) {
    const views = mine[hours]
    if (views === undefined) continue
    const others = older.flatMap((v) => marks[v.id]?.[hours] ?? []).slice(0, 9)
    if (others.length >= 3) return { hours, rank: 1 + others.filter((n) => n > views).length, of: others.length + 1 }
  }
  return undefined
}

const srtTime = (seconds: number): string => new Date(Math.max(0, Math.round(seconds * 1000))).toISOString().slice(11, 23).replace('.', ',')

/** Dökümden SRT. Satırın bitişi bilinmez: sonraki satıra kadar, en çok 5 saniye. */
export function toSrt(lines: { start: number; text: string }[]): string {
  return lines.map((line, i) => {
    const next = lines[i + 1]?.start ?? Infinity
    const end = Math.max(line.start + 0.5, Math.min(next, line.start + 5))
    return `${i + 1}\r\n${srtTime(line.start)} --> ${srtTime(end)}\r\n${line.text}\r\n`
  }).join('\r\n')
}

export const recentUploads = (videos: Pick<ResearchVideo, 'publishedAt'>[], now: number, days = 30): number =>
  videos.filter((v) => v.publishedAt !== undefined && now - v.publishedAt <= days * DAY).length

export interface Pattern<K extends string = string> { key: K; count: number; multiple: number }
export type Length = 'short' | 'medium' | 'long' | 'extra'
const lengthOf = (seconds: number): Length => (seconds < 240 ? 'short' : seconds < 600 ? 'medium' : seconds < 1200 ? 'long' : 'extra')

function patterns<K extends string>(groups: Map<K, number[]>, least: number): Pattern<K>[] {
  return [...groups].filter(([, m]) => m.length >= least).map(([key, m]) => ({ key, count: m.length, multiple: median(m)! }))
}

/** Süre aralığına göre ortanca kat (4, 10 ve 20 dakika sınırları); aralık başına en az 3 video. */
export function lengthPatterns(videos: ResearchVideo[]): Pattern<Length>[] {
  const groups = new Map<Length, number[]>()
  for (const v of videos) {
    if (v.multiple === undefined || !v.duration) continue
    const key = lengthOf(v.duration)
    groups.set(key, [...(groups.get(key) ?? []), v.multiple])
  }
  const order: Length[] = ['short', 'medium', 'long', 'extra']
  return patterns(groups, 3).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
}

const STOP_WORDS = ('ve ile bir bu şu şey o da de ki mi mı mu mü için gibi en çok ne nasıl neden ama ya her daha var yok ben sen biz ' +
  'the a an and or of to in on for with is are was i you my your this that it at by from how what why we vs').split(' ')

/** Karşılaştırma biçimi: "IPHONE" ile "iphone", "ISI" ile "ısı" eşleşsin diye İ, I ve ı tek harf sayılır. */
export const fold = (text: string): string => text.normalize('NFC').replace(/[İIı]/g, 'i').toLowerCase()

const STOP = new Set(STOP_WORDS.map(fold))
const TOKEN = /[\p{L}\p{N}]+/gu
export const words = (text: string): string[] => fold(text).match(TOKEN) ?? []

/** Başlığında geçtiği en az 5 videoda ortanca kat 1,2'yi aşan sözcükler, güçlüden zayıfa (daha azında şans eseri çıkanlar çok). Nedensellik değil, birliktelik. */
export function titlePatterns(videos: ResearchVideo[], limit = 8): Pattern[] {
  const groups = new Map<string, number[]>()
  const spelling = new Map<string, string>()
  const measured = videos.filter((v) => v.multiple !== undefined)
  for (const v of measured) {
    // Gösterilen yazım başlıktaki ilk hâlidir.
    for (const token of v.title.normalize('NFC').match(TOKEN) ?? []) if (!spelling.has(fold(token))) spelling.set(fold(token), token)
    for (const word of new Set(words(v.title))) {
      if (word.length < 2 || STOP.has(word)) continue
      groups.set(word, [...(groups.get(word) ?? []), v.multiple!])
    }
  }
  return patterns(groups, 5)
    // Her başlıkta geçen sözcük (kanal adı gibi) ayırt edici değildir.
    .filter((p) => p.multiple >= 1.2 && p.count <= measured.length * 0.8)
    .sort((a, b) => b.multiple - a.multiple || b.count - a.count)
    .slice(0, limit)
    .map((p) => ({ ...p, key: spelling.get(p.key) ?? p.key }))
}

export interface KeywordFacts {
  medianViews?: number
  channels: number
  /** Son bir yılda yayınlananlar. Arama "1 yıl önce" deyip iki yıla yakınını da aynı yazar: kaba tarihte sınır 11 aydır. */
  fresh: number
  /** Başlığında bütün sözcükler geçen sonuçlar. */
  exact: number
  total: number
}

export function keywordFacts(term: string, videos: ResearchVideo[], now: number): KeywordFacts {
  const wanted = words(term)
  const exact = videos.filter((v) => {
    const title = new Set(words(v.title))
    return wanted.length > 0 && wanted.every((w) => title.has(w))
  }).length
  return {
    medianViews: medianViews(videos),
    channels: new Set(videos.flatMap((v) => v.channelUrl ?? v.author ?? [])).size,
    fresh: recentUploads(videos.filter((v) => v.exact), now, 366) + recentUploads(videos.filter((v) => !v.exact), now, 345),
    exact, total: videos.length
  }
}

/** En çok tekrar izlenen anlar: eğrinin tepeleri, birbirine binmeden; açılış anı (ilk %5) sayılmaz. */
export function peaks(heatmap: { start: number; end: number; value: number }[], limit = 3): { start: number; end: number; value: number }[] {
  const total = heatmap.at(-1)?.end ?? 0
  const average = heatmap.length ? heatmap.reduce((sum, h) => sum + h.value, 0) / heatmap.length : 0
  const half = Math.min(30, Math.max(10, total * 0.04))
  const found: { start: number; end: number; value: number }[] = []
  for (const h of [...heatmap].sort((a, b) => b.value - a.value)) {
    if (found.length >= limit || h.value <= average) break
    if (h.start < total * 0.05) continue
    const middle = (h.start + h.end) / 2
    const start = Math.floor(Math.max(0, middle - half))
    const end = Math.ceil(Math.min(total, middle + half))
    if (end > start && found.every((f) => end <= f.start || start >= f.end)) found.push({ start, end, value: h.value })
  }
  return found.sort((a, b) => a.start - b.start)
}
