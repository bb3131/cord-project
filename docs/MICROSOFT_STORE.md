# Duckie'yi Microsoft Store'da yayımlama (MSIX)

Bu belge Duckie masaüstü uygulamasını Microsoft Store'a MSIX paketi olarak göndermeyi adım adım anlatır.
Web sitesindeki EXE/NSIS kurulumu (`npm run desktop:build`) ve onun delta güncelleyicisi değişmeden kalır.
Store sürümü aynı kaynak koddan ayrı bir derleme türüyle (store) üretilir.

## 1. Store derlemesi neyi farklı yapar?

| | Web sitesi (NSIS) | Microsoft Store (MSIX) |
|---|---|---|
| Derleme | `npm run desktop:build` | `npm run desktop:build:store` + `tools/build-msix.ps1` |
| Güncelleme | Uygulama içi delta güncelleyici | Yalnızca Store. Güncelleyici arayüzü gizli, `check_delta_update` hep "güncelleme yok" döner, güncelleyici eklentileri kaydedilmez |
| "Bilgisayar açıldığında Duckie'yi başlat" | `HKCU\...\Run` anahtarı | MSIX `StartupTask` (`DuckieStartup`) |
| İmza | Kendi kod imzası (varsa) | Store imzalar |
| Veri klasörü | `%APPDATA%\com.duckie.desktop`, `%LOCALAPPDATA%\com.duckie.desktop` | Windows bunları `%LOCALAPPDATA%\Packages\<paket>\LocalCache\...` altına yönlendirir |

Teknik ayrıntılar:

- Cargo özelliği `store` (`client/src-tauri/Cargo.toml`): güncelleyiciyi kapatır.
- `client/src-tauri/tauri.store.conf.json`: `tauri build --config` ile birleştirilir. Ön yüzü `vite build --mode store` ile derler ve `__STORE_BUILD__ = true` olur.
- Başlangıç ayarı derleme türüne bakmaz, çalışma anına bakar. `GetCurrentPackageFullName` başarılıysa uygulama paketten çalışıyordur ve `Windows.ApplicationModel.StartupTask` kullanılır. Paketsiz çalışınca Run anahtarı kullanılır.
- Kullanıcı başlangıç görevini Windows Ayarlar > Uygulamalar > Başlangıç ya da Görev Yöneticisi'nden kapatırsa Duckie onu yeniden açamaz. Ayar ekranı bu durumda kullanıcıyı Windows ayarına yönlendiren bir hata gösterir.
- İki sürüm aynı bilgisayara birlikte kurulabilir. Verileri ayrıdır: Store sürümünde kullanıcı yeniden giriş yapar.

## 2. Partner Center hesabı

1. https://partner.microsoft.com/dashboard adresinde Microsoft hesabıyla "Windows ve Xbox" programına kaydol.
2. Hesap türünü seç:
   - **Bireysel**: kişisel ad ile yayımlanır. Kimlik doğrulaması daha kısadır.
   - **Şirket**: şirket adıyla yayımlanır. Şirket doğrulaması (resmî belgeler, D-U-N-S veya benzeri) gerekir ve birkaç gün sürebilir.
3. Kayıt ücreti hesap türüne ve ülkeye göre değişir. Microsoft 2025'te bireysel geliştiriciler için kaydı ücretsiz yaptı; şirket hesaplarında tek seferlik bir ücret alınabilir. Güncel tutarı kayıt sırasında Partner Center gösterir; bu belgeye yazılan değerlere değil oradaki tutara güven.
4. Hesap türü sonradan değiştirilemez. Yayımcı adı Store'da görüneceği için baştan doğru seç.

## 3. "Duckie" adını ayırma

1. Partner Center > Uygulamalar ve oyunlar > **Yeni ürün** > **MSIX veya PWA uygulaması**.
2. Ad olarak `Duckie` yaz ve **Ürün adını ayır**. Ad başkasınca alınmışsa "Duckie Chat" gibi bir ad dene.
3. Ad ayrıldıktan sonra 3 ay içinde ilk gönderim yapılmazsa ayırma düşebilir.

## 4. Paket kimliği değerleri

Ürün sayfasında **Ürün yönetimi > Ürün kimliği** (Product identity) bölümünde üç değer vardır:

| Partner Center alanı | Örnek | `build-msix.ps1` parametresi |
|---|---|---|
| `Package/Identity/Name` | `12345DuckieTeam.Duckie` | `-IdentityName` |
| `Package/Identity/Publisher` | `CN=1A2B3C4D-5E6F-...` | `-Publisher` |
| `Package/Properties/PublisherDisplayName` | `Duckie` | `-PublisherDisplayName` |

Değerleri harfi harfine kopyala. `Publisher` değeri `CN=` ile başlar. Bu değerler gizli değildir ama yanlış girilirse Store paketi reddeder.
Değerler `tools/msix/AppxManifest.template.xml` içindeki `{{...}}` yer tutucularına betik tarafından yazılır; şablonu elle düzenlemen gerekmez.

## 5. Paketi derleme

Gerekenler (yalnızca derleme bilgisayarında):

- Node.js ve `client` bağımlılıkları (`cd client && npm ci`).
- Rust araç zinciri (`rustup`, MSVC hedefi) ve Visual Studio Build Tools.
- Windows SDK (`makeappx.exe`, `makepri.exe`, `signtool.exe`). Yoksa: `winget install Microsoft.WindowsSDK.10.0.26100` veya https://developer.microsoft.com/windows/downloads/windows-sdk/

Depo kökünde, Windows PowerShell 5.1'de:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-msix.ps1 `
  -IdentityName "12345DuckieTeam.Duckie" `
  -Publisher "CN=1A2B3C4D-5E6F-7A8B-9C0D-1E2F3A4B5C6D" `
  -PublisherDisplayName "Duckie" `
  -Upload -TestSign
```

Betik şunları yapar:

1. `npm run desktop:build:store` çalıştırır: `tauri build --no-bundle --features store --config src-tauri/tauri.store.conf.json`. Tauri 2 ön yüzü exe'ye gömer ve WebView2Loader'ı statik bağlar, yani paket içeriği yalnızca `duckie.exe` dosyasıdır.
2. `tools/msix/out/layout` klasörünü kurar: `duckie.exe`, `icons/icon.ico` dosyasından üretilen logolar ve `AppxManifest.xml`.
   - Logolar: Square44x44, Square150x150, Wide310x150 ve StoreLogo, her biri scale-100/125/150/200/400 ölçeklerinde. Square44x44 için ayrıca targetsize-16/24/32/48/256 ve `_altform-unplated` sürümleri üretilir.
   - Kaynak simge 256 px olduğu için büyük ölçeklerde (Square150 scale-400, Wide scale-400) logo biraz büyütülür. Daha keskin sonuç için `icon.ico` içine 512 px bir kare ekle.
3. Sürümü `client/src-tauri/tauri.conf.json` dosyasından alır ve 4 parçalı yapar: `1.0.13` değeri `1.0.13.0` olur. Store dördüncü parçanın 0 olmasını ister.
4. `makepri` ile `resources.pri` üretir, `makeappx pack` ile paketler. `makeappx` manifesti şemaya göre doğrular.

Çıktılar (`tools/msix/out/`):

| Dosya | Ne için |
|---|---|
| `Duckie_<sürüm>_x64.msix` | **Store'a yüklenecek paket.** İmzasızdır, Store imzalar. |
| `Duckie_<sürüm>_x64.msixupload` | `-Upload` ile. İçinde aynı `.msix` vardır. Partner Center ikisini de kabul eder; yalnız x64 olduğumuz için `.msix` yeterlidir. `.msixbundle` gerekmez. |
| `Duckie_<sürüm>_x64.test-signed.msix` + `Duckie-test.cer` | `-TestSign` ile. **Yalnızca yerel deneme içindir, Store'a yükleme.** |

### Yerel deneme (kendinden imzalı sertifika)

`-TestSign`, `Publisher` değeriyle aynı konulu kendinden imzalı bir sertifikayı `Cert:\CurrentUser\My` deposuna koyar ve paketin bir kopyasını imzalar. Kurmak için yönetici PowerShell'de bir kez:

```powershell
Import-Certificate -FilePath tools\msix\out\Duckie-test.cer -CertStoreLocation Cert:\LocalMachine\TrustedPeople
Add-AppxPackage tools\msix\out\Duckie_1.0.13.0_x64.test-signed.msix
```

