/** Ana süreç ile arayüz arasındaki tek sözleşme. İki taraf da yalnız buradaki tipleri kullanır. */

/** Sayı: kısa kenarın piksel üst sınırı (dikey videoda genişlik). */
export type Quality = 'best' | number
/** max: kaynaktaki en iyi görüntü, codec fark etmez. universal: H.264 + AAC MP4, her cihazda açılır. */
export type Compat = 'max' | 'universal'
export type AudioFormat = 'original' | 'mp3' | 'm4a' | 'opus' | 'wav'

export interface Preset {
  kind: 'video' | 'audio'
  quality: Quality
  compat: Compat
  audioFormat: AudioFormat
  subtitles: { enabled: boolean; langs: string[]; auto: boolean; embed: boolean }
  /** Boş dizi: özgün ses. Dolu: seçilen dublaj dilleri de dosyaya eklenir. */
  audioLangs: string[]
  embedMetadata: boolean
  embedThumbnail: boolean
  saveThumbnail: boolean
  sponsorBlock: boolean
}

export type Status =
  | 'analyzing'
  | 'choose' // liste ya da kanal bulundu, kullanıcı seçimi bekleniyor
  | 'queued'
  | 'downloading'
  | 'processing'
  | 'paused'
  | 'done'
  | 'error'

export type ErrorCode =
  /** Site "bot değilsin, doğrula" diyor: geçici; beklemek ya da hesap bağlamak çözer. */
  | 'bot_check'
  | 'login_required' | 'private' | 'geo' | 'unavailable' | 'network' | 'disk_full' | 'no_video'
  /** Tek tek gönderisi inen ama profilinin tamamı inmeyen site (X, Instagram, Facebook). */
  | 'profile'
  /** Takibe liste ya da kanal yerine tek video verildi. */
  | 'not_a_list'
  /** Dosya silinmiş ya da taşınmış; öğe aynı anda missing olur. */
  | 'file_missing'
  | 'unsupported' | 'rate_limited' | 'drm' | 'not_started' | 'engine_missing' | 'file_access' | 'unknown'

/** Video indi ama istenen bu ek alınamadı. */
export type Warning = 'subtitles' | 'thumbnail' | 'sponsorblock' | 'metadata'

export interface Clip { start: number; end: number }

export interface MediaInfo {
  width?: number; height?: number; fps?: number; hdr?: boolean
  vcodec?: string; acodec?: string; container?: string
}

export interface Download {
  id: string
  url: string
  /** youtube, instagram, x, tiktok, facebook, vimeo, twitch, reddit... Bilinmiyorsa alan adı. */
  site: string
  title: string
  author?: string
  duration?: number
  /** Doğrudan <img src> olarak kullanılabilir (vf-thumb:// ya da data:). */
  thumb?: string
  status: Status
  preset: Preset
  clip?: Clip
  /** 0-1. Bilinmiyorsa null. */
  progress: number | null
  bytesDone?: number
  bytesTotal?: number
  speed?: number
  eta?: number
  /** İnen dosyanın gerçekte ölçülen özellikleri. */
  media?: MediaInfo
  filePath?: string
  /** Dosya diskten silinmişse true. */
  missing?: boolean
  folder: string
  error?: { code: ErrorCode; detail: string }
  warnings?: Warning[]
  /** status 'choose' iken dolu. */
  collection?: { title: string; count: number; kind: 'playlist' | 'channel'; audioOnly?: boolean }
  /** Tek video olarak eklendi ama bağlantı bir listenin de parçası. */
  listUrl?: string
  subscriptionId?: string
  /** Site zorlandığı için iş bu zamana (ms) kadar bilerek bekletiliyor; arayüz nedenini söyler. */
  heldUntil?: number
  group?: Group
  /** Gruptaki sıra, 1'den başlar. */
  groupIndex?: number
  createdAt: number
  finishedAt?: number
}

/** Kanal sekmeleri. Oynatma listeleri sekmesinin girdileri video değil, listedir. */
export type Section = 'videos' | 'shorts' | 'streams' | 'playlists'

export interface VideoOption { height: number; fps: number; hdr: boolean; codec: string; bytes?: number }
export interface LangOption { code: string; name: string; auto?: boolean }

export interface VideoAnalysis {
  type: 'video'
  url: string; site: string; title: string; author?: string; duration?: number; thumb?: string
  isLive: boolean
  /** Yükseklik + fps + hdr başına en iyi seçenek, büyükten küçüğe. */
  videoOptions: VideoOption[]
  audioBytes?: number
  subtitles: LangOption[]
  audioTracks: LangOption[]
  listUrl?: string
}
export interface CollectionEntry { id: string; url: string; title: string; duration?: number; thumb?: string; author?: string; alreadyDownloaded: boolean
  section?: Section
  /** Sitenin bildirdiği izlenme ve tarih (ms); bilinmiyorsa yok. */
  views?: number; publishedAt?: number
  /** section 'playlists': listedeki video sayısı, biliniyorsa. */
  count?: number
}
export interface CollectionAnalysis {
  type: 'collection'
  url: string; site: string; title: string; author?: string; kind: 'playlist' | 'channel'
  entries: CollectionEntry[]
  /** Yalnız kanallarda: var olan sekmeler, gösterim sırasıyla. */
  sections?: Section[]
  /** Site hata verdiği için alınamayan sekmeler. Videolar alınamazsa inceleme bütünüyle hata verir. */
  failedSections?: Section[]
  /** Yalnız ses sunan site (SoundCloud, Bandcamp): arayüz ses olarak önerir. */
  audioOnly?: boolean
}

