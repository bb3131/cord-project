# Duckie Voice Sistemi Değişiklik Raporu

Tarih: 2026-11-04

## Amaç

Ses kanalına tıklayan kullanıcının üyeliğinin hızlı ve tutarlı şekilde görünmesi; aynı sunucudaki kullanıcıların katılımı beklemeden görmesi; ayrılan kullanıcının anında silinmesi; gecikmiş Socket.IO/presence paketlerinin ghost profil oluşturmaması; mevcut WebRTC peer bağlantılarının yeni katılım veya ayrılmalardan etkilenmemesi.

## Değiştirilen dosyalar

### `server/src/index.js`

- `emitServerVoiceState(serverId, snapshot)` eklendi.
- Server voice snapshot'ı aynı sunucunun `server:<serverId>` Socket.IO odasına yayınlanıyor.
- Join, leave, transport suspend ve grace-period expire durumlarında server-room snapshot yayınlanıyor.
- Server-room snapshot yayınları global `presenceRevision` ve `presenceEpoch` taşıyor.
- Snapshot içindeki kullanıcı voice verileri bu revision ile etiketleniyor.
- Join sonrasında server-room snapshot, arkadaş/presence fan-out işleminden önce yayınlanıyor. Böylece sidebar görünürlüğü ilişki sorgularının tamamlanmasını beklemiyor.

Neden: Önceden aynı kanaldaki kullanıcıların görünürlüğü esas olarak arkadaş/server presence fan-out akışına bağlıydı. Bu akış gecikirse kullanıcı ses kanalına katılmış olsa bile diğer client'larda geç görünüyordu.

### `client/src/components/Voice/DirectCallListener.jsx`

- `voice:server-state` listener'ı eklendi.
- Server-room snapshot içindeki aktif üyeler doğrudan voice presence state'ine ekleniyor.
- Snapshot'ta bulunmayan, aynı server ve aynı voice channel'a ait eski üyeler anında kaldırılıyor.
- Kaldırma işlemi snapshot'ın global presence revision/epoch değerleriyle tombstone'lanıyor.
- Başka bir voice channel'daki aynı server kullanıcısı yanlışlıkla silinmiyor.

Neden: Ayrılan profilin yaklaşık iki dakika gidip gelmesine yol açabilecek eski presence paketleri, yeni authoritative channel snapshot'ını geçersiz kılamıyor.

### `client/src/store/useStore.js`

- `upsertVoicePresence` içinde revision tombstone kontrolü eklendi.
- Kullanıcı daha önce ayrılmışsa, aynı veya daha eski revision taşıyan gecikmiş join/update paketi kullanıcıyı yeniden ekleyemiyor.
- Hâlâ aktif görünen kullanıcıda aynı revision'lı duplicate update güvenli şekilde tolere ediliyor.

Neden: Socket.IO olayları ağ üzerinde her zaman uygulamaya geliş sırasıyla görünmeyebilir. Ayrılma sonrası eski update'in kullanıcıyı yeniden oluşturması ghost üyeye ve sidebar flicker'a neden oluyordu.

### `client/src/components/Voice/VoiceBar.jsx`

- İlk P2P offer'ı artık yalnızca tarayıcının `negotiationneeded` olay zamanlamasına bırakılmıyor.
- Initiator peer, local track'ler ve transceiver'lar eklendikten sonra `createOffer()` ile explicit initial offer başlatıyor.
- Initial offer tamamlanmadan gelen negotiationneeded olayları ikinci bir yarış offer'ı üretmiyor.
- Gelen answer uygulanırken `isSettingRemoteAnswerPending` ile Aven tarzı perfect-negotiation collision kontrolü yapılıyor.
- Aven içindeki daha deterministik initial-offer ve answering-transceiver yaklaşımı referans alındı; Aven kodu doğrudan kopyalanmadı çünkü Duckie'nin Socket.IO/session sözleşmesi farklı.

Neden: İki hesap aynı anda voice room'a girerken browser event sırası ilk offer'ın gecikmesine veya hiç gönderilmemesine neden olabiliyordu. Bu durum üyeliğin görünür olmasına rağmen medya durumunun uzun süre connecting kalmasına yol açıyordu.

