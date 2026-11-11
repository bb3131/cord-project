# Aven → Duckie Birleştirme Planı

Durum (8 Kasım 2026): Önceki oturumlarda `server/scripts/import-aven-data.mjs` (veri aktarıcı), rozet/nameplate katalogları, DM istekleri, duyurular ve profil seçimleri (film/müzik) Duckie'ye taşındı. Aven'in SQLite veritabanı bu bilgisayarda yok, import henüz gerçek veriyle çalıştırılmadı. Aşağıdakiler kalan işler. Her aşama bitince `progress.md` güncellenir. `aven/` klasörü SİLİNMEZ.

## Kurallar
- Hiçbir yerde "aven" adı kalmaz (kod, UI metni, dosya adı, paket kimliği). Tek istisna: veri aktarıcı ve hesap bağlama ekranındaki kaynak sistem tanımı, kullanıcıya "Duckie ile Aven bir oldu" olarak gösterilir.
- Mevcut Duckie arayüzü değişmez. Nameplate mantığı ve sunucu etiketi (tag) mantığı aynen kalır.
- Aven'den gelen özellikler çıkarılıp Duckie'ye eklenir. Mevcut çalışan Duckie kodu mümkün oldukça değiştirilmez, yeni modüller eklenir.
- `.env`, oturumlar, API anahtarları ve admin yetkileri kopyalanmaz.

## Aşamalar (sırayla)
1. ✅ **Ses sistemi** (8 Kasım 2026 tamamlandı; canlı iki cihaz testi VDS'de yapılmalı): `aven/WEBRTC_KODU.md` ve `aven/server.js` içindeki ses/WebRTC sinyalleşme + oda mantığı → `server/src/voiceRooms.js`; `aven/public/app.js` içindeki ses kısmı → `client/src/components/Voice/voiceEngine.js`. Duckie'nin LiveKit tabanlı `voiceRealtime.js`, `voiceSessions.js`, `liveKitRoom.js` dosyaları ve LiveKit bağımlılıkları silindi. Güncel protokol: [docs/voice-protocol.md](docs/voice-protocol.md) (v4).
2. ✅ **Sunucu mekanizması**: Aven'in sunucu oluşturma/katılma/rol/kanal/davet mantığı → Duckie sunucu API'sine. Duckie sunucu etiketleri (tag) ve isim plakası korunur.
3. ✅ **Sunucu keşfet**: Aven keşif sayfası ve API'si → `DiscoverPage.jsx` ve sunucu tarafı.
4. ✅ (bildirim) **Rozetler**: Aven rozet kataloğu, özellikleri, admin panelden rozet verme → `BadgeManagement.jsx` + `badgeCatalog.js`.
5. ✅ **Admin paneli** (destek talepleri dahil): Aven admin görünümü (`admin.html/css/js`) üstüne Duckie'nin mevcut admin özelliklerini ekle.
6. ✅ **Resmi bot**: Aven'in resmi botu → Duckie botu olarak yeniden adlandırılıp taşınır.
7. ✅ **Etkinlik paylaşma, hesap değiştirme, çevrimiçi durum mekanizması**.
8. ✅ **Efekt mağazası**: Aven animasyonları (bayrak GIF/MP4 vb.) + Aven isim plakaları, mevcut nameplate mantığına eklenir.
9. ✅ **DM arama (call) mantığı ve profil mantığı**.
10. ✅ **Film/dizi seçimi (onboarding)**: arayüz ve veri.
11. ✅ (ekran) **Hesap bağlama**: Ana hesap ayarlarında "Aven hesabını bağla"; bağlanınca "Aven ile Duckie bir oldu" yazısı. Veriler Duckie'ye aktarılır.
12. ✅ **Veri taşıma betiği**: `import-aven-data.mjs` genişletilir; VDS'de tek komutla çalışır, tüm Aven verisi Duckie verisine yazılır.
13. ✅ **Android**: `aven/android` içeriği `android/` ile birleştirilir, Duckie'nin son haline göre düzeltilir, ses ve sunucu mantığı yeni sisteme bağlanır.
14. ✅ **Hata taraması** (sözdizimi + import taraması; build VDS'de): tüm projede build, lint, çalışma zamanı hatalarının temizlenmesi.
15. **Son kontrol**: iki cihazlı ses testi, veri doğrulama, sonra kullanıcı onayıyla `aven/` temizliği.

## Kısıt
Build ve canlı test VDS'de kullanıcı tarafından yapılır.
