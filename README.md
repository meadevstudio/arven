# Arven — Parfüm inceleme uygulaması

Arven, erkek, kadın ve unisex parfüm koleksiyonunu koku ailesi, notalar ve yayılım bilgisiyle keşfetmeye yarayan bir React + Vite uygulamasıdır. Türkçe, İngilizce ve Arapça için yuvarlak bayrak düğmeleri bulunur. Puan ve kalıcılık gösterilmez.

## Çalıştırma

```bash
npm install
npm run dev
```

Şişe görselleri `public/images` klasöründeki yerel WebP dosyalarından yüklenir. Katalog 60 ml şişeler için USD fiyatlarını `src/data.js` dosyasından alır. Yerel ve Vercel ortamlarında `/api/usd-try` uç noktası yaklaşık TL fiyatını hesaplamak için son yayımlanan referans kuru sağlar. Uygulama son başarılı kuru saklar ve sayfa açıkken saat başı yeniler.

## GitHub / Vercel güncellemesi

Yayımlarken `src`, `public` ve `api` klasörlerini proje kökündeki yapılandırma dosyalarıyla birlikte kullanın. Arşivlenen parfümler `src/archived-perfumes.js` dosyasında saklanır. Uygulama aktif kataloğu `src/data.js` dosyasından yükler.

Vercel için build komutu `npm run build`, çıktı klasörü `dist` olmalıdır. `node_modules`, `.npm-cache` ve `release` klasörlerini GitHub'a yüklemeyin.
