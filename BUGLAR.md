# BUGLAR — Denetim 2026-11-18

Dal: `denetim/2026-11-18`. Önem dereceleri: Kritik / Yüksek / Orta / Düşük.
Durum: **Düzeltildi** (kod + doğrulama var), **Açık** (bilinçli olarak sonraya bırakıldı), **Yanlış alarm** (incelendi, sorun yok).

| ID | Yer | Önem | Durum |
|----|-----|------|-------|
| B-01 | server/src/invites.js `sanitizeRoles` | Kritik | Düzeltildi |
| B-02 | server/src/invites.js `installBotToServer` | Kritik | Düzeltildi |
| B-03 | server/src/invites.js `updateServerMember` (role) | Kritik | Düzeltildi |
| B-04 | server/src/messageMedia.js `runFfmpeg` | Yüksek | Düzeltildi |
| B-05 | server/src/index.js `/users/search` | Yüksek | Düzeltildi |
| B-06 | server/src/auth.js `createAdminAccount` | Yüksek | Düzeltildi |
| B-07 | server/src/channelMessages.js + client useStore `sendMessage` | Yüksek | Düzeltildi |
| B-08 | client/src/store/useStore.js `loadChannelMessages` | Yüksek | Düzeltildi |
| B-09 | client/src/pages/ServerPage.jsx gönderim hatası | Yüksek | Düzeltildi |
| B-10 | server/src/index.js server change listener | Yüksek | Düzeltildi |
| B-11 | server/src/index.js `emitServerVoiceState` | Yüksek | Düzeltildi |
| B-12 | server/src/invites.js `findWebhook` | Orta | Düzeltildi |
| B-13 | client/src/components/Bots/BotMessageParts.jsx link düğmesi | Orta | Düzeltildi |
| B-14 | client/src-tauri/src/lib.rs oyun taraması / başlangıç ayarı | Yüksek | Düzeltildi |
| B-15 | client/src-tauri/src/lib.rs yakalama oturumu | Yüksek | Düzeltildi |
| B-16 | client/src/components/DesktopActivityTracker.jsx, DesktopUpdater.jsx | Orta | Düzeltildi |
| B-17 | client OAuthConsentPage reddet yönlendirmesi | Yüksek (iddia) | Yanlış alarm |
| B-18 | Bildirimler: sunucu sessize alma / yalnızca bahsetmeler | Yüksek | Açık (özellik yok) |
| B-19 | Yayın: video herkese tam kalitede gönderiliyor (izlemeyenlere de) | Yüksek | Düzeltildi |
| B-20 | server/test/oauth-provider.test.js | Düşük | Açık (kararsız test) |
| B-21 | Mesaj düzenlemede AutoMod / zaman aşımı kontrolü | Yüksek | Açık |
| B-22 | DM düzenle/sil olayları karşı tarafa anlık gitmiyor | Orta | Açık |
| B-23 | Loglarda token maskeleme | Orta | Açık |
| B-24 | Davet önizlemesi fazla alan döndürüyor | Orta | Açık |

---

## B-01 Rol listesi güncellemesiyle yetki yükseltme
- **Açıklama:** `manageRoles` izni olan ama yönetici olmayan bir üye, `PATCH /api/servers/:id` ile rol dizisini yeniden sıralayıp kendi rolünü en üste taşıyabiliyordu. Yönetici rolünün üstüne geçince herkesi atabiliyor, rolleri silebiliyordu.
- **Kök neden:** `sanitizeRoles` sırayı doğrudan istemcinin gönderdiği diziden alıyordu. Yalnızca izin ekleme kısıtlıydı; hiyerarşi kontrolü yoktu.
- **Düzeltme:** Sahip ya da yönetici değilsen, kendi en yüksek rolün ve üstündeki roller aynı sırada ve değişmeden kalmak zorunda. Aksi halde 403 döner. Korunan roller her durumda eski verisiyle yazılır.
- **Doğrulama:** `server/test/role-hierarchy.test.js` geçiyor. Test şunları denetler:
  - Rolünü yukarı taşıma → 403.
  - Üste rol ekleme → 403.
  - Üst rolü silme → 403.
  - Üst rolü düzenleme → yok sayılır.
  - Kendi altına rol ekleme → 200.