### Aven inceleme sonucu

`aven/app.js` ve `aven/server.js` incelendi. Aven de P2P `RTCPeerConnection` ve server-side signaling kullanıyor; medya sunucudan geçmiyor. Aven'in farklı ve yararlı noktaları explicit initial offer, gelen offer sonrasında transceiver eşleştirme, signal queue ve zorunlu TURN doğrulaması. Bu yüzden Duckie'ye Aven'in initial-offer yaklaşımı taşındı. Aven'in kendisi de TURN ayarı olmadan her NAT/firewall kombinasyonunda bağlantı garantisi sağlamıyor; yalnızca Aven klasörünü kullanmak tek başına 5–10 dakikalık ICE problemini çözmez.

### `server/src/index.js` ICE güncellemesi

- Aven'de kullanılan üçüncü Google STUN endpoint'i Duckie'nin varsayılan ICE listesine eklendi.
- TURN varsa mevcut `TURN_URLS`, shared secret veya static credential akışı hâlâ öncelikli olarak kullanılabilir.

### `client/src/components/Voice/VoiceBar.jsx` medya durumu yeniden yazımı

- Kullanıcı arayüzündeki `Medya kuruluyor…` metni tamamen kaldırıldı. Üyelik server tarafından onaylandığı anda ana durum yalnızca `Ses kanalı bağlı` olarak gösteriliyor.
- Büyük voice panelindeki `Üyelik sunucu tarafından onaylandı` metni `Ses bağlantısı aktif` olarak sadeleştirildi.
- ICE/peer recovery sırasında geçici olarak gösterilen `Ses bağlantısı koptu` ve `Medya bağlantısı gecikti` uyarıları ana voice paneline basılmıyor. Recovery event'i diagnostic olarak kaydediliyor; böylece kısa süreli ICE geçişleri kullanıcı arayüzünde sahte kopma/flicker oluşturmuyor.
- Mikrofon izni, gerçek signaling hatası ve açıkça başarısız join gibi kullanıcı müdahalesi gerektiren hatalar ayrı hata alanında gösterilmeye devam ediyor.

Neden: Önceki UI, üyelik ile medya ICE durumunu aynı kullanıcı-facing bağlantı etiketi içinde birleştiriyordu. P2P ICE birkaç saniye sürerken veya peer recovery yaparken kullanıcı `Medya kuruluyor…` durumunda kilitlenmiş görünüyordu. Yeni akışta membership/control plane anında kesin kabul ediliyor; medya recovery arka planda yürütülüyor ve transient state kullanıcıyı kanaldan düşürmüyor.

### Gerçek medya bağlantısı için TURN/SDP güncellemesi

- `voice:join` ACK içinden geçerli TURN geldiğinde `RTCPeerConnection` artık `iceTransportPolicy: 'relay'` ile VDS TURN relay yolunu tercih ediyor. TURN yoksa `all` politikasıyla doğrudan ICE fallback korunuyor.
- Cevaplayan peer artık implicit `setLocalDescription()` yerine açık `createAnswer()` + `setLocalDescription(answer)` kullanıyor.
- ICE candidate error olayları diagnostic telemetriye ekleniyor; TURN URL/credential sorunu tarayıcı console/voice diagnostic akışında ayrıştırılabilir.
- Böylece üyelik etiketi medya hazırmış gibi kullanılmıyor; fakat gerçek audio/video/screen track kurulumu explicit offer/answer + TURN relay üzerinden devam ediyor.

### Sonradan katılan kişinin mevcut kullanıcıda görünmemesi düzeltmesi

- Join sonrası authoritative `voice:state` snapshot artık room broadcast'e ek olarak mevcut socket ID'lerine doğrudan gönderiliyor. Böylece mevcut kullanıcı room event'ini kaçırsa bile yeni katılan kişiyi alıyor.
- Client normal room state olaylarını aynı revision ile zorla tekrar uygulamıyor. Bu, duplicate snapshotların peer kapatıp yeniden oluşturmasına ve profil flicker'ına yol açmasını engelliyor.
- VoiceBar, bağlı kaldığı sürece 3 saniyede bir `voice:sync` ile authoritative snapshotı telafi ediyor. Bu yalnızca presence/snapshot düzlemidir; media peer bağlantısını veya üyeliği yeniden oluşturmaz.
- WebSocket kısa süreli koparsa mevcut voice session resume akışı kullanılmaya devam ediyor; stale snapshot veya stale leave yeni sessionı silemiyor.

