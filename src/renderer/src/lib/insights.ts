/** Araştır raporlarının ek çözümlemeleri: yalnız uygulamanın zaten yüklediği veriden, DOM'suz. Veri yetmiyorsa sonuç yoktur. */
import { fold, median, SETTLED_MS } from '@shared/insights'
import type { Idea, Research, ResearchVideo, TranscriptLine, VideoDetail, WatchedChannel } from '@shared/types'
import type { Lang } from './format'

const DAY = 86_400_000

/** Yeni videonun katı henüz oturmamıştır: karşılaştırmaya girerse hep "en zayıf" görünür. */
const measured = (videos: ResearchVideo[], now: number): ResearchVideo[] =>
  videos.filter((v) => v.multiple !== undefined && (v.publishedAt === undefined || now - v.publishedAt >= SETTLED_MS))

const typical = (values: number[], least: number): number | undefined => (values.length >= least ? median(values) : undefined)
const durations = (videos: ResearchVideo[]): number[] => videos.flatMap((v) => (v.duration ? [v.duration] : []))

export interface UploadFacts {
  /** İki yükleme arasındaki ortanca gün. */
  interval?: number
  recent?: number
  /** Listedekilerin hepsi son 30 günde: gerçek sayı daha büyük olabilir. */
  atLeast: boolean
  length?: number
}

export function uploadFacts(videos: ResearchVideo[], now: number): UploadFacts {
  // Kaba tarihler ("2 ay önce") aynı güne yığılır: aralık yalnız kesin tarihlerden ölçülür.
  const dates = videos.flatMap((v) => (v.exact && v.publishedAt !== undefined ? [v.publishedAt] : [])).sort((a, b) => b - a)
  const gaps = dates.slice(1).map((at, i) => (dates[i]! - at) / DAY)
  // En yeni videonun tarihi bilinmiyorsa "son 30 günde 0" demek uydurmadır.
  const recent = videos[0]?.publishedAt === undefined ? undefined : recentList(videos, now).length
  return {
    interval: typical(gaps, 4),
    recent,
    atLeast: recent !== undefined && recent === videos.length && videos.length >= 15,
    length: typical(durations(videos), 3)
  }
}

const recentList = (videos: ResearchVideo[], now: number): ResearchVideo[] =>
  videos.filter((v) => v.publishedAt !== undefined && now - v.publishedAt <= 30 * DAY)

export interface Group { count: number; length?: number; titleLength: number }

const GROUP_MIN = 5

export function quarters(videos: ResearchVideo[], now: number): { best: Group; worst: Group } | undefined {
  const list = measured(videos, now).sort((a, b) => b.multiple! - a.multiple!)
  const size = Math.floor(list.length / 4)
  if (size < GROUP_MIN) return undefined
  const group = (part: ResearchVideo[]): Group => ({
    count: part.length,
    length: typical(durations(part), GROUP_MIN),
    titleLength: Math.round(median(part.map((v) => [...v.title].length))!)
  })
  return { best: group(list.slice(0, size)), worst: group(list.slice(-size)) }
}

/** En iyi ve en zayıf 3; iki liste aynı videoyu paylaşmasın diye en az 6 ölçülü video gerekir. */
export function extremes(videos: ResearchVideo[], now: number): { best: ResearchVideo[]; worst: ResearchVideo[] } | undefined {
  const list = measured(videos, now).sort((a, b) => b.multiple! - a.multiple!)
  return list.length >= 6 ? { best: list.slice(0, 3), worst: list.slice(-3).reverse() } : undefined
}

const STOP = new Set(
  (
    'acaba ama ancak artık aslında az bana bazı belki ben beni benim bile bir biraz birlikte biz bize bizim bu bunu bunun burada bütün ' +
    'çok çünkü da daha de değil diye en gibi göre hem hep her hiç için ile ilk ise işte kadar karşı kendi ki kim mi mı mu mü nasıl ne neden ' +
    'nerede niye o olan olarak oldu olur ona onu onun öyle pek sana sen senin siz size sizin son sonra şey şimdi şu tam tüm üzere var ve veya ' +
    'ya yani yeni yine yok zaten ' +
    'a about after all also am an and any are aren as at be because been before being but by can could did didn do does doesn don ' +
    'for from get got had has have he her here him his how i if in into is isn it its just ll me more most my new no not now of off on ' +
    'one only or our out over own re she so some such than that the their them then there these they this those through to too up us ' +
    've very vs was we were what when where which while who why will with without won would you your'
  ).split(' ').map(fold)
)

