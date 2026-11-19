# Yayın P0 Turu Raporu (2026-11-19 / 20)

Dal: `yayin/2026-11-19`. Hata kayıtları: `BUGLAR.md` (B-26 – B-36). Test çıktıları: `e2e/results/`.

## 0. Keşif özeti
- **Masaüstü:** Tauri 2 + Microsoft Edge WebView2 (Windows). Rust katmanı: `client/src-tauri/src`.
- **Web:** React/Vite istemcisi (`client/src`). Sunucu Node/Express + Socket.IO, `npm.cmd run start --workspace server`.
- **Medya:** **Medya sunucusu (SFU) yok.** Ses ve görüntü P2P mesh WebRTC. VDS yalnızca sinyalleşme taşıyor. TURN harici (metered.ca).
  - Bu yüzden sunucu tarafında mix-minus, simulcast katmanı ya da abonelik süzme gibi yöntemler uygulanamaz. Koruma iki uçta (istemcide) yapıldı.
- **VDS:** Windows Server 2022, nginx → `127.0.0.1:3001`. Sunucu eskiden RDP penceresinde elle başlatılıyordu. Artık `DuckieServer` zamanlanmış göreviyle çalışıyor, logu `C:\ProgramData\Duckie\logs\server.log`.

## 1. Kök nedenler (kanıtlı)
| İş paketi | Kök neden | Kanıt |
|---|---|---|
| WP2 – kendi sesini duyma | Önceki commit `26d3cc9`, tarayıcı `restrictOwnAudio`'yu "destekliyor" dediği için sistem sesini tutuyordu. Windows 10 Chrome bu ayırmayı yapmıyor, tüm sistem sesini veriyor ve izde `restrictOwnAudio:false` bildiriyor. Sonuç: sohbet sesleri yayına giriyordu. | Vesktop PR #1309, Sharkord #637. e2e `--leak` ile yeniden üretildi: düzeltme öncesinde A, yayın sesinde kendi 600 Hz tonunu -30 dB'de alıyordu (taban -131 dB). |
| WP1 – oyunda takılma | `wgc_capture.rs` içinde `CopyResource`'tan hemen sonra bekleyen `Map(...,0)` vardı. GPU oyunla doluyken yakalama, oyunun GPU kuyruğunun boşalmasını bekliyordu. Ayrıca: GPU/iş parçacığı önceliği yoktu; arayüze aynı anda birden çok kare gidebiliyordu; oyun açıkken yayıncının 1080p60 önizlemesi çiziliyordu. | Kod incelemesi (WP1 raporu). Gerçek oyunlu ölçüm henüz yok (bkz. 10). |
| WP4 – katman | (1) En üstte kalma yalnızca pencere oluşturulurken veriliyordu ve katman hep birincil ekranda açılıyordu. (2) Duckie simge durumundayken WebView2 zamanlayıcıları kısıyordu (5 dk sonra dakikada bir). 15 sn'lik ses kalp atışı gecikiyor, sunucu kullanıcıyı 45 sn'de ses kanalından düşürüyor, katman da kapanıyordu. (3) Konum ve boyut yalnızca pencere yeniden oluşturulunca uygulanıyordu; yükseklik sabit olduğu için orta/alt konum yanlış görünüyordu; ilk durum bir yarış durumunda kayboluyordu. | Kod incelemesi; wry 0.57'de Windows için background throttling ayarı yok. |
| WP3 – eski logolar | Steam'in sürüm bilgisi taşımayan `/steam/apps/<id>/header.jpg` yolu kullanılıyordu. appid 730 için bu yol 2023 tarihli bir dosya veriyor; API'nin verdiği hash'li yol 2026 tarihli dosyayı veriyor (baytlar farklı). Masaüstü Steam'in eski önbellek düzenini okuyordu ve önbellek hiç yenilenmiyordu. | `tools/check-game-art.mjs` canlı çıktısı. |

**Canlı testte bulunan ek hatalar:**
- **B-34 – `/servers/<id>` sayfası yenilenince "Cannot GET":** nginx `/servers/` önekini API'ye yönlendiriyor.
- **B-35 – bir izleyici yayın sesini hiç almıyordu:** `negotiationneeded` olayı kaçırıldığında yayın sesi vericisi hiç müzakere edilmiyordu.
- **B-36 – aynı IP'deki kullanıcılar ses kanalına girerken yasaklanıyordu:** Ses sinyalleşmesi genel yazma kotasını tüketip 429 ve yasak üretiyordu.

