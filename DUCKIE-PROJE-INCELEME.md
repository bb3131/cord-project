# Duckie Proje İncelemesi

**İnceleme tarihi:** 2 Ekim 2026  
**Kapsam:** Yerel `Duckie/client` kopyası, kaynak dosyaları ve mevcut proje izleri

## Yönetici özeti

Duckie hâlâ kurulabilir/çalıştırılabilir bir ürün halinde değil; ancak önceki incelemeye göre istemci iskeleti belirgin biçimde ilerlemiş. Sunucu sohbet ekranı, sidebar parçaları, profil modalı, ses kontrol çubuğu ve Zustand store eklenmiş.

Güncel yerel kopyada 16 kaynak dosyası ve önceki inceleme raporu var. Buna rağmen `package.json`, `index.html`, `index.css`, Vite yapılandırması, backend kaynakları, veritabanı şeması, migration, WebSocket katmanı ve Git deposu/remote'u hâlâ görünmüyor.

## Şu anda bulunanlar

### 1. Rota iskeleti

`App.jsx` içinde aşağıdaki hedefler düşünülmüş:

- `/login`
- `/register`
- `/settings`
- `/friends`
- `/nitro`
- `/shop`
- `/quests`
- `/servers/:serverId`
- `/servers/:serverId/channels/:channelId`

Ayrıca `RequireAuth` adında, `localStorage` içindeki `token` değerine bakan basit bir koruma var.

### 2. Ayarlar ekranının önemli bir kısmı tasarlanmış

`Settings.jsx` içinde şu bölümler için arayüz başlangıcı mevcut:

- Hesap bilgileri
- Profil düzenleme
- Görünen ad
- Avatar seçimi
- Banner rengi
- Bio
- Ses ve video cihazları
- Mikrofon testi görünümü
- Bildirimler, gizlilik ve görünüm için placeholder bölümler

`Settings.module.css` içinde Discord'a yakın koyu tema renkleri, sidebar, kart, form, profil banner'ı ve ses ayarları stilleri bulunuyor.

### 3. Hedef ürün yönü doğru seçilmiş

Koddan görülen hedef ürün şunları kapsıyor:

- Arkadaş sistemi
- Sunucular ve kanallar
- Profil ve hesap ayarları
- Ses/video ayarları
- Mağaza/Nitro/quest gibi büyüme alanları

Ancak bunların büyük çoğunluğu yalnızca rota veya fikir seviyesinde; çalışan özelliğe dönüşmüş değiller.

## Kritik eksikler

### A. Proje çalıştırma temeli yok

- `package.json` yok.
- Bağımlılık listesi yok; React ve `react-router-dom` tanımlı değil.
- `index.html` yok.
- Vite veya başka bir build config yok.
- `src/index.css` yok, ancak `App.jsx` bunu import ediyor.
- Başlatma, build ve test script'leri yok.
- Proje kökünde Git deposu ve remote yok.

**Sonuç:** Uygulama şu anda `npm install`, `npm run dev` veya `npm run build` ile güvenilir biçimde çalıştırılamaz.

### B. Derlemeyi doğrudan kıran eksik import'lar

`App.jsx` şu iki dosyayı kullanıyor fakat mevcut değiller:

- `src/pages/FriendsPage`
- `src/pages/NitroPage`

Önceki eksik import'ların bir bölümü artık tamamlanmış durumda: `MainLayout`, `ServerPage`, `Settings`, `ProfileModal`, `VoiceBar` ve Zustand store mevcut. Ancak `MainLayout` kendi içinde hâlâ mevcut olmayan bileşenleri import ediyor; aşağıdaki zincirleme eksikler giderilmeden build başarılı olmayacak:

- `src/components/ServerBar/ServerBar`
- `src/components/Sidebar/Sidebar`
- `src/components/Modals/CreateServerModal`
- `src/layouts/MainLayout.module.css`
- `src/components/Avatar/Avatar`
- `src/components/Icons`

