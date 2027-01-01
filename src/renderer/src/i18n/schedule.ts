/** İndirme saati ve dosya adı metinleri; tr ve en aynı anahtarları taşır. */
const tr = {
  fileName: 'Dosya adı',
  when: 'Ne zaman',
  now: 'Şimdi',
  tonight: (time: string) => `Bu gece ${time}`,
  morning: (time: string) => `Yarın sabah ${time}`,
  pick: 'Saat seç',
  pickLabel: 'Tarih ve saat',
  problems: {
    empty: 'Tarihi ve saati eksiksiz girin.',
    soon: 'En az 1 dakika sonrasını seçin.',
    late: 'En çok 30 gün sonrasını seçin.'
  },
  keepOpen: 'Videofly açık kalmalı; kapalıyken saati geçerse açılışta başlar',
  today: 'Bugün',
  tomorrow: 'Yarın',
  starts: (day: string, time: string, suffix: string, _dated: boolean) => `${day} ${time}'${suffix} başlayacak`,
  downloadAt: (day: string, time: string, suffix: string) => `${day ? `${day} ` : ''}${time}'${suffix} indir`,
  startNow: 'Şimdi başlat',
  change: 'Saati değiştir',
  failed: 'Saat değiştirilemedi. Yeniden deneyin.'
}

const en: typeof tr = {
  fileName: 'File name',
  when: 'When',
  now: 'Now',
  tonight: (time) => `Tonight ${time}`,
  morning: (time) => `Tomorrow ${time}`,
  pick: 'Pick a time',
  pickLabel: 'Date and time',
  problems: {
    empty: 'Enter a complete date and time.',
    soon: 'Pick a time at least 1 minute from now.',
    late: 'Pick a time within the next 30 days.'
  },
  keepOpen: 'Videofly must stay open; if the time passes while it is closed, the download starts at next launch',
  today: 'today',
  tomorrow: 'tomorrow',
  starts: (day, time, _suffix, dated) => `Starts ${dated ? 'on ' : ''}${day} at ${time}`,
  downloadAt: (day, time) => `Download ${day ? `${day} ` : ''}at ${time}`,
  startNow: 'Start now',
  change: 'Change time',
  failed: 'Could not change the time. Try again.'
}

export const schedule = { tr, en }
