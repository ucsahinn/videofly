/** Ana süreç ile arayüz arasındaki tek sözleşme. İki taraf da yalnız buradaki tipleri kullanır. */

/** Sayı: kısa kenarın piksel üst sınırı (dikey videoda genişlik). */
export type Quality = 'best' | number
/** max: kaynaktaki en iyi görüntü, codec fark etmez. universal: H.264 + AAC MP4, her cihazda açılır. */
export type Compat = 'max' | 'universal'
export type AudioFormat = 'original' | 'mp3' | 'm4a' | 'opus' | 'wav' | 'flac'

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
  /** mkv: görüntü yeniden kodlanmadan MKV'ye konur. Yoksa auto. */
  container?: 'auto' | 'mkv'
  /** Canlı yayın, site izin veriyorsa baştan kaydedilir. */
  liveFromStart?: boolean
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
  /** Kullanıcının verdiği saat (ms): o ana kadar sırada bekler. Saati gelince ya da kullanıcı hemen başlatınca kalkar. */
  startAt?: number
  /** Kullanıcının verdiği dosya adı, uzantısız; yoksa Settings.fileName geçerlidir. */
  fileTitle?: string
  /** İndirme bitince bir düzenleme yapılacak ("Dikey kes"); düzenleme sonuçlanınca kalkar. */
  editPending?: boolean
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
  /** Liste yarım kaldı (site isteği kesti ya da üst sınır): yalnız gelenler var. */
  partial?: boolean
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

/** İnmiş dosyadan yeni bir dosya üretir; özgün dosyaya dokunulmaz. */
export interface EditRequest {
  /** Biten indirmenin kimliği. */
  id: string
  clip?: Clip
  /** 9:16 (1080x1920). blur: tam görüntü, arkada bulanık dolgu. crop: ortadan (position 0-1, soldan sağa) kırpma. */
  vertical?: { mode: 'blur' | 'crop'; position: number; /** Yoksa 9:16. 1:1 1080x1080, 4:5 1080x1350. */ shape?: '9:16' | '1:1' | '4:5' }
  /** Açılışta ilk 4 saniye üstte duran yazı; en çok 80 karakter. */
  headline?: string
  /** Kullanıcının düzelttiği sözcükler: verilirse döküm yapılmaz. Zamanlar kaynak dosyanın saniyesi. */
  words?: CaptionWord[]
  captionLook?: { size: 's' | 'm' | 'l'; place: 'bottom' | 'middle' | 'top' }
  /** Dosyanın içindeki ya da yanındaki altyazıyı görüntüye işler. */
  burnSubtitles?: boolean
  /** Altyazı yoksa konuşmadan, uygulamayla gelen whisper.cpp ile bilgisayarda çıkarılır. burnSubtitles ile birlikte anlamlıdır. */
  transcribe?: boolean
  /** lines: satır satır (varsayılan). words: konuşulan sözcük vurgulanır; yalnız konuşmadan çıkarılan altyazıda, diğerlerinde lines gibi davranır. box: konuşulan sözcüğün arkası dolu kutu. single: ekranda tek sözcük. İkisi de words kurallarına uyar. */
  captionStyle?: CaptionStyle
  /** Uzun sessizlikleri atar. */
  cutSilence?: boolean
  /** cutSilence için en kısa sessizlik, 0,3-3 saniye; yoksa bugünkü değer. */
  silenceGap?: number
  /** Videodan çıkarılacak bölümler (düzeltme ekranında silinen cümleler); kaynak dosyanın saniyesi. */
  drop?: Clip[]
  /** clip yerine: korunacak parçalar, yeni dosyadaki sırasıyla (1-50, üst üste binebilir); kaynak dosyanın saniyesi. */
  parts?: Clip[]
  /** Parçalar birleşmez, her biri ayrı dosya olur; filePath klasördür. Yalnız parts ile. */
  separate?: boolean
  /** Yeniden kodlamadan keser: hızlı, kalite aynı; başlangıç önceki anahtar kareye kayar. Yalnız clip ya da parts ve output mp4 ile; başka işlemle birlikte istenemez. */
  lossless?: boolean
  /** Arka plandaki sürekli uğultuyu azaltır. */
  denoise?: boolean
  /** Ses düzeyini -14 LUFS'a getirir. */
  loudness?: boolean
  /** mp3 dışındakiler H.264 + AAC MP4; gif en çok 15 saniye, 480 piksel, sessiz. */
  output: 'mp4' | 'mp3' | 'gif'
}
/** Zaman çizgisi için dosyadan okunanlar. Parçalar ayrı istenir: ses hızlı, sahneler yavaştır. */
export interface MediaTracks {
  /** peaks: eşit aralıklı en yüksek ses, 0-1, en çok 1200 nokta. silences: kesim işinin bulacağı sessizlikler, pay düşülmeden. */
  sound: { peaks: number[]; silences: Clip[] }
  /** Tek görselde yan yana kareler; i. kare (i + 0,5) * duration / count anındandır. */
  strip: { image: string; count: number; width: number; height: number }
  /** Görüntünün birden değiştiği anlar, artan; en çok 500. */
  scenes: { at: number[] }
}
export type MediaPart = keyof MediaTracks
export interface CaptionWord { start: number; end: number; text: string }
export type CaptionStyle = 'lines' | 'words' | 'box' | 'single'
export type EditSteps = Omit<EditRequest, 'id' | 'clip' | 'words' | 'drop' | 'parts' | 'separate' | 'lossless'>
export interface EditJob {
  id: string; downloadId: string; title: string
  status: 'running' | 'done' | 'error' | 'cancelled'
  /** 0-1; bilinmiyorsa null. */
  progress: number | null
  filePath?: string
  error?: { code: ErrorCode; detail: string }
}