`App.jsx` ayrıca `src/pages/ShopPage`, `src/pages/QuestsPage`, `src/pages/Login`, `src/pages/Register` ve `src/index.css` import ediyor. Bu dosyaların taramada görünmemesi nedeniyle sonraki build denemesinde bunların da doğrulanması gerekiyor.

`Settings.jsx` içinde de şu import hedefleri yok:

- `src/store/useStore`
- `src/components/Avatar/Avatar`

Bu nedenle ayarlar ekranı tek başına bile mevcut projede render edilemez.

### C. Backend ve kalıcı veri yok

- API sunucusu yok.
- Kullanıcı, sunucu, kanal, mesaj veya arkadaş veri modeli yok.
- Veritabanı yok.
- Migration/seed yok.
- Şifre hashleme, session yenileme, e-posta doğrulama veya hesap kurtarma yok.
- Dosya/avatar depolama yok.
- Moderasyon, raporlama, engelleme veya güvenlik katmanı yok.

`Settings.jsx` bazı istekleri doğrudan `http://localhost:3001/users/@me` adresine gönderiyor. Bu adresi sağlayan hiçbir backend dosyası yerel kopyada bulunmuyor ve production ortamında hardcoded kalması mümkün değil.

### D. Gerçek zamanlı iletişim yok

Discord benzeri deneyimin temelini oluşturan aşağıdakiler henüz yok:

- WebSocket/Socket.IO bağlantısı
- Yeni mesajların anlık yayını
- Online/offline/idle durumları
- Typing indicator
- Mesaj okundu bilgisi
- Ses kanalına katılım/ayrılma
- Çoklu cihaz senkronizasyonu
- Reconnect ve offline queue

### E. Mevcut ayarlar ekranının ürün eksikleri

- `localStorage` token kontrolü gerçek oturum doğrulaması değil.
- Avatar seçimi yalnızca `URL.createObjectURL` oluşturuyor; kalıcı upload yapmıyor.
- Mikrofon testi gerçek mikrofonu okumuyor; sadece görsel bir animasyon gösteriyor.
- Mikrofon, hoparlör ve kamera select'leri gerçek cihazları enumerate etmiyor.
- Bildirimler, gizlilik ve görünüm bölümleri placeholder.
- Formlarda ortak API istemcisi, loading/error standardı ve form doğrulaması yok.
- Kullanıcı verisi değişince uygulama genelindeki state'in nasıl güncelleneceği net değil.
- Erişilebilirlik, klavye navigasyonu, mobil görünüm ve reduced-motion desteği görünmüyor.
- UI metinleri Türkçe ve İngilizce karışık; ürün genelinde tek bir dil sözlüğü/i18n stratejisi seçilmeli.

## Discord benzeri ilk sürüm için önerilen kapsam

İlk aşamada amaç Discord'un markasını, logolarını veya özel görsellerini kopyalamak değil; kullanıcıların alışık olduğu bilgi mimarisini Duckie kimliğiyle yeniden kurmak olmalı.

### İlk ekranın yapısı

1. **Sunucu rail'i**
   - Duckie ana sayfası
   - Sunucu ikonları
   - Sunucu ekle/join akışı
   - Aktif sunucu göstergesi

2. **Sunucu ve kanal sidebar'ı**
   - Sunucu adı ve menüsü
   - Metin kanalları
   - Ses kanalları
   - Kanal oluşturma ve kategori düzenleme
   - Kullanıcı kartı: avatar, durum, mikrofon, kulaklık, ayarlar

3. **Ana sohbet alanı**
   - Kanal başlığı ve konu satırı
   - Mesaj listesi
   - Tarih ayraçları
   - Avatar, kullanıcı adı, zaman damgası
   - Mesaj yazma alanı
   - Emoji, dosya ve mention butonları
   - Typing indicator

4. **Üye paneli**
   - Online/idle/offline grupları
   - Rol renkleri
   - Profil popover'ı
   - Sağ tık menüsü için temel yapı

5. **Arkadaşlar ekranı**
   - Online, All, Pending, Blocked sekmeleri
   - Arkadaş ekleme
   - DM başlatma

