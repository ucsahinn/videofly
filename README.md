<img src="build/icon.svg" width="96" height="96" alt="Videofly logosu">

# Videofly

Bağlantıyı yapıştır, videoyu kaynaktaki en yüksek kalitede indir. Windows için masaüstü uygulaması. Arayüz Türkçe ve İngilizce, görünüm koyu ya da açık.

![Ana ekran](docs/gorseller/ana-ekran.png)

![Keşfet ekranı](docs/gorseller/kesfet.png)

## Ne yapar

- Video ya da yalnız ses (özgün, MP3, M4A, Opus, WAV, FLAC) indirir. Kalite "en yüksek" ya da 8K'dan 360p'ye bir üst sınır olabilir.
- "Her cihazda açılır" seçeneği MP4 (H.264) ister. H.264 çoğunlukla en fazla 1080p sunulur.
- İsterseniz videoyu MKV'ye koyar, canlı yayını site izin veriyorsa baştan kaydeder, dosya adına kanalı ya da yükleme tarihini ekler.
- Bekleyen indirmelerin sırası değiştirilebilir; işler bitince bilgisayar uyutulabilir ya da kapatılabilir (60 saniyelik, vazgeçilebilir geri sayımla).
- Oynatma listesi ve kanal indirir; kanal ya da listeyi takibe alıp yeni videoları kendiliğinden indirir.
- Altyazı, ek dublaj sesi, yalnız bir bölümü (klip) indirme ve YouTube'da sponsorlu bölümleri çıkarma (SponsorBlock).
- **Araştır:** YouTube kanalında hangi videonun olağandan çok izlendiğini, bir videonun en çok tekrar izlenen anlarını, dökümünü ve yorumlarını gösterir; kanalı indirmeden izler, patlayan videoyu haber verir. Niş ve benzer kanal bulur, bir sözcüğe ilgiyi ve videonun arama sırasını gösterir, yükleyeceğiniz başlığı ve kapağı denetler. Bir sözcüğün harf ve soru dallarını, nişteki kanalların patlayan videolarını ve açılışların karşılaştırmasını verir. TikTok hesabının videolarını sayılarıyla listeler. "Dikey kes" en çok izlenen anı tek tıkla dikey ve altyazılı dosya yapar.
- **Düzenle:** inen videodan kesit, dikey (9:16), kare (1:1) ya da 4:5 sürüm, görüntüye işlenmiş altyazı, MP3, GIF ya da kapak görseli üretir; altyazı yoksa konuşmadan çıkarır ve işlemeden önce düzeltmenize izin verir; dökümde seçtiğiniz cümleleri videodan çıkarır; bölümleri ayrı dosyalara ayırır. Özgün dosya değişmez.
- Kapak görseli ve bilgileri dosyaya yazar. Aynı bağlantı ikinci kez eklenirse, listeden kaldırmış olsanız da, haber verir.
- Duraklatma ve sürdürme, aynı anda indirme sayısı, hız sınırı, vekil sunucu, bildirim, tepsi, içe ve dışa aktarma.

## Desteklenen siteler

