/** Keşfet ana ekranı, hızlı ayrıntı ve rakip araması metinleri; tr ve en aynı anahtarları taşır. */
const tr = {
  compare: {
    title: 'Kanal kıyası',
    note: 'Yalnız uygulamanın ölçtüğü günler kullanılır. YouTube abone sayısını yuvarlar; küçük değişim görünmeyebilir. Ortanca için aralıkta en az 3 video gerekir.',
    pick: 'Kıyaslanacak kanallar (2 ile 5 arası)',
    tooFew: 'Kıyas için en az iki kanal seçin.',
    full: 'En çok 5 kanal seçilebilir.',
    range: 'Aralık',
    ranges: { 7: '7 gün', 28: '28 gün', 90: '90 gün', 0: 'Tümü' },
    channel: 'Kanal',
    subscribers: 'Abone değişimi',
    uploads: 'Yüklenen video',
    median: 'Ortanca izlenme',
    few: 'ölçüm az',
    atLeast: (n: string) => `en az ${n}`,
    measured: (n: number) => `${n} günde ölçüldü`,
    sample: (n: number) => `${n} videodan`,
    chart: 'Abone değişimi, yüzde',
    chartNote: 'Her çizgi kendi ilk ölçümünden başlar; ölçülmeyen günler bağlanmaz.',
    chartEmpty: 'Çizgi için bir kanalın bu aralıkta en az iki ölçümü gerekir. Videofly günde bir kez ölçer.',
    noLine: (names: string) => `Çizgisi yok (ölçüm az): ${names}`
  },
  hourly: (n: string) => `saatte ortalama ${n}`,
  quick: {
    open: 'Hızlı ayrıntı',
    title: 'Video ayrıntısı',
    views: 'İzlenme',
    multiple: 'Kat',
    hourly: 'Saatte ortalama izlenme',
    published: 'Yayın tarihi',
    about: (when: string) => `yaklaşık ${when}`,
    times: (n: string) => `${n} kat`,
    proof: (views: string, usual: string) => `${views} izlenme, olağanı ${usual}`,
    get: 'İndir',
    added: 'Eklendi',
    report: 'Raporu aç'
  },
  welcome: {
    title: 'Üç adımda başlayın',
    close: 'Kartı kapat',
    done: 'Yapıldı',
    watch: 'Bir kanal izle',
    watchHint: 'Kanal adresini araştırın, “Kanalı izle” düğmesine basın.',
    watchGo: 'Kanal yaz',
    search: 'Bir konu ara',
    searchHint: 'Arama alanına bir sözcük yazın.',
    searchGo: 'Konu yaz',
    save: 'Bir video kaydet',
    saveHint: 'Beğendiğiniz videonun altındaki “Kaydet” düğmesine basın.'
  },
  rivals: {
    field: 'Rakip kapakları için konu',
    placeholder: 'Örneğin: kulübe yapımı',
    go: 'Ara',
    searching: 'Aranıyor',
    stop: 'Vazgeç',
    clear: 'Kendi listeme dön',
    showing: (term: string, n: number) => `“${term}” için ${n} kapak, sizinkinin yanında.`,
    none: (term: string) => `“${term}” için kapak bulunamadı.`,
    failed: 'Arama yapılamadı. Bağlantınızı denetleyip yeniden deneyin.'
  },
  loading: 'Yükleniyor'
}

const en: typeof tr = {
  compare: {
    title: 'Channel comparison',
    note: 'Only days the app measured are used. YouTube rounds subscriber counts, so small changes may not show. A median needs at least 3 videos in the range.',
    pick: 'Channels to compare (2 to 5)',
    tooFew: 'Pick at least two channels to compare.',
    full: 'You can pick up to 5 channels.',
    range: 'Range',
    ranges: { 7: '7 days', 28: '28 days', 90: '90 days', 0: 'All' },
    channel: 'Channel',
    subscribers: 'Subscriber change',
    uploads: 'Videos uploaded',
    median: 'Median views',
    few: 'not enough data',
    atLeast: (n) => `at least ${n}`,
    measured: (n) => `measured over ${n} ${n === 1 ? 'day' : 'days'}`,
    sample: (n) => `from ${n} videos`,
    chart: 'Subscriber change, percent',
    chartNote: 'Each line starts at its own first measurement; unmeasured days are not joined.',
    chartEmpty: 'A line needs at least two measurements of a channel in this range. Videofly measures once a day.',
    noLine: (names) => `No line (not enough data): ${names}`
  },
  hourly: (n) => `${n} per hour on average`,
  quick: {
    open: 'Quick details',
    title: 'Video details',
    views: 'Views',
    multiple: 'Multiple',
    hourly: 'Average views per hour',
    published: 'Published',
    about: (when) => `about ${when}`,
    times: (n) => `${n}x`,
    proof: (views, usual) => `${views} views, usually ${usual}`,
    get: 'Download',
    added: 'Added',
    report: 'Open report'
  },
  welcome: {
    title: 'Start in three steps',
    close: 'Close this card',
    done: 'Done',
    watch: 'Watch a channel',
    watchHint: 'Research a channel address, then press “Watch channel”.',
    watchGo: 'Enter a channel',
    search: 'Search a topic',
    searchHint: 'Type a word into the search field.',
    searchGo: 'Enter a topic',
    save: 'Save a video',
    saveHint: 'Press “Save” under a video you like.'
  },
  rivals: {
    field: 'Topic for rival covers',
    placeholder: 'For example: cabin build',
    go: 'Search',
    searching: 'Searching',
    stop: 'Cancel',
    clear: 'Back to my list',
    showing: (term, n) => `${n} covers for “${term}”, next to yours.`,
    none: (term) => `No covers found for “${term}”.`,
    failed: 'The search failed. Check your connection and try again.'
  },
  loading: 'Loading'
}

export const homeText = { tr, en }
