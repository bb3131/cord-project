# Oyun içi katman: gerçek PC test listesi

Her maddeyi işaretle. Sorun görürsen önce tanılama günlüğünü aç, adımı tekrarla ve günlüğü gönder.

## Tanılama günlüğü

1. Duckie'de Ctrl+Shift+I ile geliştirici konsolunu aç (yoksa ortam değişkeni yolunu kullan).
2. Konsola yaz: `localStorage.setItem('duckie:debug-overlay', '1')`. Sonra bir ayarı değiştir veya ses kanalına gir; bayrak bir sonraki güncellemeyle iletilir.
   Konsol açılamıyorsa: Duckie'yi kapat, `setx DUCKIE_DEBUG_OVERLAY 1` çalıştır, Duckie'yi yeniden aç.
3. Günlük dosyası: `%APPDATA%\com.duckie.desktop\overlay-debug.log` (1 MB'ı geçince `overlay-debug.log.old` olur).
4. Satırlar: `create`, `close`, `show`/`hide`, `place+topmost` (ekran, ölçek, konum), `foreground hwnd=… class=… monitor=… fullscreen=… exclusiveD3D=…`, `game running=…`, `update #N` (güncelleme sayısı), `dpi changed`, `display change`, `hotkey toggle`.
5. Kapatmak için: `localStorage.removeItem('duckie:debug-overlay')` ve gerekirse `setx DUCKIE_DEBUG_OVERLAY ""`.

## Hazırlık

- [ ] Ayarlar > Masaüstü Uygulaması > Oyun İçi Katman: "Katmanı göster" açık.
- [ ] İkinci bir hesapla aynı ses kanalına gir (konuşma, susturma testleri için).

## Görünme kuralı

- [ ] Ses kanalında değilken oyun açık: katman görünmez.
- [ ] Ses kanalında, oyun ve tam ekran uygulama yok: katman görünmez.
- [ ] Ses kanalında ve bilinen bir oyun (Steam/Epic veya listedeki oyun) çalışıyor: katman görünür.
- [ ] Ses kanalında, tarayıcıda tam ekran video (F11): katman görünür; tam ekrandan çıkınca gizlenir (oyun yoksa).
- [ ] Kısayol (varsayılan Ctrl+Shift+O): oyun içinde gizler, tekrar basınca gösterir. Oyun yokken basınca da açar.
- [ ] Ses kanalından çıkınca katman kapanır; tekrar girince kısayol durumu sıfırlanmış olur.

## Oyun modları

- [ ] Pencere modunda oyun: katman oyunun üstünde, tıklamalar oyuna geçiyor, oyun odağı hiç kaybolmuyor.
- [ ] Kenarlıksız tam ekran: katman üstte; Alt+Tab ile çık-gir sonrası hâlâ üstte (günlükte `place+topmost`).
- [ ] Özel tam ekran (exclusive): katman görünmez (Windows sınırı). Günlükte `exclusiveD3D=true`. Ayarlar ekranında "Son oyunda özel tam ekran algılandı" ipucu çıkar. Oyunu kenarlıksıza alınca katman görünür.

## Ana pencere durumu

- [ ] Ana pencere açık: katman görünüyor.
- [ ] Ana pencere simge durumunda: katman görünmeye ve güncellenmeye devam ediyor.
- [ ] Ana pencere başka bir ekranda: katman oyunun ekranında.
- [ ] (Tepsiye küçültme eklenirse) ana pencere gizli: katman çalışıyor.
- [ ] Ana pencere 10 dakika simge durumunda kaldıktan sonra hâlâ ses kanalındasın (ses düşmedi) ve katman güncelleniyor.

## Simge durumundayken canlı güncellemeler

Ana pencere simge durumundayken, oyun ön plandayken:
- [ ] Biri kanala katılır: satır eklenir.
- [ ] Biri ayrılır: satır kalkar.
- [ ] Biri konuşur: yeşil halka hemen yanar, susunca yavaşça söner.
- [ ] Kendin konuşunca halkan yanar (gecikme 1 sn'den az).
- [ ] Biri mikrofonunu/sesini kapatır: kırmızı simge görünür.

## Ayarlar (her biri katman açıkken canlı uygulanmalı, pencere yeniden açılmamalı)

- [ ] Konum: altı köşenin her biri (sol/sağ, üst/orta/alt). Sağ seçeneklerde satırlar sağa yaslı.
- [ ] Boyut: Küçük, Orta, Büyük.
- [ ] Saydamlık: kaydırıcıyı sürükle; akıcı değişir.
- [ ] Yalnızca konuşanlar: sessizler solarak kaybolur, konuşan hemen belirir.
- [ ] Susturma simgeleri: kapatınca simgeler gizlenir.
- [ ] Ekran: "Oyunun ekranı" / "Ana ekran".
- [ ] Kısayol: yeni bir kısayol yaz, Enter; yenisi çalışır, eskisi çalışmaz. Geçersiz kısayolda hata yazısı.
- [ ] Duckie'yi kapat-aç: tüm ayarlar korunmuş.

## DPI ve ekranlar

- [ ] Ölçek %100: katman boyutu ve kenar boşlukları doğru.
- [ ] Ölçek %125: aynı görünür boyut (bulanık değil).
- [ ] Ölçek %150: aynı görünür boyut.
- [ ] Oyun açıkken ölçeği değiştir: katman yeniden yerleşir (günlükte `dpi changed` / `display change`).
- [ ] Çözünürlüğü değiştir: katman köşede kalır.
- [ ] İki ekran, farklı ölçekler: oyunu ikinci ekrana taşı, ön plana al; katman o ekrana geçer ve boyutu doğru.
- [ ] İkinci ekranı çıkar: katman ana ekrana döner.

## Sonuç

Sorunlu maddeleri, Windows sürümünü, ekran ölçeklerini, oyun adını ve görüntü modunu, `overlay-debug.log` dosyasıyla birlikte gönder.