/** Reddedilen API çağrıları atmaz; hata kodunu taşır. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: ErrorCode; detail: string } }

export interface AddRequest {
  /** Bir ya da çok bağlantı içeren serbest metin. */
  text: string
  preset?: Preset
  clip?: Clip
  folder?: string
  /** En az 1 dakika, en çok 30 gün sonrası (ms); geçersizse yok sayılır. Uygulama kapalıyken saati geçen, açılışta başlar. */
  startAt?: number
  /** Yalnız tek bağlantıda; en çok 150 karakter, dosya adına çevrilir. */
  fileTitle?: string
  /** true ise daha önce inmiş bağlantı yeniden eklenir. */
  allowDuplicate?: boolean
  /** İndirme bitince kendiliğinden uygulanacak düzenleme ("Dikey kes"). Altyazı bulunamazsa onsuz yapılır. */
  then?: EditSteps
}
export interface AddResult { added: string[]; duplicates: { url: string; existingId: string }[]; invalid: number
  /** Daha önce inmiş, listeden kaldırılmış bağlantılar: eklenmedi; kullanıcı isterse allowDuplicate ile eklenir. */
  seen?: { url: string; title: string; at: number }[]
}
/** İndirmeler ve düzenlemeler bitince yapılacak iş; uygulama kapanınca none olur. at: geri sayımın bittiği an (ms). */
export interface AfterQueue { action: 'none' | 'sleep' | 'shutdown'; at?: number }
/** pausedSubscriptions: yedekte açık olan, burada kapalı eklenen takipler; kullanıcı onaylarsa açılır. */
export interface ImportResult extends AddResult { pausedSubscriptions: string[] }

