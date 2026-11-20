# Uçtan Uca Şifreleme ve Microsoft Store (2026-11-20)

Dal: `yayin/2026-11-19`. Teknik ayrıntı: `client/src/utils/e2ee/README.md`, Store rehberi: `docs/MICROSOFT_STORE.md`.

## 1. Mesajlar (DM'ler)
- **Kapsam:** Bütün DM'ler uçtan uca şifreli (kullanıcı kararı: yalnızca DM'ler). Sunucu kanalları değişmedi. Duckie'de grup DM yok; şifreleme yapısı çok alıcılı, grup gelirse hazır.
- **Hesap anahtarları:**
  - Her hesabın ECDH P-256 ve ECDSA P-256 anahtar çifti var; yalnızca WebCrypto kullanılıyor.
  - Gizli anahtarlar cihazda iki ayrı kilitle saklanıyor:
    - hesap şifresinden türetilen anahtar (PBKDF2-SHA256, 600.000 tekrar),
    - **kurtarma anahtarı** (128 bit, ilk kurulumda bir kez gösterilir; Ayarlar'dan yeniden görülebilir veya yenilenebilir).
- **Kullanıcının beklediği davranış:** Eski şifreli mesajlar hesaba bağlı.
  - Çıkış/giriş, yeni cihaz ve şifre değiştirme geçmişi kaybettirmez. Şifre değişince yalnızca kilit yenilenir. Bunun için yeni bir "Ayarlar > Şifreli Mesajlar > Şifre değiştir" akışı eklendi.
  - Şifre unutulursa geçmiş yalnızca kurtarma anahtarıyla geri gelir. Sunucu kilidi açamaz; açabilseydi şifreleme uçtan uca olmazdı.
- **Mesaj biçimi:**
  - Her mesaja ayrı bir AES-GCM-256 anahtarı.
  - Bu anahtar her alıcı için (gönderen dahil) geçici ECDH + HKDF ile sarılıyor.
  - Gönderen zarfı ECDSA ile imzalıyor; imza geçersizse içerik gösterilmiyor.
  - Ekler cihazda şifrelenip opak blob olarak yükleniyor. FFmpeg'e gitmiyor; dosya adı ve türü sunucuda saklanmıyor.
- **Doğrulama:**
  - DM başlığında 60 haneli "Güvenlik kodu" var; iki tarafta aynı çıkar, karşılaştırılıp "doğrulandı" olarak işaretlenebilir.
  - Karşı tarafın anahtarı değişirse uyarı çıkar (TOFU).
- **Botlar:** Bot DM'leri şifrelenmez ve "Şifrelenmemiş · bot sohbeti" olarak işaretlenir; botlar anahtar tutamaz.
- **Geçiş:**
  - Mevcut kullanıcılar anahtarlarını bir sonraki girişte alır ve kurtarma anahtarını o zaman görür.
  - Eski DM'ler düz metin kalır ve kilit simgesi göstermez.
  - İki tarafın da anahtarı olduğu anda yeni mesajlar zorunlu olarak şifrelenir.

## 2. Ses ve yayın (Discord DAVE benzeri)
- **Temel:** Ses ve görüntü P2P gidiyor ve zaten DTLS-SRTP ile şifreliydi.
- **İmzalı parmak izleri:** Her teklif/cevap, DTLS parmak izleriyle birlikte hesap anahtarıyla imzalanıyor. Sinyal sunucusu araya girip kendi sertifikasını koyarsa bağlantı reddediliyor ve kullanıcının adıyla uyarı çıkıyor.
- **Kare şifreleme (SFrame/DAVE benzeri):** Mikrofon, kamera, ekran görüntüsü ve yayın sesi kare düzeyinde ayrıca şifreleniyor.
  - Her göndericinin kendi AES-GCM anahtarı var; anahtar kişi başına hesap anahtarıyla mühürleniyor.
  - Biri kanala girip çıkınca anahtar yenileniyor.
  - H.264 tam destekli (NAL başlıkları açık, yük şifreli); VP8 ve Opus da destekleniyor.
- **Arayüz:** Kişi başına kalkan/kilit durumu gösteriliyor:
  - doğrulandı (yeşil),
  - şifreli ama doğrulanmadı (gri),
  - şifresiz (açık kilit),
  - araya girme algılandı (kırmızı, bağlantı kesik).

  Herkes şifreliyse kanal etiketi "Uçtan uca şifreli".
- **Eski sürümle uyum:** Eski istemciyle bağlantı düz DTLS-SRTP ile kuruluyor ve o kişi "doğrulanmadı" olarak gösteriliyor.
- **Maliyet:** 1080p30'da yayıncıda yaklaşık %6, izleyicide yaklaşık 6 çekirdek-yüzde puanı fazladan işlemci.
- **DAVE'den farkları:**
  - Grup anahtarı MLS ile değil, göndericiye özel anahtarlarla yönetiliyor.
  - Herkesin aynı grup durumunda uzlaştığına dair ortak kayıt (transcript agreement) yok.

## 3. Tehdit modeli (dürüst sınırlar)
- **Sunucu görmez:**
  - DM metni, ekleri ve ek adları,
  - ses ve görüntü içeriği,
  - gizli anahtarlar.
- **Sunucu görür:**
  - kim kiminle, ne zaman ve ne kadar konuştu,
  - mesaj ve ek boyutları,
  - açık anahtarlar.
- **Giriş şifresi:** Giriş formu şifreyi hâlâ TLS içinde sunucuya gönderiyor. Kötü niyetli ya da ele geçirilmiş bir sunucu şifreyi yakalayıp sarılmış anahtarı açabilir.
  - Çözüm (Faz 2, yapılmadı): Bitwarden tarzı ayrım. Sunucuya yalnızca şifreden türetilmiş bir doğrulama anahtarı gider; şifreleme anahtarı cihazdan hiç çıkmaz. Bu, girişi ve kaydı, tüm istemcileri ve testleri değiştirdiği için ayrı bir iş.
- **Anahtar güveni:** İlk görülen anahtara güveniliyor (TOFU). Sunucu ilk temastan önce sahte anahtar verirse bu ancak güvenlik kodu karşılaştırılınca anlaşılır.
- **Üçüncü taraf uygulamalar:** OAuth üzerinden gelen uygulamalar (`/v1/dms`) hâlâ düz metin DM gönderebiliyor; bu mesajlar kilitsiz gösteriliyor.

## 4. Microsoft Store (MSIX)
- **Store sürümü:** Ayrı bir Store derleme türü var (`npm run desktop:build:store`):
  - Duckie'nin kendi güncelleyicisi kapalı; güncellemeler Store'dan gelir.
  - "Windows açılınca başlat" MSIX StartupTask ile çalışır.
  - Sitedeki EXE kurulumu değişmedi.
- **Paketleme:** `tools/build-msix.ps1` manifest, logolar, `makepri` ve `makeappx` adımlarını çalıştırır. İsteğe bağlı olarak `.msixupload` ve yerel deneme için kendinden imzalı paket de üretir. Manifest VDS'deki Windows SDK ile gerçek paketlemeden geçti.
- **Senden gerekenler:**
  - Partner Center hesabı ve kimlik değerleri (Identity Name, Publisher, PublisherDisplayName).
  - **Gizlilik politikası sayfası** (sitede yok; Store zorunlu tutuyor).
  - Store'daki test görevlileri için bir test hesabı.

## 5. Testler
- **Sunucu:** 47/47.
- **İstemci kripto ve medya şifreleme birim testleri:** 19/19.
- **Uçtan uca (Playwright, yerel):**
  - `--dm-e2ee`: 0 hata. Sunucu verisinde düz metin yok; yenileme ve çıkış/giriş sonrasında da mesajlar okunuyor.
  - `--media-e2ee`: 0 hata. Kare şifreleme açıkken ses matrisi geçiyor, 1080p'de donma yok, araya girme benzetiminde bağlantı reddediliyor, anahtarsız kişi "doğrulanmadı" olarak bağlanıyor.
  - `--quick`: yalnızca bilinen 1080p kare hızı kontrolleri kalıyor (test makinesinin işlemci sınırı).
- **Denenmeyenler:**
  - Gerçek WebView2 (masaüstü) içinde kare şifreleme.
  - DM araması.
  - Android.
  - Paket hâlinde çalışan MSIX'in kurulup açılması.

## 6. Canlı kurulum ve doğrulama (2026-11-20)
- **Kurulum:**
  - Yedek: `C:\duckie-yedek\2026-11-20-e2ee` (değişen 22 dosya, eski dist ve 195 MB kullanıcı verisi). VDS'deki `Cargo.toml` sürüm satırı (1.0.36) korundu.
  - 42 dosya kopyalandı, MD5 değerleri eşleşiyor.
  - Derleme alındı ve sunucu yeniden başlatıldı. 3001 dinliyor; `/api/health` 200; anahtar dizini oturumsuz isteğe 401 dönüyor.
- **Canlı standart test (`npm run live`):**
  - Ses matrisi (tüm ekran ve pencere): 0 hata.
  - İlk kare: p50 77 ms.
  - 10 çıkış/giriş döngüsü: 0 hata.
  - 3 dk'lık donma testleri: üç kalitede de 0.
  - Kalan tek kontrol 1080p fps; test makinesinin işlemci sınırı.
- **Canlı medya şifrelemesi (`--media-e2ee --target https://duckie.com.tr`):**
  - Kare şifreleme gerçekten açık: yayıncı ~14.800 kareyi (Opus + H.264) şifreledi; izleyici çözdü; doğrulama hatası 0.
  - Ses matrisi ve çapraz ilinti geçti; 1080p'de donma 0.
  - Anahtarsız kullanıcı "doğrulanmadı" olarak bağlanıyor.
  - Ortadaki adam benzetiminde bağlantı reddedildi ve kişinin adıyla uyarı çıktı.
  - Bu sırada B-37 bulundu ve düzeltildi; son 2 canlı koşu 0 hata.
