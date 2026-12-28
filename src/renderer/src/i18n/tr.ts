import type { ErrorCode } from '@shared/types'

/** "12'si", "40'ı": iyelik eki sayının okunuşuna uyar. */
export function ofThem(n: number): string {
  const units = ['', 'i', 'si', 'ü', 'ü', 'i', 'sı', 'si', 'i', 'u']
  const tens = ['', 'u', 'si', 'u', 'ı', 'si', 'ı', 'i', 'i', 'ı']
  const suffix = n === 0 ? 'ı' : n % 10 ? units[n % 10] : n % 100 ? tens[(n % 100) / 10] : n % 1000 ? 'ü' : 'i'
  return `${n}'${suffix}`
}

const errors: Record<ErrorCode, { what: string; next: string }> = {
  bot_check: { what: 'Site şu an doğrulama istiyor.', next: 'Biraz bekleyip yeniden deneyin.' },
  login_required: { what: 'Bu video için giriş gerekiyor.', next: 'Hesabınızı bağlayın, indirme kendiliğinden yeniden başlar.' },
  private: { what: 'Video gizli.', next: 'Erişiminiz olan bir hesapla bağlanıp yeniden deneyin.' },
  geo: { what: 'Bu video bulunduğunuz ülkede izlenemiyor.', next: 'Ayarlar, Ağ bölümünden vekil sunucu girip yeniden deneyin.' },
  unavailable: { what: 'Video kaldırılmış ya da yayında değil.', next: 'Bağlantıyı tarayıcıda kontrol edin.' },
  network: { what: 'Bağlantı kurulamadı.', next: 'İnternetinizi kontrol edip yeniden deneyin.' },
  disk_full: { what: 'Diskte yer kalmadı.', next: 'Yer açın ya da başka bir klasör seçip yeniden deneyin.' },
  no_video: { what: 'Bu sayfada video bulunamadı.', next: 'Videonun kendi bağlantısını yapıştırın.' },
  profile: { what: 'Profilin tamamı indirilemiyor.', next: 'İstediğiniz gönderinin bağlantısını yapıştırın.' },
  not_a_list: { what: 'Bu tek bir video.', next: 'Takip için kanal ya da liste bağlantısı yapıştırın.' },
  file_missing: { what: 'Dosya bulunamadı.', next: 'Silinmiş ya da taşınmış olabilir.' },
  unsupported: { what: 'Bu site desteklenmiyor.', next: 'Ayarlardan motoru güncelleyip yeniden deneyin.' },
  rate_limited: { what: 'Site çok sık istek geldiğini söylüyor.', next: 'Birkaç dakika bekleyip yeniden deneyin.' },
  drm: { what: 'Video kopya korumalı (DRM).', next: 'Korumalı videolar indirilemez.' },
  not_started: { what: 'Yayın henüz başlamadı.', next: 'Başladıktan sonra yeniden deneyin.' },
  engine_missing: { what: 'İndirme motoru bulunamadı.', next: 'Ayarlar, Güncelleme bölümünden motoru güncelleyin.' },
  file_access: { what: 'Dosya yazılamadı ya da açılamadı.', next: 'Dosya başka bir programda açıksa kapatın; klasöre yazma izniniz olduğundan emin olup yeniden deneyin.' },
  unknown: { what: 'İndirme tamamlanamadı.', next: 'Yeniden deneyin; sürerse motoru güncelleyin.' }
}

const num = (n: number): string => n.toLocaleString('tr-TR')

export type CountKind = 'video' | 'audio' | 'mixed'
const COUNTED: Record<CountKind, string> = { video: 'video', audio: 'parça', mixed: 'öğe' }

/** Yönelme eki okunuşa uyar; listede olmayan sitede ek gerektirmeyen metin kullanılır. */
const TO: Record<string, string> = {
  YouTube: 'YouTube’a', Instagram: 'Instagram’a', TikTok: 'TikTok’a', Facebook: 'Facebook’a', Vimeo: 'Vimeo’ya', X: 'X’e', Reddit: 'Reddit’e', Twitch: 'Twitch’e'
}