/** Bir listeden toplu indirme. */
export interface CollectionChoice {
  /** null: sections içindeki tüm girdiler; sections da yoksa listenin tamamı. */
  entryIds: string[] | null
  sections?: Section[]
  preset?: Preset
  folder?: string
  /** Dosya adının başına liste sırası: "01 Başlık". */
  numbered?: boolean
  /** Ses listesi: liste adı albüm, sıra parça numarası olarak yazılır ve .m3u8 çalma listesi oluşturulur. */
  asAlbum?: boolean
}

/** Aynı listeden gelen indirmeler arayüzde tek grup olarak gösterilir. */
export interface Group { id: string; title: string; kind: 'playlist' | 'channel'; url: string; folder: string; total: number }
export type Analysis = VideoAnalysis | CollectionAnalysis

/** Reddedilen API çağrıları atmaz; hata kodunu taşır. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: ErrorCode; detail: string } }

export interface AddRequest {
  /** Bir ya da çok bağlantı içeren serbest metin. */
  text: string
  preset?: Preset
  clip?: Clip
  folder?: string
  /** true ise daha önce inmiş bağlantı yeniden eklenir. */
  allowDuplicate?: boolean
}
export interface AddResult { added: string[]; duplicates: { url: string; existingId: string }[]; invalid: number }

export interface Subscription {
  id: string; url: string; site: string; title: string; thumb?: string
  preset: Preset; folder: string; enabled: boolean
  kind: 'playlist' | 'channel'
  /** Kanalda izlenen sekmeler; listede yok. */
  sections?: Section[]
  lastCheckedAt?: number; downloadedCount: number; checking: boolean
  error?: { code: ErrorCode; detail: string }
}

export type SiteId = 'youtube' | 'instagram' | 'x' | 'tiktok' | 'facebook' | 'vimeo' | 'reddit' | 'twitch'
export interface Account { site: SiteId; connected: boolean }

/** Kısayol durumu; paketli olmayan çalışmada null. */
export interface Shortcuts { startMenu: boolean; desktop: boolean }

export interface Settings {
  language: 'tr' | 'en'
  theme: 'system' | 'dark' | 'light'
  folder: string
  subfolderPerSite: boolean
  subfolderPerCollection: boolean
  preset: Preset
  concurrent: number // 1-8
  speedLimitKBps: number // 0: sınırsız
  proxy: string // boş: kapalı
  watchClipboard: boolean
  /** Pano izlerken bulunan bağlantı sorulmadan indirilir. */
  autoDownloadClipboard: boolean
  notifications: boolean
  closeToTray: boolean
  launchAtLogin: boolean
  preventSleep: boolean
  subscriptionIntervalMin: number // 15-1440
  autoUpdateEngine: boolean
  /** Uygulamanın yeni sürümü arka planda indirilir; kurulum her zaman kullanıcının tıklamasıyla başlar. */
  autoUpdateApp: boolean
  /** Uygulama içi giriş çalışmazsa oturum buradan okunur. */
  cookieSource: 'none' | 'firefox' | 'file'
  cookieFile: string
}

export interface EngineStatus {
  ready: boolean
  ytdlp?: string; ffmpeg?: string; deno?: string
  updating: boolean
  error?: string
}

/** Uygulamanın kendi güncellemesi (GitHub sürümleri). Kurulumla gelmeyen çalışmada (geliştirme, klasörden) null. */
export interface AppUpdate {
  /** available: yeni sürüm var, indirilmedi. ready: indirildi ve özeti doğrulandı, kurulabilir. */
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'
  version?: string
  /** Sürüm notları, düz metin. */
  notes?: string
  progress?: number // 0-1
  checkedAt?: number
  error?: ErrorCode
}

export type DiagnosticId = 'engine' | 'folder' | 'disk' | 'internet' | 'youtube' | 'proxy' | 'update'
/** detail: kullanıcıya gösterilecek kısa ölçüm ("212 GB boş", "2026.12.12"); cümleyi arayüz kurar. */
export interface Diagnostic { id: DiagnosticId; status: 'ok' | 'warn' | 'fail'; detail?: string; code?: ErrorCode }

export interface Snapshot {
  downloads: Download[]; subscriptions: Subscription[]; accounts: Account[]
  settings: Settings; engine: EngineStatus; appVersion: string; maximized: boolean
  shortcuts: Shortcuts | null
  update: AppUpdate | null
  /** Paketli uygulamanın ilk açılışı: arayüz kısayolu bir kez, sessizce önerir. */
  firstRun: boolean
}