/** Takipte hangi yeni videoların ineceği. Sözcükler virgülle ayrılır, harf büyüklüğü önemsizdir. */
export interface SubscriptionFilter {
  /** En az biri başlıkta geçmeli. */
  include?: string
  /** Hiçbiri başlıkta geçmemeli. */
  exclude?: string
  /** Süresi bilinmeyen video süre sınırına takılmaz. */
  minSeconds?: number
  maxSeconds?: number
}
export interface Subscription {
  id: string; url: string; site: string; title: string; thumb?: string
  preset: Preset; folder: string; enabled: boolean
  kind: 'playlist' | 'channel'
  /** Kanalda izlenen sekmeler; listede yok. */
  sections?: Section[]
  lastCheckedAt?: number; downloadedCount: number; checking: boolean
  filter?: SubscriptionFilter
  /** Süzgeç yüzünden indirilmeyen video sayısı: sessizce atlanmış olmasın. */
  skippedCount?: number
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
  /** Dosya adı: başlık; kanal - başlık; tarih başlık; tarih kanal - başlık. Bilinmeyen parça atlanır. */
  fileName: 'title' | 'channel' | 'date' | 'date-channel'
  /** İnen bağlantılar listeden kaldırılınca da hatırlanır. */
  keepHistory: boolean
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
  /** İzlenen kanallarda hangi video haber verilsin. */
  watchAlert: WatchAlert
  /** Uygulama içi giriş çalışmazsa oturum buradan okunur. */
  cookieSource: 'none' | 'firefox' | 'file'
  cookieFile: string
}

