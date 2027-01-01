/** Keşfet uyarıları ve süzgeçleri metinleri; tr ve en aynı anahtarları taşır. */
const plural = (n: string, one: string) => (n === '1' ? one : `${one}s`)

export const explore = {
  tr: {
    open: 'Süzgeçler', title: 'Ayrıntılı süzgeç', apply: 'Uygula', clear: 'Temizle',
    fields: { multiple: 'Kat', views: 'İzlenme', minutes: 'Süre (dakika)', days: 'Yaş (gün)' },
    minLabel: 'En az', maxLabel: 'En çok',
    include: 'Başlıkta geçsin', exclude: 'Başlıkta geçmesin', wordsHint: 'Sözcükleri virgülle ayırın. Büyük harf ve Türkçe harf farkı gözetilmez.',
    badNumber: 'Buraya yalnız sayı yazın.',
    badOrder: (min: string, max: string) => `En az (${min}), en çoktan (${max}) büyük. Birini düzeltin.`,
    chips: {
      label: 'Etkin süzgeçler', remove: (text: string) => `Süzgeci kaldır: ${text}`, clearAll: 'Hepsini temizle',
      min: {
        multiple: (v: string) => `En az ${v} kat`, views: (v: string) => `En az ${v} izlenme`,
        minutes: (v: string) => `En az ${v} dakika`, days: (v: string) => `En az ${v} günlük`
      },
      max: {
        multiple: (v: string) => `En çok ${v} kat`, views: (v: string) => `En çok ${v} izlenme`,
        minutes: (v: string) => `En çok ${v} dakika`, days: (v: string) => `En çok ${v} günlük`
      },
      include: (word: string) => `Geçsin: ${word}`, exclude: (word: string) => `Geçmesin: ${word}`, seen: 'Gördüklerim gizli'
    },
    hideSeen: 'Gördüklerimi gizle',
    seenHidden: (n: number) => (n ? `Gördüğünüz ${n} video gizlendi.` : 'Bu listede gizlenen video yok.'),
    unknownDropped: (n: number) => `${n} video, gereken değeri bilinmediği için elendi.`,
    size: { label: 'Kapak boyu', large: 'Büyük', medium: 'Orta', small: 'Küçük' }
  },
  en: {
    open: 'Filters', title: 'Detailed filters', apply: 'Apply', clear: 'Clear',
    fields: { multiple: 'Multiplier', views: 'Views', minutes: 'Length (minutes)', days: 'Age (days)' },
    minLabel: 'At least', maxLabel: 'At most',
    include: 'Title contains', exclude: 'Title does not contain', wordsHint: 'Separate words with commas. Capitals and accents are ignored.',
    badNumber: 'Enter a number only.',
    badOrder: (min: string, max: string) => `The minimum (${min}) is larger than the maximum (${max}). Change one of them.`,
    chips: {
      label: 'Active filters', remove: (text: string) => `Remove filter: ${text}`, clearAll: 'Clear all',
      min: {
        multiple: (v: string) => `At least ${v}×`, views: (v: string) => `At least ${v} ${plural(v, 'view')}`,
        minutes: (v: string) => `At least ${v} ${plural(v, 'minute')}`, days: (v: string) => `At least ${v} ${plural(v, 'day')} old`
      },
      max: {
        multiple: (v: string) => `At most ${v}×`, views: (v: string) => `At most ${v} ${plural(v, 'view')}`,
        minutes: (v: string) => `At most ${v} ${plural(v, 'minute')}`, days: (v: string) => `At most ${v} ${plural(v, 'day')} old`
      },
      include: (word: string) => `Contains: ${word}`, exclude: (word: string) => `Without: ${word}`, seen: 'Seen videos hidden'
    },
    hideSeen: 'Hide seen',
    seenHidden: (n: number) => (n ? `${n} seen ${n === 1 ? 'video' : 'videos'} hidden.` : 'No videos are hidden in this list.'),
    unknownDropped: (n: number) => `${n} ${n === 1 ? 'video was' : 'videos were'} left out because a needed value is unknown.`,
    size: { label: 'Cover size', large: 'Large', medium: 'Medium', small: 'Small' }
  }
}
