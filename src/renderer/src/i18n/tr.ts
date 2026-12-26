import type { ErrorCode } from '@shared/types'

const errors: Record<ErrorCode, { what: string; next: string }> = {
  login_required: { what: 'Bu video için giriş gerekiyor.', next: 'Hesabınızı bağlayın, indirme kendiliğinden yeniden başlar.' },
  private: { what: 'Video gizli.', next: 'Erişiminiz olan bir hesapla bağlanıp yeniden deneyin.' },
  geo: { what: 'Video bulunduğunuz ülkede kapalı.', next: 'Ayarlar, Bağlantı bölümünden vekil sunucu girip yeniden deneyin.' },
  unavailable: { what: 'Video kaldırılmış ya da yayında değil.', next: 'Bağlantıyı tarayıcıda kontrol edin.' },
  network: { what: 'Bağlantı kurulamadı.', next: 'İnternetinizi kontrol edip yeniden deneyin.' },
  disk_full: { what: 'Diskte yer kalmadı.', next: 'Yer açın ya da başka bir klasör seçip yeniden deneyin.' },
  no_video: { what: 'Bu sayfada video bulunamadı.', next: 'Videonun kendi bağlantısını yapıştırın.' },
  unsupported: { what: 'Bu site desteklenmiyor.', next: 'Ayarlardan motoru güncelleyip yeniden deneyin.' },
  rate_limited: { what: 'Site çok sık istek geldiğini söylüyor.', next: 'Birkaç dakika bekleyip yeniden deneyin.' },
  drm: { what: 'Video kopya korumalı (DRM).', next: 'Korumalı videolar indirilemez.' },
  not_started: { what: 'Yayın henüz başlamadı.', next: 'Başladıktan sonra yeniden deneyin.' },
  engine_missing: { what: 'İndirme motoru bulunamadı.', next: 'Ayarlar, Motor bölümünden güncelleyin.' },
  file_access: { what: 'Dosya yazılamadı ya da açılamadı.', next: 'Klasör iznini kontrol edin ya da başka klasör seçin.' },
  unknown: { what: 'İndirme tamamlanamadı.', next: 'Yeniden deneyin; sürerse motoru güncelleyin.' }
}

