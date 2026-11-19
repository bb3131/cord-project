# Yayın Sistemi Yeniden Düzenleme Raporu (2026-11-19)

Dal: `yayin/2026-11-19`. Ayrıntılı hata kaydı: `BUGLAR.md` (B-25 ve sonrası). Test raporları: `e2e/results/`.

## 1. Regresyonun kök nedeni (B-25)
Yayın açıkken duckie.exe ~%42, msedgewebview2 ~%25 CPU kullanıyordu. Neden, masaüstü yayınının kullandığı yerel yakalama hattıydı. Her karede, 1080p60'ta saniyede 60 kez, şunlar oluyordu:
1. Kare GPU'dan CPU'ya okunuyordu.
2. CPU'da ölçekleniyordu.
3. CPU'da JPEG'e kodlanıyordu.
4. IPC ile WebView'a gidiyordu.
5. WebView'da `createImageBitmap` ile çözülüyordu.
6. `new VideoFrame` ile kopyalanıyordu.
7. WebRTC kareyi yeniden kodluyordu.

İlk yüklemede (`4138a60`) bu hat yoktu; `getDisplayMedia` kullanılıyordu ve CPU yükü yoktu. Hat, WebView2'nin kendi kaynak seçicisini kaldırmak için eklenmişti. WebView2'de uygulama yakalanacak kaynağı kendisi seçemiyor (`ScreenCaptureStarting` yalnızca izin verip reddedebiliyor), bu yüzden `getDisplayMedia`'ya dönmek seçiciyi geri getirirdi. Git geçmişinde bu iki nokta arasında commit olmadığı için bisect yapılamadı; neden, kod incelenerek bulundu.

