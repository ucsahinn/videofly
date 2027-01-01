/** Düzenleyicide parça listesi ve temizlik metinleri; tr ve en aynı anahtarları taşır. */
export const parts = {
  tr: {
    title: 'Parçalar',
    hint: 'Kesiti seçip “Parça ekle” ile listeye alın. Birden fazla parça sırayla birleşir.',
    add: 'Parça ekle',
    limit: (n: number) => `En çok ${n} parça eklenebilir.`,
    undo: 'Geri al',
    part: (n: number) => `Parça ${n}`,
    range: (start: string, end: string, length: string) => `${start} - ${end}, süre ${length}`,
    total: (length: string) => `Toplam süre ${length}`,
    actions: (n: number) => `Parça ${n} seçenekleri`,
    up: 'Yukarı taşı',
    down: 'Aşağı taşı',
    remove: 'Sil',
    moved: (n: number, to: number) => `Parça ${n}, ${to}. sıraya taşındı`,
    removed: (n: number) => `Parça ${n} silindi`,
    editing: (n: number) => `Parça ${n} düzenleniyor`,
    split: 'Oynat çizgisinden böl',
    splitHint: 'Oynat çizgisinden böl (S)',
    splitFail: 'Burada bölünemez: iki yarı da en az 1 saniye olmalı.',
    result: 'Sonuç',
    results: { one: 'Tek dosya', many: 'Ayrı dosyalar' },
    lossless: 'Hızlı kes',
    losslessHint: 'Kalite aynı kalır, saniyeler sürer; başlangıç birkaç saniye öne kayabilir',
    losslessJoin: 'Kalite aynı kalır, saniyeler sürer; her parça birkaç saniye erken başlayabilir. Yakın parçaların arasında attığınız yer geri gelebilir, tam kesim için bunu kapatın',
    losslessOff: {
      noCut: 'Önce bir kesit ya da parça seçin.',
      output: 'Yalnız MP4 video için kullanılır.',
      busy: (list: string) => `Yalnız kesme yapılırken kullanılır. Açık olan: ${list}.`
    },
    busy: {
      vertical: 'dikey çıktı', headline: 'başlık', burn: 'altyazı işleme', silence: 'sessizlikleri atma',
      drop: 'döküm kesimi', loudness: 'ses eşitleme', denoise: 'gürültü azaltma'
    },
    silenceHint: 'Konuşma arasındaki uzun boşlukları çıkarır.',
    denoise: 'Gürültüyü azalt',
    denoiseHint: 'Arka plandaki uğultu ve hışırtıyı bastırır.',
    loudnessHint: 'Kısık ve yüksek yerleri dengeli bir düzeye getirir.',
    goTo: (time: string) => `${time} anına git`,
    findWords: 'Dolgu ve yinelenen sözcükleri bul',
    wordsNone: 'Dolgu sesi ya da yinelenen sözcük bulunamadı.',
    repeatsPick: 'Art arda yinelenen sözcükler',
    repeatsHint: 'İkileme olabilir; kesmeden önce bakın.',
    makes: {
      single: (n: number) => `${n} parça tek dosyada`,
      many: (n: number) => `${n} ayrı dosya`,
      lossless: 'hızlı kesme',
      denoise: 'gürültüsü azaltılmış'
    },
    estimate: (length: string, size: string) => `${length}, yaklaşık ${size}`
  },
  en: {
    title: 'Parts',
    hint: 'Pick a clip and press “Add part”. Several parts are joined in order.',
    add: 'Add part',
    limit: (n: number) => `You can add up to ${n} parts.`,
    undo: 'Undo',
    part: (n: number) => `Part ${n}`,
    range: (start: string, end: string, length: string) => `${start} - ${end}, length ${length}`,
    total: (length: string) => `Total length ${length}`,
    actions: (n: number) => `Part ${n} options`,
    up: 'Move up',
    down: 'Move down',
    remove: 'Delete',
    moved: (n: number, to: number) => `Part ${n} moved to position ${to}`,
    removed: (n: number) => `Part ${n} deleted`,
    editing: (n: number) => `Editing part ${n}`,
    split: 'Split at the playhead',
    splitHint: 'Split at the playhead (S)',
    splitFail: 'Cannot split here: both halves need at least 1 second.',
    result: 'Result',
    results: { one: 'One file', many: 'Separate files' },
    lossless: 'Quick cut',
    losslessHint: 'Quality stays the same and it takes seconds; the start may move a few seconds earlier',
    losslessJoin: 'Quality stays the same and it takes seconds; each part may start a few seconds earlier. What you cut between close parts can come back, turn this off for exact cuts',
    losslessOff: {
      noCut: 'Pick a clip or a part first.',
      output: 'Only works for MP4 video.',
      busy: (list: string) => `Only works when you are just cutting. Turned on: ${list}.`
    },
    busy: {
      vertical: 'vertical output', headline: 'headline', burn: 'burned-in captions', silence: 'silence removal',
      drop: 'transcript cuts', loudness: 'loudness levelling', denoise: 'noise reduction'
    },
    silenceHint: 'Cuts the long gaps between speech.',
    denoise: 'Reduce noise',
    denoiseHint: 'Softens hum and hiss in the background.',
    loudnessHint: 'Brings quiet and loud passages to a steady level.',
    goTo: (time: string) => `Go to ${time}`,
    findWords: 'Find filler and repeated words',
    wordsNone: 'No filler sounds or repeated words found.',
    repeatsPick: 'Words said twice in a row',
    repeatsHint: 'The repeat may be on purpose; check before cutting.',
    makes: {
      single: (n: number) => `${n} ${n === 1 ? 'part' : 'parts'} in one file`,
      many: (n: number) => `${n} separate files`,
      lossless: 'quick cut',
      denoise: 'noise reduced'
    },
    estimate: (length: string, size: string) => `${length}, about ${size}`
  }
}
