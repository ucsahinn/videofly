/** Düzenleyicinin zaman çizgisi ve oynatıcı metinleri; tr ve en aynı anahtarları taşır. */
export const timeline = {
  tr: {
    play: 'Oynat', pause: 'Duraklat', playHint: 'Oynat (Boşluk)', pauseHint: 'Duraklat (Boşluk)',
    mute: 'Sesi kapat', unmute: 'Sesi aç', playClip: 'Kesiti oynat',
    back: '1 saniye geri', backHint: 'Geri (Sol ok; Shift ile 5 sn)', forward: '1 saniye ileri', forwardHint: 'İleri (Sağ ok; Shift ile 5 sn)',
    setStart: 'Başlangıcı buraya al', setStartHint: 'Başlangıç buraya (I)', setEnd: 'Bitişi buraya al', setEndHint: 'Bitiş buraya (O)',
    zoomIn: 'Yakınlaştır', zoomOut: 'Uzaklaştır', zoomHint: 'Ctrl ve fare tekerleği', zoomValue: (n: string) => `${n} kat`,
    tracks: 'Görüntü kareleri ve ses dalgası',
    newLength: (d: string) => `Yeni dosya yaklaşık ${d}.`,
    silenceCount: (count: number, seconds: string) => `${count} yerde, toplam ${seconds} saniye atılacak.`,
    silenceNone: 'Bu eşikte atılacak sessizlik yok.', silenceLoading: 'Sessizlikler aranıyor…',
    silenceFailed: 'Sessizlikler burada ölçülemedi. Dosya oluşturulurken yine atılır.'
  },
  en: {
    play: 'Play', pause: 'Pause', playHint: 'Play (Space)', pauseHint: 'Pause (Space)',
    mute: 'Mute', unmute: 'Unmute', playClip: 'Play selection',
    back: 'Back 1 second', backHint: 'Back (Left arrow; Shift for 5 s)', forward: 'Forward 1 second', forwardHint: 'Forward (Right arrow; Shift for 5 s)',
    setStart: 'Set start here', setStartHint: 'Start here (I)', setEnd: 'Set end here', setEndHint: 'End here (O)',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', zoomHint: 'Ctrl and mouse wheel', zoomValue: (n: string) => `${n}x`,
    tracks: 'Video frames and audio waveform',
    newLength: (d: string) => `The new file is about ${d}.`,
    silenceCount: (count: number, seconds: string) => `${count} ${count === 1 ? 'place' : 'places'}, ${seconds} seconds in total, will be removed.`,
    silenceNone: 'No silence to remove at this length.', silenceLoading: 'Looking for silences…',
    silenceFailed: 'Silences could not be measured here. They are still removed when the file is made.'
  }
}
