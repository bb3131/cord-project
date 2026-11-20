# Duckie e2e yayın raporu — media-e2ee-kare-kapali

- Uygulama kaynağı: çalışma ağacı (commit edilmemiş değişiklikler dahil)
- Başlangıç: 2026-11-20T12:01:47.762Z, bitiş: 2026-11-20T12:04:05.206Z
- Makine: win32 10.0.19045, 8 çekirdek (Intel(R) Core(TM) i7-4790 CPU @ 3.60GHz), 15.9 GB RAM
- Tarayıcı: Chromium 159.0.8154.6 (headless, sahte medya, yazılım kodlama)
- Süreler (sn): {"qualitySample":60,"liveSample":10,"freeze":180,"throttled":90,"churnCycles":10,"ttffClicks":12,"envelopeMs":8000,"mediaSample":60}

**Başarısız kontrol sayısı: 1**
- Medya E2EE: (b) izleyen 1080p, en az 27 fps

## M) Ses ve yayın uçtan uca şifreleme (kare şifreleme kapalı, dönüşüm: script)

| Kontrol | Sonuç | Ayrıntı |
| --- | --- | --- |
| S: diğer iki kişi imzalı DTLS (gri kilit), kare şifreleme kapalı | GEÇTİ | {"user-a":{"state":"encrypted","frames":false,"reason":null},"user-b":{"state":"encrypted","frames":false,"reason":null}} |
| A: diğer iki kişi imzalı DTLS (gri kilit), kare şifreleme kapalı | GEÇTİ | {"user-s":{"state":"encrypted","frames":false,"reason":null},"user-b":{"state":"encrypted","frames":false,"reason":null}} |
| B: diğer iki kişi imzalı DTLS (gri kilit), kare şifreleme kapalı | GEÇTİ | {"user-a":{"state":"encrypted","frames":false,"reason":null},"user-s":{"state":"encrypted","frames":false,"reason":null}} |
| S: kanal etiketi "Uçtan uca şifreli" | GEÇTİ |  |
| (a) A: S yayın sesi izi var | GEÇTİ | 1 iz |
| (a) A: yayın sesinde 1200 Hz var | GEÇTİ | -24.2 dB (taban -146.2) |
| (a) A: yayın sesinde kendi sesi (600 Hz) YOK | GEÇTİ | -133 dB |
| (a) A: yayın sesinde S mikrofonu (300 Hz) YOK | GEÇTİ | -138.2 dB |
| (a) A: yayın sesinde B (900 Hz) YOK | GEÇTİ | -108.9 dB |
| (a) A: S mikrofonunu (300 Hz) duyuyor | GEÇTİ | -33.5 dB |
| (a) A: S mikrofon izinde 1200 Hz YOK | GEÇTİ | -124.1 dB |
| (a) A: B mikrofonunu (900 Hz) duyuyor | GEÇTİ | -34.8 dB |
| (a) A: B mikrofon izinde 1200 Hz YOK | GEÇTİ | -106.7 dB |
| (a) B: S yayın sesi izi var | GEÇTİ | 1 iz |
| (a) B: yayın sesinde 1200 Hz var | GEÇTİ | -24.2 dB (taban -146.2) |
| (a) B: yayın sesinde kendi sesi (900 Hz) YOK | GEÇTİ | -108.9 dB |
| (a) B: yayın sesinde S mikrofonu (300 Hz) YOK | GEÇTİ | -138.8 dB |
| (a) B: yayın sesinde A (600 Hz) YOK | GEÇTİ | -133 dB |
| (a) B: S mikrofonunu (300 Hz) duyuyor | GEÇTİ | -33.3 dB |
| (a) B: S mikrofon izinde 1200 Hz YOK | GEÇTİ | -124.6 dB |
| (a) B: A mikrofonunu (600 Hz) duyuyor | GEÇTİ | -32.1 dB |
| (a) B: A mikrofon izinde 1200 Hz YOK | GEÇTİ | -115.9 dB |
| (a) S: A mikrofonunu (600 Hz) duyuyor | GEÇTİ | -32.6 dB |
| (a) S: B mikrofonunu (900 Hz) duyuyor | GEÇTİ | -35.2 dB |
| (a) S: giden yayın sesi izi var | GEÇTİ | 2 gönderici |
| (a) S → A: giden yayın sesi yalnızca 1200 Hz | GEÇTİ | 1200 |
| (a) S → B: giden yayın sesi yalnızca 1200 Hz | GEÇTİ | 1200 |
| (a) S → A: giden mikrofon yalnızca 300 Hz | GEÇTİ | 300 |
| (a) S → B: giden mikrofon yalnızca 300 Hz | GEÇTİ | 300 |
| (a) A: yayın sesi ↔ kendi sesi ilintisi gürültü düzeyinde (|r| < 0.3) | GEÇTİ | |r|=0.073 @1490 ms; taban 0.083 |
| (a) A: yayın sesi ↔ B sesi ilintisi gürültü düzeyinde (|r| < 0.3) | GEÇTİ | |r|=0.104 @540 ms |
| (a) A: pozitif kontrol, B mikrofonu ↔ B sesi |r| ≥ 0.4 | GEÇTİ | |r|=0.995 @60 ms |
| (a) B: yayın sesi ↔ kendi sesi ilintisi gürültü düzeyinde (|r| < 0.3) | GEÇTİ | |r|=0.07 @170 ms; taban 0.068 |
| (a) B: yayın sesi ↔ A sesi ilintisi gürültü düzeyinde (|r| < 0.3) | GEÇTİ | |r|=0.101 @30 ms |
| (a) B: pozitif kontrol, A mikrofonu ↔ A sesi |r| ≥ 0.4 | GEÇTİ | |r|=0.986 @70 ms |
| (b) gönderen 1080p | GEÇTİ | 1080p@19, video/H264, undefined |
| (b) izleyen 1080p, en az 27 fps | KALDI | 1080p@19 |
| (b) donma yok | GEÇTİ | 0 donma, 0 sn, kayıp 0 |
| (d) anahtarsız B, S ve A ile bağlandı | GEÇTİ |  |
| (d) S ve A, B kişisini "doğrulanmadı" (açık kilit) görür | GEÇTİ | {"S":{"state":"plain","frames":false,"reason":"no-auth"},"A":{"state":"plain","frames":false,"reason":"no-auth"}} |
| (d) B, S imzasını doğrular, kare şifreleme yok | GEÇTİ | {"state":"encrypted","frames":false,"reason":null} |
| (d) S arayüzünde "Doğrulanmadı" bilgisi | GEÇTİ |  |
| (d) B yayını alıyor | GEÇTİ |  |
| (d) B, S mikrofonunu duyuyor | GEÇTİ | -32.8 dB |
| (c) S açıklaması aktarımda değiştirildi | GEÇTİ | 1 açıklama |
| (c) A, S için ortadaki adam tespit etti (kırmızı) | GEÇTİ | {"state":"mitm","frames":false,"reason":"fingerprint-mismatch"} |
| (c) A, S ile bağlantı kurmadı | GEÇTİ | ["user-b"] |
| (c) A, B ile bağlı kaldı | GEÇTİ | ["user-b"] |
| (c) A uyarıyı kişinin adıyla gördü | GEÇTİ | yayinci ile ses bağlantısı kurulmadı: bağlantı bilgisinin imzası doğrulanamadı. Sunucu ya da ağdaki biri araya girmeye çalışıyor olabilir (ortadaki adam saldırısı). Bu kişinin sesi ve yayını kapatıldı. |

