# Videofly: ürün kararları

**Asıl iş:** bağlantıyı yapıştır, videoyu kaynaktaki en yüksek kalitede al. Araştır ve Düzenle bunun iki yanıdır: indirmeye değer videoyu ve anı bul, indikten sonra paylaşılacak hâle getir. YouTube, Instagram, X, TikTok, Facebook ve yt-dlp'nin desteklediği diğer siteler.

## Özellikler

| Özellik | Videofly |
| --- | --- |
| Bağlantı yapıştırma, toplu bağlantı | Var. Pencerenin her yerinde Ctrl+V, sürükle-bırak, çoklu metin |
| Smart Mode (sabit tercih) | Var. Tercih cümlesi her zaman görünür, tek tıkla indirir |
| Kalite, codec, HDR, 60 fps, 8K | Var. Varsayılan: kaynaktaki en iyisi; inen dosya ffprobe ile ölçülüp gösterilir |
| Yalnız ses | Var: özgün, MP3, M4A, Opus, WAV |
| Playlist ve kanal | Var. Tümünü indir ya da seç |
| Kanal/playlist aboneliği | Var: Takip |
| Altyazı ve otomatik altyazı, dublaj sesleri | Var |
| Klip (yalnız bir bölüm) | Var |
| Uygulama içi tarayıcı ve giriş | Var: site penceresi hem giriş hem "bu sayfadaki videoyu indir" |
| Uygulama içi arama | Var: aynı alana metin yazılınca YouTube araması |
| Eşzamanlı indirme, hız sınırı, vekil sunucu | Var |
| Duraklat, sürdür, yeniden dene | Var |
| İçe/dışa aktarma | Var |
| Bildirim, tepsi, uyku engelleme, kopya uyarısı | Var |
| Küçük görsel, metadata, bölümler | Var. Ek: SponsorBlock |
| Pano izleme | Var |
| Kanal, video ve sözcük araştırması | Var: Araştır. YouTube ve TikTok hesabı; hesap ve anahtar istemez |
| İndirmeden kanal izleme | Var: hız, başlık değişikliği, patlama bildirimi (en çok 25 kanal) |
| Dikey sürüm, altyazı işleme, sessizlik atma, GIF | Var: Düzenle. Yeni dosya üretir |
| Arama hacmi, SEO ya da "viral" puanı | **Yok.** Açık verisi yok, uydurulmaz |
| AI ses ayırma, video büyütme | **Yok.** İndirme işi değil |
| Günlük sınır, lisans, reklam, anket | **Yok** |

DRM korumalı içerik desteklenmez ve korumayı aşma denenmez.

## Mimari

