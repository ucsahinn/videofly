import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  AppEvent, ChannelResearch, KeywordIdea, InterestPeriod, KeywordInterest, KeywordResearch, NicheOutliers, NicheResearch, Research as ResearchResult, ResearchComment, ResearchVideo,
  Result, Transcript, TranscriptLine, Trend, VideoDetail, VideoResearch, WatchedChannel, WatchAlert
} from '@shared/types'
import { ageRank, AGES, fold, markAges, measuredPerHour, medianViews, withMultiples, speedingUp, type Marks, type Sample } from '@shared/insights'
import { parseAds } from './ads'
import { baseArgs, networkArgs } from './engine/args'
import { INVISIBLE } from './engine/edit'
import { EngineError, mapError, toFailure } from './engine/errors'
import { entryDate, type RawInfo } from './engine/info'
import type { Engines } from './engine/paths'
import { run } from './engine/run'
import { query } from './engine/ytdlp'
import { parseFeed, parseTrends } from './feed'
import { grabFrame } from './frames'
import { channelRoot, extractUrls, knownSite, normalizeUrl, parseHttpUrl } from './lib/urls'
import { branchSummary, branchTerms, groupChannels, type Branch } from './niche'
import type { CookieLease } from './queue'
import type { SearchPage } from './search-page'
import { isObject } from './settings'
import { CHANNEL_ID, channelLink, WATCH_LIMIT, type Store, type StoredWatch } from './store'
import { fetchComparison, fetchInterest, isPeriod, type WebRequest } from './trends'

export interface ResearchDeps {
  store: Store
  engines: Engines
  emit: (event: AppEvent) => void
  thumbs: { register: (url: string, referer: string) => string }
  cookies: (url: string) => Promise<CookieLease>
  /** 200 dışındaki yanıtta "HTTP Error <kod>" ile reddeder. */
  fetchText: (url: string, signal: AbortSignal) => Promise<string>
  /** İlgi, reklam işareti ve kapak denetimi için; verilmezse bunlar çalışmaz. */
  request?: WebRequest
  /** Aramanın kısa yolu; sonuç vermezse motor sorulur. */
  searchPage?: SearchPage
  /** Örnek ve başlıkların dosyası. */
  file: string
  /** Döküm için geçici klasörlerin açıldığı yer. */
  temp: string
  onBreakout: (video: ResearchVideo, channel: string) => void
  log: (message: string) => void
  now?: () => number
  query?: typeof query
  run?: typeof run
  pacing?: Partial<Pacing>
}

export interface Pacing { firstMs: number; everyMs: number; gapMs: number; suggestMs: number }
const PACING: Pacing = { firstMs: 15_000, everyMs: 3_600_000, gapMs: 2_000, suggestMs: 120 }

const HOUR = 3_600_000
const SAMPLE_GAP = HOUR / 2
/** Bundan eski ölçüm "şimdiki hız" diye gösterilmez. */
const SPEED_AGE = 24 * HOUR
const SAMPLE_KEEP = 72 * HOUR
const BREAKOUT_AGE = 7 * 24 * HOUR
/** Ölçüt gevşetilince eskiler yağmasın: kanal başına bir denetimde en çok bu kadar haber. */
const ALERTS_AT_ONCE = 3
const FEED_MAX = 15
const CHANNEL_MAX = 60
const PEER_MAX = 30
const KEPT_META = 10
/** Her denetimde kapağı sorulan en yeni video sayısı: kanal başına saatte en çok bu kadar HEAD. */
const COVER_CHECKS = 3
const RANK_TERMS = 5
const WATCH_PAGE_MAX = 4_000_000
const INTEREST_KEPT = 100
const OUTLIER_CHANNELS = 12
const OUTLIER_MULTIPLE = 2
const DETAIL_VIDEOS = 10
const DAY = 24 * HOUR
const FOLLOWERS_KEPT = 730
/** Aynı anda yürüyen arama ve kanal listesi sayısı. Art arda istenen video sayfaları yan yana gitmez. */
const SEARCH_LANES = 3
const SUGGEST_LANES = 5
/** Az önce alınan liste ve sayfa bu süre yeniden istenmez. */
const RECENT_MS = 5 * 60_000
const RECENT_KEPT = 30
/** Araştırma videoyu oynatmaz: akış adreslerini çözdürmek sayfa başına saniyeler alır. */
const LEAN = 'player_skip=js;skip=hls,dash'

type Raw = RawInfo & {
  channel_id?: string; channel_url?: string; uploader_url?: string
  repost_count?: number | null; save_count?: number | null; track?: string | null; thumbnails?: unknown
  like_count?: number | null; comment_count?: number | null; channel_follower_count?: number | null
  tags?: unknown; chapters?: unknown; heatmap?: unknown; comments?: unknown
  language?: string | null; width?: number | null; height?: number | null
}

/** Döküm dili seçimi için videodan saklananlar. */
export interface Captions { language?: string; manual: string[]; auto: string[]; lean?: boolean }

interface Rename { at: number; from: string }
interface ChannelData {
  /** Son başarılı denetimdeki videolar; görseller kaynak adresiyle durur. */
  videos: ResearchVideo[]
  samples: Record<string, Sample[]>
  /** Videonun belli yaşlardaki izlenmesi. */
  marks: Record<string, Marks>
  renames: Record<string, Rename[]>
  /** Kapağın son görülen sürüm etiketi ve değiştiği anlar. */
  covers: Record<string, string>
  coverChanges: Record<string, number[]>
  followers?: { at: number; count: number }[]
  followersTried?: number
  /** Bildirilmiş (ya da ilk denetimde zaten patlamış) videolar. */
  broke: string[]
  primed: { videos?: boolean; shorts?: boolean }
}
/** Haber verilecek videolar ve haber verilmiş sayılanların yeni listesi. Ölçütü tutturmayan işaretlenmez: sonra tutturabilir. */
export function pickAlerts(videos: ResearchVideo[], known: string[], primed: ChannelData['primed'], alert: WatchAlert, now: number): { broke: string[]; fresh: ResearchVideo[] } {
  const broke = new Set(known)
  const words = alert.words.split(',').map((w) => fold(w.trim())).filter(Boolean)
  const due: ResearchVideo[] = []
  for (const video of videos) {
    if ((video.multiple ?? 0) < alert.multiple || broke.has(video.id)) continue
    // İlk denetimde zaten patlamış olanlar hiç bildirilmez. Hız o an bilinmez, sözcük sonradan değişebilir: yalnız kata bakılır.
    if (!primed[video.short ? 'shorts' : 'videos']) {
      broke.add(video.id)
      continue
    }
    if (video.publishedAt === undefined || now - video.publishedAt > BREAKOUT_AGE) continue
    if (alert.perHour > 0 && (video.perHour ?? 0) < alert.perHour) continue
    const title = fold(video.title)
    if (words.length && !words.some((w) => title.includes(w))) continue
    broke.add(video.id)
    due.push(video)
  }
  due.sort((a, b) => b.multiple! - a.multiple!)
  return { broke: [...broke].slice(-200), fresh: due.slice(0, ALERTS_AT_ONCE) }
}
const emptyData = (): ChannelData => ({ videos: [], samples: {}, marks: {}, renames: {}, covers: {}, coverChanges: {}, broke: [], primed: {} })

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : [])
const aborted = () => new EngineError('unknown', 'aborted')
const cancelled = { ok: false, error: { code: 'unknown', detail: 'aborted' } } as const
/** YouTube doğrulama istiyor: kalan istekler denenmez. */
const refused = (e: unknown) => {
  const { code } = toFailure(e)
  return code === 'bot_check' || code === 'rate_limited'
}
/** Yalın sorgu akış adresi bulamadı: tam sorgu sonuç verebilir. */
const needsFull = (e: unknown) => {
  const { code, detail } = toFailure(e)
  return detail !== 'aborted' && (code === 'unknown' || code === 'no_video')
}
const check = (signal: AbortSignal) => {
  if (signal.aborted) throw aborted()
}
const VIDEO_ID = /^[\w-]{11}$/