/** Kesme işaretinden sonrası ektir ("İstanbul'da"). */
const TOKEN = /([\p{L}\p{N}]+)(?:['’]\p{L}+)?/gu
const YEAR = /^(19|20)\d\d$/

/** Anlam taşıyan sözcükler: yazıldığı hâli ve karşılaştırma anahtarı. Yıl dışındaki çıplak sayılar (bölüm no, adet) sayılmaz. */
export function terms(text: string): { key: string; text: string }[] {
  return Array.from(text.normalize('NFC').matchAll(TOKEN), (m) => ({ key: fold(m[1]!), text: m[1]! })).filter(
    ({ key }) => key.length > 1 && !STOP.has(key) && (!/^\p{N}+$/u.test(key) || YEAR.test(key))
  )
}

export interface WordRow { word: string; count: number; multiple: number; rest: number }

const WORD_MIN = 3

export function wordRows(videos: ResearchVideo[], now: number, lang: Lang, limit = 8): WordRow[] {
  const list = measured(videos, now)
  const groups = new Map<string, { spelling: string; members: Set<number> }>()
  list.forEach((video, i) => {
    for (const { key, text } of terms(video.title)) {
      const group = groups.get(key) ?? { spelling: text, members: new Set<number>() }
      // Küçük harfle yazılmış hâli varsa o gösterilir: başlık büyük harfle yazılmış olabilir.
      if (text === text.toLocaleLowerCase(lang)) group.spelling = text
      group.members.add(i)
      groups.set(key, group)
    }
  })
  return [...groups.values()]
    .filter(({ members }) => members.size >= WORD_MIN && list.length - members.size >= WORD_MIN)
    .map(({ spelling, members }) => ({
      word: spelling,
      count: members.size,
      multiple: median(list.flatMap((v, i) => (members.has(i) ? [v.multiple!] : [])))!,
      rest: median(list.flatMap((v, i) => (members.has(i) ? [] : [v.multiple!])))!
    }))
    .sort((a, b) => b.multiple - a.multiple || b.count - a.count)
    .slice(0, limit)
}

/** day: 0 Pazar. */
export interface Weekday { day: number; count: number; multiple?: number }

const WEEKDAY_MIN = 10

export function weekdays(videos: ResearchVideo[], now: number): { total: number; rows: Weekday[] } | undefined {
  const dated = videos.filter((v) => v.exact && v.publishedAt !== undefined)
  if (dated.length < WEEKDAY_MIN) return undefined
  const rows = [1, 2, 3, 4, 5, 6, 0].flatMap((day) => {
    const list = dated.filter((v) => new Date(v.publishedAt!).getDay() === day)
    if (!list.length) return []
    return [{ day, count: list.length, multiple: typical(measured(list, now).map((v) => v.multiple!), 3) }]
  })
  return { total: dated.length, rows }
}

/** from: aralığın başladığı saat (0, 3, ... 21), bu bilgisayarın saat dilimine göre. */
export interface HourRange { from: number; count: number; multiple?: number }

export function publishHours(videos: ResearchVideo[], now: number): HourRange[] | undefined {
  const dated = videos.filter((v) => v.exact && v.publishedAt !== undefined)
  if (dated.length < WEEKDAY_MIN) return undefined
  return Array.from({ length: 8 }, (_, i) => i * 3).flatMap((from) => {
    const list = dated.filter((v) => Math.floor(new Date(v.publishedAt!).getHours() / 3) * 3 === from)
    if (!list.length) return []
    return [{ from, count: list.length, multiple: typical(measured(list, now).map((v) => v.multiple!), 3) }]
  })
}

/** Kullanıcının yazdığı gelir; "1,5" ve "1.5" geçerli. Varsayılan yoktur. */
export function parseRpm(text: string): number | undefined {
  const clean = text.trim().replace(',', '.')
  const value = /^\d{1,6}(\.\d{0,4})?$/.test(clean) ? Number(clean) : 0
  return value > 0 ? value : undefined
}

export interface Revenue { recent?: number; median?: number; recentCount: number }

export function revenue(videos: ResearchVideo[], rpm: number, now: number): Revenue {
  const list = recentList(videos, now)
  const middle = median(videos.flatMap((v) => v.views ?? []))
  // Biri bile bilinmiyorsa toplam eksik çıkar.
  const sum = list.length && list.every((v) => v.views !== undefined) ? list.reduce((total, v) => total + v.views!, 0) : undefined
  return {
    recent: sum === undefined ? undefined : (sum * rpm) / 1000,
    median: middle === undefined ? undefined : (middle * rpm) / 1000,
    recentCount: list.length
  }
}

export const markdown = (title: string, sections: { heading?: string; lines: string[] }[]): string =>
  [
    `# ${title}`,
    ...sections.filter((s) => s.lines.length).map((s) => [...(s.heading ? [`## ${s.heading}`, ''] : []), ...s.lines.map((l) => `- ${l}`)].join('\n'))
  ].join('\n\n') + '\n'

export interface Promo {
  links: { domain: string; count: number; line: string }[]
  codes: { code: string; line: string }[]
  sponsors: string[]
}

const TRACKING = /^(utm_.*|fbclid|gclid|igshid|igsh|si|ref|ref_src|feature|mc_cid|mc_eid|aff|aff_id|affiliate|tag)$/i
/** Şemalı, www'li ya da bilinen uzantılı çıplak adres; e-posta adresi bağlantı değildir. */
const LINK = /(?<![\w@.-])(?:https?:\/\/|www\.)[^\s<>"'”]+|(?<![\w@.-])(?:[a-z0-9-]{1,63}\.){1,4}(?:com|net|org|io|co|ly|gg|me|tv|to|link|app|shop|store|tr)(?![\w@-]|\.\w)(?:\/[^\s<>"'”]*)?/giu

/** Arananlar karşılaştırma biçimindeki (fold) satırda bulunur; alınan parça özgün satırdan kesilir. */
const SPONSOR = /sponsor|reklam|i[sş] ?birli[gğ]i|affiliate|paid promotion|sati[sş] ortakli|(?<!\S)#ad(?![\p{L}\p{N}_])/u
const AFTER = /(?<![\p{L}])(?:code|coupon|kodum|kodumuz|kodu|kod)(?![\p{L}])(\s*[:=]\s*|\s+)["“'‘]?([\p{L}\p{N}_-]{3,20})(?![\p{L}\p{N}_-])/dgu
const BEFORE = /(?<![\p{L}\p{N}_-])([\p{L}\p{N}_-]{3,20})["”'’]?\s+(?:indirim\s+|promosyon\s+|kupon\s+)?kod(?:u|uyla|uyle|umla|umuzla|u ile)(?![\p{L}])/dgu

/** İki nokta yoksa yalnız büyük harf ya da rakamla yazılan kod sayılır: "code review", "kaynak kodu" kod değildir. */
const looksLikeCode = (code: string): boolean => /\p{L}|\p{N}/u.test(code) && (/\p{N}/u.test(code) || !/\p{Ll}/u.test(code))

/** Büyük harfle yazılmış "İNDİRİM KODU" içindeki sözcük kod değildir. */
const NOT_CODE = new Set(['indirim', 'promosyon', 'kupon', 'hediye', 'özel'].map(fold))

const LINE_LIMIT = 500
const DESCRIPTION_LIMIT = 20_000

export function promo(description: string): Promo {
  const links = new Map<string, { keys: Set<string>; line: string }>()
  const codes = new Map<string, { code: string; line: string }>()
  const sponsors = new Set<string>()
  for (const raw of description.slice(0, DESCRIPTION_LIMIT).normalize('NFC').split(/\r?\n/)) {
    const line = raw.trim().slice(0, LINE_LIMIT)
    if (!line) continue
    for (const [found] of line.matchAll(LINK)) {
      const address = found.replace(/[.,;:!?)\]}…]+$/u, '')
      let url: URL
      try {
        url = new URL(/^https?:/i.test(address) ? address : `https://${address}`)
      } catch {
        continue
      }
      if (!url.hostname.includes('.')) continue
      const domain = url.hostname.replace(/^www\./, '')
      for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name)
      const entry = links.get(domain) ?? { keys: new Set<string>(), line }
      entry.keys.add(`${url.pathname.replace(/\/+$/, '')}?${url.searchParams}`)
      links.set(domain, entry)
    }
    // Adresin içindeki "code=..." indirim kodu değildir.
    const prose = line.replace(LINK, (m) => ' '.repeat(m.length))
    const folded = fold(prose)
    const add = (span: [number, number], explicit: boolean) => {
      const code = prose.slice(...span)
      if (!NOT_CODE.has(fold(code)) && (explicit || looksLikeCode(code)) && !codes.has(fold(code))) codes.set(fold(code), { code, line })
    }
    for (const m of folded.matchAll(AFTER)) add(m.indices![2]!, /[:=]/.test(m[1]!))
    for (const m of folded.matchAll(BEFORE)) add(m.indices![1]!, false)
    if (SPONSOR.test(fold(line))) sponsors.add(line)
  }
  return {
    links: [...links].map(([domain, { keys, line }]) => ({ domain, count: keys.size, line })),
    codes: [...codes.values()],
    sponsors: [...sponsors]
  }
}

/** Dakikadaki sözcük. Köşeli parantezli işaretler ([Müzik]) konuşma değildir. */
export function wordsPerMinute(lines: TranscriptLine[], duration: number | undefined): number | undefined {
  const count = lines.reduce((sum, l) => sum + (l.text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu)?.length ?? 0), 0)
  const seconds = duration || (lines.at(-1)?.start ?? 0) + 5
  return count >= 20 && seconds >= 30 ? Math.round(count / (seconds / 60)) : undefined
}