## B-02 Bot rolü en üste konuyordu
- **Açıklama:** Bot kurulumunda botun rolü `position: 0`, yani en üst sıraya konuyordu. `manageServer` izniyle bot kuran yönetici olmayan biri, bot üzerinden herkesi yönetebiliyordu.
- **Düzeltme:** Bot rolü, kuranın en yüksek rolünün hemen altına konur. Sahip kurarsa en üste konur.
- **Doğrulama:** `node --check`, tüm sunucu testleri (bots, bot-platform).

## B-03 Rol verirken hedef üyenin rütbesine bakılmıyordu
- **Açıklama:** Moderatör, kendisiyle aynı ya da daha yüksek rütbedeki bir üyeye rol verip alabiliyordu.
- **Düzeltme:** `outranks` kontrolü eklendi. Kendi rollerine dokunmak serbest kalır.
- **Doğrulama:** role-hierarchy testi: eşit rütbeli moderatörün rolünü değiştirme → 403.

## B-04 ffmpeg ile sunucu dosyası okuma
- **Açıklama:** `.mp4` adıyla yüklenen bir HLS ya da concat listesi, ffmpeg'e sunucudaki başka dosyaları (ör. `.env`) veya ağ adreslerini okutup çıktı videoya gömebilirdi.
- **Düzeltme:** Her girdiye `-protocol_whitelist file` ve bilinen medya biçimleri için `-format_whitelist` uygulanır.
- **Doğrulama:** Yerel ffmpeg 9.0.1 ile denendi:
  - png, jpg, webp, bmp, mp4, webm, mp3, wav ve ogg açılıyor.
  - HLS ve concat hileleri reddediliyor.

## B-05 `/users/search` kimlik doğrulamasızdı
- **Açıklama:** Oturum olmadan çağrılınca, kullanıcı varsa 500, yoksa 404 dönüyordu. Bu fark kullanıcı adı taramasına izin veriyordu.
- **Düzeltme:** Uca `authenticate` eklendi.
- **Doğrulama:** `node --check`. İstemci bu ucu kullanmıyor.

## B-06 Admin anahtarına çok IP'li deneme
- **Açıklama:** Sınır yalnızca IP başınaydı (15 dakikada 5 deneme). Çok IP'den yapılan denemeler sınırsızdı.
- **Düzeltme:** 15 dakikalık global sınır eklendi: tüm IP'lerden toplam 30 hatalı denemeden sonra 429 döner. Mevcut anahtar uzunluk kuralı değiştirilmedi, kilitlenme riski yok.

## B-07 Mesaj yinelenmesi (yeniden gönderim)
- **Açıklama:** Ağ kesintisinde yeniden gönderilen mesaj iki kez kaydediliyordu. Yoklama ile POST yanıtı yarışınca aynı kimlikli iki kopya listede görünüyordu.
- **Düzeltme:**
  - Sunucu aynı yazarın aynı `clientMessageId`'li mesajını ikinci kez kaydetmez, ilk kaydı döndürür. Kontrol son `await`'ten sonra yapıldığı için eşzamanlı istekler de güvenli.
  - İstemci ağ hatasında aynı kimlikle bir kez yeniden dener.
  - Başarılı yanıtta, aynı kimlikli eski kopyayı listeden temizler.

## B-08 30 sn yoklaması bekleyen mesajları siliyordu
- **Kök neden:** Sunucu geçmişi "tek doğru" kabul edildiği için gönderimi süren (`pending`) ve yalnızca kullanıcıya görünen (`ephemeral`) mesajlar düşüyordu.
- **Düzeltme:** Bu mesajlar korunur. Sunucuda karşılığı olan bekleyen kopya atlanır.

## B-09 Gönderilemeyen mesaj metni kayboluyordu
- **Düzeltme:** Gönderim başarısız olursa metin kutusu boşsa içerik geri yazılır.

## B-10 Atılan üyenin soketi sunucu odasında kalıyordu
- **Açıklama:** Atılan ya da çıkan üye yeniden bağlanana kadar o sunucunun oda yayınlarını almaya devam ediyordu: üye listesi, durum, ayar değişiklikleri.
- **Düzeltme:** Sunucu değişikliğinde üyelikten çıkanların soketleri `server:<id>` odasından çıkarılır.

## B-11 Ses durumu yayını tüm soketleri geziyordu
- **Açıklama:** Her ses değişiminde bağlı tüm soketler geziliyor ve her biri için sunucu araması yapılıyordu (soket × davet). Kalabalıkta işlemciyi yoruyordu.
- **Düzeltme:** `getServerMemberIds` ile yalnızca o sunucunun üyelerinin soketleri gezilir.