/** Verilen ölçütlerin hepsi tutmalı. */
export interface WatchAlert {
  /** Kanalın olağanının en az kaç katı: 1,5-20. */
  multiple: number
  /** Saatte en az bu kadar izlenme; 0: bakılmaz. Hızı bilinmeyen video haber verilmez. */
  perHour: number
  /** Virgülle ayrılmış sözcükler; en az biri başlıkta geçmeli. Boş: bakılmaz. */
  words: string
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

/** Araştırma: listedeki video ve kanalının ortancasına göre durumu. */
export interface ResearchVideo {
  id: string; url: string; title: string; thumb?: string; duration?: number; author?: string; channelUrl?: string
  short?: boolean
  views?: number
  publishedAt?: number
  /** İzlenme ve tarih kanal akışından (RSS), kesin. Yoksa liste cevabından: izlenme yuvarlanmış, tarih "2 ay önce" kadar kaba. */
  exact?: boolean
  /** Yakın tarihli komşularının ortancasının kaç katı izlendiği; yeterli komşu yoksa yok. */
  multiple?: number
  /** Yalnız izlenen kanallarda: son 48 saatin kayıtlarından ölçülen saatlik izlenme. */
  perHour?: number
  /** Yalnız izlenen kanallarda: son saatlerdeki hızı bir öncekinin en az 1,5 katı. */
  speeding?: boolean
  /** Yalnız izlenen kanallarda: yayından hours saat sonraki izlenmeyle, kanalın önceki videoları arasındaki sırası (1 en çok). */
  ageRank?: { hours: number; rank: number; of: number }
  /** Yalnız izlenen kanallarda: izlemeye başladıktan sonra görülen başlık değişiklikleri, eskiden yeniye. */
  renames?: { at: number; from: string }[]
  /** Yalnız izlenen kanallarda: izlemeye başladıktan sonra kapağın değiştiği anlar. */
  coverChanges?: number[]
  /** Yalnız TikTok listesinde. */
  likes?: number; comments?: number; shares?: number; saves?: number; sound?: string
}
export interface ChannelResearch {
  type: 'channel'
  url: string; title: string
  /** Yoksa YouTube. TikTok hesabı izlenemez ve takipçisi bilinmez; videolarında beğeni, yorum, paylaşım, kaydetme ve ses vardır. */
  site?: 'tiktok'
  /** Rapor alınırken görülen abone sayısı; bilinmiyorsa yoktur. */
  followers?: number
  /** En yeni önce, en çok 60 video. */
  videos: ResearchVideo[]
  /** En yeni Shorts (en çok 15, akıştan); YouTube Shorts sekmesinde izlenme vermiyor. */
  shorts: ResearchVideo[]
  medianViews?: number
}
/** traffic: Google'ın kaba sayısı, olduğu gibi ("2000+"). */
export interface Trend { term: string; traffic?: string }
export interface TranscriptLine { start: number; text: string }
export interface Transcript { lang: string; auto: boolean; lines: TranscriptLine[] }
export interface ResearchComment { text: string; likes: number; author?: string; byOwner: boolean }
export interface VideoResearch {
  type: 'video'
  /** YouTube sayfayı eksik verdi (bot denetimi): beğeni, yorum, abone ve eğri bilinmiyor; yok demek değildir. */
  partial?: boolean
  url: string; title: string; author?: string; channelUrl?: string; thumb?: string
  /** Kapağın kaynaktaki tam boy adresi. */
  thumbUrl?: string
  duration?: number; publishedAt?: number
  views?: number; likes?: number; comments?: number; followers?: number
  tags: string[]; description: string
  chapters: { start: number; title: string }[]
  /** "En çok tekrar izlenen" eğrisi, 0-1; YouTube vermiyorsa boş. */
  heatmap: { start: number; end: number; value: number }[]
  /** Kanalının yakın tarihli videolarının ortancasına göre; channelMedian o ortancadır. Kanal okunamadıysa yok. */
  multiple?: number
  channelMedian?: number
}
export interface KeywordResearch {
  type: 'keyword'
  term: string
  videos: ResearchVideo[]
  /** YouTube arama kutusunun önerileri; alınamazsa boş. */
  suggestions: string[]
}
/** Bir konunun dallarından toplanan kanallar; yalnız bu aramalarda görülen videolara dayanır. */
export interface NicheChannel {
  url: string; title: string
  followers?: number
  /** Aramalarda görülen videoları, çok izlenenden aza. */
  videos: ResearchVideo[]
  medianViews: number
}
export interface NicheResearch {
  term: string
  /** Aranan dallar; medianViews ilk sonuçların ortancası, recent son 30 günde yüklenenlerin sayısı (tarihi bilinenlerden). */
  branches: { term: string; medianViews?: number; recent?: number; results: number }[]
  channels: NicheChannel[]
  /** İstenen dalların bir kısmı okunamadı. */
  partial: boolean
}
/** Google Trends'in YouTube araması için göreli ilgisi: 100 dönemin en yüksek noktasıdır, arama sayısı değildir. */
/** Kanalların son videolarından, kendi ortancasının en az iki katı izlenenler; katı büyük olan önce. */
export interface NicheOutliers {
  channels: { url: string; title: string; medianViews?: number; /** Son 90 gündeki haftalık video sayısı. */ perWeek?: number }[]
  videos: ResearchVideo[]
  /** YouTube durdurdu ya da bazı kanallar okunamadı. */
  partial: boolean
}
export interface VideoDetail { url: string; title: string; author?: string; publishedAt?: number; views?: number; tags: string[]; description: string }
export type InterestPeriod = '7d' | '1m' | '3m' | '12m' | '5y'
export interface KeywordInterest { geo: string; points: { at: number; value: number }[]; related: string[]; /** Google'ın ayrı verdiği yükselen aramalar; related bunları da içerir. */ rising?: string[] }
export type Research = ChannelResearch | VideoResearch | KeywordResearch

/** İndirmeden izlenen kanal. */
/** Kaydedilen video: araştırmada görülen hâliyle ve kullanıcının notuyla. */
export interface Idea {
  /** Video kimliği. */
  id: string
  url: string; title: string; thumb?: string; author?: string; channelUrl?: string
  views?: number; multiple?: number; publishedAt?: number
  savedAt: number
  note: string
  stage?: IdeaStage
  /** En çok 10. */
  tags?: string[]
}
export type IdeaStage = 'idea' | 'writing' | 'filmed' | 'published'
/** Kaydedilen kanal. İzlenmez: sayılar kaydedildiği andaki hâlidir ve kendiliğinden yenilenmez. */
export interface SavedChannel {
  /** Kanal kimliği (UC…) ya da küçük harfli @ad. */
  id: string
  url: string; title: string; thumb?: string
  /** Görselin alındığı video. */
  coverId?: string
  followers?: number; medianViews?: number
  savedAt: number
  note: string
  /** En çok 10. */
  tags?: string[]
}
export type ChannelSave = Pick<SavedChannel, 'url' | 'title' | 'coverId' | 'followers' | 'medianViews'>
/** Sözcüğün arama kutusundaki harf ve soru dalları. */
export interface KeywordIdea { term: string; group: 'letter' | 'question' }
/** Videonun arama sırası geçmişi; position null: o gün ilk 50 sonuçta yoktu. */
export interface RankTrack {
  /** Video kimliği. */
  id: string
  url: string; title: string
  /** Günde bir kendiliğinden denetlenir. */
  daily: boolean
  terms: { term: string; points: { at: number; position: number | null }[] }[]
}
/** İnmiş dosyanın altyazısında bulunan satır. */
export interface SubtitleHit { downloadId: string; title: string; start: number; text: string }
export interface WatchedChannel {
  id: string; url: string; title: string; thumb?: string
  addedAt: number; checkedAt?: number; checking: boolean
  medianViews?: number
  /** Son denetimdeki en yeni videolar ve Shorts (en çok 15 + 15), yeniden eskiye. */
  videos: ResearchVideo[]
  /** İzlemeye başlandıktan sonra günde en çok bir kez ölçülen takipçi sayısı (YouTube yuvarlar). */
  followers?: { at: number; count: number }[]
  error?: { code: ErrorCode; detail: string }
}

export interface Snapshot {
  downloads: Download[]; subscriptions: Subscription[]; accounts: Account[]
  ideas: Idea[]
  savedChannels: SavedChannel[]
  watched: WatchedChannel[]
  settings: Settings; engine: EngineStatus; appVersion: string; maximized: boolean
  shortcuts: Shortcuts | null
  update: AppUpdate | null
  /** Paketli uygulamanın ilk açılışı: arayüz kısayolu bir kez, sessizce önerir. */
  firstRun: boolean
  after?: AfterQueue
}

export type AppEvent =
  | { type: 'download'; item: Download }
  | { type: 'download-removed'; ids: string[] }
  | { type: 'subscription'; item: Subscription }
  | { type: 'subscription-removed'; id: string }
  | { type: 'watched'; item: WatchedChannel }
  | { type: 'watched-removed'; id: string }
  | { type: 'edit'; job: EditJob }
  | { type: 'idea'; item: Idea }
  | { type: 'idea-removed'; id: string }
  | { type: 'saved-channel'; item: SavedChannel }
  | { type: 'saved-channel-removed'; id: string }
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
  /** Başka görünümde ve boş listede de görünmeli: geri sayımın vazgeçme düğmesi buradadır. */
  | { type: 'after-queue'; after: AfterQueue }
  /** Arayüz dışından (pano, site penceresi) gelen bağlantı daha önce inmiş ve listeden kaldırılmış; eklenmedi. */
  | { type: 'seen'; url: string; title: string; at: number }
  | { type: 'window'; maximized: boolean }
  | { type: 'navigate'; view: 'downloads' | 'subscriptions' | 'research' | 'settings' }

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
  /** Bekleyen indirmeleri verilen sıraya koyar: ids, before'dan önceye (null: sona) taşınır. */
  reorder(ids: string[], before: string | null): Promise<void>
  /** İş yoksa 'unavailable'. Geri sayım 60 saniyedir ve 'none' ile durur. */
  setAfterQueue(action: AfterQueue['action']): Promise<Result<AfterQueue>>
  clearHistory(): Promise<number>
  pause(ids: string[]): Promise<void>
  /** Saati değiştirir; null hemen başlatır. Yalnız henüz başlamamış öğede. */
  schedule(ids: string[], startAt: number | null): Promise<void>
  resume(ids: string[]): Promise<void>
  retry(ids: string[]): Promise<void>
  remove(ids: string[], deleteFiles: boolean): Promise<void>
  /** Yalnız kullanıcı isteyince; var olan kısayol yenilenir. */
  createShortcut(where: keyof Shortcuts): Promise<Result<null>>
  openFile(id: string): Promise<Result<null>>
  showInFolder(id: string): Promise<Result<null>>
  /** Dosyada işlenebilecek altyazı var mı, süresi ve bölümleri. */
  editInfo(id: string): Promise<Result<{ duration: number; hasAudio: boolean; hasSubtitles: boolean; chapters: { start: number; end: number; title: string }[] }>>
  /** Yeni istek aynı parçanın süren isteğini durdurur. gap: sessizlik eşiği (EditRequest.silenceGap), yalnız sound. */
  mediaTrack<P extends MediaPart>(id: string, part: P, gap?: number): Promise<Result<MediaTracks[P]>>
  /** Süren mediaTrack işlerini durdurur (pencere kapanınca). */
  cancelTracks(): Promise<void>
  /** <video src>: vf-media adresi; uygulamanın oynatamadığı dosyada null. */
  mediaUrl(id: string): Promise<Result<string | null>>
  /** İşi başlatır (aynı anda bir iş, fazlası sırada); ilerleme 'edit' olayıyla gelir. */
  edit(req: EditRequest): Promise<Result<EditJob>>
  /** Her bölüm ayrı dosya olur; filePath oluşan klasördür. */
  splitChapters(id: string, output: 'mp4' | 'mp3'): Promise<Result<EditJob>>
  cancelEdit(jobId: string): Promise<void>
  /** Bitmiş indirmenin konuşmasını yanına SRT dosyası olarak yazar; ilerleme 'edit' olayıyla gelir. Var olan dosyanın üstüne yazmaz. */
  transcribe(id: string): Promise<Result<EditJob>>
  /** Dosya yazmadan döküm çıkarır; iş bitince sözcükler captionWords ile alınır (son 5 iş bellekte). */
  captionDraft(id: string, clip?: Clip): Promise<Result<EditJob>>
  captionWords(jobId: string): Promise<Result<CaptionWord[]>>
  /** Aynı video yeniden kaydedilirse not korunur, sayılar yenilenir. En çok 500. */
  saveIdea(video: Omit<Idea, 'savedAt' | 'note'>): Promise<Result<Idea>>
  noteIdea(id: string, note: string): Promise<void>
  removeIdea(id: string): Promise<void>
  /** Silmeyi geri alır: kayıt anı, not, aşama ve etiket korunur. */
  restoreIdea(idea: Idea): Promise<Result<Idea>>
  /** tags tümünün yerine geçer; stage null kaldırır. */
  updateIdea(id: string, patch: { stage?: IdeaStage | null; tags?: string[] }): Promise<Result<Idea>>
  /** Yalnız YouTube kanalı; ağ isteği yapmaz, izlemeye almaz. Kayıtlıysa eski kayıt olduğu gibi döner. En çok 500. */
  saveChannel(channel: ChannelSave): Promise<Result<SavedChannel>>
  noteSavedChannel(id: string, note: string): Promise<void>
  /** tags tümünün yerine geçer. */
  updateSavedChannel(id: string, patch: { tags?: string[] }): Promise<Result<SavedChannel>>
  removeSavedChannel(id: string): Promise<void>
  /** Silmeyi geri alır: kayıt anı, not ve etiket korunur. */
  restoreSavedChannel(channel: SavedChannel): Promise<Result<SavedChannel>>
  /** Biten indirmelerin yan ve gömülü altyazılarında arar; en çok 200 satır. */
  searchSubtitles(query: string): Promise<Result<SubtitleHit[]>>
  showEdit(jobId: string): Promise<Result<null>>
  /** Sürükle-bırak ile dosyayı başka uygulamaya taşımayı başlatır. */
  startDrag(id: string): void

