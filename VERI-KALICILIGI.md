# Duckie verilerinin build sonrasında korunması

Sunucu artık kalıcı hesap, arkadaşlık/engel, profil, DM, sunucu, kanal mesajı, medya, Aven bağlantısı ve yönetim duyurusu verilerini proje klasörünün dışında tutar.

- Windows varsayılanı: `C:\ProgramData\Duckie\data`
- `server/.env` içindeki `DUCKIE_DATA_DIR` ile başka bir kalıcı dizin seçilebilir.
- Sunucu ilk açılışta eski `server/data` içeriğini hedef dizine yalnızca eksik dosyalar için kopyalar. Hedefte var olan veriyi ezmez.
- `AUTH_DATA_FILE=./data/accounts.json` ayarı yeni kalıcı dizine yönlendirilir. Eski proje içindeki `server/data` klasörünü gösteren mutlak yol da yeni dizine taşınır; başka bir mutlak yol özellikle ayarlandıysa o yol kullanılmaya devam eder.

VDS'de yeni sürümü ilk kez başlatmadan önce `server/data` klasörünün yedeğini al. Sunucu ilk açılışta veriyi `C:\ProgramData\Duckie\data` dizinine kopyalar; sonraki build kopyalarında bu dizini proje dosyalarıyla birlikte kopyalama veya silme. Yedekleme de bu dizinden yapılmalı. Farklı Windows hesabıyla servis olarak çalıştırıyorsan servis hesabının bu dizine yazma izni olmalı.

Tüm kullanıcıların verisini 15 dakikada bir sırayla geri yüklemek gerekmiyor: sunucu belleği ve diski tek ortak kaynaktır; her hesap değişikliği doğrudan bu kaynağa yazılır ve uygulama açıldığında hesaba ait güncel kayıt sunucudan yüklenir. Eski bir dosya kopyasının periyodik olarak sisteme geri alınması, yeni profil ve engel değişikliklerini yeniden silebilir.