export type AppEvent =
  | { type: 'download'; item: Download }
  | { type: 'download-removed'; ids: string[] }
  | { type: 'subscription'; item: Subscription }
  | { type: 'subscription-removed'; id: string }
  | { type: 'accounts'; accounts: Account[] }
  | { type: 'settings'; settings: Settings }
  | { type: 'engine'; engine: EngineStatus }
  | { type: 'shortcuts'; shortcuts: Shortcuts }
  | { type: 'update'; update: AppUpdate }
  | { type: 'diagnostic'; result: Diagnostic }
  /** Liste ilk geldiğinde adı, süresi ya da kapağı eksik olan girdiler (SoundCloud) sonradan tamamlanır. */
  | { type: 'collection-entries'; url: string; entries: CollectionEntry[] }
  /** Arayüz dışından (site penceresi, pano) eklenen bağlantı zaten listede. */
  | { type: 'duplicate'; url: string; existingId: string }
  | { type: 'clipboard-link'; url: string; site: string }
  /** Tepsi menüsü ya da yakalama penceresi arayüzde bir görünüm açtırır. */
  | { type: 'window'; maximized: boolean }
  | { type: 'navigate'; view: 'downloads' | 'subscriptions' | 'settings' }

export interface VideoflyApi {
  snapshot(): Promise<Snapshot>
  onEvent(cb: (e: AppEvent) => void): () => void

  analyze(url: string): Promise<Result<Analysis>>
  /** Bağlantı olmayan metin için YouTube araması. */
  search(query: string): Promise<Result<CollectionEntry[]>>

  add(req: AddRequest): Promise<AddResult>
  /** 'choose' durumundaki öğenin içeriği. retryFailed: alınamayan sekmeler yeniden sorgulanır. */
  collection(id: string, retryFailed?: boolean): Promise<Result<CollectionAnalysis>>
  /** 'choose' satırı kaldırılır, yerine video satırları gelir. */
  chooseEntries(id: string, choice: CollectionChoice): Promise<Result<AddResult>>
  pause(ids: string[]): Promise<void>
  resume(ids: string[]): Promise<void>
  retry(ids: string[]): Promise<void>
  remove(ids: string[], deleteFiles: boolean): Promise<void>
  /** Yalnız kullanıcı isteyince; var olan kısayol yenilenir. */
  createShortcut(where: keyof Shortcuts): Promise<Result<null>>
  openFile(id: string): Promise<Result<null>>
  showInFolder(id: string): Promise<Result<null>>
  /** Sürükle-bırak ile dosyayı başka uygulamaya taşımayı başlatır. */
  startDrag(id: string): void

  subscribe(req: { url: string; preset?: Preset; folder?: string; downloadLatest: number; sections?: Section[] }): Promise<Result<Subscription>>
  updateSubscription(id: string, patch: Partial<Pick<Subscription, 'enabled' | 'preset' | 'folder' | 'sections'>>): Promise<void>
  unsubscribe(id: string): Promise<void>
  checkSubscriptions(id?: string): Promise<void>

  /** Siteyi uygulama içi pencerede açar: giriş yapılır, gezilir, açık sayfadaki video indirilebilir. */
  openSite(site: SiteId): Promise<void>
  disconnectAccount(site: SiteId): Promise<void>

  updateSettings(patch: Partial<Settings>): Promise<Settings>
  pickFolder(): Promise<string | null>
  pickCookieFile(): Promise<string | null>
  exportData(kind: 'links' | 'backup'): Promise<Result<string | null>>
  importData(): Promise<Result<AddResult | null>>
  updateEngine(): Promise<Result<EngineStatus>>
  /** Elle denetim; yeni sürüm varsa indirmeyi de başlatır. İlerleme 'update' olayıyla gelir. */
  checkAppUpdate(): Promise<Result<AppUpdate>>
  /** Yalnız 'ready' iken: uygulama kapanır, sessizce kurulur ve yeniden açılır. */
  installAppUpdate(): Promise<Result<null>>
  /** Her sonuç bittikçe 'diagnostic' olayıyla da gelir. */
  diagnose(): Promise<Diagnostic[]>
  /** Tanılama ve temizlenmiş günlükleri tek metin dosyasına kaydeder; hiçbir yere göndermez. Vazgeçilirse null. */
  saveReport(): Promise<Result<string | null>>
  /** Aynı raporun panoya kopyalanan hâli. */
  copyReport(): Promise<Result<null>>
  clearLogs(): Promise<Result<null>>
  openLogs(): Promise<void>
  openExternal(url: string): Promise<void>
  readClipboard(): Promise<string>
  copyText(text: string): Promise<void>
  window(action: 'minimize' | 'maximize' | 'close'): Promise<void>
}

export const DEFAULT_PRESET: Preset = {
  kind: 'video', quality: 'best', compat: 'max', audioFormat: 'original',
  subtitles: { enabled: false, langs: ['tr', 'en'], auto: false, embed: true },
  audioLangs: [], embedMetadata: true, embedThumbnail: true, saveThumbnail: false, sponsorBlock: false
}
