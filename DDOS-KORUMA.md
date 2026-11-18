# Duckie DoS / DDoS koruması

Koruma üç katmandan oluşur. Her katman bir öncekinin geçirdiğini durdurur.

| Katman | Neyi durdurur | Nerede |
|---|---|---|
| 1. Cloudflare (ağ) | Hattı dolduran büyük trafik taşkınları (L3/L4: SYN, UDP, amplifikasyon), botnet HTTP selleri, bilinen saldırgan ağlar | Cloudflare paneli + `deploy/cloudflare-guard.ps1` |
| 2. nginx (sınır) | IP başına istek / bağlantı sınırı, yavaş saldırılar (slowloris), büyük başlık/gövde, desteklenmeyen metotlar, sahte IP başlığı | `deploy/nginx-ddos.conf` |
| 3. Duckie Kalkanı (uygulama) | Uygulamaya ulaşan her istek ve soket için ayrıntılı sınırlar, yasaklama, yük atma | `server/src/shield.js` |

## Önemli gerçek

Hiçbir yazılım, sunucunun internet hattından daha büyük bir saldırıyı **sunucunun üzerinde** durduramaz: hat dolduğunda paketler uygulamaya hiç ulaşmaz. Büyük (volumetrik) DDoS'a karşı tek etkili yol, trafiği sunucuya gelmeden karşılayan bir ağdır (Cloudflare). Bu yüzden 1. katman zorunludur; 2 ve 3, Cloudflare'den geçen veya onu hedef alan uygulama katmanı (L7) saldırılarını durdurur.

## 1. Cloudflare kurulumu (bir kez)

1. Alan adını Cloudflare'e ekle; `duckie.com.tr` ve `voice`/`api` gibi web kayıtlarını **Proxied** (turuncu bulut) yap.
2. SSL/TLS → **Full (strict)**.
3. Security → WAF → **Rate limiting rule**: `/auth/` için 10 istek/dakika/IP, eylem *Block* (1 saat).
4. Security → Bots → **Bot Fight Mode** açık.
5. Saldırı anında: Security → Settings → **Under Attack Mode** (ziyaretçilere kısa bir tarayıcı kontrolü gösterir).
6. VDS'te yönetici PowerShell:
   ```powershell
   .\deploy\cloudflare-guard.ps1 -NginxConfDir C:\nginx\conf\duckie -Firewall
   ```
   Bu betik nginx'in gerçek ziyaretçi IP'sini görmesini sağlar ve 80/443 portlarını **yalnızca Cloudflare'e** açar. Saldırgan sunucunun gerçek IP'sini bulsa bile Cloudflare'i atlayıp doğrudan saldıramaz. `-Firewall` ancak kayıtlar turuncu buluttayken çalıştırılmalı.
7. Daha da güçlü seçenek: **Cloudflare Tunnel** (`cloudflared`). Sunucuda hiç açık web portu kalmaz; trafik sunucudan Cloudflare'e açılan giden bir tünelden gelir. Kurulduğunda 80/443 tamamen kapatılabilir.
8. Gerçek IP gizliliği: eski DNS kayıtları, e-posta başlıkları (SMTP sunucusu aynı IP'deyse) ve sertifika geçmişi gerçek IP'yi açığa çıkarabilir. Mümkünse VDS'in IP'sini değiştirip yeni IP'yi yalnızca Cloudflare'e ver.

## 2. nginx

`deploy/nginx-ddos.conf` içindeki adımları uygula, ardından `nginx -t` ve `nginx -s reload`. Önemli nokta: nginx, istemcinin gönderdiği `X-Forwarded-For` başlığını **silip** yerine gerçek adresi yazar. Böylece saldırgan sahte IP göndererek sınırları atlatamaz.

## 3. Duckie Kalkanı (uygulama)

Varsayılan sınırlar (IP başına, `.env` ile değiştirilebilir):

| Sınır | Değer |
|---|---|
| Genel istek | 300 patlama, saniyede 30 |
| Yazma (POST/PUT/PATCH/DELETE) | 60 patlama, saniyede 5 |
| Giriş / kayıt / doğrulama | dakikada 10 |
| Dosya yükleme | dakikada 20 |
| Webhook | 30 patlama, saniyede 1 |
| OAuth token | dakikada 20 |
| Eşzamanlı istek | 64 |
| Eşzamanlı soket | 30 |
| Soket bağlantı hızı | 20 patlama, 2 saniyede 1 |
| Soket olayları | 120 patlama, saniyede 15; sürerse bağlantı kesilir |
| JSON gövdesi | 1 MB (görsel içeren ayar uç noktalarında 10 MB) |
| Soket paketi | 1 MB |

- Sınırı aşan her istek ceza puanı yazar. Bir dakikada 30 puana ulaşan IP yasaklanır: 1 dakika, sonra 2, 4, 8 … en çok 1 saat.
- Olay döngüsü gecikmesi 300 ms'yi aşarsa sunucu boğuluyor demektir; yazma istekleri geçici olarak `503` ile reddedilir, okuma ve gerçek zamanlı bağlantı sürer.
- Yavaş saldırılar: başlıklar 15 saniyede, tüm istek 120 saniyede bitmeli.
- Yönetim Paneli → **Kalkan**: sayaçlar, yasaklı ve en yoğun adresler, elle yasaklama ve yasak kaldırma.
- `SHIELD_BLOCK_TOR=1`: Tor çıkış düğümlerinden gelen istekler engellenir (liste saatte bir güncellenir).
- Kurallar `server/test/shield.test.js` ile denenir.

## Bilinen sınırlamalar

- Mobil operatörler (CGNAT) ve okul/şirket ağları birçok kişiyi tek IP'den çıkarır. Bu kişiler aynı kovayı paylaşır; sınırlar bunu kaldıracak kadar geniş tutuldu. Sorun olursa `SHIELD_GLOBAL_RATE` artırılabilir veya adres `SHIELD_ALLOWLIST`'e eklenebilir.
- VPN ve proxy kullanıcıları genel olarak engellenmez; bu, gizlilik için VPN kullanan gerçek kullanıcıları da dışarıda bırakırdı. Yalnızca Tor engeli isteğe bağlıdır. Cloudflare'in Bot Fight Mode ve WAF kuralları kötü niyetli proxy ağlarını ayrıca süzer.
- Kalkanın sayaçları bellektedir; sunucu yeniden başlarsa yasaklar sıfırlanır (Cloudflare katmanı etkilenmez).