export const HOOK_SECONDS = 30
export const hook = (lines: TranscriptLine[]): string =>
  lines.filter((l) => l.start < HOOK_SECONDS).map((l) => l.text.trim()).filter(Boolean).join(' ')

/** Benzer arama için en ayırt edici sözcükler: hem başlıkta hem etikette geçen önce, sonra başlık, sonra etiket; eşitlikte uzun olan. */
export function similarQuery(title: string, tags: string[], author: string | undefined, lang: Lang, limit = 5): string {
  const own = new Set(terms(author ?? '').map((w) => w.key))
  const found = new Map<string, { word: string; score: number; order: number }>()
  const read = (text: string, score: number) => {
    for (const { key, text: word } of terms(text)) {
      if (own.has(key) || YEAR.test(key)) continue
      const old = found.get(key)
      if (old) old.score |= score
      else found.set(key, { word: word.toLocaleLowerCase(lang), score, order: found.size })
    }
  }
  read(title, 2)
  read(tags.join(' '), 1)
  return [...found.values()]
    .sort((a, b) => b.score - a.score || b.word.length - a.word.length)
    .slice(0, limit)
    .sort((a, b) => a.order - b.order)
    .map((w) => w.word)
    .join(' ')
}

export interface Neighbour { url: string; title: string; thumb?: string; author?: string; views?: number; publishedAt?: number; duration?: number }