## 2. Yayın mimarisi ve değişenler
- **Yakalama (masaüstü):**
  - Windows Graphics Capture ile kare alınıyor; Win11 24H2+'da `MinUpdateInterval` = seçilen aralık × 0,8.
  - D3D11 VideoProcessor, BGRA'dan NV12'ye dönüşümü ve ölçeklemeyi GPU'da tek adımda yapıyor.
  - 3 staging dokusundan **beklemesiz okuma** yapılıyor (`D3D11_MAP_FLAG_DO_NOT_WAIT`).
  - `SetGPUThreadPriority(7)`, yakalama iş parçacığı MMCSS "Capture", ses iş parçacıkları MMCSS "Pro Audio".
  - Arayüz iş parçacığına aynı anda tek gönderim yapılıyor; fazla kareler GPU işinden önce atılıyor; takılırsa JPEG yedek yoluna geçiliyor.
- **Aktarım:** WebView2 paylaşımlı belleği (`PostSharedBufferToScript`) üzerinden `VideoFrame(NV12)` → `MediaStreamTrackGenerator` → WebRTC. H.264 (packetization-mode=1) öncelikli; donanım kodlayıcıya uygun.
- **Kalite:**
  - Normalde `maintain-resolution`, `scaleResolutionDownBy 1`, `maxFramerate` = seçilen fps.
  - Yalnızca bağlantısı sıkışan izleyiciye geçici olarak `maintain-framerate` uygulanıyor.
  - İzlemeyen izleyiciye ~270p/10 fps önizleme gidiyor. "İzle"ye basılınca anahtar kare zorlanıyor.
- **Otomatik denetleyici (ayar yok):**
  - Girdiler: `qualityLimitationReason`, yakalamada atılan kare oranı, kodlayıcının yetişemediği kare oranı ve teslim edilen fps.
  - Sıra: bit hızı → fps → çözünürlük. 30 sn temiz geçerse bir kademe geri çıkılıyor. Oyun algılanması tek başına kaliteyi düşürmüyor.
- **DRM:** Tarayıcı veya oynatıcı penceresinden ~3 sn siyah kare gelirse yayıncıya açıklama gösteriliyor. Koruma aşılmaya çalışılmıyor.
- **Otomatik performans:** Ayarlarda performans/oyun modu anahtarı yok. `data-perf` kendiliğinden açılıyor: oyun algılanınca, yayın yaparken/izlerken ve pencere gizliyken. Yoklamalar gizliyken duruyor.
- **Ses yalıtımı:**
  - **Tarayıcı:** Sistem sesi yalnızca iz `restrictOwnAudio === true` bildirirse (Win11/macOS) ya da sekme paylaşımında tutuluyor; aksi halde atılıp açıklama gösteriliyor.
  - **Masaüstü:** WASAPI süreç loopback'i.
    - Tüm ekran paylaşımında **duckie.exe ağacı hariç** tutuluyor. WebView2 tarayıcı süreci ve ses hizmeti bu ağacın içinde.
    - Tek pencere paylaşımında **yalnızca o pencerenin sürecinin ağacı** dahil ediliyor.
    - Windows 19041 altında ses hiç açılmıyor; tüm cihaz loopback'ine düşülmüyor.
  - **Sızıntı dedektörü (iki uçta, AudioWorklet zarf korelasyonu):**
    - Yayıncıda (0–500 ms): yayın sesi sohbet seslerine benzerse ses kesiliyor.
    - İzleyicide (150–1500 ms, yönlü): yayın sesi izleyicinin kendi mikrofonunun gecikmeli kopyasıysa yalnızca o cihazda susturuluyor. Hoparlör yankısı sızıntı sayılmıyor. Yayın ses düzeyine dokunmak susturmayı kaldırıyor.
  - Yayın sesi ve sohbet sesi her zaman ayrı izler, ayrı öğeler ve ayrı ses düzeyleriyle çalışıyor.
- **Yararlanılan açık kaynak projeler:** Kod kopyalanmadı.
  - **OBS Studio (GPL-2.0):** beklemesiz staging okuma, `SetGPUThreadPriority`, WGC karesini erken bırakma.
  - **Sunshine (GPL-3.0):** kodlamayı hedef hızda tutma.
  - **windows-capture / scap (MIT):** WGC oturum ayarları.
  - **Chromium/libwebrtc (BSD):** `qualityLimitationReason` ve `encoderImplementation`.
  - **Vesktop, Sharkord, datasetto:** Windows 10'da `restrictOwnAudio` davranışı.
  - **PresentMon (MIT):** kullanıcıya yalnızca indirme bağlantısı olarak öneriliyor.

