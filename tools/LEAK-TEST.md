# Yayın sesi sızıntı testi (gerçek PC)

Amaç: yayıncının yayın sesinde sesli sohbetteki kişilerin sesi olmamalı; izleyen kendi sesini yayından duymamalı.

Gerekenler: yayıncı (Y) bir Windows PC'de, izleyici (İ) başka bir cihazda; ikisi aynı Duckie ses kanalında.

## Hazırlık (izleyici, tarayıcıda)

1. Duckie'yi tarayıcıda aç, F12 > Console: `localStorage.setItem('duckie:debug-audio', '1')`, sayfayı yenile.
2. Konsolda saniyede bir `[duckie:debug-audio] {"label":"izleyici:…","score":…,"lagMs":…}` satırı görünür
   (yalnızca bir yayın izlenirken). `score` 0,6 üstü ve art arda iki kez ise sızıntı sayılır.
3. Yayıncı tarayıcı kullanıyorsa aynı bayrağı onun konsolunda da aç: `"label":"yayinci"` satırları çıkar.

## Test

1. Y: `powershell -NoProfile -ExecutionPolicy Bypass -File tools\leak-test.ps1` (440 Hz kesik ton, 120 sn).
2. Y: Duckie'de tüm ekranı paylaş, "Sistem sesini de paylaş" açık.
3. İ: "Yayını İzle". 440 Hz kesik ton yayından duyulmalı.
4. İ: 20 sn boyunca konuş (veya telefonda `tools/leak-test-tone.html` sayfasını açıp mikrofona yakın tut).
5. İ: yayından kendi sesini GERİ duymamalı.

## Beklenen sonuçlar

| Yayıncı | Beklenen |
| --- | --- |
| Masaüstü uygulaması, Windows 10 2004+ / 11 | 440 Hz var, İ'nin sesi yok. İ konsolunda `score` 0,3 altında. |
| Masaüstü, Windows 10 1909 veya eski | Yayın sesi hiç yok, "Sistem sesi … ayrılamadı" uyarısı. |
| Tarayıcı, Windows 10 | Yayın sesi hiç yok, "Bu tarayıcı veya Windows sürümü …" uyarısı. Sekme paylaşırsa sekme sesi var. |
| Tarayıcı, Windows 11 (Chrome/Edge 141+) | 440 Hz var, İ'nin sesi yok. |
| Herhangi biri sızdırırsa | ~8 sn içinde Y'de "Yayın sesinde sesli sohbetteki konuşmalar algılandı" ve yayın sesi kesilir; bekçisi olmayan eski yayıncıda İ'de "Bu yayının sesinde kendi sesin duyuluyor" ve yayın sesi yalnızca İ için kapanır. |

Tek pencere testi (masaüstü): ton dosyasını (`%TEMP%\duckie-leak-test-440.wav`) bir oynatıcıda aç, yalnızca o
pencereyi paylaş. Yayında yalnızca o oynatıcının sesi olmalı; başka uygulamaların sesi olmamalı.

Sonuç olarak bildir: Windows yapı numarası (betik yazar), yayıncı tarayıcı mı masaüstü mü, İ duydu mu, konsoldaki
son 5 `debug-audio` satırı.