YouTube, Instagram, X, TikTok, Facebook, Vimeo, Reddit, Twitch ve [yt-dlp](https://github.com/yt-dlp/yt-dlp)'nin desteklediği diğer siteler. Siteler değiştikçe indirmeler geçici olarak aksayabilir. İndirme motoru varsayılan olarak otomatik güncellenir. Elle güncellemek için **Ayarlar → Güncelleme** bölümünü açın.

- Bazı videolar giriş ister. YouTube, Instagram, X, TikTok, Facebook, Vimeo, Reddit ve Twitch için giriş, uygulamanın açtığı site penceresinde yapılır ve oturum bu bilgisayarda saklanır. Bu çalışmazsa Ayarlar'dan Firefox ya da çerez dosyası seçilebilir.
- YouTube bazen "bot değilsin, doğrula" diye karşılık verir. Videofly bir kez bekleyip yeniden dener; sürerse biraz beklemek ya da hesap bağlamak gerekir.

## Kullanım

1. **Yapıştır.** Bağlantıyı kopyalayıp pencerede Ctrl+V'ye basın ya da bağlantıyı sürükleyip bırakın; indirme başlar. Tür, kalite ve klasör alanın altındaki düğmelerden seçilir. Alana bağlantı yerine sözcük yazarsanız YouTube'da arar.
2. **Liste ve kanal.** Oynatma listesi ya da kanal bağlantısında "Tümünü indir", "MP3 olarak indir" ya da "Seç" çıkar. Instagram profili de böyle listelenir (önce Ayarlar'dan Instagram'a giriş yapın). Kanallar Videolar, Shorts, Canlı yayınlar ve Oynatma listeleri sekmelerine ayrılır. Seçim penceresinde arama, sıralama, "son 10 / 25 / 50" ve Shift ile aralık seçimi vardır.
3. **MP3 listesi, albüm olarak.** "MP3 olarak indir" liste adını albüm, sırayı parça numarası olarak yazar ve klasöre bir çalma listesi (.m3u8) koyar.
4. **Klip ve altyazı.** Bağlantıyı alana yapıştırıp "Seçenekler"e basın: altyazı dilleri, ek ses dilleri ve "Yalnız bir bölümünü indir" (başlangıç ve bitiş) oradadır. Klip kesimi görüntüyü yeniden kodlar, bu yüzden daha uzun sürer.
5. **Takip.** "Takip" ekranına kanal ya da liste bağlantısı ekleyin. Videofly açıkken (tepside de olabilir) belirlediğiniz aralıkla bakar; varsayılan bir saattir.
6. **Araştır.** YouTube kanalı ya da videosu, TikTok hesabı ya da sözcük yazın. Listede patlayan videolar üsttedir; başlığına ya da kapağına basıp ayrıntısına bakın, "Bu anı kes" ile o bölümü indirin. Katlar Videofly'ın tahminidir, YouTube'un puanı değildir.
7. **Düzenle.** Biten indirmenin "Diğer işlemler" menüsünden açılır.

![Liste seçimi](docs/gorseller/liste-secimi.png)

## Kurulum

1. [Son sürümden](https://github.com/ucsahinn/videofly/releases/latest) `Videofly-Kurulum-<sürüm>.exe` dosyasını indirin ve çift tıklayın. Yönetici izni gerekmez.
2. Uygulama imzasız olduğu için Windows "bilgisayarınızı korudu" diyebilir: Ek bilgi, sonra Yine de çalıştır.
3. Yeni sürüm çıkınca Videofly açılışta sorar; "Şimdi yükle" derseniz kendini günceller. Elle bakmak için: Ayarlar, Güncelleme.

Bir şey çalışmazsa: Ayarlar, Tanılama, "Sorunları denetle". Raporda bağlantı, başlık, hesap bilgisi ve kullanıcı adı yer almaz.

## Dosyalar nereye gider

- Dosyalar varsayılan olarak İndirilenler klasörünün altındaki `Videofly` klasörüne kaydedilir. **Ayarlar → İndirme** bölümünden veya ana ekrandaki klasör düğmesine tıklayarak değiştirebilirsiniz.
- **Ayarlar → Biçim ve kalite** bölümünde video için görüntü kalitesini, ses için dosya biçimini seçin. Altyazı seçenekleri video modunda **Gelişmiş ayarlar** altındadır.
- Listeler ve kanallar kendi alt klasörüne iner; her site için ayrı klasör isteğe bağlıdır.
- Var olan dosyanın üzerine yazılmaz; ad çakışırsa yeni bir ad verilir.
- "Dosyayı sil" dosyayı Geri Dönüşüm Kutusu'na taşır.
- Ayarlar, liste ve günlükler `%APPDATA%\Videofly`, site oturumları `%LOCALAPPDATA%\Videofly\session` altındadır.

## Bilgisayardan ne çıkar

Videofly'ın kendi sunucusu yoktur. Araştırma ve listeleme için istekler yalnız YouTube, Google, TikTok ve Instagram'a gider:

- **YouTube:** arama, kanal ve video bilgisi, döküm, yorum, arama sırası ve izlenen kanallar. "Her gün denetle" ve abone geçmişi uygulama açıkken kendiliğinden istek yapar.
- **Google:** yazdığınız sözcükler arama önerisi ve Google Trends için gönderilir.
- **TikTok:** yazdığınız hesabın video listesi.
- **Instagram:** yapıştırdığınız profilin gönderi listesi, uygulama içinde açtığınız oturumla.

İndirme ve giriş ilgili siteye, güncelleme GitHub'a, sponsorlu bölüm çıkarma açıksa SponsorBlock'a bağlanır.

İndirme geçmişi (bağlantı, başlık, tarih) yalnız bu bilgisayarda, `%APPDATA%\Videofly` altında tutulur. Ayarlar'dan "İndirme geçmişini tut" kapatılabilir ve "Geçmişi temizle" ile silinir; kapatmak eski kaydı silmez. Arama sırası geçmişi ve kaydedilen videolar da bu bilgisayarda durur.

## Kaynaktan derleme ve çalıştırma

Windows 10/11 ve Node.js 24 ile çalışılır.

```powershell
npm ci
node node_modules/electron/install.js
npm run engines   # yt-dlp, Deno, FFmpeg, whisper.cpp ve konuşma modelini indirir, SHA-256 ile doğrular
npm run dev
```

`npm run engines` yt-dlp ve Deno'yu kendi GitHub sürümlerinden, FFmpeg'i [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) derlemesinden alır. whisper.cpp kendi GitHub sürümünden, model Hugging Face üzerinden gelir (yaklaşık 190 MB); yanındaki Visual C++ çalışma zamanı dosyaları kurulu Visual Studio Build Tools klasöründen kopyalanır.

| Komut | İş |
| --- | --- |
| `npm run build` | Derleme (`out/`) |
| `npm start` | Derlenen uygulamayı açar |
| `npm run pack` | `dist/win-unpacked` altında çalışan uygulama (`Videofly.exe`) |
| `npm run installer` | `dist` altında tek dosyalık kurulum (`Videofly-Kurulum-<sürüm>.exe`) |
| `npm run dev:ui` | Arayüz, sahte veriyle tarayıcıda |

## Testler

| Komut | İş |
| --- | --- |
| `npm run typecheck` | Tip denetimi |
| `npm test` | Birim testleri (Vitest) |
| `npm run check` | Tip denetimi, testler ve derleme |
| `node scripts/smoke-desktop.mjs` | Derlemeden sonra ayrı bir Electron profilinde ayarları, temaları, klavyeyi Düzenle ve "Dikey kes" akışlarını sınar. Ekran görüntülerini `dist/desktop-check-*/` altına yazar. |
| `node scripts/e2e-engine.mjs` | Derlenmiş uygulamayı gerçek ağla uçtan uca sınar |
| `node scripts/e2e-ui.mjs [bağlantı]` | Arayüzden tek bir indirmeyi sınar |
| `node scripts/e2e-research.mjs [kanal]` | Araştırmadan dikey dosyaya bütün zinciri gerçek YouTube verisiyle sınar; `ONLY=arama` video sayfası istemeyen adımlarda durur |

Son üç komuttan önce `npm run engines` ve `npm run build` gerekir. Gerçek sitelere bağlandıkları için sonuç sitenin o anki durumuna bağlıdır.

Ürün ve tasarım kararları: [docs/URUN.md](docs/URUN.md). Sürüm notları: [CHANGELOG.md](CHANGELOG.md).

## Sınırlar

- Yalnız indirme hakkınız olan içerik için kullanın ve sitelerin koşullarına uyun.
- DRM korumalı içerik desteklenmez.
- X, Facebook ve Reddit profillerinin tamamı indirilemez; gönderi bağlantısı gerekir. Instagram profili için uygulama içinden giriş gerekir ve en çok 1.000 gönderiye bakılır.
- Yalnız Windows.
- Uygulama imzasız derlenir; Windows SmartScreen uyarı gösterebilir.

## Lisans

Videofly [GPL-3.0](LICENSE) ile lisanslanır: kullanabilir, değiştirebilir ve dağıtabilirsiniz; dağıttığınız değişikliklerin kaynağını da aynı lisansla açmanız gerekir.

Videofly'ın kullandığı motorlar ayrı süreç olarak çalışır ve kendi lisanslarıyla gelir. Lisans metinleri `npm run engines` sonrasında `resources/bin` altındadır ve paketlenen uygulamaya da kopyalanır.

| Motor | Lisans |
| --- | --- |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Kaynak kodu Unlicense; dağıtılan exe GPLv3+. Exe içindeki bileşenlerin lisansları ayrıca listelenir |
| [FFmpeg](https://ffmpeg.org) (gyan.dev "essentials" derlemesi, ffmpeg ve ffprobe) | GPL v3 |
| [Deno](https://deno.com) | MIT |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) ve [OpenAI Whisper](https://github.com/openai/whisper) modeli (konuşmadan altyazı) | MIT |
| Microsoft Visual C++ çalışma zamanı (whisper.cpp için) | Microsoft dağıtılabilir bileşen koşulları |

Arayüzde kullanılan paketlerin ve yazı tiplerinin lisansları `npm run pack` sırasında `THIRD_PARTY_NOTICES.txt` dosyasında toplanır ve paketin `resources` klasörüne konur.