## 3. Performans (önce/sonra)
- **Masaüstü (Duckie + WebView2, gerçek oyun):** Bu ortamda ölçülemedi. VDS'de GPU yok; test makinesinde GPU sayacı ve oyun yok. Ölçüm betiği: `tools/perf-sample.ps1 -Guided` (bkz. 10). Önceki turdaki senin ölçümün: yayın açıkken Duckie ~%42, WebView2 ~%25 CPU.
- **Tarayıcı yolu (Playwright, i7-4790, yazılım kodlama, 2 izleyiciye ayrı kodlama):**
  - Yayıncı CPU'su (tek çekirdeğe göre): 720p30'da ~%150, 1080p60'ta ~%230.
  - İzleyici CPU'su: ~%25–35.
- **VDS (canlı testler sırasında, node.exe):**
  - Ortalama CPU tek çekirdeğin %7,7'si; ortalama ağ alım 38 KB/s, gönderim 4 KB/s.
  - %158 CPU ve 851 MB RAM tepeleri aynı anda çalışan `npm run build`'ten geliyor.
  - Görüntü ve ses VDS'den geçmiyor.

## 4–5. Test sonuçları
Son koşu canlı siteye karşı yapıldı (`https://duckie.com.tr`, `e2e/results/live-2026-11-19T22-47-57.md`):
- Playwright + Chromium, 3 ayrı kullanıcı (S yayıncı, A ve B izleyici).
- Test sunucusu "Duckie E2E Test", ses kanalı "E2E Ses".
- Mikrofonlar sinüs tonu: S=300 Hz, A=600 Hz, B=900 Hz. Yayın içeriği sesi 1200 Hz.

**Sonuç: 2 başarısız kontrol.** İkisi de 1080p kare hızı; nedeni aşağıda.

### A) Ses yalıtımı: kim kimi duydu (dB, canlı)
| Dinleyen | Kimden / iz | 300 Hz | 600 Hz | 900 Hz | 1200 Hz | Sonuç |
|---|---|---|---|---|---|---|
| A | S mikrofonu | **-34.5** | -104.5 | -115 | -126 | S'yi duyuyor |
| A | S yayın sesi | -138 | -133 (kendi sesi **yok**) | -108.9 | **-24.2** | yalnızca yayın tonu |
| A | B mikrofonu | -117.7 | -106.5 | **-34.3** | -107.3 | B'yi duyuyor |
| B | S mikrofonu | **-35** | -105.6 | -115 | -125.7 | S'yi duyuyor |
| B | S yayın sesi | -138.4 | -133.1 | -108.9 (kendi sesi **yok**) | **-24.2** | yalnızca yayın tonu |
| B | A mikrofonu | -102.1 | **-31.5** | -103 | -114.7 | A'yı duyuyor |
| S | A ve B mikrofonları | — | **-33.1** | **-34.5** | — | ikisini duyuyor |
| S → A, S → B (giden yayın sesi) | | -126 / -166 | -124 / -166 | -119 / -147 | **-24.2** | yalnızca 1200 Hz |

**Çapraz ilinti** (en büyük |r|, 0–2 sn gecikme):
| İzleyen | Değer | Gürültü tabanı | Pozitif kontrol |
|---|---|---|---|
| A: kendi sesi ↔ alınan yayın sesi | 0.088 | 0.099 | 0.993 |
| B: kendi sesi ↔ alınan yayın sesi | 0.065 | 0.078 | 0.992 |

Kendi sesin yayında hiçbir gecikmeyle bulunmadığı görülüyor.
- **Pencere paylaşımı yolu (A2):** 0 hata.
- **Sızıntı benzetimi (yerel, `--leak-sim`):**
  - restrictOwnAudio=false bildiren iz: ses atıldı.
  - true bildirip yine de sızdıran iz: dedektör ~8–10 sn içinde kesti. Kestikten sonra 600/900 Hz yok (-99 / -103 dB).
- **Neyin kanıtlandığı:** Tarayıcı yolu ve dedektör kanıtlandı. Masaüstündeki WASAPI dışlama yolu tarayıcı testiyle sınanamaz; `tools/LEAK-TEST.md` ile gerçek bilgisayarda doğrulanmalı.