## 2. Yayın sistemi değişiklikleri
### Mimari (masaüstü)
| | Önce | Sonra |
|---|---|---|
| Ölçekleme ve renk | CPU, BGRA | GPU: D3D11 VideoProcessor, BGRA'dan NV12'ye (BT.709) |
| GPU'dan okunan veri | Tam BGRA (1440p'de ~8 MB) | Yalnızca NV12 (1080p'de ~3 MB) |
| Kodlama/çözme | JPEG kodlama + JPEG çözme + WebRTC | Yalnızca WebRTC (H.264 öncelikli, donanım kodlayıcı açık) |
| Sayfaya aktarım | Tauri Channel IPC (kopya) | WebView2 paylaşımlı bellek (`PostSharedBufferToScript`), 3 tamponluk halka |
| Kare başına tam kopya | ≥4 | 2 |
| İş parçacığı | Yakalama + 2-4 JPEG | Yalnızca yakalama |
| Yedek yol | — | Paylaşımlı bellek yoksa eski JPEG yolu kendiliğinden açılır |

### Davranış
- **Anında izleme:** İzlemeyen kişiye ~270p/10 fps önizleme gidiyor. "Yayını İzle" anında yeniden pazarlık yapılmadan tam kaliteye geçiliyor ve kodlayıcı anahtar kare üretiyor.
- **Seçilen kalite:** Normalde `maintain-resolution`, `scaleResolutionDownBy 1`, `maxFramerate` = seçilen fps. Yalnızca belirli bir izleyicinin bağlantısı gerçekten sıkışırsa ona giden görüntü geçici olarak `maintain-framerate`'e geçiyor; ağ düzelince geri dönüyor.
  - Sıkışma tanımı: `qualityLimitationReason=bandwidth` ve fps, hedefin %60'ının altında.
  - Ajanın önce önerdiği "her zaman `maintain-framerate`" ayarını e2e testi yakaladı: 1080p'yi sessizce 540p'ye indiriyordu. Bu yüzden değiştirildi.
- **Otomatik CPU uyarlaması:** Masaüstünde `qualityLimitationReason=cpu` art arda iki kez görülürse yakalama kare hızı kademeli düşürülüyor. 30 sn sorunsuz geçerse bir kademe geri çıkılıyor. Kullanıcıya açık bir ayar yok.
- **Yeniden başlatma hatası:** Yayıncı yayını kapatıp açınca izleyen kişi "bağlantı kuruluyor"da takılıyordu (önceki kodda 3/3 tekrarlandı). Düzeltildi: alıcı görüntüyü kendi akışında tutuyor.
- **Kalite tercihi:** Kayıtlı kalite tercihi açılışta eziliyordu; düzeltildi.

### Ses (yankı yok)
- **Masaüstü:** WASAPI process loopback, `EXCLUDE_TARGET_PROCESS_TREE` ile duckie.exe ağacını dışarıda bırakıyor. WebView2 tarayıcı süreci ve onun ses hizmeti bu ağacın içinde.
  - Düzeltildi: WebView2 süreç kimliği alınamazsa artık ses hiç alınmıyor (eskiden sohbet sesi sızabiliyordu).
  - Düzeltildi: Duckie'yi başlatan uygulamalar yüzünden oluşan sızıntı.
  - Tüm cihaz loopback'ine düşüş yok.
- **Tarayıcı:** `restrictOwnAudio: true` (Chromium 141+), `systemAudio: 'include'`, EC/NS/AGC kapalı. Tarayıcı `restrictOwnAudio`'yu uygulamamışsa ekran veya pencere paylaşımının sesi atılıyor ve kullanıcıya uyarı gösteriliyor. Sekme paylaşımında ses kalıyor.
- **İzleyici:** Yayın sesi ayrı bir iz ve ayrı bir öğe. Yalnızca o yayını izlerken çalıyor. İzleme ekranında ayrı ses düzeyi kaydırıcısı var.

### Otomatik optimizasyon (ayar yok)
- "Performans / Oyun Modu" ve "Animasyonları azalt" anahtarları kaldırıldı.
- `data-perf` şu durumlarda kendiliğinden açılıyor: oyun algılanınca, yayın yaparken veya izlerken, pencere gizliyken.
- Açıkken animasyonlar, geçişler, `backdrop-filter`, `filter` ve süs amaçlı döngü videoları kapanıyor.
- Pencere gizliyken 11 yoklama duruyor (`visibleInterval`). `protectedMedia` her ekran karesi yerine yalnızca yeni video karesinde çiziyor. Duvar kağıdı döngüsü perf modunda duruyor.

### Süreç dayanıklılığı (bölüm 5.5)
- **Ortam:** Tüm pencereler aynı WebView2 ortamını ve aynı veri klasörünü kullanıyor (wry 0.57 ile doğrulandı). Yani tek bir msedgewebview2 ağacı var.
- **Job Object:** `process_guard.rs`, WebView2 tarayıcı sürecini ve torunlarını `KILL_ON_JOB_CLOSE` ile bir Job Object'e bağlıyor. Duckie kapanınca veya çökünce WebView2 süreçleri de kapanıyor.
- **`ProcessFailed` kurtarma:**
  - Görüntü süreci çökerse `Reload()` yapılıyor.
  - Tarayıcı süreci çökerse Duckie `--recovered` ile yeniden başlıyor ve kullanıcı ses kanalına geri dönüyor (`voiceResume.js`).
  - Yayın kendiliğinden yeniden başlamıyor; kullanıcının yeniden açması gerekiyor.

### İncelenen açık kaynak projeler
Kod kopyalanmadı, yalnızca yaklaşımlar örnek alındı.
- **OBS Studio (GPL-2.0):** Yakalama dokusunu ara dokuya kopyalayıp GPU'da işleme. NV12'de UV düzleminin konumu.
- **Microsoft WebView2 SharedBuffer örneği:** Paylaşımlı bellek olay akışı.
- **windows-rs / webview2-com (MIT/Apache-2.0):** API imzaları.
- **LiveKit ve mediasoup:** SFU'ya geçiş yalnızca yol haritası maddesi olarak değerlendirildi; bu sürümde P2P mesh korundu.

## 3. Performans: önce ve sonra
**Masaüstü (Duckie + WebView2):** Bu oturumda ölçülemedi. Gerçek GPU ve WebView2 gerekiyor; VDS'de GPU ya da etkileşimli oturum yok.

| Senaryo | Önce (senin ölçümün) | Sonra |
|---|---|---|
| Yayın açık, duckie.exe | ~%42 CPU | Ölçülmedi. Tahmin ~%3-6 (JPEG kalktı) |
| Yayın açık, msedgewebview2 | ~%25 CPU, GPU ~%20 | Ölçülmedi. Tahmin donanım H.264 ile ~%5-10 |

Ölçüm için yeni masaüstü sürümünü derleyip yayın açıkken şunu çalıştır:
```powershell
powershell -ExecutionPolicy Bypass -File tools\perf-sample.ps1 -Seconds 60
```
Çıktı bir özet tablo ve bir CSV. Sonucu bana gönder. Önce/sonra karşılaştırması için aynı komutu eski sürümde de çalıştırabilirsin.

**Tarayıcı yolu:** Playwright ile ölçüldü. Ortam: i7-4790, headless Chromium, yazılım kodlama, 1080p'de 2 izleyici.

| Aşama | Yayıncı CPU (önce) | Yayıncı CPU (sonra) | İzleyici CPU |
|---|---|---|---|
| 720p30 | ~133 % | ~126 % | ~22 % |
| 1080p60 | 219–260 % | ~256 % | ~33 % |

CPU değerleri tek çekirdeğe göre (%100 = bir çekirdek dolu). Tarayıcı yolu değişmediği için bu değerlerin aynı kalması bekleniyordu; burada kazanç yalnızca `keepFramesFlowing` kopyasının kalkmasından geliyor.

## 4. Test sonuçları
Testler yerel izole sunucuda, VDS'ye kurulan kodla birebir aynı koda karşı çalıştırıldı. Ayrıntı: `e2e/results/run-2026-11-19T10-13-33.md`.

**Ses matrisi (A): 25/25 geçti.**
| Dinleyen | S mikrofonu (300 Hz) | Diğer izleyici | Yayın sesi izinde |
|---|---|---|---|
| A | duydu | B (900 Hz) duydu | yalnızca 1200 Hz; kendi sesi (600 Hz) yok (-138 dB) |
| B | duydu | A (600 Hz) duydu | yalnızca 1200 Hz; kendi sesi (900 Hz) yok (-110 dB) |
| S | — | A ve B duyuldu | giden yayın sesi yalnızca 1200 Hz, giden mikrofon yalnızca 300 Hz |

**Kalite (B): çözünürlük 6/6 eşleşti. fps 1080p'de ~20 (cpu sınırı).**
| Seçim | Gönderilen | Alınan | Sınırlayan | freezeCount |
|---|---|---|---|---|
| 720p30 | 1280x720 @30 | 1280x720 @30 | yok | 0 |
| 1080p30 (canlı değişim) | 1920x1080 @29 | 1920x1080 @29 | yok | 0 |
| 1080p30 (yeniden başlatma) | 1920x1080 @20 | 1920x1080 @20 | cpu | 0 |
| 1080p60 | 1920x1080 @20 | 1920x1080 @20 | cpu | 0 |

1080p'de fps'nin tutmaması bu test makinesinden kaynaklanıyor: yazılım kodlayıcı her izleyici için ayrı kodlama yapıyor. Tarayıcı nedeni `cpu` olarak raporluyor. Bu madde gerçek bilgisayarında, donanım kodlayıcıyla doğrulanmalı.

**Donma (C):** 150 sn'de freezeCount 0, framesDropped 0, packetsLost 0. Kare arası p99 50 ms, en çok 100 ms.

**İlk kare (D):**
- "Yayını İzle" tıklamasından ilk kareye 48–161 ms. Tam çözünürlüğe 157–262 ms.
- Yayın yeniden açılınca izlemeye devam eden kişiye görüntü ~3,3 sn'de geliyor (önceki kodda hiç gelmiyordu).

## 5. VDS kurulumu ve sağlık
- **Ön kontrol:** VDS'deki 23 dosya `afeb37c` sürümüyle aynıydı. `Cargo.toml` ve `tauri.conf.json`'daki VDS sürüm satırları (1.0.34) korundu; bu dosyalara yalnızca bizim değişikliklerimiz uygulandı.
- **Yedek:** `C:\duckie-yedek\2026-11-19-yayin`. İçinde değişen 23 dosya, `yeni-dosyalar.txt` (3 yeni dosya) ve `client-dist` (eski dist, 92 dosya) var.
- **Kopyalama:** 26 dosya kopyalandı, MD5 değerleri eşleşiyor.
- **Derleme:** `npm.cmd run build` çıkış kodu 0; `overlay.html` dahil.
- **Başlatma:** Sunucuyu sen RDP penceresinden yeniden başlattın. SSH'tan başlatılsaydı oturum kapanınca ölürdü.
- **Sağlık:**
  - node 6272, oturum 2, 3001 portu dinliyor.
  - `/api/health` 200. nginx https üzerinden `/`, `/api/health`, `/overlay.html` ve socket.io yanıt veriyor.
  - Hata kaydında yalnızca yeniden başlatma anına ait 2 bağlantı hatası var.
  - Canlı site yeni paketi (`main-v3xYHNo-.js`) sunuyor; tarayıcı konsolunda hata yok.
- **Medya sunucusu yok:** Ses ve görüntü P2P. VDS yalnızca sinyalleşme taşıyor (node ~%0,1 CPU, ~61 MB). TURN harici (metered.ca).

## 6. Commit'ler ve geri alma
- `21b85bb`: feat(yayin): JPEG'siz yerel yakalama, otomatik performans, süreç koruması
- `9536d0d`: fix(yayin): yeniden başlatmada izleyici takılması, kalite sabitliği; e2e düzeneği
- (bu rapor commit'i)

**Kodu geri almak:**
```
git revert 9536d0d 21b85bb
```
Dal `main`'e birleştirilmedi; birleştirilmediyse geri alınacak bir şey yok.

**VDS'yi geri almak:**
1. `C:\duckie-yedek\2026-11-19-yayin` altındaki dosyaları `C:\duckie` altına geri kopyala.
2. `yeni-dosyalar.txt` içindeki dosyaları sil.
3. `client-dist` klasörünü `C:\duckie\client\dist` altına geri kopyala:
   ```
   robocopy C:\duckie-yedek\2026-11-19-yayin\client-dist C:\duckie\client\dist /E
   ```
4. RDP'deki pencereden sunucuyu yeniden başlat.

## 7. Yapılamayanlar / yalnızca gerçek bilgisayarda doğrulanabilecekler
1. **Masaüstü CPU/GPU ölçümü:** `tools\perf-sample.ps1`. Yeni masaüstü sürümünün derlenmesi gerekiyor; bu derleme yapılmadı.
2. **Yeni yakalama hattının doğruluğu:**
   - Paylaşımlı bellek olayının gelip gelmediği. Gelmezse 4 sn sonra JPEG yoluna düşülür; konsolda `[duckie] Paylaşılan bellekle...` uyarısı görünür.
   - NV12 renkleri. Yeşil veya kaymış renk görülürse sürücü hizalaması sorunu vardır.
   - Donanım H.264 kodlayıcının gerçekten seçildiği.
3. **Masaüstünde sistem sesi:** Oyun sesi gidiyor mu, sohbet sesi gitmiyor mu? Gerçek bir oyun ve konuşmayla denenmeli.
4. **1080p60'ın gerçekten 60 fps gitmesi:** Donanım kodlayıcılı bir makinede doğrulanmalı.
5. **Zayıf ağ testi:** Chromium'un ağ kısıtlaması WebRTC'yi etkilemiyor; clumsy gibi işletim sistemi düzeyinde bir araç gerekiyor.
6. **Süreç dayanıklılığı:** msedgewebview2'yi öldürme senaryoları ve Görev Yöneticisi görünümü.
   - `tools\process-tree.ps1 -OutFile once.txt` → senaryo → `-OutFile sonra.txt`.
   - Beklenen: görüntü süreci öldürülünce sayfa yenilenir ve oturum geri gelir; duckie.exe öldürülünce hiçbir msedgewebview2 kalmaz (betik "YETIM" satırı göstermez).
7. **Görev Yöneticisi'ndeki ayrı "Microsoft Edge WebView2" satırı:** Windows 10 bu süreçleri pencere sahipliğine göre ayrı gruplar. Job Object bu görünümü değiştirmez. Seçenekler:
   - **A) Olduğu gibi kalmak (önerilen, 2026-11-19'da kullanıcı tarafından SEÇİLDİ):** tek süreç ağacı, yetim süreç yok; Windows 11'de büyük olasılıkla Duckie altında gruplanır.
   - **B) Fixed Version WebView2 runtime'ı paketlemek:** kurulum +150-200 MB büyür ve runtime güvenlik güncellemelerini biz yapmak zorunda kalırız. Süreç adı yine msedgewebview2 olur.
   - **C) Electron'a geçmek:** Görev Yöneticisi'nde tek "Duckie" grubu görünür. Ama büyük bir geçiş maliyeti var, RAM kullanımı artar ve Rust yakalama katmanının yeniden bağlanması gerekir.
8. **Üretimde çok kullanıcılı tarayıcı testi:** Yapılmadı, çünkü canlı sitede test hesabı açmak gerekirdi. Aynı testler aynı koda karşı yerel izole sunucuda çalıştırıldı.
9. **`tauri.conf.json` açıklamaları:** VDS'deki sürüm artırma betiği bu dosyayı yeniden yazarken Türkçe açıklamaları bozuyor gibi görünüyor. Düzeltildi, ama betik bir sonraki çalışmada yeniden bozabilir.
