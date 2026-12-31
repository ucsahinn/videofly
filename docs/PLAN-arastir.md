# Araştır ve Düzenle: plan

Hedef zincir: patlayan videoyu bul → nedenini anla → en çok izlenen anı kes → dikey ve altyazılı yap. Hepsi bilgisayarda; anahtar, hesap, kredi yok.

## Ölçülen gerçekler (31.12.2026, yt-dlp 2026.12.12)

- Kanal listesi: 30 video 3,5 sn; izlenme yuvarlanmış, tarih kaba, Shorts sekmesinde izlenme yok.
- `https://www.youtube.com/feeds/videos.xml?channel_id=UC…`: son 15 video ve Shorts, kesin izlenme, beğeni ve yayın anı; 15 dakika önbellekli. İzleme bunun üstüne kurulur. `?playlist_id=UULF…` yalnız videoları, `UUSH…` yalnız Shorts'ları verir (UC'den sonraki kimlikle; belgesiz önek, boş gelirse kanal akışına dönülür).
- Tek video: beğeni, yorum sayısı, abone, etiket, bölüm, 100 parçalık "en çok tekrar izlenen" eğrisi, 5 sn. Yorumlar (60) 6 sn. Döküm (json3) 6 sn.
- Öneri ucu: `suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=&gl=&oe=utf8&q=`; belgesiz, hata sessiz geçilir.
- Paketteki FFmpeg (essentials): subtitles/ass, loudnorm, silencedetect, gblur, crop, palettegen, scdet, tile var; whisper yok.

## Kararlar

- Kat = izlenme / yakın 20 komşunun ortancası. Shorts ve videolar ayrı ölçülür. Tanım arayüzde yazılır.
- Arama hacmi, "SEO puanı", virallik puanı yok: veri yok, uydurulmaz.
- Yapay zekâ anahtarı yok; bunun yerine döküm ve sayılar kopyalanmaya hazır metin olur.
- Bot denetiminde araştırma durur; indirmeyi riske atmaz. İzleme yalnız RSS kullanır.
- Özgün dosyaya dokunulmaz; düzenleme yeni dosya üretir.

## Aşamalar

1. Araştır ekranı: kanal, video, sözcük, izlenen kanallar (hız, başlık değişikliği, patlama bildirimi), döküm, yorum, CSV.
2. Düzenle: klip, 9:16, altyazı işleme, sessizlik silme, ses düzeyi, MP3, GIF.
3. Sonra, ayrı onayla: isteğe bağlı whisper.cpp dökümü, inen dosyaların altyazısında arama, Ollama ile başlık ve özet.
4. İndirme isteklerinden (rakiplerin GitHub oylarına göre): takip süzgeci (başlık, süre, tarih), dosya adı şablonu, bölümlere ayırma, liste sırasını çevirme, saklama süresi, zamanlanmış indirme, canlı yayını baştan kaydetme.