Electron + React + TypeScript. Motorlar ayrı süreç: yt-dlp, FFmpeg, Deno (YouTube'un JS doğrulaması için). Site değişikliklerini yt-dlp güncellemesi çözer, uygulama sürümü gerekmez; güncelleme resmî GitHub sürümünden SHA-256 doğrulanarak alınır.

- `src/shared/types.ts`: iki tarafın tek sözleşmesi
- `src/main`: motor, kuyruk, abonelik, hesap, saklama
- `src/renderer`: arayüz; `npm run dev:ui` ile sahte API üzerinde Electron'suz açılır
- Veri: `%APPDATA%\Videofly`; tarayıcı oturumu `%LOCALAPPDATA%\Videofly\session`. Oturum çerezleri Electron'un ayrı `persist:accounts` bölümünde; yt-dlp'ye iş başına geçici dosyayla verilir ve iş bitince silinir.

Neden Electron: site oturumları için gerçek tarayıcı bölümü gerekiyor. Resmî `electron.exe` değiştirilmeden dağıtılır: her derlemede değişen imzasız exe antivirüslerde itibar uyarısı doğuruyor. Yayın kanalı ileride Microsoft Store (MSIX).

## Tasarım

**Akılda kalacak tek şey:** ilerleme çubuğu yok. Videonun kendi görseli, indikçe soluktan soldan sağa renklenir. Bittiğinde satır tam renklidir. Geri kalan her şey sessizdir.

- Renk: siyah, sarı, beyaz (kullanıcı kararı, 27.12.2026). Koyu tema zemin `#0A0A0A`, yüzey `#181818`, çizgi `#2E2E2E`, metin `#F7F7F7`, ikincil `#ABABAB`; vurgu sarı `#FFC542` (üstünde `#0A0A0A` metin). Açık tema zemin `#F3F3F3`, yüzey `#FFFFFF`, çizgi `#D9D9D9`, metin `#0A0A0A`, ikincil `#555555`. Başarı `#58CFA0`/`#0C6B48`, hata `#FF8A80`/`#B3261E`.
- Yazı: başlık ve öğe adları Bricolage Grotesque, arayüz Onest. Orantılı rakam kullanılır (Onest tabular "1" boşluk açıyor); canlı değerlerin titremesini en az genişlik önler.
- Yerleşim: sola dayalı tek sütun. Üstte bağlantı alanı, hemen altında tercih bir **cümle** olarak durur: "Video olarak, en yüksek kalitede, özgün biçimde, Videofly klasörüne indir". Altı çizili her parça bir menü açar. Önizlemeli pencereler iki sütundur, 760 px altında teke iner; önizleme, ayar değiştirilirken ekranda kalır.
- Boş ekran bir davettir, servis logosu duvarı değil.
- Büyük harf etiket, orta noktayla dizilmiş meta, ok eklenmiş düğme, gradyan süs yok. Kart ızgarası yok; tek istisna kapak duvarıdır: yan yana duran video kapakları, altında başlık, kat ve eylemler. Duvardaki öğenin çerçevesi, zemini, gölgesi ve iç boşluğu olmaz. Kapaklar karşılaştırılan şeyin kendisidir.
- Karşılaştırılan sayılar cümleye gömülmez; büyük değer, altında kısa adıyla, kutusuz yan yana durur. Bilinmeyen sayı için uydurma değer yazılmaz.
- Araştır'ın araçları arama alanının altında hep görünür; araç kapalı başlık arkasına saklanmaz. Katlama yalnız açıklama ve ek ayar içindir.
- Metin: düz Türkçe, fiille başlar. Hata ne olduğunu ve ne yapılacağını söyler.

## Listeler, kanallar ve müzik

- **Liste satırı üç yol sunar:** "Tümünü indir", "MP3 olarak indir", "Seç". İlk ikisi tek tıktır.
- **Kanal bağlantısı** sekmelere ayrılır: Videolar, Shorts, Canlı yayınlar, Oynatma listeleri. Shorts, normal videolarla hiçbir zaman sessizce karışmaz. "Tümünü indir" kanalda hangi sekmelerin ineceğini sayılarıyla sorar; varsayılan yalnız Videolar.
- **Seçim penceresi** toplu iş içindir: arama, sıralama (en yeni, en eski, en çok izlenen, süre), "son 10 / 25 / 50", "indirilmemişler", Shift ile aralık seçimi. Seçim sekmeler arasında korunur. Altta video/ses ve kalite seçimi, toplam adet ve süre durur.
- **Müzik listesi:** liste adı albüm, sıra parça numarası olur, kapak gömülür, klasöre çalma listesi (.m3u8) yazılır.
- **Grup satırı:** aynı listeden inenler tek satırda toplanır ("42 videodan 12'si indi"), açılınca tek tek görünür; duraklat, sürdür, hatalıları yeniden dene ve klasörü aç grubun tamamına uygulanır. 500 videoluk kanal, listeyi boğmaz.
- **Araştır**, tahmini tahmin diye söyler: kat, videonun yakın tarihli komşularının ortancasına bölünmesidir ve tanımı ekranda yazar. Yeterli komşu yoksa sayı verilmez. YouTube bilgiyi eksik verirse "yok" değil "alınamadı" denir.
- **İzleme** indirme yapmaz ve yalnız herkese açık kanal akışını saatte bir okur; yt-dlp ve hesap çerezleri kullanılmaz.
- **Takip**, kanalda hangi sekmelerin izleneceğini sorar; varsayılan yalnız Videolar.