### B) Kalite: seçilen ve gerçekleşen (canlı, 60 sn)
| Seçim | Gönderilen | Alınan (A) | Sınırlayan | Çözünürlük | fps |
|---|---|---|---|---|---|
| 720p30 | 1280x720 @30, ~1.5 Mbps | 1280x720 @30 | yok | eşleşti | eşleşti |
| 1080p30 (canlı değişim) | 1920x1080 @29, 2.5 Mbps | 1920x1080 @29 | yok | eşleşti | eşleşti |
| 1080p30 (yeniden başlatma) | 1920x1080 @21 | 1920x1080 @20 | cpu | eşleşti | **KALDI** |
| 1080p60 | 1920x1080 @20 | 1920x1080 @20 | cpu | eşleşti | **KALDI** |

- Çözünürlük her durumda seçilenle aynı; sessiz küçültme yok.
- 1080p'deki fps kaybı test makinesinden geliyor: i7-4790, donanım kodlayıcı yok, iki izleyici için ayrı yazılım H.264 kodlaması. Tarayıcı sınırlayıcı neden olarak `cpu` bildiriyor.
- Kanıt (`e2e/results/quiet-*`): makine boşken eski kod (26d3cc9) ve yeni kod aynı fps'i verdi.
- Bu madde donanım kodlayıcılı bir bilgisayarda doğrulanmalı.

### C) Donma (3 dk, canlı, A tarafı)
| Kalite | freezeCount | Toplam donma | framesDropped | packetsLost | Kare arası p99 / max |
|---|---|---|---|---|---|
| 720p30 | 0 | 0 sn | 0 | 0 | 83 / 83 ms |
| 1080p30 | 0 | 0 sn | 0 | 0 | 83 / 83 ms |
| 1080p60 | 0 | 0 sn | 0 | 0 | 67 / 83 ms |

**Giriş-çıkış döngüsü (F):** A ve B 10 kez kanaldan çıkıp girdi ve izlemeyi açıp kapattı.
- Kalan izleyicide donma 0; kodlayıcı ~30 fps; en uzun kodlama duraklaması 0 ms; 429 hatası yok.
- Bu sonuç B-36 düzeltmesinden sonra geçerli. Düzeltmeden önce B 429 alıp bağlanamıyordu.

**Ağ kısıtlaması:** Chromium'un CDP ağ benzetimi WebRTC'nin UDP trafiğine uygulanmıyor. Zayıf ağ testi bu düzenekle yapılamadı. Bunun için işletim sistemi düzeyinde bir araç (clumsy) ya da TURN üzerinden kısıtlama gerekir. VDS'de `tc` yok (Windows) ve medya VDS'den geçmiyor.

### D) "Yayını İzle" → ilk kare (canlı)
| Örnek | n | p50 | p95 | max |
|---|---|---|---|---|
| Yayından Çık + Yayını İzle | 12 | 102 ms | 188 ms | 188 ms |
| Döngü içinde (yeniden katılım + aç/kapa) | 20 | 46 ms | 172 ms | 254 ms |

Hedef 1–2 sn altıydı; ölçülen değerler bunun çok altında. Tam çözünürlüğe geçiş ~340 ms sürüyor; ilk kare 270p önizlemeden geliyor.

### Kaynak
Yayıncının tarayıcısında CPU (tek çekirdeğe göre) 720p30'da ~%150, 1080p'de ~%230. VDS rakamları 3. bölümde.

## 6. Oyun görseli hattı
- **Kaynak sırası:**
  1. Steam `appdetails`: `header_image`/`capsule`, hash'li ve `?t=` sürümlü adresler.
  2. `IStoreBrowseService/GetItems`: kütüphane görselleri.
  3. İsteğe bağlı SteamGridDB (`STEAMGRIDDB_API_KEY`).
  4. IGDB/Wikidata (ad ile).
  5. Yerel mağaza görseli (yalnızca yer tutucu).
  6. Genel simge.
- **Önbellek:**
  - Sunucuda `game-art-cache.json`: TTL 24 saat, ETag/Last-Modified ile yeniden doğrulama, stale-while-revalidate.
  - Negatif önbellek yalnızca gerçek "bulunamadı" için tutuluyor. Şema 2: eski kayıtlar açılışta temizleniyor.
  - İstemcide localStorage şeması 2.
