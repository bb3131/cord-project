# Progress Log — 2026-11-09

## Masaüstü build hatası ve etkinlik avatarı
- Tauri: client/src-tauri/tauri.conf.json NSIS ayarındaki `uninstallerIcon` ve `uninstallerHeaderImage` alanları sabitlenmiş @tauri-apps/cli 2.10.1 şemasında yok; build "not valid under any of the schemas" hatası veriyordu. İki alan kaldırıldı; kalan alanlar 2.10.1 şemasıyla doğrulandı. VDS'deki dosya release betiği tarafından ayrıca yönetildiği (sürüm 1.0.22) için orada elle düzenlenmeli.
- Etkinlik kartı: `.activityFriendHeading>span` kuralı avatarı da genişletip ovalleştiriyordu; kural isim alanına daraltıldı, avatar 32 px sabit daire.

## Arayüz düzeltmeleri (sunucu simgesi, canlı rozet, arkadaş etkinliği, banner)
- Sunucu çubuğu: simgeli sunucularda resim kutucuğu tamamen kaplar; arkada sunucu rengi/harf görünmez (ServerBar hasIcon).
- Rozetler: getFederatedProfile ve account:updated artık `badges` içerir; admin rozet verince profil yenilemeden güncellenir.
- Arkadaşların ne yapıyor: her arkadaş için tek kart; oyun ve ses yan yana yuvarlak resimli çipler (oyun logosu / sunucu simgesi), gerçek sunucu adı, Katıl düğmesi çipte. Yinelenen "Arkadaşlarının ses odaları" bölümü kaldırıldı.
- Sağ üst profil kartı: banner resmi/videosu yoksa profil teması gradyanı ya da banner rengi gösterilir.
- Doğrulama: sözdizimi ve sunucu testleri (13/13) temiz; tarayıcıda görsel deneme yapılmadı.

## Gelişmiş gürültü azaltma (RNNoise)
- Krisp lisanslı olduğu için ücretsiz ve açık kaynak RNNoise eklendi (@sapphi-red/web-noise-suppressor 0.4.1, client bağımlılığı). Mikrofon sesi karşıya gitmeden önce tarayıcıda 48 kHz AudioWorklet ile temizlenir; sunucu tarafı yok.
- client/src/utils/noiseSuppression.js: RNNoise zinciri; işlenmiş iz durdurulunca ham mikrofon ve ses bağlamı da kapanır. Kurulamazsa ham mikrofonla devam edilir.
- Ayarlar > Ses ve Görüntü: "Gelişmiş gürültü azaltma (yapay zekâ)" (varsayılan açık). Seste iken açıp kapatınca mikrofon bağlantı kopmadan yenilenir. Tarayıcı ayarları ham mikrofon izine uygulanır.
- Doğrulama: sözdizimi temiz; Vite deneme derlemesi (geçici klasöre) RNNoise wasm ve worklet dosyalarını çıktıya koydu. Gerçek mikrofonla dinleme testi yapılmadı.

