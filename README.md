# Duckie

## Geliştirme

Kök klasörde:

```powershell
npm install
```

Frontend:

```powershell
npm run dev:client
```

Backend için ikinci terminal:

```powershell
npm run dev:server
```

Frontend: http://localhost:5173  
Backend health: http://localhost:3001/api/health

## Geliştirme ortamı ve medya anahtarı

`server/.env.example` dosyasını `server/.env` olarak kopyala. `MESSAGE_MEDIA_ENCRYPTION_KEY` için 32 baytlık rastgele anahtar üret:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Bu anahtarı kaynak koda koyma ve ayrı, güvenli bir yedeğini sakla. DM ve sunucu mesaj geçmişi gzip ile sıkıştırılıp AES-256-GCM ile şifrelenir. 15 MiB altındaki fotoğraf/video aynen saklanır; daha büyük dosyalar FFmpeg ile yüksek kalite ayarlarında WebP/MP4'e dönüştürülüp şifrelenir. Kaynak dosya üst sınırı 40 MB, saklanan her ek için üst sınır 15 MiB'dir; yüksek kalite ayarında 15 MiB altına inemeyen medya reddedilir. Büyük dosyalardaki kayıplı kodlama bit düzeyinde kayıpsız değildir.

FFmpeg sunucuda kurulu ve `PATH` içinde olmalı; farklı konumdaysa `FFMPEG_PATH` ayarla. FFmpeg dönüşümü sırasında geçici düz metin dosyaları oluşur; Linux üretim sunucusunda bunlar için özel bir `tmpfs` alanı ayırıp `MEDIA_TEMP_DIRECTORY` olarak göster. Dosya ve mesaj verileri şu anda `server/data` altındaki yerel dosyalarda tutuluyor. Bu, tek sunuculu geliştirme/küçük beta içindir; yatay ölçekleme, 500 bin eşzamanlı kullanıcı veya üretim yedeklemesi için hazır değildir. Üretim yayını öncesi JSON depolamasını PostgreSQL'e, medya dosyalarını özel nesne depolamaya taşı; yedekleme ve geri yükleme sürecini ayrıca kur. Şifreleme anahtarı olmadan şifreli sohbet geçmişi ve ekler açılamaz.

Web istemcisini API ile aynı etki alanında reverse proxy arkasında sunabilirsin. Ayrı alan adları kullanılırsa `client/.env.example` içindeki `VITE_API_URL` ve `VITE_SERVER_URL` değerlerini ayarla; sunucu tarafında `CLIENT_ORIGIN` izin verilen web ve mobil istemci kaynaklarını içermeli.

## Eski hesap verilerini Duckie'ye taşıma

Ayrı hesap bağlantısı yerine Duckie hesabı kullanılır. Eski Aven hesaplarını ve desteklenen içeriklerini aynı Duckie veri deposuna taşımak için [`docs/aven-data-import.md`](./docs/aven-data-import.md) içindeki yedekleme, önizleme ve uygulama adımlarını izle. Aktarım komutu kaynak SQLite veritabanı ile medya klasörlerine ve üretimdeki şifreleme anahtarına ihtiyaç duyar; yalnızca kaynak kodu kopyalamak VDS'deki hesap verilerini taşımaz. Gerçek veritabanı bulunup aktarım raporu doğrulanana kadar bu birleşme canlı veriler için tamamlanmış sayılmaz.

## E-posta ve admin kurulumu

Gerçek doğrulama e-postası göndermek için `server/.env.example` dosyasını `server/.env` olarak kopyala. Google hesabında 2 Adımlı Doğrulama'yı açıp Uygulama Şifresi oluştur ve bu değeri `SMTP_PASS` alanına yaz. Google hesap şifreni kullanma. SMTP ayarları eksikse kayıt başarısız olur; doğrulama kodu API yanıtında gösterilmez.

`server/.env` içinde yalnızca `ADMIN_USERNAME` ve `ADMIN_PASSWORD` değerlerini ayarla. Admin hesabı bu bilgilerle oluşturulur. Parolayı kaynak koda veya sohbete ekleme.

Hesaplar varsayılan olarak `server/data/accounts.json` içinde saklanır; bu klasör Git tarafından yok sayılır. Üretimde yedekli bir veritabanı kullan.

## Tek VDS üzerinde dağıtım taslağı

Kök `.env.example` dosyasını `.env` olarak kopyalayıp `DOMAIN` alanını DNS'te bu VDS'ye yönlendirdiğin alan adıyla doldur. `server/.env.example` dosyasını `server/.env` yap; SMTP, admin parolası, `MESSAGE_MEDIA_ENCRYPTION_KEY` ve ses için TURN ayarlarını gerçek üretim değerleriyle doldur. Şifreleme anahtarının çevrimdışı yedeğini ayrıca sakla. Sunucuda Docker Engine ve Docker Compose kurulu olmalı; güvenlik duvarında TCP 80/443 ve UDP 443 açık olmalı. Dağıtım için:

```sh
docker compose up -d --build
```

Caddy alan adı için TLS sertifikasını otomatik alır. Web uygulaması ve API aynı alan adından sunulur; Socket.IO WebSocket trafiği reverse proxy'den geçer. Profil dosyaları ve sohbet verileri `server/data` içinde kalıcıdır. Veriyi arşivlemek için `sh deploy/backup.sh`; arşivi VDS dışında sakla. Medya şifreleme anahtarını arşivle birlikte aynı yere koyma.

Bu dağıtım taslağı tek API örneği ve yerel JSON/dosya depolaması kullanır. VDS üzerinde çalıştırılabilir bir başlangıç sağlar, ancak 20 bin eşzamanlı kullanıcıya, birden fazla API örneğine veya yüksek erişilebilirliğe hazır olduğu anlamına gelmez. Önce kullanıcı, mesaj, ilişki ve sunucu kayıtlarını PostgreSQL'e; dosyaları nesne depolamaya taşımak, uzaktaki yedek/geri yüklemeyi prova etmek ve gerçek TURN servisi kurmak gerekir. Bu depolama geçişi ve TURN altyapısı henüz bu depoda yoktur; canlı ve geniş ölçekli kullanımdan önce tamamlanmalıdır.