- **Uç:** `GET /api/game-art`. Kimlik doğrulama gerekli; kullanıcı başına dakikada 30 istek.
- **Steam'e giden istekler:** Sunucu başına sıra, istekler arasında en az 1,5 sn, 429 gelirse `Retry-After` kadar bekleme. Anahtarlar yalnızca sunucuda.
- **Test:** `game-art.test.js` 6/6. Canlı kontrolde CS2, Dota 2, Apex ve PUBG için güncel hash'li adresler döndü.

## 7. Oyun içi katman
Kök nedenler 1. bölümde. Düzeltmeler:
- **Durum ve pencere:**
  - Durum Rust'ta tutuluyor (`OverlayStore`), katman ana pencereden bağımsız.
  - Pencere stilleri: `WS_EX_TOPMOST | TRANSPARENT | LAYERED | NOACTIVATE | TOOLWINDOW`. Odak çalmıyor.
- **Üstte kalma ve yerleşim:**
  - `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` ile en üstte kalma yeniden sağlanıyor; sürekli yoklama yok.
  - Katman oyunun monitörüne ve o monitörün DPI'ına göre yerleşiyor.
  - Ekran ve DPI değişiklikleri dinleniyor.
- **Ayarlar:** 6 köşe, boyut, saydamlık, yalnızca konuşanlar (solma geçişli), simgeler, monitör, kısayol. Hepsi canlı uygulanıyor ve kalıcı.
- **Otomatik görünürlük:** Katman yalnızca ses kanalındayken ve oyun ya da tam ekran uygulama algılanınca görünüyor.
- **Arka plan:** Ana pencerede arka plan zamanlayıcı kısması kapatıldı (`additionalBrowserArgs`).
- **Tanılama:** `localStorage['duckie:debug-overlay']='1'` → `%APPDATA%\com.duckie.desktop\overlay-debug.log`.
- **Sınırlar:**
  - Özel tam ekran (exclusive fullscreen) oyunlarda Windows üst pencereleri göstermez; enjeksiyon yapılmayacak. Ayarlarda kenarlıksız mod önerisi var.
  - Anti-cheat açısından: oyuna kanca ya da enjeksiyon yok; yalnızca kendi penceremiz ve sistem genelinde WinEvent dinleme.