/** Deneme satırının çevresi: önce açık ya da geride duran raporun videoları, yoksa izlenen kanallar ve kaydedilenler. */
export function neighbours(reports: (Research | null)[], watched: WatchedChannel[], ideas: Idea[], limit = 5): Neighbour[] {
  // TikTok videoları YouTube liste önizlemesine komşu olamaz.
  const report = [...reports].reverse().find((r) => ((r?.type === 'channel' && !r.site) || r?.type === 'keyword') && r.videos.length)
  const pool: Neighbour[] =
    report?.type === 'channel'
      ? report.videos.map((v) => ({ ...v, author: v.author ?? report.title }))
      : report?.type === 'keyword'
        ? report.videos
        : [...watched.flatMap((w) => w.videos.slice(0, 2).map((v) => ({ ...v, author: v.author ?? w.title }))), ...ideas]
  return [...new Map(pool.map((v) => [v.url, v])).values()].slice(0, limit)
}

/** Fisher-Yates; rastgelelik dışarıdan verilebilir. */
export function shuffled<T>(items: T[], random: () => number = Math.random): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[next[i], next[j]] = [next[j]!, next[i]!]
  }
  return next
}

export const COVER_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const COVER_BYTES = 20 * 1024 * 1024
export const coverOk = (file: { type: string; size: number }): boolean => COVER_TYPES.includes(file.type) && file.size > 0 && file.size <= COVER_BYTES

/** Video boyunca konuşma hızı: eşit dilimlerde dakikadaki sözcük. Üç dilim çıkmıyorsa yoktur. */
export function paceSeries(lines: TranscriptLine[], duration: number | undefined): { values: number[]; end: number } | undefined {
  const end = duration || (lines.at(-1)?.start ?? 0) + 5
  const size = Math.max(60, Math.ceil(end / 30))
  // Yarımdan kısa son parça bir önceki dilime katılır.
  const count = Math.round(end / size)
  if (count < 3) return undefined
  const words = Array<number>(count).fill(0)
  for (const line of lines) {
    const at = Math.min(count - 1, Math.floor(line.start / size))
    words[at] = words[at]! + (line.text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu)?.length ?? 0)
  }
  return { values: words.map((n, i) => Math.round(n / (((i === count - 1 ? end : (i + 1) * size) - i * size) / 60))), end }
}

