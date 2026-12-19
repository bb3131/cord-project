# Duckie Android

Android uygulaması `https://duckie.com.tr/` adresindeki canlı Duckie sitesini açar. Site güncellendiğinde uygulama bir sonraki açılışında güncel siteyi yükler; web sitesi için ayrı APK yayımlamak gerekmez. HTML önbelleğe alınmaz; içerik karmasıyla sürümlenen CSS/JavaScript dosyaları tekrar açılışlarda önbellekten kullanılır. Android uygulamasının kendisi değişirse `version` değerini kök `package.json` dosyasında artırıp APK'yı yeniden oluşturun.

## APK üretme

Android Studio veya Java 17 ve Android SDK (Android 16 / API 36) kurulu bir bilgisayarda `android` klasöründen `gradlew.bat assembleDebug` çalıştırın. APK `android/app/build/outputs/apk/debug/app-debug.apk` konumunda oluşur. Kaynak ağacı `gradlew` sarmalayıcısını içerir.

Sitedeki indirme bağlantısı (`/downloads/Duckie.apk`) imzalı sürüm APK'sını verir: `gradlew.bat assembleRelease` çıktısı `app/build/outputs/apk/release/app-release.apk`. İmza anahtarı repo dışında, `%USERPROFILE%\.duckie-android\` klasöründedir (`signing.properties` + `duckie-release.jks`). Bu klasörü yedekleyin: anahtar kaybolursa veya değişirse telefonlar yeni APK'yı güncelleme olarak kurmaz.

Sesli kanalda veya DM aramasındayken uygulama "Duckie seste" bildirimiyle bir ön plan hizmeti açar; ekran kilitlense ya da başka uygulamaya geçilse de mikrofon ve ses kesilmez. Site bunu `window.DuckieAndroid.setInCall` ile bildirir (`client/src/utils/voiceResume.js`).

Bu APK'yı bir Android telefona kopyalayıp açarak yükleyebilirsiniz. Android, uygulama dışından kurulum için kullanıcıya sistem onayı gösterir. Google Play'de yayımlama ve mağaza üzerinden arka planda güncelleme ayrıca Play Console hesabı ve imzalama anahtarı gerektirir.

Uygulama Duckie sitesinde kamera ve mikrofon isteyen sesli/görüntülü görüşmeler için Android izinlerini kullanır. Duckie dışındaki web bağlantılarını telefonun tarayıcısında açar.
