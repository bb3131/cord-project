# Duckie Yol Haritası

Amaç: Duckie'yi büyük rakiplerden ayıran net bir kimlik. Bu kimlik dört şeye dayanır:
- Gizlilik.
- Türk topluluğuna yakınlık.
- Ücretsiz "premium" özellikler.
- Hafiflik.

Her madde şu sırayla yazılmıştır: açıklama, kullanıcıya faydası, rakiplerden farkı, zorluk (Kolay / Orta / Zor) ve öncelik (P0 / P1 / P2).

## Faz 1 — 1-2 ay

### Sunucu ve kanal bildirim ayarları
- **Açıklama:** Sunucuyu ya da kanalı sessize alma; "tümü / yalnızca @bahsetmeler / hiçbiri" seçenekleri (B-18).
- **Fayda:** Kalabalık sunucularda bildirim yorgunluğu biter.
- **Fark:** Temel beklenti; eksikliği en çok şikâyet üretecek açık.
- **Zorluk:** Kolay. **Öncelik:** P0.

### Yalnızca izleyenlere yayın + izleyici sınırı
- **Açıklama:** Yayın görüntüsü yalnızca izleyene gider (B-19).
- **Fayda:** Yayıncının internet yükü izlemeyen kişi sayısı kadar azalır.
- **Fark:** Mesh'te bile 1080p60 yayın akıcı olur.
- **Zorluk:** Orta. **Öncelik:** P0.

### Oyun içi ses katmanı
- **Açıklama:** Tasarımı `DENETIM_RAPORU.md` bölüm 3'te.
- **Fayda:** Oyundan çıkmadan kimin konuştuğu görülür.
- **Fark:** Enjeksiyonsuz, anti-cheat dostu.
- **Zorluk:** Orta. **Öncelik:** P0.

### Erişilebilirlik temeli
- **Açıklama:**
  - Tüm düğmelerde `aria-label`.
  - Klavye ile gezinme.
  - "Animasyonları azalt" (yapıldı).
  - Yüksek kontrast tema.
- **Fayda:** Görme veya motor engelli kullanıcılar uygulamayı kullanabilir.
- **Fark:** Türkçe ekran okuyucu testinden geçmiş tek sohbet uygulaması olmak.
- **Zorluk:** Orta. **Öncelik:** P1.

### Türkçe öncelikli deneyim
- **Açıklama:**
  - Türkçe karakterle doğru arama ve sıralama (`tr-TR` collation).
  - Yerel saat ve tarih biçimleri.
  - Türk oyunlarına ve yayıncılarına özel keşif kategorileri.
- **Fayda:** Arama ve keşif Türkçe içerikte doğru çalışır.
- **Fark:** Rakipler Türkçeyi çeviri katmanı olarak görür.
- **Zorluk:** Kolay. **Öncelik:** P1.

## Faz 2 — 3-6 ay

### Uçtan uca şifreli DM ve aramalar
- **Açıklama:** MLS veya Signal protokolü ile birebir ve küçük grup DM'leri. Sesli aramalarda SFrame.
- **Fayda:** Sunucu bile mesajı okuyamaz.
- **Fark:** Büyük rakiplerde yok; en güçlü pazarlama mesajı.
- **Zorluk:** Zor. **Öncelik:** P1.

### SFU (LiveKit) ile büyük yayın ve sesli kanallar
- **Açıklama:** Simulcast, uyarlanabilir bitrate ve 50+ izleyici. Bir TURN sunucusu da gerekir.
- **Fayda:** Mobil ve NAT arkası kullanıcılar da bağlanır.
- **Fark:** Ücretsiz 1080p60 yayın.
- **Zorluk:** Zor. **Öncelik:** P1.

### Ücretsiz "premium"
- **Açıklama:**
  - 1080p60 yayın.
  - Büyük dosya yükleme.
  - Animasyonlu avatar.
  - Özel emoji.
- **Fayda:** Bunlar herkese ücretsiz açılır.
- **Fark:** Rakiplerin ücretli aboneliğinin karşılığı.
- **Gelir:** Kozmetik mağazası (zaten var) ve sunucu güçlendirmeleri.
- **Zorluk:** Kolay (çoğu sınır ayarı). **Öncelik:** P1.

### Oyuncu araçları
- **Açıklama:**
  - Oyun algılamayla otomatik "oyunda" durumu (var).
  - Maç sonrası klip kaydı (son 30 sn).
  - Takım oluşturma ve LFG kanalları.
- **Fayda:** Oyun etrafındaki koordinasyon tek uygulamada toplanır.
- **Fark:** Hafif ve yerel klip kaydı.
- **Zorluk:** Orta. **Öncelik:** P1.

### Yapay zekâ destekli moderasyon
- **Açıklama:**
  - Türkçe küfür, taciz ve spam sınıflandırıcı.
  - AutoMod kurallarına "yapay zekâ önerisi".
  - Düzenlenen mesajlarda da çalışır (B-21).
- **Fayda:** Moderatörlerin yükü azalır.
- **Fark:** Türkçe argoyu anlayan tek moderasyon.
- **Zorluk:** Orta. **Öncelik:** P1.

### Birlikte izleme (watch party)
- **Açıklama:** YouTube ve yerel video senkron oynatma; sesli kanalda ortak oynatıcı.
- **Fayda:** Arkadaşlarla aynı anda izleme.
- **Fark:** Ekran paylaşımı olmadan düşük bant genişliğiyle.
- **Zorluk:** Orta. **Öncelik:** P2.

## Faz 3 — 6 ay ve sonrası

### Mobil uygulama
- **Açıklama:** Tauri 2 mobil ya da React Native; push bildirim ve arka planda ses.
- **Fayda:** Masa başında olmayan kullanıcıya erişim.
- **Fark:** Hafif, pil dostu.
- **Zorluk:** Zor. **Öncelik:** P1.

### İçerik üretici araçları
- **Açıklama:**
  - Abonelik rolleri.
  - Yayın planlama.
  - OBS entegrasyonu: katman tarayıcı kaynağı.
  - Topluluk analitiği.
- **Fayda:** Üreticiler topluluğunu tek yerden yönetir.
- **Fark:** Türk yayıncı ekosistemine (Kick ve Twitch Türkiye) odak.
- **Zorluk:** Orta. **Öncelik:** P2.

### Bot ekosistemi
- **Açıklama:**
  - Bot API v2 ve duckie.js (var).
  - Bot pazarı.
  - Doğrulanmış geliştirici rozeti.
  - Eğik çizgi komut otomatik tamamlama.
- **Fayda:** Sunucular hazır botlarla hızla kurulur.
- **Fark:** Rakip API'lere benzer olduğu için geçiş kolay.
- **Zorluk:** Orta. **Öncelik:** P2.

### Hafiflik hedefi
- **Açıklama:**
  - Boşta 150 MB altı RAM.
  - Oyun modunda %1 altı CPU.
  - Uzun listelerde sanal liste.
- **Fayda:** Düşük donanımlı bilgisayarlarda da rahat kullanım.
- **Fark:** Electron tabanlı rakiplerin 2-3 katı hafif.
- **Zorluk:** Orta. **Öncelik:** P1.

### Gelir
Kozmetik mağazası, sunucu güçlendirme, içerik üretici abonelik payı (%5-10) ve kurumsal/eğitim planı.
- **Fayda:** Sürdürülebilirlik.
- **Fark:** Temel özellikler asla ücretli olmaz.
- **Zorluk:** Orta. **Öncelik:** P1.