Denemeden sonra: `Get-AppxPackage *Duckie* | Remove-AppxPackage`. Güvenilen sertifikayı da `certlm.msc` > Güvenilir Kişiler bölümünden sil.

Denenecekler: giriş, sesli kanal (mikrofon), kamera, ekran ve pencere paylaşımı (yayın sesiyle), oyun içi katman ve kısayolu, Ayarlar > Masaüstü Uygulaması > "Bilgisayar açıldığında Duckie'yi başlat" (açıp oturumu kapat/aç), güncelleme bildiriminin görünmediği.

## 6. Paketi yükleme

1. Ürün sayfasında **Gönderimi başlat**.
2. **Paketler**: `Duckie_<sürüm>_x64.msix` dosyasını sürükle. Partner Center kimliği ve sürümü denetler. Burada hata çıkarsa çoğunlukla 4. bölümdeki değerler yanlış girilmiştir.
3. Cihaz ailesi olarak yalnızca **Masaüstü** seçili kalsın.
4. **Özellikler**: kategori Sosyal (Social). Gizlilik politikası URL'si zorunludur (bkz. 7. bölüm).
5. **Mağaza listesi (Türkçe)**: açıklama, en az 1 ekran görüntüsü (1366x768 veya üstü, önerilen 1920x1080, en çok 10 tane), simge. Önerilen ekran görüntüleri: sohbet ekranı, sunucu ve kanal listesi, sesli kanal, ekran paylaşımı, oyun içi katman.
6. **Fiyatlandırma ve kullanılabilirlik**: Ücretsiz, pazarlar.
7. **Sertifikasyon notları** (bkz. 8. bölüm), sonra **Store'a gönder**.

## 7. Yaş derecelendirmesi ve gizlilik politikası

- **Yaş derecelendirmesi (IARC anketi)**: Duckie kullanıcılar arası iletişim içerir. Ankette "kullanıcılar etkileşim kurabilir / iletişim kurabilir", "kullanıcı tarafından oluşturulan içerik paylaşılabilir" ve "sınırsız internet erişimi" sorularına **evet** de. Konum paylaşımı ve uygulama içi satın alma yoksa **hayır** de.
- **Gizlilik politikası URL'si**: Duckie kişisel veri işler (hesap, mesajlar, ses). Bu yüzden Store bir gizlilik politikası URL'si ister.
  - Sitede şu an `/topluluk-kurallari` (kurallar), `/guvenlik` (güvenlik önerileri) ve `/destek` (destek) sayfaları var. **Hiçbiri gizlilik politikası değildir.**
  - Gönderimden önce `https://duckie.com.tr/gizlilik` gibi bir sayfa yayımla. Sayfa şunları anlatmalı: hangi veriler toplanır (hesap, mesaj, ses/görüntü akışı, oyun etkinliği algılama), nerede ve ne kadar saklanır, kimlerle paylaşılır, KVKK hakları ve iletişim adresi (`destek@duckie.com.tr`).
  - Destek URL'si olarak `https://duckie.com.tr/destek` kullanılabilir.
- Mikrofon ve kamera için Partner Center'daki gizlilik sorularında bunların kullanıldığını belirt. Manifest `microphone` ve `webcam` yeteneklerini bildirir (bkz. 9. bölüm).

## 8. Test ekibine sertifikasyon notları

"Sertifikasyon notları" alanına örnek metin. Hesap bilgilerini gönderim formuna yaz, depoya yazma:

