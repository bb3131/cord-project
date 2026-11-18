# Denetim Raporu — 2026-11-18

Hata listesi: `BUGLAR.md`. Ürün planı: `YOL_HARITASI.md`.

## 1. Yayın sistemi

### Varsayım
İstekteki "istenen davranış" alanı boş bırakılmıştı. Örnek listedeki maddeler hedef kabul edildi:
- Kalite ön ayarları: 720p30, 1080p30, 1080p60, kaynak.
- Donanım kodlayıcı seçimi.
- Sistem sesi aç/kapa.
- Pencere veya tam ekran.
- İzleyici sınırı.
- Başlat/durdur ve önizleme.
- Düşük gecikme modu.
- Oyuna etkisi az.
- Otomatik yeniden bağlanma.

### Mevcut zincir
- **Yakalama:**
  - Masaüstü: WGC → JPEG kare akışı → `nativeCapture.js` → `VideoFrame`.
  - Tarayıcı: `getDisplayMedia`.
- **Kodlama:** WebRTC (WebView2 / Chromium). contentHint `detail`; `maintain-resolution`.
- **Taşıma:** P2P mesh, SFU ve TURN yok. Başlangıç bitrate 4 Mbps, aralık 1,5–16 Mbps.
- **İzleyici:** `<video>`.

### Önceki turlarda yapılanlar
- Tek seçici. Kalite seçimi gerçekten uygulanıyor; 480p'ye düşme sorunu giderildi.
- Monoton zaman damgaları sayesinde takılma azaldı.
- İzleyici kendi sesini duymuyor (süreç ağacı hariç loopback).
- Tarayıcıda siyah ekran düzeldi.

### Açık iş (B-19 ve öneriler, öncelik sırasıyla)
1. **Yalnızca izleyenlere gönderim (YAPILDI, B-19).** İzlemeyene ~270p / 10 fps önizleme gider. İzleyici `stream:watch` / `stream:unwatch` sinyali yollar. Yayıncı, izlemeyen bağlantıda video göndericisine `replaceTrack(null)` uygular. Mesh'te yükleme bant genişliği izleyici sayısıyla doğrusal arttığı için en büyük kazanç budur.
2. **İzleyici sınırı.** Mesh'te pratik üst sınır 1080p60 için yaklaşık 4–5 izleyicidir. Bunun üstü SFU (LiveKit) gerektirir; `docs/` altında arşivlenmiş LiveKit notları var.
3. **Düşük bant genişliğinde akıcılık (YAPILDI).** Min bitrate tabanı 300 kbps'e inmeli. Şu anki 1500 kbps tabanı zayıf bağlantıda kare kaybına yol açıyor.
4. **Yeniden bağlanma (YAPILDI).** ICE koptuğunda bağlantıyı yeniden kurmadan önce `restartIce()` denenmeli.
5. **H.264.** `packetization-mode=1` ve High profil tercih edilmeli; donanım kodlayıcı kullanımı artar.
6. **Düşük gecikme modu.** İzleyicide `jitterBufferTarget` 0 olmalı. Bunun bedeli, ağ dalgalanmasında daha çok takılmadır.

### Uçtan uca test
Yayıncı ve 2 izleyiciyle canlı test bu oturumda yapılamadı: tarayıcı paneli gizliydi ve iki hesapla gerçek ağ gerekiyor.
Önerilen elle test:
- 1080p60 yayın açılır.
- İki izleyicide `chrome://webrtc-internals` → `inbound-rtp` alanlarında `frameHeight` = 1080 ve `framesPerSecond` ≈ 60 doğrulanır.

## 2. Masaüstü optimizasyonu

| Değişiklik | Önce | Sonra |
|---|---|---|
| Oyun taraması (`detect_game_activity`) | Senkron, arayüz iş parçacığında, 5 sn'de bir | Arka plan iş parçacığında, 15 sn'de bir |
| Kurulu oyun yolu karşılaştırması | Her taramada her oyun için yeniden normalize | Bir kez hesaplanır (`install_prefix`) |
| Oyun kapak görseli | Her taramada diskten okunup base64 | Bellekte önbellek |
| Başlangıç ayarı (`reg.exe`) | Arayüzü bloklar | `spawn_blocking` |
| Güncelleme denetimi | Sık | 30 dakikada bir |
| Sayfa yenilenince yakalama | İş parçacıkları açık kalıyordu (sızıntı) | `on_page_load` ile kapanır |
| Performans / Oyun Modu | Yok | Var (aşağıda) |