/** Üçü de izleme sayfasından gelir; hiçbiri yoksa YouTube sayfayı vermemiştir. */
const isPartial = (info: Raw) => [info.like_count, info.comment_count, info.channel_follower_count].every((v) => num(v) === undefined)

/** Tek video adresi (youtu.be, shorts, izleme sayfası); değilse null. */
function videoUrl(value: string): string | null {
  const parsed = parseHttpUrl(value)
  if (!parsed || knownSite(parsed.hostname) !== 'youtube') return null
  const { url } = normalizeUrl(value)
  return /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{6,}$/.test(url) ? url : null
}

/** TikTok hesap adresi; video bağlantısı değil. */
function tiktokAccount(value: string): string | null {
  const url = parseHttpUrl(value)
  const name = url && knownSite(url.hostname) === 'tiktok' ? /^\/@([\w.]{1,40})\/?$/.exec(url.pathname)?.[1] : undefined
  return name ? `https://www.tiktok.com/@${name}` : null
}

const isShortLink = (value: string) => !!parseHttpUrl(value)?.pathname.startsWith('/shorts/')

/** Düz liste ya da arama girdisi. Kanal ve oynatma listesi girdileri video değildir. */
function toVideo(raw: Raw): ResearchVideo | null {
  const id = str(raw.id)
  if (!id || !VIDEO_ID.test(id)) return null
  const short = isShortLink(raw.url ?? raw.webpage_url ?? '')
  const date = entryDate(raw)
  return {
    id,
    url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    title: raw.title ?? id,
    thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    duration: num(raw.duration),
    author: raw.channel ?? raw.uploader,
    channelUrl: str(raw.channel_url) ?? str(raw.uploader_url),
    short,
    views: num(raw.view_count),
    publishedAt: date === undefined ? undefined : date * 1000,
    exact: false
  }
}

const videosOf = (info: Raw): ResearchVideo[] =>
  (info.entries ?? []).flatMap((e) => (e ? toVideo(e as Raw) ?? [] : []))

/** Dil kodunun ana parçası: en-US ile en eşleşir. */
const base = (code: string) => code.split('-')[0]!.toLowerCase()

/** Özgün dilde elle yazılmış, yoksa arayüz dilinde elle yazılmış, yoksa özgün otomatik altyazı. */
export function pickCaption({ language, manual, auto }: Captions, ui: string): { lang: string; auto: boolean } | null {
  const original = language ?? auto.find((c) => c.endsWith('-orig'))?.slice(0, -5)
  const manualIn = (lang: string) => manual.find((c) => c === lang) ?? manual.find((c) => base(c) === base(lang))
  const autoIn = (lang: string) =>
    [`${lang}-orig`, lang, `${base(lang)}-orig`, base(lang)].find((c) => auto.includes(c))
  const written = (original ? manualIn(original) : undefined) ?? manualIn(ui) ?? (original ? undefined : manual[0])
  if (written) return { lang: written, auto: false }
  // Dil bilinmiyorsa otomatik listede çeviriler de vardır: tanıdık dil yeğlenir.
  const spoken = original ? autoIn(original) : autoIn(ui) ?? autoIn('en') ?? auto[0]
  if (spoken) return { lang: spoken, auto: true }
  return manual[0] ? { lang: manual[0], auto: false } : null
}

export function parseJson3(text: string): TranscriptLine[] {
  const data: unknown = JSON.parse(text)
  const lines: TranscriptLine[] = []
  for (const event of list(isObject(data) ? data.events : undefined)) {
    // Biçimli altyazılar araya görünmez boşluk koyar.
    const text = list(event.segs).map((s) => (typeof s.utf8 === 'string' ? s.utf8 : '')).join('').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
    const start = (num(event.tStartMs) ?? 0) / 1000
    const last = lines.at(-1)
    // Gölge ya da çerçeve için aynı satır aynı anda birkaç kez yazılmış olabilir.
    if (text && !(last?.text === text && start - last.start < 0.3)) lines.push({ start, text })
  }
  return lines
}