## Ses kök nedeni (alt ajan teşhisi) ve rozet görünümü
- Kök neden: `messages:subscribe-servers` geri besleme döngüsü. DirectCallListener ve ServerPage, her `servers` dizisi değişiminde abone oluyordu; sunucu her abonelikte presence/account yayını yapıyor, bu da `servers` dizisini yeniden oluşturup döngüyü sürdürüyordu (sekme başına ~175 istek/sn, 2 dk'da ~21.000 olay). voice-join/voice-signal olayları kuyrukta dakikalarca gecikiyordu: diğer kullanıcı görünmüyor, ses gitmiyor, konuşma göstergesi geç açılıyordu.
- Düzeltme: istemci yalnızca sunucu kimlik kümesi değişince abone olur; ServerPage aboneliği bıraktı; sunucu değişmeyen oda kümesinde yayın yapmaz (+ hız sınırı). Mikrofon açılamazsa "yalnızca dinleme" uyarısı artık silinmiyor. İptal edilen katılımın ayrılması oturum kimliği taşıyor; sunucu bağlantıyı keserse yeniden bağlanılıyor; yenileme sonrası ses çalma kilidi katılırken hazırlanıyor.
- Canlı iki sekme doğrulaması (alt ajan): boşta 0 abonelik isteği ve 0 presence olayı; B katılınca A 106 ms içinde voice-join aldı, iki tarafta "2 kişi", eş bağlantısı connected; ayrılma ~0,6 sn'de yansıdı. Gerçek ses akışı tarayıcı panelinde mikrofon engelli olduğu için doğrulanamadı.
- Profil rozetleri: kullanıcı adının altında oval kutuda 20 px, yan yana.

## Kullanıcı geri bildirimi düzeltmeleri
- Ses: (1) Çık-gir yarışı: "ayrıl" isteği yeni "katıl"dan sonra sunucuya varınca yeni oturumu siliyordu. Ayrılma artık oturum kimliği taşır, sunucu yalnızca o oturumu siler; istemci yarım kalan ayrılma bitmeden yeniden katılmaz. (2) Eski oturuma ait "ayrıldın" bildirimi yeni oturumu kapatıyordu; artık oturum kimliğine bakılır. (3) Arka plan sekmesinde kalp atışı gecikince kullanıcı 45 sn sonra odadan düşüyordu; gerçek zamanlı bağlantısı açık kullanıcı artık düşürülmez. Canlı iki kullanıcılı sunucu testi eklendi: server/test/voice-live.integration.mjs (13/13).
- Yayın kalitesi: bit hızı ayarı yalnızca yayın başladığında bağlı olanlara uygulanıyordu; artık her bağlantı kurulduğunda uygulanır. Üst sınırlar yükseltildi (1080p 6 Mbps, 1440p 10 Mbps, 4K 16 Mbps; 60 FPS ×1.5), çözünürlük düşürülmez.
- Rozetler: yerleşik rozet görselleri artık /api/badges/media/<id> üzerinden sunuluyor (server/assets/badges), statik dosya barındırmadan bağımsız; masaüstünde de API adresine gider (client/src/utils/badgeImage.js). Not: client/public/assets, nameplates, sounds, selections, downloads klasörleri git'te takip edilmiyor.
- Profil favorileri artık kartı uzatmıyor: "Favoriler" düğmesi kartın yanında açılan panel gösteriyor (dar ekranda altında).
- Sol alt profil kartında isim plakası DM satırı gibi kartın tamamına yayılan arka plan olarak çiziliyor.
- Tema: MainLayout .ui3Layout tüm tema değişkenlerini sabit renklerle eziyordu; Görünüm rengi yalnızca Ayarlar'da değişiyordu. Kaldırıldı; Oyun Merkezi'ndeki sabit vurgu rengi de kaldırıldı.
- DM: kendi mesajlarında avatar ve isim sağ tarafta.
- Doğrulama: istemci paketleme 0 hata, birim testleri 13/13, canlı ses testi 13/13. Tarayıcıda görsel deneme yapılamadı (tarayıcı panelinde kapatılamayan bir oturum açma penceresi betikleri engelledi). Yerelde server/node_modules içindeki bozuk nodemailer ve engine.io-client kopyaları silindi (kökteki sağlam sürümler kullanılıyor).

# Progress Log — 2026-11-08

## Continuation — destek talepleri ve son hata taraması (14)
- Destek talepleri (Aven): kullanıcı Ayarlar > Destek'ten talep açar ve yazışmayı görür (saatte en fazla 5 talep). Admin panelinde Destek kutusu: açık/tümü filtresi, yazışma, yanıt, kapat/yeniden aç. Yanıtsız talepler 24 saat, kapatılanlar 1 saat sonra silinir. Hesabı kapatılan kişi giriş ekranından itiraz gönderebilir. Aven yanıtları e-postayla bildiriyordu; Duckie'de bildirim resmi bot DM'iyle yapılır (itirazlar hariç). Yeni dosyalar: server/src/support.js, server/test/support.test.js, client/src/pages/Settings/SupportSettings.jsx. Uçlar: /api/support/tickets, /api/support/appeal, /api/admin/support/tickets.
- Son tarama: değişen tüm kaynaklar sözdizimi denetiminden geçti; istemci esbuild ile bellekte paketlendi (0 hata, tüm import ve dışa aktarımlar çözülüyor); sunucuda import edilen her ad gerçekten dışa aktarılıyor. Kullanılmayan client/public/sounds/aven-purr.mp3 dosyasının adı duckie-purr.mp3 yapıldı; sunucu yorumlarındaki "Aven" ifadeleri nötrleştirildi. Kodda "aven" yalnızca istenen birleşme kartı metninde ve veri aktarıcıda kalıyor.
- Doğrulama: support (3) + servers (3) + voice-rooms (7) = 13/13 test. Build alınmadı; canlı iki cihazlı ses testi VDS'de yapılmalı.

## Continuation — film/müzik seçimi (10), veri taşıma (12), Android (13)
- Film/dizi ve sanatçı seçimi: Duckie'de seçim ekranı ve kaydetme API'si yoktu (yalnızca aktarılan seçimler gösteriliyordu). Aven'in karşılama akışı taşındı: kayıttan sonra film/dizi (en fazla 3) ve sanatçı (en fazla 3) seçimi, Duckie tanıtım slaytları, "Her şey hazır" ekranı. Seçimler bir kez kaydedilir (POST /users/@me/onboarding-choices, ikinci kayıt 409). Ayarlar > Bağlantılar'dan da açılır. Yeni dosyalar: client/src/components/Onboarding/WelcomeOnboarding.jsx ve .module.css.
- Veri taşıma betiği uçtan uca doğrulandı: Aven sunucusunun kendi kodu geçici bir kopyada çalıştırılıp gerçek şemayla boş veritabanı oluşturuldu, örnek veri eklendi, aktarıcı geçici bir Duckie veri klasörüne önizleme ve --apply ile çalıştırıldı. Kullanıcılar, arkadaşlık, DM, rozet, film/müzik seçimi, sunucu, kanal, kategori, rol izinleri, davet, keşfet ve sunucu etiketi Duckie'nin yeni sunucu koduyla doğru okundu. Düzeltme: yeni oluşturulan hesaplarda film/müzik seçimi aktarılıyor ama rapor sayacı artmıyordu.
- Android: kabuk Aven'inkiyle birebir aynı (yalnızca marka ve alan adı farklı). WebRTC sesi için Android WebView'in istediği MODIFY_AUDIO_SETTINGS izni eklendi.
- VDS'de veri taşıma: önce yedek al, sonra `npm run data:import-aven -- --source /yol/aven.db` ile önizleme, ardından aynı komut `--apply` ile. Ayrıntı: docs/aven-data-import.md.
- Doğrulama: istemci esbuild ve sunucu node --check geçti; servers + voice-rooms testleri 10/10. Build alınmadı.

## Continuation — efekt mağazası (aşama 8), DM ve profil (aşama 9)
- Efekt mağazası: Aven'in tek animasyonlu öğeleri 4 bayrak eklentisi; önceki oturumda Duckie mağazasına video isim plakası olarak eklenmişti. Aven'de profil efekti/avatar süsü yok, taşınacak yeni öğe kalmadı. Kullanılmayan client/public/assets/aven-logo.png ve aven-logo.svg silindi (git'te takip edilmiyordu; özgün logo aven/ klasöründe duruyor).
- Profil: Aven'deki arkadaş sayısı, ortak arkadaşlar (ilk 8), ortak sunucular ve katılma tarihi eklendi. Uç: GET /users/:userId/profile-summary (engellenmiş kullanıcıya 404).
- DM: bire bir arama Aven akışına ses aşamasında geçti; DM dosyaları Duckie'de sunucuda saklandığı için Aven'in eşler arası dosya aktarımı alınmadı.
- Doğrulama: istemci esbuild ve sunucu node --check geçti; servers + voice-rooms testleri 10/10. Build alınmadı.

## Continuation — hesap değiştirme, çevrimiçi durum, etkinlik paylaşma (aşama 7)
- Hesap değiştirme: Duckie'deki "Hesap Değiştir" düğmesi yalnızca çıkış yapıyordu. Aven'deki gibi bu cihazda kayıtlı hesaplar (en fazla 2) arasında tek tıkla geçiş, "Hesap ekle" ve "Bu cihazdan kaldır" eklendi (client/src/utils/deviceAccounts.js, ProfileModal alt menüsü). Giriş yapılan hesap otomatik kaydedilir; çıkış yapılan hesap listeden silinir; süresi dolmuş oturum geçişte listeden düşer.
- Çevrimiçi durum (gizlilik hatası düzeltildi): görünmez kullanıcı arkadaşlarına ve sunucu üyelerine "invisible" olarak gidiyordu, yani aslında çevrimiçi olduğu anlaşılıyordu. Aven'deki gibi artık başkalarına "çevrimdışı" görünür ve oyun etkinliği gizlenir; kullanıcının kendi durum seçimi korunur.
- Etkinlik paylaşma: Aven'in showGameActivityInProfile tercihi Duckie'de activitySharingEnabled olarak zaten vardı; eksik olan görünmezken gizleme kuralı eklendi.
- Doğrulama: istemci dosyaları esbuild sözdizimi denetiminden, sunucu node --check'ten geçti; servers + voice-rooms testleri 10/10. Build alınmadı.

## Continuation — admin paneli (aşama 5) ve resmi bot (aşama 6)
- Admin paneli Aven görünümüne geçti: lacivert-mor palet, etiketli yan menü (üye ve bekleyen öneri sayaçlarıyla), Aven kart ve pencere stili; dar ekranda yatay menü. Duckie'nin tüm mevcut admin özellikleri korunur.
- Aven admin özellikleri eklendi: ses ve bağlantı sağlığı (bağlı oturum, ses odaları, DM aramaları, TURN durumu), üye bilgi kartı, site uyarısı (Aven uyarı nedenleri; Duckie botu üyeye DM ile bildirir, uyarı geçmişi saklanır), e-posta gönderimi (tek kişiye/toplu, SMTP, gönderim geçmişi). Uçlar: /api/admin/operations, /api/admin/warn-categories, /api/admin/users/:id/info, /api/admin/users/:id/warn, /api/admin/email-campaigns. Yeni modül server/src/adminTools.js.
- Hata düzeltildi: client/src/pages/AdminPanelPage.jsx resmi sunucu kanal listesinde fazladan parantez vardı; dosya derlenmiyordu (VDS build'i kırılırdı). Tüm istemci/sunucu kaynakları ayrıca sözdizimi taramasından geçti, başka hata yok.
- Resmi bot: Duckie sistem botu Aven'in çok parçalı karşılamasını gönderir (hoş geldin + tanıtım + ilk adım önerisi); yeni iki metin admin panelinden düzenlenir. Bota mesaj/istek engeli zaten vardı.
- Taşınmayan: Aven AdminHesap sayfası (Duckie admin hesapları ADMIN_KEY ile ayrı yönetiliyor), destek talepleri (kullanıcı+admin tarafı ayrı özellik, sonraki iş).
- Doğrulama: servers + voice-rooms testleri 10/10; index.js import adları doğrulandı. oauth-provider.test.js tam sunucuyu başlattığı için bu makinede çalışmıyor: server/node_modules/nodemailer kurulumu yarım (package.json yok); VDS'de temiz npm install ile sorun olmaz.

## Continuation — sunucu mekanizması (aşama 2), keşfet (3), rozet bildirimi (4)
- Duckie sunucuları artık backend'de oluşturulur ve yönetilir (Aven modeli). Önceden yeni sunucu yalnızca tarayıcının localStorage'ında oluşuyor, ilk davet linkine kadar backend'de hiç bulunmuyordu; istemci tüm sunucu anlık görüntüsünü /api/invites'e gönderiyordu.
- server/src/invites.js: POST /api/servers, GET/PATCH /api/servers/:id (alan bazlı yetki: manageServer/manageRoles/manageChannels/createInvites; ownerId, üyeler, yasaklar, etiket sahiplikleri istemciden değiştirilemez), kanal oluştur/güncelle/sil, GET/DELETE yasaklar, PUT/DELETE keşfet, /api/server-search, /api/server-tags/:id/preview. Her sunucu gizli bir srv-<id> depolama kaydıyla saklanır; bu kayıt davet linki olarak açılamaz.
- registerInvite artık yalnızca davet kodu kaydeder (createInvites yetkisi); eski yalnızca-tarayıcı sunucuları sahibi için bir kez içeri aktarılır. Hata düzeltildi: resmi sunucu dalında const sharedServer yeniden atanıyordu (TypeError).
- Davetle/keşfetten katılma ve üye işlemleri tek kanonik kayıt üzerinden çalışır; davet kullanım sayısı tutarlı. Rol hiyerarşisi: kendinden yüksek/eşit role sahip üyeyi atamaz/yasaklayamaz, kendinden yüksek rolü veremez. Zaman aşımı backend'e taşındı.
- Sunucu değişiklik bildirimi herkese değil yalnızca üyelere gider; atılan/yasaklanan üye, silinen kanal veya sunucu ses odasından düşer.
- İstemci: addServer/updateServer/addChannel/updateChannel/removeChannel/timeoutServerMember API'ye bağlandı; üye notları ve yok sayılanlar artık sunucuya gönderilmez (önceden "yalnızca sana görünür" notlar herkese senkronlanıyordu). Eski yerel sunucular giriş sonrası bir kez backend'e aktarılır.
- Keşfet: çevrimiçi sayısı, sunucu etiketi, kapak görseli, üyelik durumu, Yenile ve Yeniden dene (Aven keşfet özellikleri).
- Rozetler: yönetici rozet verip kaldırınca resmi Duckie botu kullanıcıya DM ile bildirir ve profil arkadaşlarda yenilenir (Aven davranışı). Aven rozet dosyaları zaten Duckie yerleşik rozetleriyle eşleşiyor.
- Doğrulama: server/test/servers.test.js (3) + voice-rooms.test.js (7) = 10/10 geçti; index.js import adları doğrulandı; istemci esbuild sözdizimi denetimi geçti. Build alınmadı.
- Eksik: sunucu ayarlarında yasaklı listesi/yasak kaldırma arayüzü yok (backend ucu hazır).

## Continuation — ses sistemi değişimi (aşama 1) ve hesap birleşme ekranı
- Duckie'nin LiveKit/eski P2P ses sistemi kaldırıldı: server/src/voiceSessions.js, server/src/voiceRealtime.js, client/src/components/Voice/liveKitRoom.js, client/src/utils/voiceSignalRouter.js, client/src/utils/voiceParticipants.js ve eski ses testleri silindi; livekit-client ve livekit-server-sdk bağımlılıkları çıkarıldı.
- Aven'in çalışan WebRTC ses sistemi taşındı. Sunucu: server/src/voiceRooms.js (oda üyeliği, 45 sn kalp atışı, SDP/ICE doğrulama, konuşma izni denetimi, TURN kimlik bilgisi, bire bir arama çalma/kabul/red/bitiş). REST uçları: /api/rtc-config, /api/voice/servers/:serverId/channels/:channelId/{join,heartbeat,state,signal,leave,members}, /api/voice/leave, /api/dm-calls ve /api/dm-calls/:id/{accept,reject,end,heartbeat,state,signal}. Olaylar Socket.IO user:<id> odasına Aven olay adlarıyla gider.
- İstemci: client/src/components/Voice/voiceEngine.js (Aven bağlantı çekirdeği: mükemmel müzakere, transceiver eşleme, uzak ses çalma + mobil yedek çıkış, ekran paylaşımı, konuşma göstergesi). VoiceBar.jsx motoru bu modülle değiştirildi; arayüz aynı kaldı. DM aramaları Aven çalma/kabul akışını kullanır.
- Aven çekirdeğindeki eksik kapatıldı: yeni katılanın kimliği büyükse mevcut üye de voice-join ile teklifi başlatır.
- Düzeltilen hatalar: server/src/index.js isBlocked import edilmiyordu (dm:typing olayında ReferenceError); hoparlör seçimi ayarlarda kaydedilmiyor/uygulanmıyordu; kamera seçimi kaydedilmiyordu.
- Ayarlar > Bağlantılar: "Hesabı Bağla" kartı "Aven ile Duckie artık bir oldu" mesajını Aven karşılama animasyonlarıyla gösterir.
- Doğrulama: server/test/voice-rooms.test.js 7/7 geçti; node --check index.js geçti; istemci dosyaları esbuild sözdizimi denetiminden geçti. Build alınmadı (kullanıcı isteği). Yerel sunucu bu makinedeki bozuk nodemailer kurulumu yüzünden açılamadı; iki cihazlı canlı ses testi yapılmadı.
- Kaldırılan/eksik: yayın önizleme görseli (streamPreview) yeni ses sisteminde gönderilmiyor; ses kanalı içi sohbet/etkinlik socket uçları (istemcide kullanılmıyordu) kaldırıldı.

## Continuation — badge and theme parity
- Added Aven custom badge catalog entries and validated PNG/WebP assets to the importer; badge assignments can resolve to imported custom badges as well as Duckie built-ins.
- Profile badges now load the server catalog through Duckie's API URL helper, so desktop builds request the Duckie host instead of resolving `/api/badges` against the Tauri origin.
- Fixed public profile serialization so public imported palettes reach other users while private palettes remain visible only to their owner. Arbitrary CSS remains excluded.
- Syntax and whitespace checks passed for touched server/importer files. The first production-build attempt returned Windows `spawn EPERM`; rerunning with process-spawn permission succeeded (`vite build`, 189 modules transformed). Existing warnings remain for the large main chunk and mixed Tauri API imports.
- Still not complete: the actual Aven DB/media is absent, and no two-client deployed voice/runtime verification has been performed. Do not treat this as a fully merged or VDS-ready data/runtime release.

## Continuation — DM request and nameplate migration
- Completed import of Aven's non-friend DM requests into Duckie's encrypted DM-request store, preserving pending/accepted/declined state and timestamps. Declined text is cleared; blocked user pairs are skipped so an imported grant cannot override a block.
- Kept the importer idempotent by checking request identity/status and accepted user pairs before insertion.
- Added Duckie-owned MP4 assets/catalog entries for compatible Aven flag nameplates; the existing Duckie Turkish flag ID and presentation remain intact.
- Corrected `docs/aven-data-import.md` to match the importer and to list unsupported Aven-only workflows and deliberately excluded credentials.
- Added a privacy-preserving `excludedSourceRows` preview section so the VDS migration report shows counts for legacy workflows that are intentionally not moved, without printing secrets or message/support contents.
- Confirmed the Aven Android wrapper is already mirrored in Duckie's `android/` tree with Duckie branding, `duckie.com.tr`, and Duckie package identity; no Aven Android package or host is carried over.
- Still not complete: full Aven runtime parity, actual VDS database migration, live feature verification, and Aven-source removal. The SQLite database is absent here; `aven/` remains the only recoverable feature/data reference.

## Continuation
- Added a dry-run report for Aven's separate DM-request workflow (pending/accepted/declined/total), without treating these as friend requests or revealing message text/IDs. The importer maps those states into Duckie's encrypted DM-request store; blocked pairs are skipped.
- Added migration of valid Aven server invite codes, creator labels, expiry dates, use limits, and current use counts. Conflicts receive a new Duckie code; reserved/malformed codes are surfaced in the dry-run report.
- Added safe import of Aven's saved film/music onboarding selections, validating legacy IDs and source selection limits before writing. Aven has no separate series catalog; Duckie shows movie choices under its combined films/series profile heading.
- Existing Duckie account choices are kept; valid Aven choices fill only an unset field. Invalid values remain visible in unsupported-preference reporting.
- Exposed validated choices through Duckie's public and federated user serializers to preserve the Aven profile-data contract.
- Added the imported choices to Duckie profile previews and copied the corresponding selection artwork into Duckie's own static assets; the profile keeps Duckie's existing layout and labels.
- Updated importer documentation and task status: private notes/nicknames and hidden DMs are supported; runtime feature parity and actual VDS migration remain incomplete.
- No VDS files were changed and no Aven database is present locally, so no real migration or live feature-parity claim is possible.

## Previous log — 2026-11-07

## Completed this turn
- Extended Aven data importer to create text and voice categories and place imported channels under them.
- Mapped Aven server tags to Duckie's icon vocabulary, imported per-member tag claims, and imported server bans.
- Added dry-run counts for Aven channel permission overrides, custom badge assignments, and account preference/theme/DM-hide rows that are not yet supported by Duckie.
- Imported compatible built-in Aven badge assignments through Duckie's existing badge IDs; unknown/custom badge assignments are counted as skipped.
- Mapped Aven dark/night choices to Duckie's closest fixed palettes and the game-activity visibility preference to Duckie's activity-sharing field for new imports; existing matched-account settings are preserved and counted rather than overwritten.
- Added channel overwrite serialization/normalization and effective permission checks for channel viewing, text messaging, voice joining, and LiveKit publish rights.
- Verified touched server/importer JavaScript syntax and the Vite production build. The build passes with existing warnings about the Tauri API chunk and a 1.33 MB main bundle.
- Confirmed the local Aven database file is absent; no data migration was executed.

## Remaining before this can be called complete
- Implement compatible equivalents for Aven custom badge artwork/catalog entries, user-authored themes, personal notes/nicknames, and DM-hide state.
- Compare and port any remaining Aven-only product behavior into Duckie without replacing Duckie's UI.
- Run the importer on a backed-up VDS database and inspect its dry-run report before applying it.
- Verify runtime behavior and data integrity, then only consider deleting `aven/` after the user has a safe backup and parity is confirmed.

## Validation
- `node --check server/scripts/import-aven-data.mjs`: passed.
- `npm run data:import-aven -- --help`: passed.
- Actual importer run: not possible; `aven/data/aven.db` is absent locally.
- VDS deployment/browser/voice testing: not performed.

## Continuation — importer gap reporting
- Replaced the ambiguous combined account-preference omission count with explicit unsupported preference keys, unsupported preference row count, and separate counts for personal notes/nicknames, custom themes, and hidden DMs.
- Added `docs/aven-data-import.md` with supported mappings, intentionally excluded data, and a backup-first VDS workflow.
- Rechecked touched server/importer syntax, whitespace, and the importer help command; all passed. No real database was present, so no migration was applied.

## Continuation — profile preference mapping
- Mapped Aven's built-in `turkish-flag` profile extension to Duckie's existing `turkey-flag` nameplate for newly imported accounts; Aven-only extension IDs remain explicitly unsupported to avoid broken references.
- Updated matched-account preservation accounting and importer documentation for this mapping.
- VDS data import and broad feature parity remain unverified; the Aven database is not present in this checkout.

## Continuation — 3D sohbet, DuckCoin ve Dolap
- Server: `server/src/world3d.js` (one 3D arena per voice channel + map: cinema, camp, boat, fishing; items, throws, fishing, quests) and `server/src/economy.js` (DuckCoin, wardrobe, daily quest rewards). Socket events `world:*`; REST `/api/economy/me|buy|equip|body-color`. 2 DuckCoin per minute spent in 3D.
- Client: `client/src/world3d/` (three.js 0.170.0, loaded lazily so the main bundle stays ~809 KB). The "3D Sohbet" button sits in the small voice panel and the expanded call view. The shop has a "Dolap" tab and a DuckCoin counter; Settings shows the user's own 3D avatar.
- Map randomness uses a fixed seed per map, so every player sees the same trees and rocks.
- Checked in the browser: all four maps render, quests and coins update, the emote wheel and dance animation work, and the wardrobe and avatar card render. The 3D view was not tested with two players at once.
- `server/test/oauth-provider.test.js` was updated for the configurable `DUCKIE_OAUTH_REDIRECT_URIS` and the `duckie-client` client id. 19/19 server tests pass.

## Continuation: bug fixes, sound, DuckCoin admin, 3D overhaul
- Paste: `MentionInput` handles text and images; if the desktop app fires no paste event, it reads the clipboard directly.
- DM call: video shows only when the other side reports a stream or camera (`cameraOn` is now pushed in the DM state). The small streaming preview no longer flickers and is larger.
- Voice: mic falls back to a plain request when the driver rejects the constraints. If the noise-processing context stays suspended, the raw mic is used, so audio never goes silent.
- Noise suppression: high-pass filter → GTCRN → RNNoise → adaptive soft gate (`utils/voiceGateWorklet.js`).
- DM side profile: badges and the stats card (`ProfileSummaryBlock.jsx`).
- DuckCoin: holders of the `duckie-admin` badge have an unlimited balance. The admin panel can send DuckCoin to any member (`POST /api/admin/users/:userId/coins`).
- Desktop: `window.confirm/alert/prompt` replaced with in-app dialogs (`utils/appDialog.js`), so no "tauri.localhost" dialogs appear.
  - The WebView2 screen picker and the "is sharing your screen" bar have no supported API to hide them. Removing them needs native capture.
- 3D:
  - New character rig: jointed fingers, smooth walk/run, jump and landing, pick-up and throw animations, keyframed emotes, a cigarette held between the fingers.
  - First-person view via scroll zoom or V.
  - Throws go where the camera aims.
  - The beak moves while speaking.
  - Detail layer added to the maps (`mapDetails.js`).
  - The wardrobe shows 3D item thumbnails (`thumbnails.js`).
- Emojis replaced with SVG icons (`world3d/GameIcons.jsx`).
- 20/20 server tests pass; Vite build passes.

## Continuation: per-user volume and voice fixes
- Right-click menu (`components/Voice/UserAudioMenu.jsx`) in the sidebar, call tiles and DM call. It sets a person's voice volume and mute, and stream volume and mute. Settings are stored per device under `cord-user-audio-prefs`.
- Voice fixes from the subagent investigation:
  - A mic that is acquired late or replaced now turns the audio line from `recvonly` to `sendrecv`. Before this, the voice of a user whose mic opened later never reached others.
  - Mic retry button; mic device change and unplugging are handled.
  - Peers are created only for offers. Stale peers are replaced on a new offer. Only the initiator rebuilds a peer. An 18 s watchdog was added. Peers are reconciled after join and on every heartbeat.
  - One failed peer no longer breaks the whole join. The heartbeat tolerates up to 3 errors.
  - The noise chain detects `processorerror` and silent output and falls back to the raw mic. The gate floor rises very slowly while the gate is open. Thresholds are -58/10. GTCRN is off on CPUs with fewer than 4 cores.
  - The speaking indicator measures the raw mic with a lower threshold.
  - Tauri CSP: `wasm-unsafe-eval`, `worker-src`, `connect-src 'self'`.
  - Server: ghost members whose socket stays open but who send no heartbeat are dropped after 150 s.
  - DM: the call no longer shows as connected while ringing. A camera is no longer treated as a stream. A "click to hear" warning shows when autoplay is blocked.
- Still a deployment gap: TURN is not configured (`TURN_URLS`/`TURN_SECRET`). Users on different networks or CGNAT may not hear each other.
- 21/21 server tests pass; Vite build passes.

## Fix: later joiners' audio never reached others on servers
- Root cause:
  - Old and official Duckie servers created the `@everyone` role with only `viewChannels`/`connect`, without `speak` (`invites.js`, three default definitions; also two in the client `useStore.js`).
  - The server therefore returned `canSpeak: false` for everyone except the owner.
  - The client then silently closed that user's mic: they could hear others but sent no audio and no speaking indicator.
  - DM calls were unaffected because `canSpeak` is always true there.
- Fix:
  - All default `@everyone` roles now include `speak`.
  - On server start, a one-time migration adds `speak` to any `@everyone` role that has `connect` (marked with `voiceSpeakMigrated`).
  - Old servers that never define `speak` fall back to granting it.
  - Users who genuinely lack speak permission now see a clear message.
- Verified with two users in the browser: a later joiner's audio and speaking indicator reach the first user. 22/22 server tests pass.

## Continuation: media viewer, HTML preview, native screen share, 3D polish
- Media: images open full screen in the Duckie viewer (zoom, pan, download). Videos play in Duckie's own player (`components/MediaViewer.jsx`).
- Messages: ```code``` blocks and pasted HTML show a header with "Kod / Önizle / Kopyala". The preview is a sandboxed iframe (`components/CodeBlock.jsx`).
- Shop: nameplate preview fixed. The CSS-module selector did not match the Nameplate root; now uses the `fill` prop.
- 3D:
  - Hats sit on the head; tux buttons and other details are flush with the body; foot-shaped sole; smoother shoulders (trapezius and a wider torso).
  - Cigarette is held in the hand: 1 takes a drag (two-bone IK to the right mouth corner), it shortens as you smoke, and 2 or finishing flicks the butt away. Soft sprite smoke.
  - Hands are visible in first person (chest-level camera, FOV 75).
- Desktop screen share: Duckie picker plus native GDI capture in Rust (`src-tauri/src/screen_capture.rs`).
  - JPEG frames go over a Tauri Channel to a canvas, then `captureStream`.
  - Optional system audio via WASAPI loopback (cpal) into a PCM worklet.
  - The WebView2 picker and "tauri.localhost is sharing" bar are no longer used.
  - New crates: `serde`, `jpeg-encoder` 0.6, `cpal` 0.15. NOT compiled locally (no Rust toolchain); the desktop build must be run on the user's machine.
- 22/22 server tests pass; Vite build passes.

## Security: device-bound sessions (stolen tokens are useless)
- At login, the client creates a non-extractable ECDSA P-256 key pair stored in IndexedDB as a CryptoKey. JavaScript cannot read the private key.
- The public key is bound to the session (`deviceKey`, `deviceId`). Login, email verification, TOTP completion and admin login all require it. A TOTP challenge is bound to the device where the password was entered.
- Every REST request and Socket.IO connection is signed with the device key (method, path, timestamp, single-use nonce, sha256(token)). The server verifies the signature (`server/src/deviceProof.js`): 2-minute window, replay rejected, path-bound.
- Legacy sessions without a device key are rejected and deleted. Everyone logs in again once after deploy.
- The client wraps `fetch` globally (`client/src/utils/deviceProof.js`); the socket sends a fresh proof on every connect.
- Verified: a stolen token gets 401 when used unsigned, signed with another key, replayed, used on another path, or used for a socket connection. Tests in `server/test/device-bound-session.test.js`; 25/25 server tests and the voice integration test pass.