İlk UI sürümü mock data ile çalışabilir. Bu, gerçek backend'e geçmeden önce layout, responsive davranış ve kullanıcı akışlarını hızlıca sabitlemenin en düşük riskli yoludur.

## Önerilen teknik mimari

### Frontend

- React + Vite
- React Router
- Zustand veya Redux Toolkit ile uygulama state'i
- CSS Modules veya Tailwind; mevcut CSS Modules yaklaşımı korunabilir
- Framer Motion veya kontrollü CSS transition'ları ile sonraki animasyon aşaması
- Ortak `apiClient`, `authStore`, `chatStore`, `serverStore` ayrımı

### Backend

MVP için:

- Node.js + Fastify/Express
- REST API: auth, users, servers, channels, messages
- WebSocket/Socket.IO: mesaj, presence, typing, read receipt
- PostgreSQL: kalıcı veri
- S3 uyumlu object storage: avatar, banner, dosya
- Redis: presence/pub-sub ve yatay ölçekleme gerektiğinde

Ses/video için:

- WebRTC istemci bağlantısı
- STUN/TURN sunucusu
- İlk sürümde ses kanalı; video ve ekran paylaşımı daha sonra

### Temel veri modelleri

- `users`
- `sessions` veya refresh token tablosu
- `profiles`
- `servers`
- `server_members`
- `roles`
- `channels`
- `channel_members` veya permission overwrite yapısı
- `messages`
- `message_reactions`
- `friendships`
- `blocks`
- `attachments`
- `voice_sessions`
- `audit_logs`

### Güvenlik ve güvenilirlik

- Şifreleri Argon2 veya bcrypt ile hashleme
- Access/refresh token veya güvenli session cookie yaklaşımı
- Rate limiting ve brute-force koruması
- Mesaj ve dosya boyutu limitleri
- XSS/sanitization ve güvenli markdown işleme
- Yetki kontrolü: owner/admin/mod/member ayrımı
- Spam, abuse ve raporlama altyapısı
- Hata izleme, structured logging, health check ve backup

## Uygulanabilir geliştirme yol haritası

### Faz 0 — Temeli ayağa kaldırma

- React/Vite proje iskeleti ve `package.json` oluşturma
- Eksik import hedeflerini gerçek dosyalarla tamamlama
- Ortak renk/token ve global reset oluşturma
- `npm run dev`, `npm run build`, `npm run lint` script'leri ekleme
- Environment değişkenleri için `.env.example`
- Basit CI workflow
- Projeyi Git'e alma ve ilk temiz commit

**Çıkış kriteri:** Proje temiz bir kurulumdan sonra açılır, build alır ve temel route'lar boş hata sayfası olmadan gezinilebilir.

### Faz 1 — Discord benzeri UI ve mock deneyim

- Uygulama shell'i: server rail + channel sidebar + chat + member panel
- Login/register görsel akışları
- Friends ekranı
- Server/channel ekranı
- Mesaj gönderme, kanal değiştirme ve profil popover'ı mock state ile
- Mobil/tablet responsive düzen
- Loading, empty, error ve offline durumları
- Settings ekranının mevcut yapıyla bütünleştirilmesi

**Çıkış kriteri:** Kullanıcı sahte hesapla giriş yapıyormuş gibi ekranları gezebilir; bir sunucu ve kanal seçip sahte mesaj akışını kullanabilir.

### Faz 2 — Auth ve kalıcı kullanıcı verisi

- Backend ve PostgreSQL kurulumu
- Kayıt, giriş, çıkış, session yenileme
- Profil/avatar/banner/bio kaydetme
- Sunucu oluşturma ve katılma
- Kanal CRUD ve temel izinler
- Dosya upload akışı

**Çıkış kriteri:** İki farklı tarayıcıda farklı kullanıcılarla kayıt olunabilir ve temel profil/sunucu verileri kalıcıdır.

### Faz 3 — Gerçek zamanlı sohbet

- WebSocket bağlantısı ve reconnect
- Mesaj oluşturma/düzenleme/silme
- Presence
- Typing indicator
- Read state
- Reactions, mentions ve attachments
- Pagination/virtualized message list