## B-12 `findWebhook` her istekte tüm sunucuları kopyalıyordu
- **Düzeltme:** Ham kayıtta webhook aranır. Yalnızca bulunan sunucu `structuredClone` edilir.

## B-13 Link düğmesinde URL kontrolü
- **Durum:** Sunucu zaten https zorunlu kılıyor. İstemciye ek savunma olarak `safeUrl` eklendi; eski veya webhook kaynaklı kayıtlar için.

## B-14 / B-15 / B-16 Masaüstü
Ayrıntılar `DENETIM_RAPORU.md` → Masaüstü bölümünde. Kısaca:
- Oyun taraması ve `reg.exe` arayüz iş parçacığından alındı.
- Kapak görseli önbelleğe alındı.
- Sayfa yenilenince yakalama ve ses iş parçacıkları kapanır.
- Tarama aralığı 15 sn'ye, güncelleme denetimi 30 dk'ya çıkarıldı.
- **Doğrulama:** VDS'de `cargo check --release`: 0 hata, 0 uyarı.

## B-19 Yayın izlemeyenlere de tam kalitede gidiyordu
- **Açıklama:** P2P mesh'te yayıncı, sesli kanaldaki herkese seçili kalitede (ör. 1080p60, ~9 Mbps) ayrı ayrı görüntü gönderiyordu. Bunu izlemeyen kişiler de alıyordu. 4 kişilik kanalda bu, yaklaşık 27 Mbps yükleme demek; yayıncıda donma ve kalite düşüşünün ana nedeni buydu.
- **Düzeltme:**
  - İzleyici "Yayını İzle" / "Yayından Çık" yaptığında yayıncıya `{ watch: true|false }` sinyali gider. Bağlantı kurulunca güncel durum yeniden gönderilir.
  - Yayıncı, izlemeyen kişiye ~270p / 10 fps / 300 kbps önizleme gönderir; izleyene seçili kalite gider.
  - Sinyal gelmezse (eski sunucu veya istemci) kişi izliyor sayılır, davranış eskisi gibi kalır.
  - DM aramalarında uygulanmaz.
- **Ek düzeltmeler:**
  - Video alt bitrate sınırı 1500'den 300 kbps'e indi. Zayıf ağda paket kaybı ve donma azalır; çözünürlük yine korunur.
  - Bağlantı `disconnected` olunca, yıkılıp kurulmadan önce ICE yenilenir.
- **Doğrulama:**
  - `voice-rooms.test.js`: watch sinyali aktarılıyor, boolean olmayan değer reddediliyor.
  - İstemci derlemesi geçiyor.
  - Gerçek 3 kişilik canlı test yapılmadı.

## B-17 OAuth reddet yönlendirmesi (yanlış alarm)
`redirect_uri` yetkilendirme başında kayıtlı listeye göre doğrulanıyor (`validRedirectUri`). Reddetme de aynı kayıtlı adrese gider, açık yönlendirme yok.

## Açık kalanlar
- **B-18:** İstemcide sunucu ya da kanal sessize alma arayüzü yok (`mutedChannelIds` hiçbir yerde yazılmıyor). Bu bir hata değil, eksik özellik; yol haritasında P0.
- **B-20:** `oauth-provider.test.js` tek başına geçiyor. Tam pakette, değişikliklerden önceki kodda da ara ara düşüyor (zamanlama).
- **B-21 – B-24:** Rapor edildi, bu turda düzeltilmedi; öncelik sırası raporda.

---

# Yayın denetimi — 2026-11-19