export const isTikTok = (url: string): boolean => /^https?:\/\/(?:[a-z]+\.)?tiktok\.com\//i.test(url)

/** Yazıdaki etiketler, her biri bir kez. Adres içindeki "#bölüm" etiket sayılmaz. */
export function hashtags(text: string): string[] {
  const found = new Map<string, string>()
  for (const [, tag] of text.normalize('NFC').matchAll(/(?<![\p{L}\p{N}_/#&])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) {
    if (!found.has(fold(tag!))) found.set(fold(tag!), `#${tag}`)
  }
  return [...found.values()]
}

export interface Used { name: string; count: number; median?: number }

/** Birden çok videoda geçenler: kaç videoda olduğu ve o videoların ortanca izlenmesi. Bir videoda yinelenen bir kez sayılır. */
export function mostUsed<T extends { views?: number }>(items: T[], pick: (item: T) => string[], limit = 8, least = 2): Used[] {
  const groups = new Map<string, { name: string; members: T[] }>()
  for (const item of items) {
    const own = new Map(pick(item).map((name) => [fold(name.trim()), name.trim()]))
    for (const [key, name] of own) {
      if (!key) continue
      const group = groups.get(key) ?? { name, members: [] }
      group.members.push(item)
      groups.set(key, group)
    }
  }
  return [...groups.values()]
    .filter((g) => g.members.length >= least)
    .map((g) => ({ name: g.name, count: g.members.length, median: median(g.members.flatMap((v) => v.views ?? [])) }))
    .sort((a, b) => b.count - a.count || (b.median ?? 0) - (a.median ?? 0))
    .slice(0, limit)
}

/** Beğeni, yorum, paylaşım ve kaydetme toplamının izlenmeye oranı (0-1). Biri bilinmiyorsa sayı yoktur. */
export function postEngagement(v: Pick<ResearchVideo, 'views' | 'likes' | 'comments' | 'shares' | 'saves'>): number | undefined {
  if (!v.views || v.likes === undefined || v.comments === undefined || v.shares === undefined || v.saves === undefined) return undefined
  return (v.likes + v.comments + v.shares + v.saves) / v.views
}

export function postMedians(videos: ResearchVideo[]) {
  const of = (pick: (v: ResearchVideo) => number | undefined) => median(videos.flatMap((v) => pick(v) ?? []))
  return { likes: of((v) => v.likes), comments: of((v) => v.comments), shares: of((v) => v.shares), saves: of((v) => v.saves), engagement: of(postEngagement) }
}

/** Marka sayılmayacak adresler: hemen her açıklamada duran sosyal hesaplar. */
const SOCIAL = ['youtube.com', 'youtu.be', 'instagram.com', 'tiktok.com', 'twitter.com', 'x.com', 'facebook.com', 'fb.watch', 'discord.gg', 'discord.com', 't.me']

export interface SponsorSummary {
  total: number
  /** Açıklamasında sponsor ya da reklam satırı yahut indirim kodu olan video sayısı. */
  marked: number
  /** Yalnız bu videolarda geçen, sosyal hesap olmayan adresler. */
  brands: Used[]
  codes: Used[]
  lines: string[]
  tags: Used[]
  hashtags: Used[]
}

export function sponsorSummary(videos: VideoDetail[]): SponsorSummary {
  const read = videos.map((video) => ({ views: video.views, found: promo(video.description) }))
  const marked = read.filter(({ found }) => found.sponsors.length || found.codes.length)
  const least = Math.min(2, videos.length)
  return {
    total: videos.length,
    marked: marked.length,
    brands: mostUsed(marked, ({ found }) => found.links.map((l) => l.domain).filter((d) => !SOCIAL.some((s) => d === s || d.endsWith(`.${s}`))), 12, 1),
    codes: mostUsed(marked, ({ found }) => found.codes.map((c) => c.code), 12, 1),
    lines: [...new Set(marked.flatMap(({ found }) => found.sponsors))].slice(0, 6),
    tags: mostUsed(videos, (v) => v.tags, 15, least),
    hashtags: mostUsed(videos, (v) => hashtags(`${v.title}\n${v.description}`), 15, least)
  }
}
