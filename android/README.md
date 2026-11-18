# Duckie Android

Android uygulaması `https://duckie.com.tr/` adresindeki canlı Duckie sitesini açar. Site güncellendiğinde uygulama bir sonraki açılışında güncel siteyi yükler; web sitesi için ayrı APK yayımlamak gerekmez. HTML önbelleğe alınmaz; içerik karmasıyla sürümlenen CSS/JavaScript dosyaları tekrar açılışlarda önbellekten kullanılır. Android uygulamasının kendisi değişirse `version` değerini kök `package.json` dosyasında artırıp APK'yı yeniden oluşturun.

## APK üretme

Android Studio veya Java 17 ve Android SDK (Android 16 / API 36) kurulu bir bilgisayarda `android` klasöründen `gradlew.bat assembleDebug` çalıştırın. APK `android/app/build/outputs/apk/debug/app-debug.apk` konumunda oluşur. Kaynak ağacı `gradlew` sarmalayıcısını içerir.

Bu APK'yı bir Android telefona kopyalayıp açarak yükleyebilirsiniz. Android, uygulama dışından kurulum için kullanıcıya sistem onayı gösterir. Google Play'de yayımlama ve mağaza üzerinden arka planda güncelleme ayrıca Play Console hesabı ve imzalama anahtarı gerektirir.

Uygulama Duckie sitesinde kamera ve mikrofon isteyen sesli/görüntülü görüşmeler için Android izinlerini kullanır. Duckie dışındaki web bağlantılarını telefonun tarayıcısında açar.
