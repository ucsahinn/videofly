# Araştır ve Düzenle: plan

Hedef zincir: patlayan videoyu bul → nedenini anla → en çok izlenen anı kes → dikey ve altyazılı yap. Hepsi bilgisayarda; anahtar, hesap, kredi yok.

## Ölçülen gerçekler (31.12.2026, yt-dlp 2026.12.12)

- Kanal listesi: 30 video 3,5 sn; izlenme yuvarlanmış, tarih kaba, Shorts sekmesinde izlenme yok.
- `https://www.youtube.com/feeds/videos.xml?channel_id=UC…`: son 15 video ve Shorts, kesin izlenme, beğeni ve yayın anı; 15 dakika önbellekli. İzleme bunun üstüne kurulur. `?playlist_id=UULF…` yalnız videoları, `UUSH…` yalnız Shorts'ları verir (UC'den sonraki kimlikle; belgesiz önek, boş gelirse kanal akışına dönülür).
- Tek video: beğeni, yorum sayısı, abone, etiket, bölüm, 100 parçalık "en çok tekrar izlenen" eğrisi, 5 sn. Yorumlar (60) 6 sn. Döküm (json3) 6 sn.
- Öneri ucu: `suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=&gl=&oe=utf8&q=`; belgesiz, hata sessiz geçilir.
- Paketteki FFmpeg (essentials): subtitles/ass, loudnorm, silencedetect, gblur, crop, palettegen, scdet, tile var; whisper yok.

## Kararlar

- Kat = izlenme / yakın 20 komşunun ortancası. Shorts ve videolar ayrı ölçülür; 3 günden yeni video başkasının ölçüsüne girmez. Tanım arayüzde yazılır.
- Arama hacmi, "SEO puanı", virallik puanı yok: veri yok, uydurulmaz. Rekabet etiketi de kaldırıldı: başlık eşleşmesi rekabeti ölçmez. YouTube, yayın saatinin uzun vadede etkisinin bilinmediğini ve tercih edilen bir süre olmadığını söylüyor ([kaynak](https://support.google.com/youtube/answer/141805)); "en iyi saat" ve "en iyi süre" gösterilmez.
- Yapay zekâ anahtarı yok; bunun yerine döküm ve sayılar kopyalanmaya hazır metin olur.
- Bot denetiminde araştırma durur; indirmeyi riske atmaz. İzleme yalnız RSS kullanır.
- Özgün dosyaya dokunulmaz; düzenleme yeni dosya üretir.

## Aşamalar

1. Araştır ekranı: kanal, video, sözcük, izlenen kanallar (hız, başlık değişikliği, patlama bildirimi), döküm, yorum, CSV.
2. Düzenle: klip, 9:16, altyazı işleme, sessizlik silme, ses düzeyi, MP3, GIF.
3. İkinci tur: patlayanlar, Dikey kes, kaydedilenler, karşılaştırma, sonuç süzgeçleri, hızlanma işareti, takip süzgeci, bölümlere ayırma, altyazı araması.
4. Sonra: kapak değişikliği geçmişi, video başına izlenme çizgisi, aynı yaştaki son 10 videoyla sıralama (örnek birikince).
   Karar (01.01.2027): Videofly bütün özelliklerini kendi içinde taşır. Dış programa bağlanan (Ollama, LM Studio) ya da sonradan inen parça yoktur; whisper.cpp FFmpeg gibi kurulumla gelir.
   Rakiplerdeki "sunucu ister" denen özelliklerin yerel karşılığı (kullanıcı isteği, 01.01.2027): niş bulucu (öneri dalları + arama), Google Trends YouTube ilgisi, arama sırası, reklam işareti (`yt_ad`), değiştirilebilir RPM ile gelir aralığı, kanal denetimi ve YouTube Studio CSV'si, kareden kapak yapıcı, veriden öneriler, kapak değişikliği geçmişi, izlenme çizgisi. Uydurma puan ve arama hacmi yazılmaz.
5. İndirme isteklerinden (rakiplerin GitHub oylarına göre): dosya adı şablonu, liste sırasını çevirme, saklama süresi, zamanlanmış indirme, canlı yayını baştan kaydetme.
