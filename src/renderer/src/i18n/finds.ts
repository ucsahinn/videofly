/** Araştırma raporlarına eklenen bölümlerin metinleri; tr ve en aynı anahtarları taşır. */
export const finds = {
  tr: {
    alert: {
      open: 'Ne zaman haber verilsin', multiple: 'Olağanının en az kaç katı', multipleHint: '1,5 ile 20 arasında.',
      perHour: 'Saatte en az izlenme', perHourHint: '0 yazılırsa bakılmaz. Hızı henüz ölçülemeyen video haber verilmez.',
      words: 'Başlıkta geçen sözcükler', wordsHint: 'Virgülle ayırın; biri geçsin yeter. Boşsa bakılmaz.',
      save: 'Kaydet', cancel: 'Vazgeç', saved: 'Bildirim ölçütü kaydedildi.',
      number: 'Bir sayı yazın.', multipleRange: 'Sayı 1,5 ile 20 arasında olmalı.', perHourRange: 'En çok 100.000.000 yazılabilir.',
      invalid: 'Hatalı alan düzeltilmeden ayar değişmez.',
      off: 'Bildirimler Ayarlar’da kapalı; açılmadan haber gelmez.',
      sentence: {
        multiple: (n: number) => `olağanının ${n.toLocaleString('tr-TR')} katını geçen`,
        perHour: (n: number) => `saatte en az ${n.toLocaleString('tr-TR')} izlenen`,
        words: (list: string[]) => `başlığında ${list.map((w) => `“${w}”`).join(' ya da ')} geçen`,
        sentence: (parts: string[]) => {
          const all = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ve ${parts.at(-1)}` : parts[0]!
          return `${all.charAt(0).toLocaleUpperCase('tr-TR')}${all.slice(1)} video çıkınca haber verilir.`
        }
      }
    },
    followers: {
      title: 'Abone geçmişi', range: 'Aralık', ranges: { 7: '7 gün', 28: '28 gün', 90: '90 gün', 0: 'Tümü' },
      chart: (channel: string) => `${channel} abone ölçümleri`,
      change: (from: string, to: string) => `Bu aralıkta ${from} aboneden ${to} aboneye.`,
      flat: (n: string) => `Bu aralıktaki ölçümlerde ${n} abonede kaldı.`,
      none: 'Bu aralıkta abone ölçümü yok. Kanal denetlendikçe günde en çok bir ölçüm alınır.',
      one: (n: string) => `Bu aralıkta tek ölçüm var: ${n} abone. Çizgi için en az iki günün ölçümü gerekir.`,
      apart: 'Ölçümlerin arasında iki günden uzun boşluk var; arası bilinmediği için birleştirilmedi.',
      rounds: 'YouTube abone sayısını yuvarlar. İşaretler, yayın tarihi kesin bilinen videolardır.',
      mark: (day: string, n: number) => `${day}, ${n} video`,
      count: (n: string) => `${n} abone`, unmeasured: 'O gün ölçüm yok',
      more: (n: number) => `ve ${n} video daha`
    },
    niche: {
      subs: 'Abone', median: 'Ortanca izlenme', seen: 'Örnekteki video', ratio: 'Abone başına izlenme',
      presets: 'Abone', all: 'Hepsi', upTo: (v: string) => `En çok ${v}`,
      minSubs: 'En az abone', maxSubs: 'En çok abone', minViews: 'En az ortanca izlenme',
      bad: 'Yalnız tam sayı yazın, örneğin 10000.', crossed: 'En az abone, en çok aboneden büyük.',
      chipMin: (v: string) => `En az ${v} abone`, chipMax: (v: string) => `En çok ${v} abone`, chipViews: (v: string) => `Ortanca en az ${v} izlenme`,
      remove: (name: string) => `Süzgeci kaldır: ${name}`, active: 'Etkin süzgeçler',
      none: 'Bu süzgeçlere uyan kanal yok. Bir süzgeci kaldırın ya da sınırı gevşetin.',
      videos: (channel: string) => `${channel}: örnek videolar`
    }
  },
  en: {
    alert: {
      open: 'When to notify me', multiple: 'At least this many times the usual', multipleHint: 'Between 1.5 and 20.',
      perHour: 'Minimum views per hour', perHourHint: '0 means ignore. A video whose speed is not measured yet is not reported.',
      words: 'Words in the title', wordsHint: 'Separate with commas; one match is enough. Empty means ignore.',
      save: 'Save', cancel: 'Cancel', saved: 'Notification rule saved.',
      number: 'Enter a number.', multipleRange: 'The number must be between 1.5 and 20.', perHourRange: 'The maximum is 100,000,000.',
      invalid: 'The setting stays unchanged until the marked field is fixed.',
      off: 'Notifications are off in Settings; nothing arrives until you turn them on.',
      sentence: {
        multiple: (n: number) => `passes ${n.toLocaleString('en-US')} times its usual views`,
        perHour: (n: number) => `gets at least ${n.toLocaleString('en-US')} views an hour`,
        words: (list: string[]) => `has ${list.map((w) => `“${w}”`).join(' or ')} in its title`,
        sentence: (parts: string[]) =>
          `You are notified when a video ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`
      }
    },
    followers: {
      title: 'Subscriber history', range: 'Range', ranges: { 7: '7 days', 28: '28 days', 90: '90 days', 0: 'All' },
      chart: (channel: string) => `Subscriber measurements of ${channel}`,
      change: (from: string, to: string) => `From ${from} to ${to} subscribers in this range.`,
      flat: (n: string) => `Stayed at ${n} subscribers across the measurements in this range.`,
      none: 'No subscriber measurement in this range. At most one is taken per day when the channel is checked.',
      one: (n: string) => `Only one measurement in this range: ${n} subscribers. A line needs measurements from at least two days.`,
      apart: 'There are gaps longer than two days between measurements; they are not joined because the values are unknown.',
      rounds: 'YouTube rounds subscriber counts. Markers are videos whose publish date is known exactly.',
      mark: (day: string, n: number) => `${day}, ${n} ${n === 1 ? 'video' : 'videos'}`,
      count: (n: string) => `${n} subscribers`, unmeasured: 'No measurement that day',
      more: (n: number) => `and ${n} more`
    },
    niche: {
      subs: 'Subscribers', median: 'Median views', seen: 'Videos in sample', ratio: 'Views per subscriber',
      presets: 'Subscribers', all: 'All', upTo: (v: string) => `Up to ${v}`,
      minSubs: 'Min subscribers', maxSubs: 'Max subscribers', minViews: 'Min median views',
      bad: 'Enter a whole number, for example 10000.', crossed: 'The minimum is larger than the maximum.',
      chipMin: (v: string) => `At least ${v} subscribers`, chipMax: (v: string) => `At most ${v} subscribers`, chipViews: (v: string) => `Median at least ${v} views`,
      remove: (name: string) => `Remove filter: ${name}`, active: 'Active filters',
      none: 'No channel matches these filters. Remove one or loosen the limit.',
      videos: (channel: string) => `${channel}: sample videos`
    }
  }
}