## E) Kaynak kullanımı (her kullanıcının Chromium süreç ağacı)

CPU % tek çekirdeğe göre (100 = 1 çekirdek dolu). Makine 8 çekirdek.

| Aşama | örnek | S CPU ort/max | S RAM MB | A CPU ort/max | A RAM MB | B CPU ort/max | B RAM MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| init | 2 | 30.9/38.1 | 342 | 29.6/59.1 | 335 | 27.6/55.1 | 315 |
| ses-katılım | 1 | 55.6/55.6 | 518 | 47.8/47.8 | 599 | 12.1/12.1 | 431 |
| M-ses | 9 | 132.4/264.9 | 617 | 27.6/45.8 | 627 | 32.1/62.7 | 614 |
| M-1080p30 | 16 | 219/261.7 | 664 | 38/48.6 | 594 | 37.5/49.8 | 597 |
| M-sonrası | 7 | 178.9/230 | 656 | 37.2/70.6 | 578 | 48/94.5 | 635 |

## Kapsam dışı

- Masaüstü (Tauri/WebView2) yolu, WASAPI süreç dışlama ile sistem sesi yakalama ve native yakalayıcı test edilmedi; yalnızca tarayıcı getDisplayMedia yolu sınandı.
- Sahte "sistem sesi" 1200 Hz osilatördür. Sohbet sesinin karışması restrictOwnAudio istenmediğinde (ya da --leak-sim ile her durumda) taklit edilir; tarayıcının gerçek dışlama davranışı ölçülmez.
- Pencere paylaşımı yolu yalnızca displaySurface değeri ve ses izinin yokluğuyla taklit edilir; gerçek pencere seçici yoktur.
- Gerçek GPU / donanım kodlayıcı yok: headless Chromium yazılım kodlayıcı kullanır; fps sınırı makineye bağlıdır.
- Tüm eşler aynı makinede, loopback üzerinden bağlanır; gerçek ağ kaybı/gecikmesi yoktur.