export const tr = {
  errors,
  nav: { downloads: 'İndirilenler', subscriptions: 'Takip', settings: 'Ayarlar', main: 'Ana gezinme' },
  window: { minimize: 'Küçült', maximize: 'Ekranı kapla', restore: 'Önceki boyut', close: 'Kapat' },
  link: {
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
    quality: 'Kalite', qualityNote: 'Bu kalite yoksa en yakını iner.',
    compat: 'Uyumluluk',
    compatMax: 'En iyi görüntü', compatMaxHint: 'Kaynaktaki en iyisi, biçim ne olursa olsun',
    compatUniversal: 'Her cihazda açılır', compatUniversalHint: 'MP4 (H.264), eski cihazlarda da oynar',
    audioFormat: 'Ses biçimi',
    subtitles: 'Altyazı', noSubtitles: 'Altyazısız', autoSubtitles: 'Otomatik altyazıyı da al',
    folder: 'Klasör', pickFolder: 'Başka klasör seç', currentFolder: 'Şu anki klasör'
  },
  status: {
    analyzing: 'Bağlantı inceleniyor', queued: 'Sırada bekliyor', downloading: 'İndiriliyor', processing: 'Dosya hazırlanıyor',
    paused: 'Duraklatıldı', missing: 'Dosya diskten silinmiş', done: 'İndirildi', choose: 'Seçim bekliyor', error: 'Hata'
  },
  warnings: { subtitles: 'Altyazı alınamadı', thumbnail: 'Kapak görseli eklenemedi', sponsorblock: 'Sponsorlu bölümler çıkarılamadı' },
  collection: {
    playlist: (n: number) => `Oynatma listesi: ${n} video`,
    channel: (n: number) => `Kanal: ${n} video`,
    all: 'Tümünü indir', pick: 'Seç', follow: 'Takip et',
    search: 'Listede ara', selectAll: 'Tümünü seç', selectNone: 'Hiçbirini seçme', downloaded: 'Daha önce indirildi',
    confirm: (n: number) => (n ? `${n} videoyu indir` : 'Video seçin'),
    following: 'Takipte', followed: 'Takibe eklendi', seeFollowing: 'Takip’i aç',
    loading: 'Liste alınıyor', noMatch: 'Bu aramayla eşleşen video yok.', selected: (n: number, total: number) => `${total} videodan ${n} tanesi seçili`
  },
  row: {
    pause: 'Duraklat', resume: 'Sürdür', retry: 'Yeniden dene', open: 'Aç', folder: 'Klasörde göster', more: 'Diğer işlemler',
    copyLink: 'Bağlantıyı kopyala', openInBrowser: 'Tarayıcıda aç', again: 'Seçeneklerle yeniden indir',
    wholeList: 'Listenin tamamını indir', remove: 'Listeden kaldır', deleteFile: 'Dosyayı sil', copyError: 'Hata ayrıntısını kopyala',
    connect: (site: string) => `${site} hesabını bağla`,
    connectShort: (site: string) => `${site}’a bağlan`,
    copied: 'Kopyalandı', progress: (title: string) => `${title}, indirme ilerlemesi`
  },
  list: {
    label: 'İndirmeler', count: (n: number) => `${n} video`, running: (n: number) => `${n} iniyor`,
    search: 'Listede ara', filter: 'Süz', sort: 'Sırala', state: 'Durum', type: 'Tür',
    all: 'Tümü', active: 'Süren', done: 'Biten', failed: 'Hatalı', allTypes: 'Her tür', video: 'Video', audio: 'Ses',
    newest: 'En yeni', oldest: 'En eski', title: 'Ada göre', size: 'Boyuta göre',
    selected: (n: number) => `${n} seçili`, pause: 'Duraklat', resume: 'Sürdür', remove: 'Kaldır', deselect: 'Seçimi bırak',
    clearDone: 'Bitenleri temizle', noMatch: 'Eşleşen indirme yok.', reset: 'Süzgeci kaldır'
  },
  empty: {
    title: 'İlk videonuzu indirin',
    body: 'Videonun bağlantısını kopyalayın, sonra bu pencerede Ctrl+V’ye basın. İndirme hemen başlar.',
    more: 'Bağlantıyı pencereye sürükleyip bırakabilir ya da üstteki alana yazarak YouTube’da arayabilirsiniz.'
  },
  search: {
    heading: (q: string) => `“${q}” için YouTube sonuçları`, back: 'İndirilenlere dön', loading: 'Aranıyor', none: 'Sonuç yok. Başka sözcüklerle arayın.',
    get: 'İndir', added: 'Eklendi', again: 'Yeniden indir'
  },
  toast: {
    duplicate: 'Bu video zaten indirildi', open: 'Aç', again: 'Yeniden indir', dismiss: 'Bildirimi kapat',
    clipboard: (site: string) => `Panoda bir ${site} bağlantısı var`, download: 'İndir',
    done: (title: string) => `İndirildi: ${title}`, failed: (title: string) => `İndirilemedi: ${title}`
  },
  confirm: {
    cancel: 'Vazgeç',
    deleteTitle: (n: number) => (n === 1 ? 'Dosya silinsin mi?' : `${n} dosya silinsin mi?`),
    deleteBody: 'Dosya bilgisayarınızdan kaldırılır ve listeden çıkar.',
    deleteOk: 'Dosyayı sil',
    stopTitle: (n: number) => (n === 1 ? 'İndirme iptal edilsin mi?' : `${n} indirme iptal edilsin mi?`),
    stopBody: 'Henüz bitmemiş indirmeler durdurulup listeden kaldırılır.',
    stopOk: 'İptal edip kaldır',
    unfollowTitle: 'Takipten çıkılsın mı?',
    unfollowBody: (title: string) => `${title} artık denetlenmez. İnen videolar silinmez.`,
    unfollowOk: 'Takipten çık',
    disconnectTitle: (site: string) => `${site} bağlantısı kesilsin mi?`,
    disconnectBody: 'Bu bilgisayardaki oturum bilgisi silinir.',
    disconnectOk: 'Bağlantıyı kes'
  },
  options: {
    title: 'İndirme seçenekleri', loading: 'Bağlantı inceleniyor', close: 'Kapat', kind: 'Tür', video: 'Video', audio: 'Yalnız ses',
    quality: 'Kalite', best: 'en iyisi', universal: 'Her cihazda açılsın (MP4, H.264)', audioFormat: 'Ses biçimi',
    about: (size: string) => `yaklaşık ${size}`,
    clip: 'Yalnız bir bölümünü indir', start: 'Başlangıç', end: 'Bitiş', clipLength: (d: string) => `Seçilen bölüm ${d}`,
    subtitles: 'Altyazılar', auto: 'otomatik', dubs: 'Ek ses dilleri', dubsHint: 'Özgün ses her zaman dosyada kalır.',
    folder: 'Klasör', change: 'Değiştir', download: 'İndir', live: 'Canlı yayın: yayın bitene kadar kayıt sürer.',
    partOfList: 'Bu video bir listenin parçası.', showList: 'Listeyi göster'
  },
  subs: {
    title: 'Takip', intro: 'Kanal ya da oynatma listesi ekleyin; yeni videolar kendiliğinden insin.',
    link: 'Kanal ya da liste bağlantısı', placeholder: 'Kanal ya da oynatma listesi bağlantısı', add: 'Takip et', adding: 'Ekleniyor',
    latest: 'Şimdi ayrıca', latestNone: 'Eski video indirme', latestN: (n: number) => `Son ${n} videoyu indir`,
    loginNext: 'Giriş gerekiyor. Ayarlar’daki Hesaplar bölümünden bağlanın.',
    retryNext: 'Sonraki denetimde yeniden denenecek.',
    emptyTitle: 'Henüz takip ettiğiniz bir şey yok',
    emptyBody: 'Bir kanalın ya da listenin bağlantısını yukarıya yapıştırın. Videofly belirli aralıklarla bakar ve yeni videoları indirir.',
    checkAll: 'Tümünü denetle', check: 'Şimdi denetle', checking: 'Denetleniyor', never: 'Henüz denetlenmedi',
    checked: (ago: string) => `Son denetim ${ago}`, downloaded: (n: number) => `${n} video indirildi`,
    enabled: (title: string) => `${title} takibi açık`, off: 'Kapalı', options: (title: string) => `${title} ayarları`,
    changeFolder: 'Klasörü değiştir', remove: 'Takipten çık', invalid: 'Geçerli bir bağlantı yazın.'
  },
  settings: {
    title: 'Ayarlar', sections: 'Ayar bölümleri',
    download: 'İndirme', quality: 'Kalite varsayılanları', accounts: 'Hesaplar', follow: 'Takip', app: 'Uygulama', network: 'Bağlantı', engine: 'Motor', data: 'Veri',
    folder: 'İndirme klasörü', change: 'Değiştir',
    perSite: 'Her site için ayrı klasör', perSiteHint: 'YouTube, Instagram gibi alt klasörler açılır.',
    perList: 'Listeler için ayrı klasör', perListHint: 'Oynatma listesi ve kanal videoları kendi klasöründe toplanır.',
    concurrent: 'Aynı anda indirme', concurrentHint: 'Fazlası sırada bekler.',
    kind: 'Ne indirilsin', kindHint: 'Üstteki cümleyle aynı tercih.',
    resolution: 'Görüntü kalitesi', resolutionHint: 'Bu kalite yoksa en yakını iner.',
    compat: 'Uyumluluk', compatHint: 'Eski cihazlar için MP4 (H.264) seçin.',
    audioFormat: 'Ses biçimi', audioHint: 'Özgün biçim dönüştürmeden kaydedilir.',
    subs: 'Altyazı indir', subsHint: 'Aşağıdaki dillerde varsa alınır.', subLangs: 'Altyazı dilleri',
    autoSubs: 'Otomatik altyazı', autoSubsHint: 'İnsan yapımı yoksa makine çevirisi alınır.',
    embedSubs: 'Altyazıyı videoya göm', embedSubsHint: 'Kapalıysa ayrı dosya olarak kaydedilir.',
    metadata: 'Bilgileri dosyaya yaz', metadataHint: 'Başlık, yükleyen, tarih ve bölümler.',
    embedThumb: 'Kapak görselini dosyaya göm', embedThumbHint: 'Oynatıcılarda görsel olarak görünür.',
    saveThumb: 'Kapak görselini ayrıca kaydet', saveThumbHint: 'Videonun yanına resim dosyası koyar.',
    sponsor: 'Sponsor bölümlerini çıkar', sponsorHint: 'SponsorBlock topluluk işaretleriyle, yalnız YouTube.',
    accountsHint: 'Giriş, sitenin kendi penceresinde yapılır. Parolanız Videofly’a verilmez; oturum yalnız bu bilgisayarda saklanır.',
    connected: 'Bağlı', notConnected: 'Bağlı değil', connect: 'Bağlan', browse: 'Siteyi aç', disconnect: 'Bağlantıyı kes',
    interval: 'Denetleme aralığı', intervalHint: 'Takip ettikleriniz bu sıklıkta denetlenir.',
    minutes: (n: number) => (n < 60 ? `${n} dakika` : n === 1440 ? 'Günde bir' : `${n / 60} saat`),
    language: 'Dil', languageHint: 'Arayüz dili.', theme: 'Görünüm', themeHint: 'Sistem, Windows ayarını izler.',
    themes: { system: 'Sistem', dark: 'Koyu', light: 'Açık' },
    clipboard: 'Panoyu izle', clipboardHint: 'Kopyaladığınız video bağlantısı için indirme önerilir.',
    autoClipboard: 'Sormadan indir', autoClipboardHint: 'Panoda bulunan bağlantı hemen indirilir.',
    notifications: 'Bildirimler', notificationsHint: 'İndirme bitince Windows bildirimi gösterilir.',
    tray: 'Kapatınca tepside kal', trayHint: 'İndirme ve takip arka planda sürer.',
    login: 'Windows ile başlat', loginHint: 'Bilgisayar açılınca Videofly da açılır.',
    sleep: 'İndirirken uykuya geçme', sleepHint: 'Bitene kadar bilgisayar uyanık kalır.',
    speed: 'Hız sınırı (KB/sn)', speedHint: '0 yazarsanız sınır yoktur.',
    proxy: 'Vekil sunucu', proxyHint: 'Boşsa kapalı. Örnek: socks5://127.0.0.1:1080',
    cookies: 'Çerez kaynağı', cookiesHint: 'Uygulama içi giriş çalışmazsa oturum buradan okunur.',
    cookieNone: 'Kullanma', cookieFirefox: 'Firefox', cookieFile: 'Dosyadan',
    cookiePath: 'Çerez dosyası', noFile: 'Dosya seçilmedi', pickFile: 'Dosya seç',
    versions: 'Sürümler', ready: 'Motor hazır', notReady: 'Motor hazır değil', update: 'Güncelle', updating: 'Güncelleniyor', updated: 'Motor güncel',
    autoUpdate: 'Motoru kendiliğinden güncelle', autoUpdateHint: 'Site değişiklikleri güncellemeyle çözülür.',
    logs: 'Günlükler', logsHint: 'Sorun bildirirken işe yarar.', openLogs: 'Klasörü aç', appVersion: (v: string) => `Videofly ${v}`,
    links: 'Bağlantıları dışa aktar', linksHint: 'İndirdiklerinizin adresleri metin dosyasına yazılır.', export: 'Dışa aktar',
    backup: 'Yedek al', backupHint: 'Ayarlar, takip ve liste tek dosyada.', backupAction: 'Yedekle',
    import: 'İçe aktar', importHint: 'Yedek ya da bağlantı listesi yükler.', importAction: 'Dosya seç',
    exported: 'Dosya kaydedildi', imported: (n: number) => `${n} bağlantı eklendi`
  },
  engine: { preparing: 'İndirme motoru hazırlanıyor. Bağlantılar sırada bekler.', broken: 'İndirme motoru çalışmıyor.', fix: 'Motor ayarlarını aç' }
}

export type Dict = typeof tr