**Ölçüm notu:** Bu makinede Rust araç zinciri yok. Derleme VDS'de `cargo check` ile doğrulandı. Gerçek işlemci ve kare süresi ölçümü için öneri:
- Bir oyun açıkken Görev Yöneticisi'nde `msedgewebview2.exe` ve `duckie.exe` toplam işlemci kullanımı, değişiklikten önce ve sonra 60 sn ortalamayla karşılaştırılır.
- Beklenen kazanç: oyun taramasından gelen 5 sn'lik takılmaların kaybolması.

### Performans / Oyun Modu
- **Yer:** Ayarlar → Masaüstü Uygulaması.
- **Seçenekler:** "Oyun algılanınca" (varsayılan), "Her zaman açık", "Kapalı".
- **Açıkken:**
  - Tüm animasyonlar 1 ms'ye iner.
  - Geçişler kapanır.
  - `backdrop-filter` bulanıklığı kapanır.
  - `will-change` sıfırlanır.
- **"Animasyonları azalt":** Ayrı bir anahtar; kalıcı olarak animasyonları kısaltır.
- **Kod:** `client/src/utils/performanceMode.js`, `index.css` sonu.
- **Doğrulama:** Tarayıcıda `data-perf="on"` iken hesaplanan `animation-duration` = 0.001s.
- **Yapılmayan:** "Donanım hızlandırma" anahtarı. WebView2 GPU bayrağı pencere oluşmadan önce verilmeli (`additionalBrowserArgs`); bu, ayarın diske yazılıp yeniden başlatmada okunmasını gerektiriyor. Sonraki iş.

## 3. Oyun içi sesli sohbet katmanı (UYGULANDI)
- **Nasıl açılır:** Ayarlar → Masaüstü Uygulaması → Oyun İçi Katman → "Katmanı göster". Varsayılanı kapalı. Sesli kanala katılınca açılır, ayrılınca kapanır.
- **Pencere:** Rust tarafında `src-tauri/src/overlay.rs` açar.
  - Saydam, kenarlıksız, gölgesiz, her zaman üstte, görev çubuğunda yok.
  - `focused(false)` ile açıldığı için oyundan odak çalmaz.
  - `set_ignore_cursor_events(true)` ile tıklamalar katmandan geçip oyuna gider.
  - Ana pencere kapanınca katman da kapanır.
- **Sayfa:** `client/overlay.html` + `client/src/overlay/overlay.js`.
  - React yok; paket yaklaşık 2 kB.
  - Zamanlayıcı ya da ağ bağlantısı yok. Yalnızca `overlay:state` olayı gelince listeyi çizer.
  - Satırlar kimliğe göre korunur, böylece konuşma halkası titremez.
- **İçerik:** Sesli kanaldaki herkes, sen dahil.
  - Avatar (yoksa renkli baş harf) ve ad.
  - Konuşanda yeşil halka; konuşma bitince 300 ms'de solar.
  - Susturma ve sağırlaştırma simgeleri (SVG). En çok 12 kişi gösterilir.
- **Veri akışı:** `VoiceBar.jsx` → `utils/gameOverlay.js` → `emitTo('overlay', 'overlay:state')`. Aynı durum ikinci kez gönderilmez. Katman yüklenince `overlay:ready` ile durumu yeniden ister.
- **Ayarlar:**
  - Aç/kapa.
  - Konum: sol üst, sol orta, sol alt.
  - Boyut: küçük, orta, büyük.
  - Saydamlık: %20-100.
  - Yalnızca konuşanlar.
  - Aç/kapa kısayolu: varsayılan `Ctrl+Shift+O`. `tauri-plugin-global-shortcut` sayesinde oyun odaktayken de çalışır. Geçersiz ya da başka bir uygulamanın kullandığı kısayolda hata gösterilir.
- **İzinler:** `capabilities/overlay.json`, katman penceresine yalnızca `core:event:default` verir.
- **Yan düzeltme:** `on_page_load` artık yalnızca ana pencerede yayını durduruyor. Aksi halde katman açılınca süren yayın kapanırdı.
- **Sınırlar:**
  - Kenarlıksız ve pencere modunda çalışır.
  - Özel tam ekranda (exclusive fullscreen) Windows üst pencereleri göstermez. Bu bir Windows kısıtıdır; kullanıcıya kenarlıksız mod önerilir.
  - Katman yalnızca birincil monitörde açılır.
  - Konuşma göstergesi sunucu üzerinden gelir; yaklaşık 100-300 ms gecikme olabilir.