## Korunan mevcut davranışlar

- Voice server medya paketlerini taşımıyor; Socket.IO sadece membership, snapshot ve WebRTC SDP/ICE signaling için kullanılıyor.
- Media bağlantısı P2P WebRTC mesh olarak kalıyor.
- Yeni katılımcı mevcut peer bağlantılarını kapatmıyor.
- Ayrılan katılımcı için yalnızca ilgili peer/stream temizleniyor.
- İlk katılımcı ayrıldığında room kapanmıyor.
- Session registry kullanıcı başına tek aktif voice session tutuyor.
- Sabit 10 kişi sınırı bulunmuyor.
- Stale voice session ve stale signaling server tarafında reddediliyor.
- Mikrofon, kamera ve ekran track'leri mevcut peer bağlantılarına ekleniyor veya değiştiriliyor.
- Peer bağlantısı 15 saniye içinde kurulamazsa watchdog sonsuz `Media establishing` durumunu bırakmak yerine ICE restart/recovery başlatıyor.

## Doğrulama

### Başarılı

- `node --check server/src/index.js`
- `node --check server/src/invites.js`
- `node --check server/src/auth.js`
- `server/test/voice-sessions.test.js`

Son unit test sonucu:

```text
21 tests
21 passed
0 failed
```

Test kapsamı: concurrent join, session resume, stale leave, channel switching, disconnect grace period, snapshot revision, multiple members, signaling validation, SDP/ICE payload filtering.

### Çalıştırılamayan doğrulamalar

- `voice-join.integration.test.js`, proje FUSE mount'ındaki bozuk/eksik `server/node_modules/engine.io-client` dosya ağacı nedeniyle Socket.IO import aşamasında başlatılamadı.
- Client build, seçili client klasöründe Vite binary'si bulunmadığı için çalıştırılamadı.
- Gerçek tarayıcı, mikrofon, kamera, ekran paylaşımı ve iki farklı ağ üzerinden WebRTC testi bu sandbox içinde yapılmadı.
- VDS/production deploy veya TURN erişim testi yapılmadı.

Bu sonuçlar uygulama kodu başarılıymış gibi gizlenmemiştir; dependency ve gerçek tarayıcı testleri ayrı bir ortam doğrulaması gerektirir.

## Başka gecikme veya bozulmaya yol açabilecek noktalar

1. P2P WebRTC, iki kullanıcının NAT/firewall koşullarına bağlıdır. TURN ayarı yoksa bazı ağ çiftlerinde medya kurulumu başarısız olabilir. Server `TURN_URLS`, `TURN_SHARED_SECRET` veya statik TURN credential ayarlarını destekliyor.
2. Kullanıcının tarayıcı mikrofon izni vermesi, bağlantı üyeliğinden bağımsızdır. Üyelik artık medya izin sonucunu beklemeden görünür; mikrofon izni gecikirse yalnızca gönderim gecikir.
3. Socket.IO signaling bağlantısı tamamen koparsa session grace period ile korunur. Bu, kısa bağlantı kesintilerinde kullanıcıyı hemen silmemek içindir; gerçek deliberate leave ise doğrudan silme yolunu kullanır.
4. Client build ve integration test dependency'leri düzeltilmeden production doğrulaması yapılmış kabul edilmemelidir.

## Sonuç

Control-plane tarafında ses kanalına katılım, görünürlük ve ayrılma temizliği authoritative server snapshot + revision tombstone modeliyle güncellendi. P2P media-plane mevcut peer'leri koruyacak şekilde bırakıldı ve sonsuz bağlantı beklemesi watchdog ile sınırlandı. Gerçek medya kalitesi ve ağlar arası bağlantı için browser + TURN/VDS testi ayrıca gereklidir.
