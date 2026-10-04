# Cord

## Kurulum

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

## E-posta ve admin kurulumu

Gerçek doğrulama e-postası göndermek için `server/.env.example` dosyasını `server/.env` olarak kopyala. Google hesabında 2 Adımlı Doğrulama'yı açıp Uygulama Şifresi oluştur ve bu değeri `SMTP_PASS` alanına yaz. Google hesap şifreni kullanma. SMTP ayarları eksikse kayıt başarısız olur; doğrulama kodu API yanıtında gösterilmez.

`ADMIN_PASSWORD` alanına en az 16 karakterli güçlü bir şifre yaz. Server yeniden başlatıldığında `ADMIN_EMAIL` adresi doğrulanmış Cord admin hesabı olarak oluşturulur. Parolayı `.env` içinde tut; kaynak koda veya sohbete ekleme.

Hesaplar varsayılan olarak `server/data/accounts.json` içinde saklanır; bu klasör Git tarafından yok sayılır. Üretimde yedekli bir veritabanı kullan.