- **Hile koruması:** DLL enjeksiyonu, oyuna kanca ya da bellek okuma yok; yalnızca ayrı bir üst pencere. Anti-cheat riski düşük. Bazı turnuva istemcileri üst pencereleri yasaklayabilir; o durumda katman kapatılır.
- **Doğrulama:**
  - VDS kontrol kopyasında `cargo check --release`: 0 hata, 0 uyarı.
  - Vite derlemesi geçiyor; overlay paketi ayrı.
  - Tauri arayüzü taklit edilerek tarayıcıda denendi: satırlar, konuşma halkası, "yalnızca konuşanlar", saydamlık, boyut ve HTML enjeksiyonunun engellenmesi.
  - Gerçek bir oyunun üstünde ve gerçek Tauri penceresinde test yapılmadı.
- **Not:** Yeni Rust bağımlılığı var (`tauri-plugin-global-shortcut 2.4.1`). `Cargo.lock` ilk masaüstü derlemesinde güncellenecek.

## 4. VDS raporu (45.133.36.17)
Hiçbir operasyonel değişiklik yapılmadı; tümü onay bekliyor. Bulgular ve önerilen adımlar:

| # | Bulgu | Öneri | Risk |
|---|---|---|---|
| V1 | Node süreci servis olarak değil, oturumda çalışıyor | `nssm` ile Windows servisi + otomatik yeniden başlatma | Geçişte birkaç saniye kesinti |
| V2 | SSH parola girişi açık | `PasswordAuthentication no` (anahtar zaten var) | Anahtar kaybolursa erişim kaybı |
| V3 | Veri yedeği zamanlanmamış | `C:\ProgramData\Duckie\data` için günlük zamanlanmış görev, 14 gün sakla | Yok |
| V4 | nginx günlükleri döndürülmüyor | Haftalık döndürme görevi | Yok |
| V5 | Cloudflare arkasında gerçek IP alınmıyor | nginx `real_ip_header CF-Connecting-IP` + Cloudflare IP aralıkları | Yanlış ayarda IP sınırları herkesi aynı sayar |
| V6 | Windows Server Evaluation lisansı | Süre bitiminde saatlik yeniden başlatma olur; lisans planı gerekli | Yüksek (iş sürekliliği) |
| V7 | Windows Update ve Defender ayarları | Etkin saatler + Defender'da `C:\duckie` için yalnızca tarama dışlama değil, gerçek zamanlı koruma açık | Düşük |
| V8 | RDP/WinRM dış erişimi | Güvenlik duvarında yalnızca yönetici IP'sine izin | Yanlış IP'de kilitlenme |
| V9 | Sertifika yenileme | Yenileme görevinin varlığı ve son çalışma tarihi kontrol edilmeli | Yok |

## 5. Commit listesi (dal `denetim/2026-11-18`)
- `1fc502f` — denetim öncesi anlık görüntü
- `569abc2` — perf(desktop): oyun taraması ve başlangıç ayarı arka plana, yakalama oturumu yenilemede kapanır
- `c5f5279` — fix(guvenlik): rol hiyerarşisi, ffmpeg girdi kısıtı, mesaj kaybı/yinelenme
- `f7e46f2` — feat(masaustu): Performans / Oyun Modu
- (bu belge commit'i)

## 6. Geri alma
- **Tek commit:**
  ```
  git revert <commit>
  ```
- **Dalın tamamı:** `main` hiç değişmedi, dal birleştirilmediyse yapılacak bir şey yok. Birleştirildiyse:
  ```
  git revert -m 1 <merge-commit>
  ```
- **VDS:** Değişiklikler 2026-11-18'de `C:\duckie` altına kopyalandı. 28 dosyanın MD5 değeri yerel kopyayla eşleşiyor. Liste: `C:\duckie-yedek\deployed-denetim.txt`.
  - Değiştirilen 21 dosyanın eski hâli `C:\duckie-yedek\2026-11-18-denetim` altında.
  - Yeni eklenen 7 dosya aynı klasördeki `yeni-dosyalar.txt` içinde listeli.
  - VDS'deki `Cargo.toml` sürüm satırı (1.0.33) korundu, yalnızca `tauri-plugin-global-shortcut` satırı eklendi.
  - Geri almak için yedekteki dosyalar `C:\duckie` altına geri kopyalanır ve `yeni-dosyalar.txt` içindekiler silinir. Ardından Node yeniden başlatılır ve istemci yeniden derlenir.