## 8. VDS kurulumu ve sağlık
- **Yedek:** `C:\duckie-yedek\2026-11-20-wp`
  - `code\`: değişen 22 dosya
  - `yeni-dosyalar.txt`: yeni eklenen 8 dosya
  - `client-dist\`: eski derleme
  - `data\`: kullanıcı verisinin tam kopyası, 195 MB
  - `index.js.before-spa`, `voiceEngine.js.before-neg`, `shield.js.before-signal`
- **Kopyalama:** 30 dosya, MD5 değerleri eşleşiyor.
  - `tauri.conf.json`'daki VDS sürümü (1.0.35) korundu.
  - VDS'deki eski `.env.example` olduğu gibi bırakıldı.
- **Çalıştırılanlar:**
  - `npm.cmd run build` (çıkış 0).
  - Eski sunucu durduruldu.
  - 3 test hesabı eklendi (`--dry-run` ardından gerçek ekleme; parola dosyası silindi).
  - `DuckieServer` zamanlanmış görevi oluşturulup başlatıldı.
  - Canlı testlerde bulunan 3 düzeltme için iki sunucu yeniden başlatması ve bir istemci derlemesi daha yapıldı.
- **Sağlık:**
  - 3001 dinliyor, `/api/health` 200.
  - nginx üzerinden https `/`, `/overlay.html` ve `/servers/x` (HTML) 200.
  - socket.io yanıt veriyor; sunucu logu temiz.

## 9. Commit'ler ve geri alma
`26d3cc9..HEAD` (en yeniden eskiye):
-` `277680d fix(shield): give voice signaling its own per-IP bucket
-` `0553c10 fix(voice): renegotiate peers whose share-audio/video transceiver was never negotiated
-` `5c673f7 fix(server): serve client index.html for /servers/* page loads proxied by nginx
-` `b7804ff e2e: quiet-machine A/B (merged vs 26d3cc9) shows 1080p fps limit is harness/CPU, not app
-` `6088eed fix: QA findings (leak guard echo false positive, game-art rate limit, activity race)
-` `17b4096 e2e: live target mode, cross-correlation, window path, leak-sim, churn, TTFF; seed script
-` `55b3a44 perf(audio): run loopback threads under MMCSS Pro Audio
-` `3c11e6e Merge WP2: zero self-hearing in stream audio
-` `92a6537 e2e: add --leak and --leak-viewer stream audio leak simulations
-` `1d00e82 tools: save leak-test.ps1 with BOM for Windows PowerShell 5.1
-` `f5eebfd tools: add real-PC stream audio leak test kit
-` `f15a509 Merge WP3: current official game art
-` `bbb6fa3 Merge WP4: in-game overlay
-` `e33a0c6 chore(overlay): keep VoiceBar original line endings
-` `9f849fb docs(overlay): add real-PC test checklist
-` `1e877de fix(overlay): push voice state to native layer, live settings, six anchors
-` `3806fca fix(overlay): keep overlay state in Rust, reassert topmost, place per monitor/DPI
-` `fc6b3f5 Merge WP1: stream capture under game load
-` `6a147c9 docs(buglar): B-26 self-hearing root cause
-` `5e581cb e2e: quick run reports for WP1 and same-load baseline
-` `b1c14fa fix(desktop): gate process loopback on build 19041, capture only the shared window's app
-` `2e12681 refactor(capture): make MMCSS guard reusable for the audio loopback thread
-` `292ea33 tools: guided multi-scenario perf session with per-engine GPU columns and optional PresentMon FPS
-` `97b4e01 fix: drop browser system audio unless restrictOwnAudio is applied; wire leak guard
-` `59bd537 feat: add envelope-correlation leak guard for stream audio
-` `0e6737c fix(client): use resolved game art, send Steam appid, drop stale local art
-` `8b52d1e feat(server): resolve current official game art from Steam with versioned cache
-` `b9215ed perf(stream): pressure-driven controller, stream debug log, paused self-preview, keyframe nudge on watch, DRM warning
-` `24c401b perf(capture): async GPU readback, GPU/MMCSS priority, UI post coalescing, DRM black detection
- (bu rapor commit'i)

**Geri alma:**
- **Kod:** `git revert -m 1 <merge>` ya da tek tek `git revert <sha>`. Dal `main`'e birleştirilmedi.
- **VDS:**
  1. `C:\duckie-yedek\2026-11-20-wp\code\*` → `C:\duckie\` (robocopy).
  2. `yeni-dosyalar.txt` içindekileri sil.
  3. `client-dist` → `C:\duckie\client\dist`.
  4. `Stop-ScheduledTask DuckieServer; Start-ScheduledTask DuckieServer`.
  5. Test hesaplarını silmek için `data\accounts.json` yedeğe döndürülebilir. Bu, o andan sonraki kayıtları da geri alır; bunun yerine hesaplar yönetici panelinden kapatılabilir.
- **Zamanlanmış görevi kaldırmak:** `Unregister-ScheduledTask DuckieServer`. Ardından sunucu eskisi gibi RDP'den başlatılır.

## 10. Gerçek bilgisayarda doğrulanması gerekenler
1. **WP1 performansı:**
   ```
   powershell -ExecutionPolicy Bypass -File tools\perf-sample.ps1 -Guided
   ```
   Senaryolar: boşta / seste / masaüstü yayını / oyun yayını / video yayını. PresentMon kuruluysa oyun FPS'i de ölçülür. Tablonun çıktısını bana gönder.
   Ayrıca `localStorage.setItem('duckie:debug-stream','1')` sonrasında konsoldaki `[stream]` satırlarında `encoderImplementation` değerini kontrol et; donanım kodlayıcı mı görünüyor?
2. **WP2 masaüstü sızıntı testi:** `tools/LEAK-TEST.md` (`tools/leak-test.ps1`, `tools/leak-test-tone.html`). Windows yapı numarasını, yayıncının masaüstü mü tarayıcı mı olduğunu ve izleyicinin ne duyduğunu bildir.
3. **WP4 katman:** `tools/overlay-checklist.md`
   - Pencereli / kenarlıksız / özel tam ekran.
   - Duckie simge durumunda ve başka bir monitördeyken.
   - Ayarlar canlı değişirken.
   - DPI 100/125/150 ve çoklu monitör.
4. **Görev Yöneticisi ve kurtarma:** `tools/process-tree.ps1`.
5. **Görseller:** NV12 renk doğruluğu ve DRM'li içerikte uyarı.
6. **Kare hızı:** 1080p60'ın donanım kodlayıcıyla gerçekten 60 fps gitmesi. Test makinesi yazılım kodlamada ~20 fps'te kalıyor; eski kod da aynı.
