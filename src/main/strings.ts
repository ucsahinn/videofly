const TR = {
  open: "Videofly'ı aç", downloads: 'İndirilenler', subscriptions: 'Takip', settings: 'Ayarlar',
  pauseAll: 'Tümünü duraklat', resumeAll: 'Tümünü sürdür', quit: 'Çıkış',
  finishedOne: 'İndirme bitti', finishedMany: (n: number) => `${n} indirme bitti`,
  failedOne: 'İndirme tamamlanamadı', failedMany: (n: number) => `${n} indirme tamamlanamadı`,
  updateTitle: (v: string) => `Videofly ${v} çıktı`, updateBody: 'Yüklemek için tıklayın.',
  breakoutTitle: (channel: string) => `${channel}: patlayan video`, breakoutBody: (times: string, title: string) => `Ortancanın ${times} katı: ${title}`,
  back: 'Geri', forward: 'İleri', reload: 'Yenile', address: 'Adres', go: 'Git',
  downloadThis: 'Bu sayfadaki videoyu indir', signInHint: 'Giriş yapınca bu pencereyi kapatabilirsiniz', added: 'Listeye eklendi', duplicate: 'Zaten listede',
  pickFolder: 'İndirme klasörünü seç', pickCookies: 'Çerez dosyasını seç', exportTitle: 'Dışa aktar', importTitle: 'İçe aktar'
}

const EN: typeof TR = {
  open: 'Open Videofly', downloads: 'Downloads', subscriptions: 'Subscriptions', settings: 'Settings',
  pauseAll: 'Pause all', resumeAll: 'Resume all', quit: 'Quit',
  finishedOne: 'Download finished', finishedMany: (n: number) => `${n} downloads finished`,
  failedOne: 'Download failed', failedMany: (n: number) => `${n} downloads failed`,
  updateTitle: (v: string) => `Videofly ${v} is out`, updateBody: 'Click to install.',
  breakoutTitle: (channel: string) => `${channel}: breakout video`, breakoutBody: (times: string, title: string) => `${times}x the median: ${title}`,
  back: 'Back', forward: 'Forward', reload: 'Reload', address: 'Address', go: 'Go',
  downloadThis: 'Download this video', signInHint: 'You can close this window once you are signed in', added: 'Added to the list', duplicate: 'Already in the list',
  pickFolder: 'Choose download folder', pickCookies: 'Choose cookie file', exportTitle: 'Export', importTitle: 'Import'
}

export const strings = (language: 'tr' | 'en') => (language === 'tr' ? TR : EN)