**Çıkış kriteri:** İki veya daha fazla kullanıcı aynı kanalda mesajları gecikme hissi vermeden anlık görür.

### Faz 4 — Ses, oyun ve sosyal özellikler

- Ses kanalına katılım/ayrılma
- Mikrofon/kulaklık kontrolleri
- WebRTC ve TURN
- Oyun daveti ve activity kartları
- Birkaç küçük web oyunu veya harici oyun entegrasyonu
- Arkadaşlık, DM, engelleme, bildirimler

**Çıkış kriteri:** Kullanıcılar sohbetten ses kanalına geçebilir, arkadaş ekleyebilir ve oyun daveti gönderebilir.

### Faz 5 — Animasyon ve polish

Animasyonlar temel ürün akışları sağlamlaştıktan sonra eklenmeli:

- Sunucu/kanal geçişlerinde kısa opacity/slide animasyonları
- Mesaj girişinde hafif stagger
- Presence ve typing durumlarında mikro animasyon
- Modal/popover için scale + fade
- Toast ve upload progress
- Skeleton loading
- `prefers-reduced-motion` desteği

Animasyonlar işlevi geciktirmemeli, mesaj okunabilirliğini bozmamalı ve düşük donanımda performans kaybı yaratmamalı.

### Faz 6 — GitHub ve herkese açık kullanım

GitHub bağlantısı kodun yedeği ve ekip çalışması için gereklidir; tek başına platformu herkese açmaz.

Gerekli adımlar:

1. Temiz repo ve anlamlı ilk commit
2. `main`/`develop` veya trunk tabanlı branch stratejisi
3. Pull request ve CI kontrolleri
4. Frontend deploy
5. Backend deploy
6. Production PostgreSQL
7. WebSocket destekli hosting
8. Object storage ve CDN
9. Domain, HTTPS ve CORS ayarları
10. Secret/environment yönetimi
11. Loglama, error tracking, backup ve rate limiting
12. Migration ve rollback stratejisi

**Çıkış kriteri:** İki farklı ağdan gelen kullanıcılar aynı production sunucularına bağlanır; mesajlar ve oturumlar kalıcıdır.

## Önceliklendirme

### Hemen yapılmalı

1. Proje iskeletini çalışır hale getirmek.
2. Eksik route/component/store dosyalarını tamamlamak.
3. UI shell'ini mock veriyle kurmak.
4. Auth ve veri modellerini planlamak.
5. Git repository ve ilk temiz commit'i oluşturmak.

### Sonraki adım

1. Backend + PostgreSQL.
2. Gerçek auth ve profil.
3. WebSocket sohbet.
4. Upload ve moderasyon temelleri.

### Daha sonra

1. WebRTC ses/video.
2. Oyun aktiviteleri.
3. Animasyon polish'i.
4. Redis ile yatay ölçekleme.
5. Gelişmiş keşif, bildirim ve topluluk özellikleri.

## Sonuç

Duckie için fikir ve hedef yönü doğru, ancak mevcut dosya durumu ürünün henüz başlangıç aşamasında olduğunu gösteriyor. En doğru yaklaşım:

> Önce sağlam ve çalışan bir Discord-benzeri arayüzü mock veriyle kurmak, sonra backend/auth/veritabanı eklemek, ardından WebSocket ile gerçek zamanlı hale getirmek; ses, oyun, animasyon ve ölçeklemeyi bu çekirdeğin üzerine koymak.

Böyle ilerlersek her aşamada gösterilebilir bir ürün olur ve gerçek zamanlı altyapıya geçmeden önce görsel/UX kararlarını düşük maliyetle değiştirebiliriz.

## İnceleme notu

Webdev yapılandırma servisine yapılan okuma isteği bu oturumda cihaz yetkilendirmesi nedeniyle tamamlanamadı. Bu rapordaki bulgular, erişilebilen yerel proje kopyasına ve kaynak dosyalarının doğrudan incelemesine dayanmaktadır.
