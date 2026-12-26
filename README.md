# Videofly

Bağlantıyı yapıştır, videoyu kaynaktaki en yüksek kalitede indir. Windows için masaüstü uygulaması.

YouTube, Instagram, X, TikTok, Facebook, Vimeo ve [yt-dlp](https://github.com/yt-dlp/yt-dlp)'nin desteklediği diğer siteler. Oynatma listesi ve kanal, takip, altyazı, dublaj, yalnız ses, klip, SponsorBlock. Türkçe ve İngilizce. Bazı siteler giriş ister; giriş sitenin kendi penceresinde yapılır ve oturum bu bilgisayarda kalır.

> Geliştirme sürüyor, henüz yayımlanmış sürüm yok.

## Çalıştırma

Node.js 24 ve Windows 10/11 gerekir.

```powershell
npm ci
node node_modules/electron/install.js
npm run engines   # yt-dlp, FFmpeg ve Deno: resmî kaynaktan, SHA-256 doğrulamalı
npm run dev
```

| Komut | İş |
| --- | --- |
| `npm run check` | Tip denetimi, testler, derleme |
| `npm run dev:ui` | Arayüz, sahte veriyle tarayıcıda |
| `npm run pack` | `dist/win-unpacked` altında çalışan uygulama |
| `node scripts/e2e-engine.mjs` | Gerçek ağla uçtan uca test |

Ürün ve tasarım kararları: [docs/URUN.md](docs/URUN.md).

## Kullanım sınırı

Yalnız indirme hakkınız olan içerik için kullanın ve sitelerin koşullarına uyun. DRM korumalı içerik desteklenmez. yt-dlp, FFmpeg ve Deno kendi lisanslarıyla ayrı süreç olarak çalışır.