## B-25 Yayın açıkken yüksek CPU/GPU (regresyon)
- **Belirti:** Yayın açıkken toplam CPU yaklaşık %60+ (duckie.exe ~%42, msedgewebview2 ~%25), GPU ~%20. İlk sürümde yayın yalnızca bellek kullanıyordu.
- **Kök neden:** Masaüstü yayını, WebView2'nin kendi kaynak seçicisini göstermemek için `getDisplayMedia` yerine yerel bir hatla yapılıyor. İlk yüklemede (`4138a60`) bu hat yoktu; `1fc502f` anlık görüntüsüyle geldi. Git geçmişi bu ikisi arasında commit içermediği için `bisect` yapılamadı; neden, hattın kendisi incelenerek bulundu.

  Her karede (1080p60'ta saniyede 60 kez):
  1. `wgc_capture.rs`: Windows Graphics Capture karesi GPU'dan CPU'ya okunur (staging + Map).
  2. CPU'da bilinear ölçekleme.
  3. 3-4 iş parçacığında CPU ile JPEG kodlama (kalite 82-86). duckie.exe yükünün ana kaynağı budur.
  4. JPEG, Tauri Channel IPC ile sayfaya aktarılır.
  5. `nativeCapture.js`: `createImageBitmap` ile JPEG çözülür.
  6. `new VideoFrame(bitmap)` ile her kare yeniden sarılır (kopya).
  7. WebRTC kareyi yeniden kodlar. CPU belleğinden gelen kare donanım kodlayıcıya yüklenir; çözülmüş JPEG verisi yazılım yoluna düşebilir.

  Tarayıcı yolunda `keepFramesFlowing.js` de her kareyi `new VideoFrame` ile yeniden yazıyor; bu ek bir kopya demek.
- **Düzeltme:** Bkz. yayın yeniden düzenleme raporu (`YAYIN_RAPORU.md`). Ölçekleme ve renk dönüşümü GPU'ya, kare aktarımı WebView2 paylaşımlı belleğine taşınıyor; JPEG kodlama ve çözme kalkıyor.

---

# Yayın P0 turu — 2026-11-19 (WP1–WP4)

## B-26 İzleyiciler yayında kendi seslerini gecikmeli duyuyor (WP2)
- **Yer:** `client/src/components/Voice/voiceEngine.js` → `dropLeakySystemAudio`, tarayıcı yayın yolu.
- **Belirti:** Tarayıcıdan "tüm ekran + sistem sesi" ile yayın açılınca izleyiciler kendi seslerini yayının içinden gecikmeli duyuyor.
- **Kök neden:** Önceki commit `26d3cc9`, sistem sesini tarayıcının `getSupportedConstraints().restrictOwnAudio === true` demesine güvenerek tutmaya başladı. Ama Chrome, Windows 10'da bu kısıtı desteklenmiş gösteriyor, sesi ayırmıyor ve sessizce tüm-sistem loopback'ine düşüyor. İzin ayarı da `restrictOwnAudio: false` bildiriyor; gerçek ayırma yalnızca Windows 11 / macOS 14.2+'da var. Sonuçta yayıncının hoparlöründen çıkan sohbet sesleri yayına giriyor. Kaynaklar: Vesktop PR #1309, datasetto PR #27, Sharkord #637.
- **Düzeltme:** WP2'de yapılıyor:
  - Ses yalnızca izin ayarı `restrictOwnAudio === true` ise ya da sekme paylaşımında tutulacak.
  - Ek olarak yayıncı ve izleyici tarafında zarf korelasyonuna dayalı bir sızıntı dedektörü eklenecek.
- **Doğrulama:** Düzeltme sonrasında eklenecek.

## B-27 Oyun açıkken yayın takılıyor ve bilgisayar kasıyor (WP1)
- **Yer:** `client/src-tauri/src/wgc_capture.rs` (`Converter::convert`)
- **Kök neden (kodla kanıtlı):** `CopyResource`'un hemen ardından `Map(..., 0)` çağrılıyordu. GPU oyunla doluyken yakalama iş parçacığı, oyunun GPU kuyruğunun boşalmasını bekliyor ve oyunla sıraya giriyordu. Buna ek olarak:
  - GPU ve iş parçacığı önceliği ayarlanmamıştı.
  - Arayüz iş parçacığına aynı anda birden fazla kare gönderilebiliyordu.
  - Yayıncının kendi 1080p60 önizlemesi oyun açıkken de çiziliyordu.
- **Düzeltme:**
  - 3 staging dokusundan oluşan halka, `D3D11_MAP_FLAG_DO_NOT_WAIT` ile beklemesiz okuma.
  - `SetGPUThreadPriority(7)` ve MMCSS "Capture" önceliği; ses iş parçacıkları "Pro Audio".
  - Win11 24H2+ için `MinUpdateInterval`.
  - Arayüze aynı anda tek gönderim; fazla kareler GPU işinden önce atılıyor.
  - Oyun açıkken ya da pencere gizliyken önizleme duraklıyor.
  - Baskıya bağlı otomatik denetleyici: önce bitrate, sonra fps, en son çözünürlük düşürülüyor.
  - DRM'li içerikte siyah ekran algılanıp uyarı gösteriliyor.
- **Doğrulama:**
  - VDS'de `cargo check` temiz.
  - e2e'de donma 0.
  - Gerçek oyun ve GPU ile ölçüm henüz yok: `tools/perf-sample.ps1 -Guided`.

## B-28 Duckie simge durumundayken ses kanalından düşme ve katmanın kaybolması (WP4)
- **Yer:** `client/src-tauri/tauri.conf.json`, ses kalp atışı (`voiceEngine.js`), `server/src/voiceRooms.js` (`VOICE_STALE_MS` 45 sn)
- **Kök neden:** Pencere simge durumunda WebView2 zamanlayıcıları kısıyordu; 5 dakikadan sonra yoğun kısma devreye girip dakikada bire düşüyordu. 15 saniyelik kalp atışı gecikiyor, sunucu kullanıcıyı ses kanalından atıyor ve katman kapanıyordu.
- **Düzeltme:**
  - `additionalBrowserArgs` ile arka plan zamanlayıcı kısması kapatıldı.
  - Katman durumu Rust'a taşındı.
  - Ön plandaki pencere değişince katman yeniden en üste alınıyor (`SetWinEventHook`).
  - Katman oyunun olduğu monitöre yerleşiyor ve o monitörün DPI'sını kullanıyor.
  - 6 köşe seçeneği var; ayarlar canlı uygulanıyor.
- **Doğrulama:**
  - `cargo check` temiz.
  - Katman sayfası sahte Tauri ortamıyla test edildi.
  - Gerçek PC kontrol listesi: `tools/overlay-checklist.md`.

## B-29 Oyun logoları eski (WP3)
- **Yer:** `server/src/gameCatalog.js`, `client/src/pages/GamingHubPage.jsx`, `client/src-tauri/src/lib.rs`
- **Kök neden:** Steam'in sürüm bilgisi taşımayan `/steam/apps/<id>/header.jpg` yolu kullanılıyordu. Örneğin appid 730 için 2023 tarihli dosya gelirken API'nin verdiği güncel adreste 2026 tarihli dosya var. Ayrıca:
  - Masaüstü, Steam'in eski düz önbellek düzenini okuyordu.
  - Görsel önbelleği hiç yenilenmiyordu.
  - Yerel görsel bulununca sunucuya hiç sorulmuyordu.
- **Düzeltme:**
  - Yeni `server/src/gameArt.js`: Steam `appdetails` ve `IStoreBrowseService` API'lerinden sürümlü (`?t=`) adresler alınıyor.
  - Önbellek ETag ile yeniden doğrulanıyor, 24 saatlik TTL ve stale-while-revalidate kullanıyor; şema 2'ye yükseltildi.
  - İstemci her oyun algılandığında `steamAppId` gönderiyor.
  - Kayıtlı etkinliklerdeki eski adresler güncel olanlarla değiştiriliyor.
- **Doğrulama:** `game-art.test.js` 6/6; `tools/check-game-art.mjs` canlıda güncel adresleri döndürdü.

## B-30 Sızıntı dedektörü hoparlörlü izleyicide yanlış alarm veriyordu (QA Y1)
- **Yer:** `client/src/utils/leakGuard*.js`, `voiceEngine.js`
- **Kök neden:** Hoparlörden mikrofona yaklaşık 20 ms gecikmeyle dönen yayın sesi, "kendi sesi yayında" gibi görünüyordu. Benzetimde skor 0,69–0,93 çıktı ve yayın sesi kalıcı olarak susturuluyordu.
- **Düzeltme:**
  - İzleyici dedektörü 150 ms'den kısa gecikmelere bakmıyor.
  - Yönlü skor kullanılıyor: ters yön baskınsa sızıntı sayılmıyor.
  - Yayın ses düzeyine dokunmak susturmayı kaldırıyor.
- **Doğrulama:** `leakGuardMath.test.mjs` 9/9. Yankı senaryoları artık yakalanmıyor, gerçek sızıntı hâlâ yakalanıyor.

## B-31 `/api/game-art` hız sınırı yoktu (QA Y2)
- **Düzeltme:**
  - Kullanıcı başına dakikada 30 istek sınırı.
  - Kuyruk dolu ya da ağ hatası olduğunda yanlış "bulunamadı" kaydı yazılmıyor.

## B-32 Profil güncellemesinde ham etkinlik yayına çıkıyordu ve eski oyun yeniyi ezebiliyordu (QA O1)
- **Düzeltme:** Etkinlik önce normalize ediliyor; yalnızca en son istek yazabiliyor (sıra numarası).

## B-33 Yayın yeniden açılınca izleyici takılıyordu (önceki turda düzeltildi)
- **Kayıt:** `9536d0d`.

## B-34 `/servers/<id>` sayfası yenilenince "Cannot GET" (canlı e2e'de bulundu)
- **Yer:** nginx `location ~ ^/(api|auth|users|admin|servers|invites|v1)/` + `server/src/index.js`
- **Kök neden:** `/servers/...` arayüzün kendi rotası, ama nginx bu öneki API'ye yönlendiriyor. Sayfa yenilenince ya da bağlantı doğrudan açılınca Express "Cannot GET" döndürüyordu.
- **Düzeltme:** HTML isteyen ve eşleşen bir API rotası olmayan `/servers/*` GET istekleri `client/dist/index.html` alıyor. nginx'e dokunulmadı.
- **Doğrulama:**
  - `server/test/spa-fallback.test.js`.
  - Canlıda `https://duckie.com.tr/servers/x` (HTML) → 200.

## B-35 Bir izleyici yayın sesini hiç almıyordu (canlı e2e'de bulundu)
- **Yer:** `voiceEngine.js` → `pc.onnegotiationneeded`
- **Kök neden:** `negotiationneeded` olayı, bağlantı kararsızken veya ilk müzakere bitmeden gelirse yok sayılıyordu. Tarayıcı olayı yeniden tetiklemeyince yayın sesi vericisi o izleyiciyle hiç müzakere edilmiyordu (`mid` yok, iz yok).
- **Düzeltme:** `ensureShareNegotiated`: yayın başladıktan 2 sn sonra, en çok 4 kez, müzakere edilmemiş verici kontrol ediliyor. Bulunursa ve bağlantı kararlıysa teklif yeniden gönderiliyor.
- **Doğrulama:**
  - Düzeltme öncesi canlı koşu: A'da "yayın sesi izi var" kontrolü KALDI.
  - Düzeltme sonrası iki canlı koşuda ses matrisi 0 hata.

## B-36 Aynı IP'deki kullanıcılar ses kanalına girerken 429 alıp yasaklanıyordu (canlı e2e'de bulundu)
- **Yer:** `server/src/shield.js`
- **Kök neden:** Ses sinyalleşmesi (teklif/cevap/ICE adayı) HTTP POST ile gidiyor ve IP başına genel yazma kotasından düşüyordu (60 başlangıç hakkı, saniyede 5 yenileme). Aynı IP'nin arkasındaki (CGNAT, ev ağı) birkaç kullanıcı kanala girip çıkınca kota doluyor, 429 ve giderek uzayan yasaklar geliyordu. Canlı testte B ~10 dk boyunca bağlanamadı.
- **Düzeltme:** Sinyal uçları (`/api/voice/servers/:id/channels/:id/signal`, `/api/dm-calls/:id/signal`) ayrı bir `signal` kotası kullanıyor: 600 başlangıç hakkı, saniyede 60 yenileme. Diğer yazma istekleri eski sınırda kalıyor.
- **Doğrulama:** `server/test/shield-signal.test.js`; 44/44 sunucu testi geçiyor; canlı yeniden koşu (bkz. rapor).

## B-37 Hızlı çıkıp girişte iki kullanıcı birbirine hiç bağlanmıyordu (canlı e2e'de bulundu)
- **Yer:** `voiceEngine.js` → `reconcileVoicePeers`, `voice-join`
- **Kök neden:** Bağlantıyı yalnızca kimliği küçük olan taraf başlatıyor. Bu taraftan gelen teklif kaybolursa (çıkıp hemen geri girişte yarış), karşı taraf hiçbir şey yapmıyordu ve iki kişi birbirini hiç duymuyordu. Yerelde görünmüyordu, çünkü test kimliklerinin sıralaması hep aynı tarafı başlatıcı yapıyordu.
- **Düzeltme:** Başlatma sırası karşı tarafta olsa bile 5–6 sn içinde teklif gelmezse taraf bağlantıyı kendisi başlatıyor. İki tarafın aynı anda teklif göndermesini kibar/kaba müzakere deseni çözüyor.
- **Doğrulama:** Canlı `--media-e2ee`:
  - Düzeltmeden önce 4 koşunun 3'ünde A–B bağlantısı hiç kurulmadı.
  - Düzeltmeden sonra son 2 koşuda 0 hata. Toparlanma bir koşuda hemen, birinde ek 10 sn içinde oldu.
- **Sınır:** Yapay en kötü senaryoda (kişinin anahtarları silinmiş, bir bağlantı ortadaki adam olarak reddedilmiş, hızlı yeniden katılım) toparlanma ~40 sn sürebiliyor.