  subscribe(req: { url: string; preset?: Preset; folder?: string; downloadLatest: number; sections?: Section[]; filter?: SubscriptionFilter }): Promise<Result<Subscription>>
  updateSubscription(id: string, patch: Partial<Pick<Subscription, 'enabled' | 'preset' | 'folder' | 'sections'>> & { filter?: SubscriptionFilter | null }): Promise<void>
  unsubscribe(id: string): Promise<void>
  checkSubscriptions(id?: string): Promise<void>

  /**
   * YouTube kanalı, videosu ya da sözcük. Yeni istek öncekini durdurur; boş metin yalnız durdurur
   * (durdurulan istek 'unknown' / 'aborted' ile döner).
   */
  research(text: string): Promise<Result<Research>>
  /** Google Trends'in ülkedeki günlük yükselen aramaları (tr: TR, en: US). */
  trends(): Promise<Result<Trend[]>>
  /** Videonun özgün dildeki dökümü; elle yazılmış altyazı otomatiğe yeğlenir. Altyazı yoksa null. */
  /** Konuyu arama önerileriyle dallandırıp arar; yeni istek öncekini iptal eder. */
  researchNiche(term: string): Promise<Result<NicheResearch>>
  /** geo: iki harfli ülke ya da boş (dünya). Google vermezse null. */
  /** period yoksa 12m. */
  keywordInterest(term: string, geo: string, period?: InterestPeriod): Promise<Result<KeywordInterest | null>>
  /** 2-5 sözcüğün birbirine göre ilgisi; values, terms sırasıyla 0-100. null: Google vermedi. */
  compareInterest(terms: string[], geo: string, period?: InterestPeriod): Promise<Result<{ at: number; values: number[] }[] | null>>
  /** En çok 12 YouTube kanalının son 30 videosu, kanal başına bir istek. Yeni istek öncekini, boş dizi süreni durdurur. */
  nicheOutliers(channels: string[]): Promise<Result<NicheOutliers>>
  /** En çok 10 YouTube videosunun etiketleri ve açıklaması, video başına bir istek; durdurma nicheOutliers gibi. */
  videoDetails(urls: string[]): Promise<Result<{ videos: VideoDetail[]; partial: boolean }>>
  /** Sözcüğün harf ve soru dalları, yinelenmeden; yaklaşık 35 kısa istek. Yeni istek öncekini, boş metin süreni durdurur. */
  expandKeyword(term: string): Promise<Result<KeywordIdea[]>>
  /** Sırasına bakılmış videolar; her searchRank sonucu buraya da yazılır. */
  rankTracks(): Promise<Result<RankTrack[]>>
  /** Günlük denetimi açar ya da kapatır; en çok 5 video. Video önce bir kez aranmış olmalı. */
  trackRank(id: string, daily: boolean): Promise<Result<RankTrack>>
  removeRank(id: string): Promise<void>
  /** Videonun her sözcükte ilk 50 sonuçtaki sırası; yoksa null. En çok 5 sözcük. */
  searchRank(url: string, terms: string[], title?: string): Promise<Result<{ term: string; position: number | null }[]>>
  /** YouTube oturumsuz izleyiciye bu videoda reklam gösteriyor mu; anlaşılamazsa null. Kanalın kazandığını kanıtlamaz. */
  showsAds(url: string): Promise<Result<boolean | null>>
  /** İzlenen kanaldaki videonun kayıtlı izlenmeleri, eskiden yeniye. */
  viewHistory(videoId: string): Promise<Result<{ at: number; views: number }[]>>
  /** Bitmiş indirmeden tek kare; en çok 1920 piksel, data:image/jpeg. */
  videoFrame(id: string, at: number): Promise<Result<string>>
  /** Uygulamada çizilen kapağı kaydeder: yalnız data:image/png ya da jpeg, en çok 20 MB. */
  saveImage(name: string, dataUrl: string): Promise<Result<string | null>>
  researchTranscript(url: string): Promise<Result<Transcript | null>>
  /** En beğenilen yorumlar, en çok 100. */
  researchComments(url: string): Promise<Result<ResearchComment[]>>
  /** Kaydetme penceresi açar; vazgeçilirse null. */
  saveText(name: string, text: string): Promise<Result<string | null>>
  watchChannel(url: string): Promise<Result<WatchedChannel>>
  unwatchChannel(id: string): Promise<void>
  /** id verilmezse izlenen kanalların tümü. */
  checkWatched(id?: string): Promise<void>

  /** Siteyi uygulama içi pencerede açar: giriş yapılır, gezilir, açık sayfadaki video indirilebilir. */
  openSite(site: SiteId): Promise<void>
  disconnectAccount(site: SiteId): Promise<void>

  updateSettings(patch: Partial<Settings>): Promise<Settings>
  pickFolder(): Promise<string | null>
  pickCookieFile(): Promise<string | null>
  exportData(kind: 'links' | 'backup'): Promise<Result<string | null>>
  importData(): Promise<Result<ImportResult | null>>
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