export const tr = {
  errors,
  silentAudio: { what: 'Alınacak ses bulunamadı.', next: 'Video sessiz olabilir; video olarak indirmeyi deneyin.' },
  analysis: {
    login: 'Hesabınızı bağlayın, bağlantı kendiliğinden yeniden incelenir.',
    botCheck: 'Biraz bekleyip yeniden deneyin ya da hesabınızı bağlayın.',
    unknown: { what: 'Bağlantı incelenemedi.', next: 'Yeniden deneyin; sürerse motoru güncelleyin.' },
    listFailed: 'Liste alınamadı', copyDetail: 'Ayrıntıyı kopyala'
  },
  nav: { downloads: 'İndirilenler', subscriptions: 'Takip', settings: 'Ayarlar', main: 'Ana gezinme' },
  window: { minimize: 'Küçült', maximize: 'Ekranı kapla', restore: 'Önceki boyut', close: 'Kapat' },
  link: {
    addFailed: 'Bağlantı eklenemedi. Yeniden deneyin.',
    clipboardFailed: 'Pano okunamadı. Bağlantıyı alana yapıştırıp yeniden deneyin.',
    label: 'Video bağlantısı ya da arama',
    placeholder: 'Bağlantıyı yapıştırın ya da YouTube’da arayın',
    pasteAndGet: 'Yapıştır ve indir',
    get: 'İndir',
    search: 'Ara',
    options: 'Seçenekler',
    clear: 'Alanı temizle',
    drop: 'Bırakın, indirmeye başlasın',
    clipboardEmpty: 'Panoda bağlantı yok. Videonun bağlantısını kopyalayıp yeniden deneyin.',
    noLink: 'Metinde bağlantı bulunamadı.',
    invalid: (n: number) => `${n} bağlantı tanınmadı.`,
    added: (n: number) => (n === 1 ? 'İndirmeye eklendi' : `${n} video eklendi`)
  },
  preset: {
    group: 'İndirme tercihi',
    change: (what: string) => `Değiştir: ${what}`,
    kind: 'Tür', video: 'Video', audio: 'Yalnız ses',
    quality: 'Kalite', qualityNote: 'Bu kalite yoksa altındaki en iyisi, o da yoksa üstündeki en küçüğü iner.',
    compat: 'Uyumluluk',
    compatMax: 'Özgün biçim', compatMaxHint: 'Kaynaktaki en iyi görüntü, biçimi değiştirilmeden',
    compatUniversal: 'Her cihazda açılır', compatUniversalHint: 'MP4 (H.264), eski cihazlarda da oynar',
    audioFormat: 'Ses biçimi',
    subtitles: 'Altyazı', noSubtitles: 'Altyazısız', autoSubtitles: 'Otomatik altyazıyı da al',
    folder: 'Klasör', pickFolder: 'Başka klasör seç', currentFolder: 'Şu anki klasör'
  },
  status: {
    analyzing: 'Bağlantı inceleniyor…', queued: 'Sırada bekliyor', downloading: 'İndiriliyor', processing: 'Dosya hazırlanıyor…',
    paused: 'Duraklatıldı', missing: 'Dosya diskten silinmiş', done: 'İndirildi', choose: 'Seçim bekliyor', error: 'Hata'
  },
  warnings: { subtitles: 'Altyazıların bir kısmı ya da tümü alınamadı.', thumbnail: 'Kapak görseli eklenemedi', sponsorblock: 'Sponsorlu bölümler çıkarılamadı', metadata: 'Başlık ve bölüm bilgileri dosyaya yazılamadı' },
  collection: {
    playlist: (n: number) => `Oynatma listesi, ${num(n)} video`,
    music: (n: number) => `Müzik listesi, ${num(n)} parça`,
    channel: (n: number) => `Kanal, ${num(n)} video`,
    all: 'Tümünü indir', mp3: 'MP3 olarak indir', pick: 'Seç',
    sections: { videos: 'Videolar', shorts: 'Shorts', streams: 'Canlı yayınlar', playlists: 'Oynatma listeleri' },
    whichTabs: 'Hangileri insin', tabs: 'Kanal sekmeleri', tabFailed: 'alınamadı',
    sorts: { listed: 'Liste sırası', newest: 'En yeni', oldest: 'En eski', views: 'En çok izlenen', shortest: 'En kısa', longest: 'En uzun' },
    sortBy: 'Sıralama', quick: 'Hızlı seçim', last: (n: number) => `Son ${num(n)}`, fresh: 'İndirilmemişler', everything: 'Tümünü seç', saved: 'İndi',
    numbered: 'Dosyaları numaralandır', album: 'Albüm olarak kaydet',
    views: (n: string) => `${n} izlenme`, listCount: (n: number) => `${num(n)} video`,
    picked: (n: number) => `${num(n)} seçili`,
    nothing: 'Henüz seçim yok', chooseSome: 'Video seçin',
    atLeast: (d: string) => `en az ${d}`, total: (d: string) => `toplam ${d}`,
    summary: (videos: number, lists: number, audio: boolean) => [lists ? `${num(lists)} liste` : '', videos ? `${num(videos)} ${audio ? 'parça' : 'video'}` : ''].filter(Boolean).join(' ve ') + ' seçili',
    get: (videos: number, lists: number, audio: boolean, format: string) => {
      const as = audio && format ? `${format} olarak ` : ''
      if (lists && !videos) return `${num(lists)} listeyi ${as}indir`
      const head = lists ? `${num(lists)} liste ve ` : ''
      // Sayılan nesne her durumda belirtili: "1 liste ve 1 videoyu indir".
      return `${head}${num(videos)} ${audio ? 'parçayı' : 'videoyu'} ${as}indir`
    }, follow: 'Takip et',
    search: 'Listede ara', selectNone: 'Seçimi temizle', downloaded: 'Daha önce indirildi',
    following: 'Takipte', followed: 'Takibe eklendi', seeFollowing: 'Takip’i aç',
    loading: 'Liste alınıyor…', unnamed: 'Adı henüz alınmadı', noMatch: 'Bu aramayla eşleşen video yok.'
  },
  group: {
    progress: (done: number, total: number, audio: boolean, state: 'running' | 'queued' | 'idle', running = total) =>
      !done && state === 'running' && running < total ? `${total} ${audio ? 'parçadan' : 'videodan'} ${ofThem(running)} iniyor` : !done ? `${total} ${audio ? 'parça' : 'video'}${state === 'running' ? ' iniyor' : state === 'queued' ? ' sırada' : ''}` : done === total ? `${total} ${audio ? 'parçanın' : 'videonun'} tamamı indi` : `${total} ${audio ? 'parçadan' : 'videodan'} ${ofThem(done)} indi`,
    errors: (n: number) => `${n} hata`,
    expand: (title: string) => `${title} içindekileri göster`, collapse: (title: string) => `${title} içindekileri gizle`,
    pause: 'Grubu duraklat', resume: 'Sürdür', retry: 'Hatalıları yeniden dene', folder: 'Klasörü aç', remove: 'Listeden kaldır'
  },
  botCheck: { youtube: 'YouTube şu an doğrulama istiyor.', connect: 'Hesabınızı bağlamak bunu azaltır.' },
  row: {
    pause: 'Duraklat', resume: 'Sürdür', retry: 'Yeniden dene', open: 'Aç', folder: 'Klasörde göster', more: 'Diğer işlemler',
    copyLink: 'Bağlantıyı kopyala', openInBrowser: 'Tarayıcıda aç', again: 'Seçeneklerle yeniden indir',
    wholeList: 'Listenin tamamını indir', diagnose: 'Sorunu denetle', remove: 'Listeden kaldır', deleteFile: 'Dosyayı sil', copyError: 'Hata ayrıntısını kopyala',
    connect: (site: string) => `${site} hesabını bağla`,
    connectShort: (site: string) => (TO[site] ? `${TO[site]} bağlan` : 'Hesabınızı bağlayın'),
    copied: 'Kopyalandı', held: (site: string) => `${site} yavaşlattı, birazdan sürecek`, siteProfile: (site: string) => `${site} profili`, siteVideo: (site: string) => `${site} videosu`, siteAudio: (site: string) => `${site} parçası`, progress: (title: string) => `${title}, indirme ilerlemesi`
  },
  list: {
    label: 'İndirilenler', count: (n: number, kind: CountKind = 'video') => `${n} ${COUNTED[kind]}`, running: (n: number, kind: CountKind = 'video') => `${n} ${COUNTED[kind]} iniyor`,
    search: 'Listede ara', filter: 'Filtrele', sort: 'Sırala', state: 'Durum', type: 'Tür',
    all: 'Tümü', active: 'Devam eden', done: 'Tamamlanan', failed: 'Hatalı', allTypes: 'Her tür', video: 'Video', audio: 'Ses',
    newest: 'En yeni', oldest: 'En eski', title: 'Ada göre', size: 'Boyuta göre',
    selected: (n: number) => `${n} seçili`, pause: 'Duraklat', resume: 'Sürdür', remove: 'Kaldır', deselect: 'Seçimi temizle',
    clearDone: 'Tamamlananları temizle', retryFailed: (n: number) => `Hatalıları yeniden dene (${num(n)})`, noMatch: 'Eşleşen indirme yok.', reset: 'Filtreyi kaldır'
  },
  empty: {
    title: 'İlk videonuzu indirin',
    body: 'Videonun bağlantısını kopyalayın ve bu pencerede şu kısayola basın: Ctrl+V. İndirme hemen başlar.',
    more: 'Oynatma listesi ya da kanal bağlantısında hangilerinin ineceğini siz seçersiniz. Bağlantıyı pencereye sürükleyip bırakabilir ya da üstteki alandan YouTube’da arayabilirsiniz.'
  },
  search: {
    heading: (q: string) => `“${q}” için YouTube sonuçları`, back: 'İndirilenlere dön', loading: 'Aranıyor…', none: 'Sonuç yok. Başka sözcüklerle arayın.',
    get: 'İndir', added: 'Eklendi', again: 'Yeniden indir'
  },
  toast: {
    duplicate: 'Bu video zaten indirildi', listed: 'Bu video zaten listede',
    duplicates: (n: number) => `${num(n)} bağlantı zaten indirildi`, listedMany: (n: number) => `${num(n)} bağlantı zaten listede`,
    againAll: 'Hepsini yeniden indir', againDone: (n: number) => `Bitenleri yeniden indir (${num(n)})`,
    shortcut: 'Videofly’ı Başlat menüsüne ekleyin', add: 'Ekle', open: 'Aç', again: 'Yeniden indir', dismiss: 'Bildirimi kapat',
    clipboard: (site: string) => `Panoda bir ${site} bağlantısı var`, download: 'İndir', getList: 'Listeyi de indir',
    removed: (n: number, kept: number) => `${n === 1 ? 'Kayıt' : `${n} kayıt`} listeden kaldırıldı.${kept ? (kept === 1 ? ' İnen dosya diskte duruyor.' : ' İnen dosyalar diskte duruyor.') : ''}`,
    done: (title: string) => `İndirildi: ${title}`, failed: (title: string) => `İndirilemedi: ${title}`
  },
  confirm: {
    cancel: 'Vazgeç',
    deleteTitle: (n: number) => (n === 1 ? 'Dosya silinsin mi?' : `${n} dosya silinsin mi?`),
    deleteBody: 'Dosya Geri Dönüşüm Kutusu’na taşınır ve listeden çıkar.',
    deleteOk: 'Dosyayı sil',
    stopTitle: (n: number) => (n === 1 ? 'İndirme iptal edilsin mi?' : `${n} indirme iptal edilsin mi?`),
    removeTitle: (n: number) => `${n} kayıt listeden kaldırılsın mı?`,
    removeBody: (finished: number, partial: number) =>
      [
        partial ? `Bitmemiş ${partial === 1 ? 'indirme' : `${partial} indirme`} iptal edilir, yarım kalan veri silinir.` : '',
        finished ? `${partial ? 'Bitmiş' : 'İnen'} ${finished === 1 ? 'dosya' : 'dosyalar'} silinmez, diskte kalır.` : ''
      ].filter(Boolean).join(' ') || 'Yalnız listeden çıkar, dosya silinmez.',
    removeOk: 'Listeden kaldır',
    stopOk: 'İptal edip kaldır',
    unfollowTitle: 'Takipten çıkılsın mı?',
    unfollowBody: (title: string) => `${title} artık denetlenmez. İnen videolar silinmez.`,
    unfollowOk: 'Takipten çık',
    disconnectTitle: (site: string) => `${site} bağlantısı kesilsin mi?`,
    disconnectBody: 'Bu bilgisayardaki oturum bilgisi silinir.',
    disconnectOk: 'Bağlantıyı kes'
  },
  options: {
    title: 'İndirme seçenekleri', loading: 'Bağlantı inceleniyor…', close: 'Kapat', kind: 'Tür', video: 'Video', audio: 'Yalnız ses',
    quality: 'Kalite', best: 'en iyisi', universal: 'Her cihazda açılsın (MP4, H.264)', universalNote: 'H.264 çoğunlukla en fazla 1080p sunulur. Seçtiğiniz kaliteye kadar en iyi H.264 iner; daha yüksek bir seçimde görüntü 1080p kalabilir. Dönüştürme yalnız hiç H.264 yoksa yapılır.',audioFormat: 'Ses biçimi',
    about: (size: string) => `yaklaşık ${size}`,
    clip: 'Yalnız bir bölümünü indir', start: 'Başlangıç', end: 'Bitiş', clipLength: (d: string) => `Seçilen bölüm ${d}`,
    subtitles: 'Altyazılar', auto: 'otomatik', dubs: 'Ek ses dilleri', dubsHint: 'Özgün ses her zaman dosyada kalır.',
    allLanguages: (n: number) => `Tüm diller (${n})`, searchLanguage: 'Dil ara', noLanguage: 'Eşleşen dil yok.',
    folder: 'Klasör', change: 'Değiştir', download: 'İndir', live: 'Canlı yayın: yayın bitene kadar kayıt sürer.',
    partOfList: 'Bu video bir listenin parçası.', showList: 'Listeyi göster'
  },
  subs: {
    operationFailed: 'İşlem tamamlanamadı. Lütfen yeniden deneyin.',
    title: 'Takip', intro: 'Kanal ya da oynatma listesi ekleyin; yeni videolar kendiliğinden insin.',
    link: 'Kanal ya da liste bağlantısı', placeholder: 'Kanal ya da oynatma listesi bağlantısı', add: 'Takip et', adding: 'Ekleniyor…',
    latest: 'Şimdi ayrıca', latestNone: 'Eski video indirme', latestN: (n: number) => `Son ${n} videoyu indir`,
    loginNext: 'Bu kanal için giriş gerekiyor.',
    retryNext: 'Sonraki denetimde yeniden denenecek.',
    watch: 'İzlenecek', playlist: 'Oynatma listesi', channel: (tabs: string) => `Kanal: ${tabs}`,
    openOnly: 'Yeni videolar yalnız Videofly açıkken denetlenir; pencereyi kapatınca denetim durur.',
    openTray: 'Yeni videolar yalnız Videofly açıkken denetlenir; pencereyi kapatsanız da tepside çalışmayı sürdürür.',
    emptyTitle: 'Takip listeniz boş',
    emptyBody: 'Bir kanalın ya da listenin bağlantısını yukarıya yapıştırın. Videofly belirli aralıklarla bakar ve yeni videoları indirir.',
    checkAll: 'Tümünü denetle', check: 'Şimdi denetle', checking: 'Denetleniyor…', never: 'Henüz denetlenmedi',
    checked: (ago: string) => `Son denetim ${ago}`, downloaded: (n: number) => `${n} video indirildi`,
    enabled: (title: string) => `${title} takibi açık`, off: 'Kapalı', options: (title: string) => `${title} ayarları`,
    changeFolder: 'Klasörü değiştir', remove: 'Takipten çık', invalid: 'Geçerli bir bağlantı yazın.'
  },
  settings: {
    advanced: 'Gelişmiş ayarlar',
    title: 'Ayarlar', sections: 'Ayar bölümleri',
    download: 'İndirme', quality: 'Biçim ve kalite', accounts: 'Hesaplar', app: 'Uygulama', network: 'Ağ', update: 'Güncelleme', diagnose: 'Tanılama', data: 'Veri',
    folder: 'İndirme klasörü', change: 'Değiştir',
    perSite: 'Her site için ayrı klasör', perSiteHint: 'YouTube, Instagram gibi alt klasörler açılır.',
    perList: 'Listeler için ayrı klasör', perListHint: 'Oynatma listesi ve kanal videoları kendi klasöründe toplanır.',
    concurrent: 'Aynı anda indirme', concurrentHint: 'Fazlası sırada bekler.',
    kind: 'Ne indirilsin', kindHint: 'İndirilenler ekranındaki cümleyle aynı tercih.',
    resolution: 'Görüntü kalitesi', resolutionHint: 'Bu kalite yoksa altındaki en iyisi, o da yoksa üstündeki en küçüğü iner.',
    compat: 'Uyumluluk', compatHint: 'Eski cihazlar için MP4 (H.264) seçin.',
    audioFormat: 'Ses biçimi', audioHint: 'Özgün biçim dönüştürmeden kaydedilir.',
    subs: 'Altyazı indir', subsHint: 'Aşağıdaki dillerde varsa alınır.', subLangs: 'Altyazı dilleri',
    autoSubs: 'Otomatik altyazı', autoSubsHint: 'Elle hazırlanmış altyazı yoksa otomatik oluşturulan alınır.',
    embedSubs: 'Altyazıyı videoya göm', embedSubsHint: 'Kapalıysa ayrı dosya olarak kaydedilir.',
    metadata: 'Bilgileri dosyaya yaz', metadataHint: 'Başlık, yükleyen, tarih ve bölümler.',
    embedThumb: 'Kapak görselini dosyaya göm', embedThumbHint: 'Oynatıcılarda görsel olarak görünür.',
    saveThumb: 'Kapak görselini ayrıca kaydet', saveThumbHint: 'Videonun yanına resim dosyası koyar.',
    sponsor: 'Sponsor bölümlerini çıkar', sponsorHint: 'SponsorBlock topluluk işaretleriyle, yalnız YouTube.',
    accountsHint: 'Giriş, sitenin kendi penceresinde yapılır. Parolanız Videofly’a verilmez; oturum yalnız bu bilgisayarda saklanır.',
    connected: 'Bağlı', connect: 'Bağlan', browse: 'Siteyi aç', disconnect: 'Bağlantıyı kes',
    interval: 'Denetleme aralığı', intervalHint: 'Takip ettikleriniz bu sıklıkta denetlenir.',
    minutes: (n: number) => (n < 60 ? `${n} dakika` : n === 1440 ? 'Günde bir' : `${n / 60} saat`),
    language: 'Dil', theme: 'Görünüm', themeHint: 'Sistem, Windows ayarını izler.',
    themes: { system: 'Sistem', dark: 'Koyu', light: 'Açık' },
    clipboard: 'Panoyu izle', clipboardHint: 'Kopyaladığınız video bağlantısı için indirme önerilir.',
    autoClipboard: 'Sormadan indir', autoClipboardHint: 'Panoda bulunan bağlantı hemen indirilir.',
    notifications: 'Bildirimler', notificationsHint: 'İndirme bitince ya da tamamlanamayınca Windows bildirimi gösterilir.',
    tray: 'Kapatınca tepside kal', trayHint: 'İndirme ve takip arka planda sürer.',
    login: 'Windows ile başlat', loginHint: 'Bilgisayar açılınca Videofly da açılır.',
    startMenu: 'Başlat menüsüne ekle', desktop: 'Masaüstüne ekle', added: 'Eklendi', renew: 'Yenile',
    sleep: 'İndirirken uykuya geçme', sleepHint: 'Bitene kadar bilgisayar uyanık kalır.',
    speed: 'Hız sınırı (KB/sn)', speedHint: 'Boş bırakırsanız sınır yoktur.', unlimited: 'Sınırsız',
    proxy: 'Vekil sunucu', proxyHint: 'Boşsa kapalı. Örnek: socks5://127.0.0.1:1080',
    cookies: 'Çerez kaynağı', cookiesHint: 'Uygulama içi giriş çalışmazsa oturum buradan okunur.',
    cookieNone: 'Kullanma', cookieFirefox: 'Firefox', cookieFile: 'Dosyadan',
    cookiePath: 'Çerez dosyası', noFile: 'Dosya seçilmedi', pickFile: 'Dosya seç',
    engineName: 'İndirme motoru', engineReady: 'Hazır', engineBroken: 'Çalışmıyor', updateEngine: 'Motoru güncelle', updating: 'Güncelleniyor…', updated: 'Motor güncel',
    autoUpdate: 'Motoru kendiliğinden güncelle', autoUpdateHint: 'Site değişiklikleri güncellemeyle çözülür.',
    links: 'Bağlantıları dışa aktar', linksHint: 'İndirdiklerinizin adresleri metin dosyasına yazılır.', export: 'Dışa aktar',
    backup: 'Yedek al', backupHint: 'Ayarlar, takip ve liste tek dosyada.', backupAction: 'Yedekle',
    import: 'İçe aktar', importHint: 'Yedek ya da bağlantı listesi yükler.', importAction: 'Dosya seç',
    exported: 'Dosya kaydedildi', imported: (n: number) => `${n} bağlantı eklendi`
  },
  update: {
    never: 'Henüz denetlenmedi.', current: 'Güncel.', checked: (ago: string) => `Güncel. Son denetim ${ago}.`,
    checking: 'Denetleniyor…', check: 'Güncellemeleri denetle',
    available: (v: string) => `${v} yayınlandı, henüz indirilmedi.`, get: 'İndir',
    downloading: (v: string) => `${v} indiriliyor…`, progress: 'Güncelleme indirme ilerlemesi',
    ready: (v: string) => `Videofly ${v} hazır`, install: 'Yeniden başlat ve güncelle', later: 'Sonra',
    resumes: 'Süren indirmeler yeniden başlatınca devam eder.', notes: 'Bu sürümde neler var',
    network: 'Güncelleme denetlenemedi. İnternet bağlantınızı kontrol edip yeniden deneyin.',
    diskFull: 'Güncelleme için diskte yer yok. Yer açıp yeniden deneyin.',
    other: 'Güncelleme alınamadı. Biraz sonra yeniden deneyin.', retry: 'Yeniden dene',
    ask: (v: string) => `Videofly ${v} çıktı. Yüklensin mi?`, accept: 'Şimdi yükle',
    askReady: 'Videofly kapanır ve yarım dakika içinde yeni sürümle açılır.',
    askDownloading: 'Yeni sürüm iner, ardından Videofly kapanıp kendiliğinden açılır. İnerken kullanmayı sürdürebilirsiniz.',
    waiting: 'Yeni sürüm iniyor. Bitince Videofly kapanıp kendiliğinden açılır.',
    installing: 'Güncelleme başlıyor. Videofly birazdan kapanır ve yarım dakika içinde kendiliğinden açılır.',
    installFailed: 'Güncelleme başlatılamadı. Videofly’ı kapatıp açtıktan sonra yeniden deneyin.',
    auto: 'Videofly’ı kendiliğinden güncelle', autoHint: 'Yeni sürüm arka planda indirilir; kurulmadan önce size sorulur.',
    settingsMark: 'Ayarlar, güncelleme hazır'
  },
  diagnose: {
    intro: 'Bir şey çalışmıyorsa buradan başlayın.',
    privacy: 'Rapor bu bilgisayara kaydedilir, hiçbir yere gönderilmez; bağlantılar, başlıklar, hesap bilgileri ve kullanıcı adı çıkarılır.',
    run: 'Sorunları denetle', running: 'Denetleniyor…', failed: 'Denetim yapılamadı. Yeniden deneyin.',
    allOk: 'Denetim bitti: sorun bulunmadı.', found: (n: number) => `Denetim bitti: ${n} konuya bakmanız gerekiyor.`,
    results: 'Denetim sonuçları', status: { ok: 'Tamam', warn: 'Dikkat', fail: 'Sorun' },
    save: 'Raporu kaydet', copy: 'Raporu kopyala', logs: 'Günlük klasörünü aç', clear: 'Günlükleri temizle',
    saved: 'Rapor kaydedildi', copied: 'Rapor kopyalandı', cleared: 'Günlükler temizlendi',
    clearTitle: 'Günlükler temizlensin mi?', clearBody: 'Bu bilgisayardaki günlük kayıtları silinir. İndirmeleriniz etkilenmez.',
    fix: { folder: 'Klasörü değiştir', engine: 'Motoru güncelle', proxy: 'Vekil ayarını aç', youtube: 'YouTube’a bağlan', update: 'Güncellemeye git' },
    engine: { ok: 'İndirme motoru çalışıyor', warn: 'İndirme motoru eski olabilir', fail: 'İndirme motoru çalışmıyor', next: 'Motoru güncelleyin.' },
    folder: { ok: 'İndirme klasörüne yazılabiliyor', warn: 'İndirme klasörüne yazılamıyor', fail: 'İndirme klasörüne yazılamıyor', next: 'Başka bir klasör seçin.' },
    disk: { ok: 'Diskte yeterli yer var', warn: 'Diskte yer azalıyor', fail: 'Diskte yer kalmadı', next: 'Yer açın ya da başka bir diskte klasör seçin.' },
    internet: { ok: 'İnternet bağlantısı çalışıyor', warn: 'İnternet bağlantısı zayıf', fail: 'İnternete ulaşılamıyor', next: 'Bağlantınızı kontrol edip yeniden denetleyin.' },
    youtube: { ok: 'YouTube’a erişiliyor', warn: 'YouTube’a erişimde sorun var', fail: 'YouTube’a ulaşılamıyor', next: 'Biraz sonra yeniden denetleyin; sürerse motoru güncelleyin.' },
    youtubeCheck: { what: 'YouTube şu an doğrulama istiyor', next: 'YouTube hesabınızı bağlayın ya da biraz bekleyin.' },
    proxy: { ok: 'Vekil sunucu çalışıyor', warn: 'Vekil sunucu yavaş ya da kararsız', fail: 'Vekil sunucuya ulaşılamıyor', next: 'Adresi kontrol edin ya da boş bırakın.' },
    update: { ok: 'Videofly güncel', warn: 'Videofly için yeni sürüm var', fail: 'Güncelleme denetlenemedi', next: 'Güncelleme bölümüne bakın.' }
  },
  engine: { preparing: 'İndirme motoru hazırlanıyor… Bağlantılar sırada bekler.', broken: 'İndirme motoru çalışmıyor.', fix: 'Motor ayarlarını aç' }
}

export type Dict = typeof tr