export class Research {
  private readonly now: () => number
  private readonly pacing: Pacing
  private readonly quit = new AbortController()
  private current: AbortController | undefined
  private niche: AbortController | undefined
  private rank: AbortController | undefined
  private expand: AbortController | undefined
  private outliers: AbortController | undefined
  private details: AbortController | undefined
  private readonly interest = new Map<string, { at: number; value: KeywordInterest }>()
  private readonly captions = new Map<string, Captions>()
  private readonly trendCache = new Map<string, { at: number; value: Trend[] }>()
  private readonly data = new Map<string, ChannelData>()
  private readonly checking = new Map<string, Promise<void>>()
  private all: Promise<void> | undefined
  private turn: Promise<unknown> = Promise.resolve()
  private readonly recent = new Map<string, { at: number; limit: number; info: Raw; lean?: boolean }>()
  private first: NodeJS.Timeout | undefined
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly deps: ResearchDeps) {
    this.now = deps.now ?? Date.now
    this.pacing = { ...PACING, ...deps.pacing }
    this.load()
  }

  private get watched() {
    return this.deps.store.state.watched
  }

  private get settings() {
    return this.deps.store.state.settings
  }

  start(): void {
    this.first = setTimeout(() => void this.checkWatched(), this.pacing.firstMs)
    this.timer = setInterval(() => void this.checkWatched(), this.pacing.everyMs)
    this.first.unref?.()
    this.timer.unref?.()
  }

  stop(): void {
    clearTimeout(this.first)
    clearInterval(this.timer)
    this.quit.abort()
    this.current?.abort()
    this.niche?.abort()
    this.rank?.abort()
  }

  // --- Ağ ve motor ---

  private async text(url: string, signal: AbortSignal): Promise<string> {
    check(signal)
    try {
      return await this.deps.fetchText(url, signal)
    } catch (e) {
      check(signal)
      const failure = mapError(e instanceof Error ? e.message : String(e))
      // Chromium'un "net::ERR_..." iletileri desenlere uymaz.
      throw new EngineError(failure.code === 'unknown' ? 'network' : failure.code, failure.detail)
    }
  }

  private async lease(url: string, signal: AbortSignal): Promise<CookieLease> {
    check(signal)
    const lease = await this.deps.cookies(url)
    if (signal.aborted) {
      await lease.done()
      throw aborted()
    }
    return lease
  }

  private async info(target: string, signal: AbortSignal, limit?: number, extra?: string[]): Promise<Raw> {
    // Aramada çerez gönderilmez (Queue.search gibi).
    const lease = target.startsWith('ytsearch') ? { args: [], done: async () => undefined } : await this.lease(target, signal)
    try {
      const info = await (this.deps.query ?? query)(this.deps.engines, {
        target, proxy: this.settings.proxy, cookieArgs: lease.args, signal, limit, extra
      })
      check(signal)
      return info as Raw
    } catch (e) {
      check(signal)
      throw e
    } finally {
      await lease.done()
    }
  }

  /** Vekil, çerez kaynağı ya da hesap değişti: eski ülkenin ya da hesabın sonucu gösterilmez. */
  forget(): void {
    this.era++
    this.recent.clear()
    this.captions.clear()
  }

  private era = 0

  private recall(key: string, limit = 0) {
    const kept = this.recent.get(key)
    return kept && kept.limit >= limit && this.now() - kept.at < RECENT_MS ? kept : undefined
  }

  /** era: istek başlarken okunur; arada forget() geldiyse yanıt saklanmaz. */
  private keep(era: number, key: string, info: Raw, limit = 0, lean = false): void {
    if (era !== this.era) return
    this.recent.delete(key)
    this.recent.set(key, { at: this.now(), limit, info, lean })
    if (this.recent.size > RECENT_KEPT) this.recent.delete(this.recent.keys().next().value!)
  }

  /** count sonuçlu YouTube araması; kısa yol yalnız ilk sayfayı (20) verir. */
  private async found(term: string, count: 20 | 50, signal: AbortSignal): Promise<Raw> {
    const target = `ytsearch${count}:${term}`
    const kept = this.recall(target)
    if (kept) return kept.info
    const { era } = this
    const page = count === 20 ? await this.deps.searchPage?.(term, signal) : undefined
    check(signal)
    const info: Raw = page ?? await this.info(target, signal)
    if (info.entries?.length) this.keep(era, target, info)
    return info
  }

  /** Video sayfası. Akış adresi bulunamadı diye düşen yalın sorgu, tam sorguyla yinelenir. */
  private async page(url: string, signal: AbortSignal): Promise<{ info: Raw; lean: boolean }> {
    const kept = this.recall(url)
    if (kept) return { info: kept.info, lean: !!kept.lean }
    const { era } = this
    let info: Raw
    let lean = true
    try {
      info = await this.info(url, signal, undefined, ['--extractor-args', `youtube:${LEAN}`])
    } catch (e) {
      if (signal.aborted || !needsFull(e)) throw e
      lean = false
      info = await this.info(url, signal)
    }
    if (!isPartial(info)) this.keep(era, url, info, 0, lean)
    return { info, lean }
  }

  /** Videolar ve Shorts ayrı akışlardan; biri boş ya da hatalıysa karma kanal akışından tamamlanır. */
  private async feeds(channelId: string, signal: AbortSignal) {
    const load = async (params: string) => parseFeed(await this.text(`https://www.youtube.com/feeds/videos.xml?${params}`, signal))
    const rest = channelId.slice(2)
    const [long, brief] = await Promise.allSettled([load(`playlist_id=UULF${rest}`), load(`playlist_id=UUSH${rest}`)])
    check(signal)
    const asShort = (v: ResearchVideo): ResearchVideo => ({ ...v, short: true, url: `https://www.youtube.com/shorts/${v.id}` })
    let videos: ResearchVideo[] = long.status === 'fulfilled' ? long.value.videos.map((v) => ({ ...v, short: false })) : []
    let shorts: ResearchVideo[] = brief.status === 'fulfilled' ? brief.value.videos.map(asShort) : []
    let title = (long.status === 'fulfilled' ? long.value.title : undefined) ?? (brief.status === 'fulfilled' ? brief.value.title : undefined)
    const lost = { videos: false, shorts: false }
    // Ayrı akış okunamadıysa karma akıştaki birkaç video listenin tamamı değildir.
    const incomplete = { videos: long.status === 'rejected', shorts: brief.status === 'rejected' }
    let error: unknown
    if (!videos.length || !shorts.length) {
      try {
        const mixed = await load(`channel_id=${channelId}`)
        if (!videos.length) videos = mixed.videos.filter((v) => !v.short)
        if (!shorts.length) shorts = mixed.videos.filter((v) => v.short)
        title = mixed.title ?? title
      } catch (e) {
        check(signal)
        error = e
        lost.videos = !videos.length
        lost.shorts = !shorts.length
      }
    }
    return { videos: videos.slice(0, FEED_MAX), shorts: shorts.slice(0, FEED_MAX), title, lost, incomplete, error }
  }

  /** Görsel adresi arayüze yerel önbellek adresi olarak verilir. */
  private shown<T extends ResearchVideo>(video: T): T {
    const thumb = video.thumb ? this.deps.thumbs.register(video.thumb, 'https://www.youtube.com/') : ''
    return { ...video, thumb: thumb || undefined }
  }

  // --- Araştırma ---

  async research(input: string): Promise<Result<ResearchResult>> {
    this.current?.abort()
    this.current = undefined
    const term = input.trim()
    // Niş ve sıra aramasının kendi durdurması var; buradan kesilmez.
    if (!term) return cancelled
    const controller = new AbortController()
    this.current = controller
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const [link] = extractUrls(term).urls
      let value: ResearchResult
      if (!link) value = await this.keyword(term.slice(0, 200), signal)
      else {
        const video = videoUrl(link)
        const channel = channelRoot(normalizeUrl(link).url)
        const account = tiktokAccount(link)
        if (account) value = await this.tiktok(account, signal)
        else if (video) value = await this.video(video, isShortLink(link), signal)
        else if (channel) value = await this.channel(channel.base, signal)
        else throw new EngineError('unsupported', 'Yalnız YouTube kanalı ya da videosu ve TikTok hesabı')
      }
      check(signal)
      return { ok: true, value }
    } catch (e) {
      return { ok: false, error: signal.aborted ? { code: 'unknown', detail: 'aborted' } : toFailure(e) }
    } finally {
      if (this.current === controller) this.current = undefined
    }
  }

  /** Kanalın videolar sekmesi; sekmesi olmayan (yalnız Shorts) kanalda boş liste ve kanal kimliği. */
  private async tab(channel: string, signal: AbortSignal, limit: number): Promise<{ info: Raw; videos: ResearchVideo[] }> {
    const target = `${channel}/videos`
    const kept = this.recall(target, limit)
    if (kept) return { info: kept.info, videos: videosOf(kept.info).slice(0, limit) }
    const { era } = this
    try {
      const info = await this.info(target, signal, limit)
      if (info.entries?.length) {
        this.keep(era, target, info, limit)
        // Kanal @ad ile açılır, videosu kimlikli adresle sorar: ikisi aynı listedir.
        const id = str(info.channel_id)
        if (id && CHANNEL_ID.test(id)) this.keep(era, `${channelLink(id)}/videos`, info, limit)
      }
      return { info, videos: videosOf(info) }
    } catch (e) {
      if (!(e instanceof EngineError) || !/does not have a videos tab/i.test(e.detail)) throw e
      return { info: await this.info(`${channel}/shorts`, signal, 1), videos: [] }
    }
  }

  private async channel(url: string, signal: AbortSignal): Promise<ChannelResearch> {
    const linked = /\/channel\/(UC[\w-]{22})$/.exec(url)?.[1]
    // Kimlik adreste yazıyorsa akış listeyi beklemez; liste düşerse reddi yakalanmamış kalmasın.
    const early = linked ? this.feeds(linked, signal) : undefined
    early?.catch(() => undefined)
    const { info, videos: listed } = await this.tab(url, signal, CHANNEL_MAX)
    const id = str(info.channel_id) ?? linked
    const feed = id && CHANNEL_ID.test(id) ? await (id === linked ? early! : this.feeds(id, signal)) : undefined
    if (feed?.error) this.deps.log(`kanal akışı okunamadı: ${toFailure(feed.error).detail}`)
    // @ad ile açılan kanal, izleme listesindeki kaydıyla eşleşsin diye rapor kimlikli adresi taşır.
    const home = feed ? channelLink(id!) : url
    const title = info.channel ?? feed?.title ?? info.uploader ?? info.title?.replace(/ - (Videos|Shorts)$/, '') ?? url
    const exact = new Map(feed?.videos.map((v) => [v.id, v]))
    const merged = listed.length
      ? listed.map((v) => {
          const known = exact.get(v.id)
          // Akış, yayınlanmamış videoya 0 izlenme yazar: bilinmeyen sayılır, ortancayı düşürmez.
          return known ? { ...v, views: known.views || v.views, publishedAt: known.publishedAt ?? v.publishedAt, exact: true } : v
        })
      : feed?.videos ?? []
    const own = (v: ResearchVideo) => this.shown({ ...v, author: title, channelUrl: home })
    const videos = withMultiples(merged.slice(0, CHANNEL_MAX), this.now()).map(own)
    const shorts = withMultiples(feed?.shorts ?? [], this.now()).map(own)
    return { type: 'channel', url: home, title, videos, shorts, medianViews: medianViews(videos) ?? medianViews(shorts), followers: num(info.channel_follower_count) }
  }

  /** Hesap listesi tek istekte sayıları da verir; sabitlenen videolar başta geldiğinden tarihe göre dizilir. */
  private async tiktok(url: string, signal: AbortSignal): Promise<ChannelResearch> {
    const info = await this.info(url, signal, CHANNEL_MAX)
    const entries = (info.entries ?? []).flatMap((e) => (e ? [e as Raw] : []))
    const title = entries.map((e) => str(e.channel)).find(Boolean) ?? url.split('@')[1]!
    const listed = entries.flatMap((e): ResearchVideo[] => {
      const id = str(e.id)
      if (!id || !/^\d{5,25}$/.test(id)) return []
      const date = entryDate(e)
      const cover = list(e.thumbnails).map((t) => str(t.url)).find(Boolean) ?? str(e.thumbnail)
      return [{
        id, url: `${url}/video/${id}`, title: str(e.title) ?? id, duration: num(e.duration), author: title, channelUrl: url,
        thumb: (cover && this.deps.thumbs.register(cover, 'https://www.tiktok.com/')) || undefined,
        views: num(e.view_count), publishedAt: date === undefined ? undefined : date * 1000, exact: true,
        likes: num(e.like_count), comments: num(e.comment_count), shares: num(e.repost_count), saves: num(e.save_count), sound: str(e.track)
      }]
    })
    if (!listed.length) throw new EngineError('unavailable', 'Hesapta video görünmüyor')
    const videos = withMultiples(listed.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, CHANNEL_MAX), this.now())
    return { type: 'channel', site: 'tiktok', url, title, videos, shorts: [], medianViews: medianViews(videos) }
  }

  private remember(url: string, { info, lean }: { info: Raw; lean: boolean }): Captions {
    const codes = (v: unknown) => (isObject(v) ? Object.keys(v).filter((c) => /^[\w-]+$/.test(c) && c !== 'live_chat') : [])
    const value = { language: str(info.language), manual: codes(info.subtitles), auto: codes(info.automatic_captions), lean }
    this.captions.delete(url)
    // Eksik sayfada altyazı listesi de eksik olabilir: saklanmaz.
    if (isPartial(info)) return value
    this.captions.set(url, value)
    if (this.captions.size > KEPT_META) this.captions.delete(this.captions.keys().next().value!)
    return value
  }

  private async video(url: string, shortLink: boolean, signal: AbortSignal): Promise<VideoResearch> {
    const page = await this.page(url, signal)
    const { info } = page
    this.remember(url, page)
    const date = entryDate(info)
    const publishedAt = date === undefined ? undefined : date * 1000
    const views = num(info.view_count)
    const duration = num(info.duration)
    const id = str(info.id) ?? new URL(url).searchParams.get('v')!
    const channelId = str(info.channel_id)
    const known = channelId && CHANNEL_ID.test(channelId) ? channelId : undefined
    const short = shortLink || (duration !== undefined && duration <= 180 && (info.height ?? 0) > (info.width ?? 0))

    let multiple: number | undefined
    let channelMedian: number | undefined
    if (known) {
      let peers: ResearchVideo[] = []
      try {
        // Shorts sekmesi izlenme vermiyor: Short, akıştaki Shorts'larla karşılaştırılır.
        peers = short ? (await this.feeds(known, signal)).shorts : (await this.tab(channelLink(known), signal, PEER_MAX)).videos
      } catch (e) {
        check(signal)
        this.deps.log(`kanal listesi alınamadı: ${toFailure(e).detail}`)
      }
      const others = peers.filter((v) => v.id !== id)
      channelMedian = medianViews(others)
      if (others.length) {
        const self = { id, url, title: '', views, publishedAt }
        let at = peers.findIndex((v) => v.id === id)
        if (at < 0) {
          at = publishedAt === undefined ? -1 : others.findIndex((v) => (v.publishedAt ?? Infinity) < publishedAt)
        }
        // Listenin en eskisinden de eski ya da tarihsiz videonun yaşıtı yok: yenilerle kıyas yanıltır, kat verilmez.
        if (at >= 0) multiple = withMultiples([...others.slice(0, at), self, ...others.slice(at)], this.now())[at]!.multiple
        // Yazılan ortanca, katın bölündüğü sayıdır; bütün listeninki değil.
        if (multiple && views) channelMedian = views / multiple
      }
    }

    const thumbUrl = str(info.thumbnail)
    const partial = isPartial(info)
    return {
      type: 'video', partial, url,
      title: info.title ?? url,
      author: info.channel ?? info.uploader,
      channelUrl: known ? channelLink(known) : str(info.channel_url),
      thumb: thumbUrl ? this.deps.thumbs.register(thumbUrl, url) || undefined : undefined,
      thumbUrl, duration, publishedAt, views,
      likes: num(info.like_count),
      comments: num(info.comment_count),
      followers: num(info.channel_follower_count),
      tags: Array.isArray(info.tags) ? info.tags.filter((t): t is string => typeof t === 'string') : [],
      description: info.description ?? '',
      chapters: list(info.chapters).map((c) => ({ start: num(c.start_time) ?? 0, title: str(c.title) ?? '' })),
      heatmap: list(info.heatmap).flatMap((h) => {
        const start = num(h.start_time), end = num(h.end_time), value = num(h.value)
        return start === undefined || end === undefined || value === undefined ? [] : [{ start, end, value: Math.min(1, value) }]
      }),
      multiple, channelMedian
    }
  }

  private async suggest(term: string, signal: AbortSignal): Promise<string[]> {
    const { language } = this.settings
    const gl = language === 'tr' ? 'TR' : 'US'
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=${language}&gl=${gl}&oe=utf8&q=${encodeURIComponent(term)}`
    const data: unknown = JSON.parse(await this.text(url, signal))
    return Array.isArray(data) && Array.isArray(data[1]) ? data[1].filter((s): s is string => typeof s === 'string').slice(0, 20) : []
  }

  private async suggestions(term: string, signal: AbortSignal): Promise<string[]> {
    try {
      return await this.suggest(term, signal)
    } catch {
      // Belgesiz uç: öneri yoksa arama yine gösterilir.
      return []
    }
  }

  private async keyword(term: string, signal: AbortSignal): Promise<KeywordResearch> {
    const [info, suggestions] = await Promise.all([this.found(term, 20, signal), this.suggestions(term, signal)])
    return { type: 'keyword', term, videos: videosOf(info).map((v) => this.shown(v)), suggestions }
  }

  /** Döküm ve yorum istekleri art arda gider: aynı anda birkaç istek YouTube'un bot denetimini tetikleyebilir. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.turn.then(work)
    this.turn = result.catch(() => undefined)
    return result
  }

  transcript(input: string): Promise<Result<Transcript | null>> {
    return this.inTurn(() => this.readTranscript(input))
  }

  comments(input: string): Promise<Result<ResearchComment[]>> {
    return this.inTurn(() => this.readComments(input))
  }

  private async readTranscript(input: string): Promise<Result<Transcript | null>> {
    const signal = this.quit.signal
    try {
      const url = videoUrl(input)
      if (!url) throw new EngineError('unsupported', 'Yalnız YouTube videosu')
      let meta = this.captions.get(url)
      let partial = false
      if (!meta) {
        const page = await this.page(url, signal)
        partial = isPartial(page.info)
        meta = this.remember(url, page)
      }
      let picked = pickCaption(meta, this.settings.language)
      // Yalın sayfada otomatik altyazılar eksik olabilir.
      if (!picked && meta.lean) {
        const info = await this.info(url, signal)
        partial = isPartial(info)
        picked = pickCaption(this.remember(url, { info, lean: false }), this.settings.language)
      }
      // "Altyazı yok" yalnız tam sayfaya bakıp söylenir.
      if (!picked && partial) throw new EngineError('bot_check', 'Video sayfası eksik geldi')
      if (!picked) return { ok: true, value: null }
      await mkdir(this.deps.temp, { recursive: true })
      const dir = await mkdtemp(join(this.deps.temp, 'sub-'))
      try {
        const lease = await this.lease(url, signal)
        try {
          const paths = this.deps.engines.paths()
          const result = await (this.deps.run ?? run)(paths.ytdlp, [
            ...baseArgs(paths, dirname(paths.ffmpeg)),
            ...networkArgs({ rateKBps: 0, proxy: this.settings.proxy }),
            ...lease.args,
            '--skip-download', '--no-playlist', '--no-warnings',
            picked.auto ? '--write-auto-subs' : '--write-subs', '--sub-langs', picked.lang, '--sub-format', 'json3',
            '--paths', dir, '-o', 's.%(ext)s',
            '--', url
          ], { signal, capture: true, env: this.deps.engines.env(), holdsEngine: true, timeoutMs: 180_000 })
          check(signal)
          const file = (await readdir(dir)).find((name) => name.endsWith('.json3'))
          if (!file) {
            if (result.code !== 0) {
              const failure = mapError(result.stderr)
              throw new EngineError(failure.code, failure.detail)
            }
            return { ok: true, value: null }
          }
          const lines = parseJson3(await readFile(join(dir, file), 'utf8'))
          return { ok: true, value: { lang: picked.lang.replace(/-orig$/, ''), auto: picked.auto, lines } }
        } finally {
          await lease.done()
        }
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
      }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  private async readComments(input: string): Promise<Result<ResearchComment[]>> {
    try {
      const url = videoUrl(input)
      if (!url) throw new EngineError('unsupported', 'Yalnız YouTube videosu')
      const ask = (extra: string) => this.info(url, this.quit.signal, undefined, [
        '--write-comments', '--extractor-args', `youtube:max_comments=100,100,0;comment_sort=top${extra}`
      ])
      // Canlı yayın gibi yalnız HLS veren videoda yalın sorgu akış bulamaz.
      const info = await ask(`;${LEAN}`).catch((e: unknown) => {
        if (!needsFull(e)) throw e
        return ask('')
      })
      const value = list(info.comments).flatMap((c): ResearchComment[] => {
        const text = str(c.text)
        return text ? [{ text, likes: num(c.like_count) ?? 0, author: str(c.author), byOwner: c.author_is_uploader === true }] : []
      })
      return { ok: true, value: value.sort((a, b) => b.likes - a.likes).slice(0, 100) }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  async trends(): Promise<Result<Trend[]>> {
    const geo = this.settings.language === 'tr' ? 'TR' : 'US'
    const cached = this.trendCache.get(geo)
    if (cached && this.now() - cached.at < HOUR) return { ok: true, value: cached.value }
    try {
      const value = parseTrends(await this.text(`https://trends.google.com/trending/rss?geo=${geo}`, this.quit.signal))
      // Boş cevap (biçim değişikliği, ara sayfa) bir saat saklanmaz.
      if (value.length) this.trendCache.set(geo, { at: this.now(), value })
      return { ok: true, value }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  // --- Niş, ilgi, sıra, reklam ---

  async researchNiche(input: string): Promise<Result<NicheResearch>> {
    this.niche?.abort()
    const controller = (this.niche = new AbortController())
    const term = input.trim().slice(0, 200)
    if (!term) return cancelled
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const terms = branchTerms(term, await this.suggestions(term, signal))
      const { found: branches, failure } = await this.each(terms, signal, async (branch): Promise<Branch> => {
        const info = await this.found(branch, 20, signal)
        const found = (info.entries ?? []).flatMap((e) => {
          const video = e ? toVideo(e as Raw) : null
          return video ? [{ video, followers: num((e as Raw).channel_follower_count) }] : []
        })
        return { term: branch, found }
      }, SEARCH_LANES)
      if (!branches.length) throw failure
      const channels = groupChannels(branches).map((c) => ({ ...c, videos: c.videos.map((v) => this.shown(v)) }))
      return {
        ok: true,
        value: { term, branches: branches.map((b) => branchSummary(b, this.now())), channels, partial: branches.length < terms.length }
      }
    } catch (e) {
      return signal.aborted ? cancelled : { ok: false, error: toFailure(e) }
    }
  }

  async expandKeyword(input: string): Promise<Result<KeywordIdea[]>> {
    this.expand?.abort()
    const controller = (this.expand = new AbortController())
    const term = input.trim().slice(0, 100)
    if (!term) return cancelled
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    const turkish = this.settings.language === 'tr'
    const asks = turkish ? ['nasıl', 'neden', 'nedir', 'kaç', 'hangi', 'ne zaman'] : ['how', 'why', 'what is', 'when', 'which', 'can']
    const queries = [
      ...[...(turkish ? 'abcçdefgğhıijklmnoöprsştuüvyz' : 'abcdefghijklmnopqrstuvwxyz')].map((c) => `${term} ${c}`),
      ...asks.map((word) => (turkish ? `${term} ${word}` : `${word} ${term}`))
    ]
    const found = new Map<string, KeywordIdea>()
    try {
      // Google istekleri reddediyor ya da bağlantı yok: kalan onlarca istek boşuna gönderilmez.
      const { found: lists, failure } = await this.each(queries.reverse(), signal, async (query) => {
        const list = await this.suggest(query, signal)
        await this.pause(this.pacing.suggestMs, signal)
        return list
      }, SUGGEST_LANES, (_e, streak) => streak >= 3)
      for (const s of lists.flat()) {
        const key = fold(s)
        if (key !== fold(term) && !found.has(key)) {
          // YouTube soru sözcüğünü bırakıp başka öneriler de verir: onlar soru değildir.
          found.set(key, { term: s, group: asks.some((word) => ` ${key} `.includes(` ${fold(word)} `)) ? 'question' : 'letter' })
        }
      }
      if (!lists.length && failure) throw failure
      return { ok: true, value: [...found.values()] }
    } catch (e) {
      return signal.aborted ? cancelled : { ok: false, error: toFailure(e) }
    }
  }

  /**
   * Okunamayan atlanır, `halt` derse (YouTube reddederse) kalanlar denenmez. Sonuçlar istenen sıradadır.
   * lanes 1: sırayla ve aralıklı. Fazlası: ilk başarıya kadar tek tek, sonra yan yana.
   */
  private async each<T, R>(
    items: T[], signal: AbortSignal, read: (item: T) => Promise<R>, lanes = 1, halt: (e: unknown, streak: number) => boolean = refused
  ): Promise<{ found: R[]; partial: boolean; failure: unknown }> {
    const done: { at: number; value: R }[] = []
    let failure: unknown
    let next = 0
    let streak = 0
    let halted = false
    const more = () => next < items.length && !halted
    const step = async () => {
      const at = next++
      if (at && lanes === 1) await this.pause(this.pacing.gapMs, signal)
      check(signal)
      try {
        const value = await (lanes === 1 ? this.inTurn(() => read(items[at]!)) : read(items[at]!))
        done.push({ at, value })
        streak = 0
      } catch (e) {
        check(signal)
        failure = e
        this.deps.log(`araştırma isteği okunamadı: ${toFailure(e).code}`)
        if (halt(e, ++streak)) halted = true
      }
    }
    const lane = async () => {
      while (more()) await step()
    }
    while (!done.length && more()) await step()
    await Promise.all(Array.from({ length: lanes }, lane))
    check(signal)
    return { found: done.sort((a, b) => a.at - b.at).map((d) => d.value), partial: done.length < items.length, failure }
  }

  async nicheOutliers(links: string[]): Promise<Result<NicheOutliers>> {
    this.outliers?.abort()
    const controller = (this.outliers = new AbortController())
    if (!links.length) return cancelled
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const roots = [...new Set(links.slice(0, 200).flatMap((l) => channelRoot(normalizeUrl(l).url)?.base ?? []))].slice(0, OUTLIER_CHANNELS)
      if (!roots.length) throw new EngineError('unsupported', 'Yalnız YouTube kanalı')
      const { found, partial, failure } = await this.each(roots, signal, async (url) => {
        const { info, videos } = await this.tab(url, signal, PEER_MAX)
        const title = info.channel ?? info.uploader ?? url
        return { url, title, videos: withMultiples(videos, this.now()).map((v) => ({ ...v, author: title, channelUrl: url })) }
      }, SEARCH_LANES)
      if (!found.length && failure) throw failure
      const perWeek = (videos: ResearchVideo[]) => {
        const dates = videos.flatMap((v) => v.publishedAt ?? [])
        if (!dates.length) return undefined
        // Liste 90 günü doldurmuyorsa kapsadığı süreye bölünür.
        const span = videos.length < PEER_MAX ? 90 * DAY : Math.min(90 * DAY, Math.max(DAY, this.now() - Math.min(...dates)))
        return dates.filter((d) => this.now() - d <= 90 * DAY).length / (span / (7 * DAY))
      }
      return {
        ok: true,
        value: {
          partial,
          channels: found.map(({ url, title, videos }) => ({ url, title, medianViews: medianViews(videos), perWeek: perWeek(videos) })),
          videos: found.flatMap((c) => c.videos).filter((v) => (v.multiple ?? 0) >= OUTLIER_MULTIPLE)
            .sort((a, b) => b.multiple! - a.multiple!).map((v) => this.shown(v))
        }
      }
    } catch (e) {
      return signal.aborted ? cancelled : { ok: false, error: toFailure(e) }
    }
  }

  async videoDetails(links: string[]): Promise<Result<{ videos: VideoDetail[]; partial: boolean }>> {
    this.details?.abort()
    const controller = (this.details = new AbortController())
    if (!links.length) return cancelled
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const urls = [...new Set(links.slice(0, 200).flatMap((l) => videoUrl(l) ?? []))].slice(0, DETAIL_VIDEOS)
      if (!urls.length) throw new EngineError('unsupported', 'Yalnız YouTube videosu')
      const { found, partial, failure } = await this.each(urls, signal, async (url): Promise<VideoDetail> => {
        const { info } = await this.page(url, signal)
        const date = entryDate(info)
        return {
          url, title: info.title ?? url, author: info.channel ?? info.uploader, views: num(info.view_count),
          publishedAt: date === undefined ? undefined : date * 1000,
          tags: Array.isArray(info.tags) ? info.tags.filter((t): t is string => typeof t === 'string') : [],
          description: info.description ?? ''
        }
      })
      if (!found.length && failure) throw failure
      return { ok: true, value: { videos: found, partial } }
    } catch (e) {
      return signal.aborted ? cancelled : { ok: false, error: toFailure(e) }
    }
  }

  async compareInterest(words: string[], country: string, span?: unknown): Promise<Result<{ at: number; values: number[] }[] | null>> {
    const terms = [...new Map(words.map((w) => w.trim()).filter((w) => w && w.length <= 100).map((w) => [fold(w), w])).values()]
    const geo = country.trim().toUpperCase()
    const period = span ?? '12m'
    if (terms.length < 2 || terms.length > 5 || !/^([A-Z]{2})?$/.test(geo) || !isPeriod(period)) {
      return { ok: false, error: { code: 'unsupported', detail: 'geçersiz sözcük, ülke ya da süre' } }
    }
    try {
      if (!this.deps.request) return { ok: true, value: null }
      return { ok: true, value: await fetchComparison(this.deps.request, terms, { geo, period, language: this.settings.language, signal: this.quit.signal }) }
    } catch (e) {
      const failure = toFailure(e)
      return { ok: false, error: { code: failure.code === 'unknown' ? 'network' : failure.code, detail: failure.detail } }
    }
  }

  async keywordInterest(input: string, country: string, span?: unknown): Promise<Result<KeywordInterest | null>> {
    const term = input.trim()
    const geo = country.trim().toUpperCase()
    const period = span ?? '12m'
    if (!term || term.length > 100 || !/^([A-Z]{2})?$/.test(geo) || !isPeriod(period)) {
      return { ok: false, error: { code: 'unsupported', detail: 'geçersiz sözcük ya da ülke' } }
    }
    const key = `${geo}\n${period satisfies InterestPeriod}\n${term.toLocaleLowerCase('tr')}`
    const cached = this.interest.get(key)
    // Tepside açık kalan uygulama günlerce eski grafiği göstermesin
    if (cached && this.now() - cached.at < HOUR) return { ok: true, value: cached.value }
    const signal = this.quit.signal
    try {
      if (!this.deps.request) return { ok: true, value: null }
      const found = await fetchInterest(this.deps.request, term, { geo, period, language: this.settings.language, signal })
      if (found?.complete) {
        this.interest.set(key, { at: this.now(), value: found.value })
        if (this.interest.size > INTEREST_KEPT) this.interest.delete(this.interest.keys().next().value!)
      }
      return { ok: true, value: found?.value ?? null }
    } catch (e) {
      const failure = toFailure(e)
      return { ok: false, error: { code: failure.code === 'unknown' ? 'network' : failure.code, detail: failure.detail } }
    }
  }

  /** Okunamayan sözcük listede yer almaz: "bulunamadı" (null) ile karışmasın. */
  async searchRank(input: string, words: string[], background = false): Promise<Result<{ term: string; position: number | null }[]>> {
    // Günlük denetim, kullanıcının süren aramasını kesmez.
    const controller = new AbortController()
    if (!background) {
      this.rank?.abort()
      this.rank = controller
    }
    const signal = AbortSignal.any([controller.signal, this.quit.signal])
    try {
      const url = videoUrl(input)
      const id = url ? new URL(url).searchParams.get('v')! : ''
      if (!VIDEO_ID.test(id)) throw new EngineError('unsupported', 'Yalnız YouTube videosu')
      const terms = [...new Set(words.map((w) => w.trim().slice(0, 200)).filter(Boolean))].slice(0, RANK_TERMS)
      const { found: value, failure } = await this.each(terms, signal, async (term) => {
        const info = await this.found(term, 50, signal)
        const at = videosOf(info).slice(0, 50).findIndex((v) => v.id === id)
        return { term, position: at < 0 ? null : at + 1 }
      }, background ? 1 : SEARCH_LANES)
      if (!value.length && failure) throw failure
      return { ok: true, value }
    } catch (e) {
      return signal.aborted ? cancelled : { ok: false, error: toFailure(e) }
    }
  }

  showsAds(input: string): Promise<Result<boolean | null>> {
    return this.inTurn(async (): Promise<Result<boolean | null>> => {
      try {
        const url = videoUrl(input)
        const id = url ? new URL(url).searchParams.get('v')! : ''
        if (!VIDEO_ID.test(id)) throw new EngineError('unsupported', 'Yalnız YouTube videosu')
        if (!this.deps.request) return { ok: true, value: null }
        const response = await this.deps.request(`https://www.youtube.com/watch?v=${id}`, {
          headers: { 'Accept-Language': 'en-US,en;q=0.9' }, maxBytes: WATCH_PAGE_MAX, signal: this.quit.signal
        })
        return { ok: true, value: response.status === 200 ? parseAds(response.body, id) : null }
      } catch (e) {
        // Yönlendirme (onay sayfası) ve aşırı büyük sayfa "anlaşılamadı"dır.
        if (e instanceof Error && /redirect refused|size limit/.test(e.message)) return { ok: true, value: null }
        const failure = toFailure(e)
        return { ok: false, error: { code: failure.code === 'unknown' ? 'network' : failure.code, detail: failure.detail } }
      }
    })
  }

  viewHistory(videoId: string): Result<{ at: number; views: number }[]> {
    if (!VIDEO_ID.test(videoId)) return { ok: false, error: { code: 'unsupported', detail: 'geçersiz video' } }
    for (const { id } of this.watched) {
      const samples = this.data.get(id)?.samples[videoId]
      if (samples) return { ok: true, value: samples.map(([at, views]) => ({ at, views })) }
    }
    return { ok: true, value: [] }
  }

  async videoFrame(id: string, at: unknown): Promise<Result<string>> {
    try {
      if (typeof at !== 'number' || !Number.isFinite(at)) throw new EngineError('unsupported', 'geçersiz zaman')
      const item = this.deps.store.state.downloads.find((d) => d.id === id)
      return { ok: true, value: await grabFrame(this.deps, item, at, this.quit.signal) }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  // --- İzleme ---

  private load(): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(this.deps.file, 'utf8'))
    } catch {
      return
    }
    const channels = isObject(parsed) && isObject(parsed.channels) ? parsed.channels : {}
    for (const { id } of this.watched) {
      const raw = channels[id]
      if (!isObject(raw)) continue
      const record = <T>(v: unknown, valid: (x: unknown) => boolean): Record<string, T[]> =>
        Object.fromEntries(Object.entries(isObject(v) ? v : {}).map(([k, x]) => [k, (Array.isArray(x) ? x.filter(valid) : []) as T[]]))
      this.data.set(id, {
        videos: list(raw.videos).filter((v) => typeof v.id === 'string' && typeof v.url === 'string' && typeof v.title === 'string') as unknown as ResearchVideo[],
        samples: record<Sample>(raw.samples, (s) => Array.isArray(s) && num(s[0]) !== undefined && num(s[1]) !== undefined),
        marks: Object.fromEntries(Object.entries(isObject(raw.marks) ? raw.marks : {}).map(([video, m]) =>
          [video, Object.fromEntries(AGES.flatMap((age) => (isObject(m) && num(m[age]) !== undefined ? [[age, m[age] as number]] : []))) as Marks])),
        renames: record<Rename>(raw.renames, (r) => isObject(r) && num(r.at) !== undefined && typeof r.from === 'string'),
        covers: Object.fromEntries(Object.entries(isObject(raw.covers) ? raw.covers : {})
          .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length <= 400)),
        coverChanges: record<number>(raw.coverChanges, (at) => num(at) !== undefined),
        followers: list(raw.followers).flatMap((f) => {
          const at = num(f.at), count = num(f.count)
          return at === undefined || count === undefined ? [] : [{ at, count }]
        }).slice(-FOLLOWERS_KEPT),
        broke: Array.isArray(raw.broke) ? raw.broke.filter((v): v is string => typeof v === 'string') : [],
        primed: isObject(raw.primed) ? { videos: raw.primed.videos === true, shorts: raw.primed.shorts === true } : {}
      })
    }
  }

  private persist(): void {
    const ids = new Set(this.watched.map((w) => w.id))
    const channels = Object.fromEntries([...this.data].filter(([id]) => ids.has(id)))
    try {
      mkdirSync(dirname(this.deps.file), { recursive: true })
      writeFileSync(`${this.deps.file}.tmp`, JSON.stringify({ version: 1, channels }), { encoding: 'utf8', flush: true })
      renameSync(`${this.deps.file}.tmp`, this.deps.file)
    } catch (e) {
      this.deps.log(`araştırma verisi yazılamadı: ${e instanceof Error ? e.message : e}`)
    }
  }

  /** Videolar ve Shorts ayrı ölçülür, sonra tarihe göre birleşir. */
  private measured(data: ChannelData): ResearchVideo[] {
    const extra = (v: ResearchVideo): ResearchVideo => {
      const samples = data.samples[v.id]
      const fresh = this.now() - (samples?.at(-1)?.[0] ?? 0) <= SPEED_AGE
      return {
        ...v,
        perHour: fresh ? measuredPerHour(samples!) : undefined,
        speeding: fresh && speedingUp(samples!) ? true : undefined,
        ageRank: ageRank(v.id, data.videos.filter((o) => !!o.short === !!v.short), data.marks),
        renames: data.renames[v.id]?.length ? data.renames[v.id] : undefined,
        coverChanges: data.coverChanges[v.id]?.length ? data.coverChanges[v.id] : undefined
      }
    }
    return [false, true]
      .flatMap((short) => withMultiples(data.videos.filter((v) => !!v.short === short), this.now()))
      .map(extra)
      .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
  }

  private view(channel: StoredWatch): WatchedChannel {
    const videos = this.measured(this.data.get(channel.id) ?? emptyData()).map((v) => this.shown(v))
    return {
      id: channel.id, url: channel.url, title: channel.title, thumb: videos[0]?.thumb,
      addedAt: channel.addedAt, checkedAt: channel.checkedAt, checking: this.checking.has(channel.id),
      medianViews: medianViews(videos.filter((v) => !v.short)) ?? medianViews(videos),
      videos, error: channel.error,
      followers: this.data.get(channel.id)?.followers
    }
  }

  list(): WatchedChannel[] {
    return this.watched.map((w) => this.view(w))
  }

  private publish(channel: StoredWatch): void {
    this.deps.emit({ type: 'watched', item: this.view(channel) })
  }

  async watch(input: string): Promise<Result<WatchedChannel>> {
    const signal = this.quit.signal
    try {
      const [link] = extractUrls(input).urls
      const video = link ? videoUrl(link) : null
      const root = link ? channelRoot(normalizeUrl(link).url) : null
      if (!video && !root) throw new EngineError('unsupported', 'Yalnız YouTube kanalı izlenebilir')
      let id = root ? /\/channel\/(UC[\w-]{22})$/.exec(root.base)?.[1] : undefined
      let title: string | undefined
      const find = () => this.watched.find((w) => w.id === id)
      const full = () => {
        if (this.watched.length >= WATCH_LIMIT) throw new EngineError('unsupported', 'watch_limit')
      }
      let existing = find()
      if (existing) return { ok: true, value: this.view(existing) }
      full()
      if (!id) {
        const info = video ? (await this.page(video, signal)).info : (await this.tab(root!.base, signal, 1)).info
        id = str(info.channel_id)
        title = info.channel ?? info.uploader
      }
      if (!id || !CHANNEL_ID.test(id)) throw new EngineError('unavailable', 'Kanal kimliği bulunamadı')
      // Sorgu sürerken aynı kanal eklenmiş ya da sınır dolmuş olabilir.
      existing = find()
      if (existing) return { ok: true, value: this.view(existing) }
      full()
      const channel: StoredWatch = { id, url: channelLink(id), title: title ?? id, addedAt: this.now() }
      this.watched.push(channel)
      this.deps.store.save()
      await this.checkOne(channel)
      // İlk denetim sürerken izleme bırakılmış olabilir.
      if (!this.watched.includes(channel)) throw aborted()
      return { ok: true, value: this.view(channel) }
    } catch (e) {
      return { ok: false, error: toFailure(e) }
    }
  }

  unwatch(id: string): void {
    this.deps.store.state.watched = this.watched.filter((w) => w.id !== id)
    this.data.delete(id)
    this.deps.store.save()
    this.persist()
    this.deps.emit({ type: 'watched-removed', id })
  }

  /** id verilmezse tümü, tek tek ve aralıklı; süren tur varken ikincisi başlamaz. */
  checkWatched(id?: string): Promise<void> {
    if (id !== undefined) {
      const channel = this.watched.find((w) => w.id === id)
      return channel ? this.checkOne(channel) : Promise.resolve()
    }
    this.all ??= (async () => {
      for (const [i, channel] of [...this.watched].entries()) {
        if (i) await this.pause(this.pacing.gapMs)
        if (this.quit.signal.aborted) return
        if (this.watched.includes(channel)) await this.checkOne(channel)
      }
    })().finally(() => (this.all = undefined))
    return this.all
  }

  private pause(ms: number, signal = this.quit.signal): Promise<void> {
    return new Promise((done) => {
      const finish = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        done()
      }
      const timer = setTimeout(finish, ms)
      signal.addEventListener('abort', finish, { once: true })
      if (signal.aborted) finish()
    })
  }

  private checkOne(channel: StoredWatch): Promise<void> {
    const running = this.checking.get(channel.id)
    if (running) return running
    // Kayıt önce: update() bir sonraki turda çalışır ve "checking" doğru görünür.
    const task = Promise.resolve()
      .then(() => this.update(channel))
      .finally(() => {
        this.checking.delete(channel.id)
        if (this.quit.signal.aborted || !this.watched.includes(channel)) return
        this.deps.store.save()
        this.publish(channel)
      })
    this.checking.set(channel.id, task)
    this.publish(channel)
    return task
  }

  private async update(channel: StoredWatch): Promise<void> {
    const signal = this.quit.signal
    try {
      const feed = await this.feeds(channel.id, signal)
      if (!this.watched.includes(channel)) return
      const data = this.data.get(channel.id) ?? emptyData()
      const had = (short: boolean) => data.videos.some((v) => !!v.short === short)
      const received = new Set([...feed.videos, ...feed.shorts].map((v) => v.id))
      const whole = (list: ResearchVideo[], short: boolean, incomplete: boolean) => !incomplete ? list
        : [...list, ...data.videos.filter((v) => !!v.short === short && !received.has(v.id))]
            .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, FEED_MAX)
      const videos = [...whole(feed.videos, false, feed.incomplete.videos), ...whole(feed.shorts, true, feed.incomplete.shorts)]
      // Okunamayan akış eski kayıtları silmesin.
      if ((feed.lost.videos && had(false)) || (feed.lost.shorts && had(true)) || (!videos.length && feed.error)) throw feed.error
      const at = this.now()
      const previous = new Map(data.videos.map((v) => [v.id, v.title]))
      const samples: ChannelData['samples'] = {}
      const marks: ChannelData['marks'] = {}
      const renames: ChannelData['renames'] = {}
      for (const v of videos) {
        const from = previous.get(v.id)
        const changes = data.renames[v.id] ?? []
        const next = from !== undefined && from !== v.title ? [...changes, { at, from }].slice(-20) : changes
        if (next.length) renames[v.id] = next
        const kept = (data.samples[v.id] ?? []).filter(([time]) => at - time <= SAMPLE_KEEP)
        const last = kept.at(-1)
        if (received.has(v.id) && v.views !== undefined && (!last || at - last[0] >= SAMPLE_GAP)) kept.push([at, v.views])
        if (kept.length) samples[v.id] = kept
        const known = data.marks[v.id] ?? {}
        const now = received.has(v.id) && v.views !== undefined && v.publishedAt !== undefined ? markAges(known, v.publishedAt, last, [at, v.views]) : known
        if (Object.keys(now).length) marks[v.id] = now
      }
      const listed = new Set(videos.map((v) => v.id))
      const still = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([id]) => listed.has(id)))
      data.covers = still(data.covers)
      data.coverChanges = still(data.coverChanges)
      await this.checkCovers(data, videos, at, signal)
      await this.checkFollowers(data, feed.videos[0]?.id ?? feed.shorts[0]?.id, at, signal)
      if (signal.aborted || !this.watched.includes(channel)) return
      data.videos = videos
      data.samples = samples
      data.marks = marks
      data.renames = renames
      this.data.set(channel.id, data)
      channel.title = feed.title ?? channel.title
      channel.checkedAt = at
      channel.error = undefined

      const { broke, fresh } = pickAlerts(this.measured(data), data.broke, data.primed, this.settings.watchAlert, at)
      data.broke = broke
      if (feed.videos.length) data.primed.videos = true
      if (feed.shorts.length) data.primed.shorts = true
      // Bildirim yinelenmesin diye önce diske yazılır.
      this.persist()
      for (const video of fresh) this.deps.onBreakout(this.shown(video), channel.title)
    } catch (e) {
      if (signal.aborted) return
      channel.error = toFailure(e)
      channel.checkedAt = this.now()
    }
  }

  /** Takipçi sayısı akışta yoktur: günde en çok bir kez en yeni videonun sayfasından okunur. */
  private async checkFollowers(data: ChannelData, id: string | undefined, at: number, signal: AbortSignal): Promise<void> {
    if (!id || at - (data.followers?.at(-1)?.at ?? 0) < DAY || at - (data.followersTried ?? 0) < DAY) return
    data.followersTried = at
    try {
      const count = num((await this.inTurn(() => this.page(`https://www.youtube.com/watch?v=${id}`, signal))).info.channel_follower_count)
      if (count !== undefined) data.followers = [...(data.followers ?? []), { at, count }].slice(-FOLLOWERS_KEPT)
    } catch {
      // Ek bilgidir: kanal denetimini düşürmez, yarın yeniden denenir.
    }
  }

  /**
   * En yeni birkaç videonun kapağına yalnız HEAD isteği: sunucunun sürüm etiketi değişmişse kapak değişmiştir.
   * İlk görüş değişiklik değildir; okunamayan kapak eski kaydı korur.
   */
  private async checkCovers(data: ChannelData, videos: ResearchVideo[], at: number, signal: AbortSignal): Promise<void> {
    const { request } = this.deps
    if (!request) return
    const newest = [...videos].sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, COVER_CHECKS)
    for (const { id } of newest) {
      if (signal.aborted || !VIDEO_ID.test(id)) continue
      try {
        const { status, headers } = await request(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { method: 'HEAD', maxBytes: 100_000, signal })
        if (status !== 200) continue
        const header = (name: string) => [headers[name]].flat()[0]?.replace(/^W\//, '').slice(0, 150)
        const etag = header('etag')
        const modified = header('last-modified')
        const tag = etag ? `e:${etag}` : modified ? `m:${modified}` : undefined
        if (!tag) continue
        const [before, older] = data.covers[id]?.split('\n') ?? []
        // Farklı türden etiketler karşılaştırılamaz; bir kez eksik gelen başlık eski kaydı silmez.
        if (before === tag || (before && before[0] !== tag[0])) continue
        // Kapak denemesinde iki kapak dönüşümlü gelir: az önce görülene dönüş yeni değişiklik sayılmaz.
        if (before && older !== tag) data.coverChanges[id] = [...(data.coverChanges[id] ?? []), at].slice(-20)
        data.covers[id] = before ? `${tag}\n${before}` : tag
      } catch {
        // Kapak denetimi kanal denetimini düşürmez.
      }
    }
  }
}