```
Test hesabı: <e-posta> / <şifre>  (yalnızca test için açılmış hesap)
Bu hesap "Store Test" sunucusunun üyesidir; sunucuda bir metin ve bir ses kanalı vardır.

Sesli sohbet: Sol listeden "Store Test" > ses kanalına tıklayın. Windows mikrofon izni istenebilir.
Ekran paylaşımı (yayın): Ses kanalındayken ekran paylaşma düğmesine basın > bir ekran veya pencere seçin.
  Yayın, paylaşılan pencerenin sesini Windows uygulama sesi yakalamasıyla (WASAPI process loopback) ekler.
Oyun içi katman: Ayarlar > Masaüstü Uygulaması bölümünden açılır; tam ekran bir oyunda sesli kanal üyelerini gösterir.

runFullTrust neden gerekli: Duckie bir Win32 masaüstü uygulamasıdır (Tauri + WebView2). Ekran yakalama için
Windows Graphics Capture, yayın sesi için WASAPI process loopback, oyun içi katman için SetWinEventHook ve en
üstte duran pencere, katman kısayolu için genel kısayol (RegisterHotKey), oyun etkinliği için çalışan süreç
listesini kullanır. Bunlar Win32 API'leridir ve tam güven gerektirir.

Store sürümünde uygulama içi güncelleyici yoktur; güncellemeler yalnızca Microsoft Store üzerinden gelir.
Başlangıçta çalıştırma kullanıcının açtığı bir ayardır ve MSIX StartupTask ile yapılır (varsayılan kapalı).
```

Sertifikasyondan önce test hesabını ve "Store Test" sunucusunu oluştur. Testçiler başka bir kullanıcıyla konuşmak isterse ikinci bir hesap da ekle.

## 9. Teknik notlar ve yetenekler

- **runFullTrust** (`rescap`): kısıtlı bir yetenektir. Partner Center gerekçe ister; 8. bölümdeki metni kullan.
- **microphone / webcam**: Tam güvenli uygulamalar Win32 ses API'lerini bu bildirim olmadan da kullanabilir. Yine de bildirildiler, çünkü:
  1. Duckie, Windows Ayarlar > Gizlilik > Mikrofon/Kamera listesinde adıyla görünür ve kullanıcı izni oradan yönetebilir.
  2. Paketli uygulamada WebView2'nin `getUserMedia` isteği bildirim olmadan reddedilebilir.
  3. Store listesindeki gizlilik bilgisiyle tutarlı olur.
- **graphicsCaptureWithoutBorder / graphicsCaptureProgrammatic** (`uap11`, Windows 11): paketli uygulamada yakalama çerçevesini kaldırmak ve seçici açmadan pencere/ekran yakalamak içindir. Windows 10 bu satırları yok sayar; orada sarı yakalama çerçevesi görünebilir. Kod `SetIsBorderRequired(false)` hatasını zaten yok sayar, yani yayın bozulmaz.
- **Protokol işleyici**: Duckie bir `duckie:` gibi derin bağlantı şeması kaydetmiyor. Bu yüzden manifestte protokol uzantısı yok. Eklenirse manifeste `uap:Extension Category="windows.protocol"` eklenmeli.
- **WebView2**: Evergreen WebView2 çalışma zamanı Windows 11'de ve güncel Windows 10'da (21H2 ve üstü) hazır kuruludur. Bu yüzden manifestte ek bir bağımlılık bildirilmedi. Store MSIX paketi Evergreen yükleyiciyi içeremez. Çalışma zamanı eksikse Duckie açılamaz; bu durum çok nadirdir. İleride sorun bildirilirse açılışta WebView2 sürümünü denetleyip indirme sayfasını açan bir kontrol eklenebilir.
- **En düşük Windows sürümü**: 10.0.19041 (Windows 10 2004). Yayın sesi için gereken process loopback bu sürümle geldi.

## 10. Güncellemeler: Store ve web sitesi

- **Store sürümü**: Yeni sürüm için `tauri.conf.json` içindeki `version` artırılır, betik yeniden çalıştırılır ve Partner Center'da **yeni gönderim** yapılıp yeni `.msix` yüklenir. Sertifikasyon genellikle birkaç saat ile 3 iş günü sürer. Ardından Store, kullanıcılara güncellemeyi otomatik dağıtır. Sürüm her gönderimde öncekinden büyük olmalı ve dördüncü parça 0 kalmalı.
- **Web sitesi sürümü**: Eskisi gibi NSIS kurucu ve delta güncelleyici (`duckie.com.tr/updates/delta/latest.json`) ile güncellenir. Store gönderimi bunu etkilemez.
- İki kanal birbirinden bağımsızdır. Bir düzeltme önce web sitesinde çıkıp Store'a sonra gelebilir; sunucu her iki sürümle de uyumlu kalmalıdır.
