import { Link } from 'react-router-dom'
import styles from './PublicInfoPage.module.css'

const pages = {
  rules: {
    eyebrow: 'DUCKIE TOPLULUĞU', title: 'Topluluk kuralları', intro: 'Duckie, insanların arkadaşlarıyla ve topluluklarıyla güvenli biçimde buluşması için var. Bu kurallar tüm hesaplar, mesajlar, profiller, sunucular ve ses kanalları için geçerlidir.',
    sections: [
      ['İnsanlara saygılı davran', 'Taciz, tehdit, hedef gösterme, nefret söylemi, istenmeyen cinsel içerik ve başkalarını küçük düşürmeye yönelik davranışlara izin verilmez. Bir anlaşmazlığı sürdürmek için kişileri takip etme veya başka hesaplarla rahatsız etme.'],
      ['Güvenliği ve mahremiyeti koru', 'Bir başkasının gerçek kimlik bilgilerini, özel yazışmalarını, konumunu veya görüntülerini izni olmadan paylaşma. Başkalarını hesap bilgilerini ya da doğrulama kodlarını vermeye kandırma; zararlı bağlantı ve dosyalar yayma.'],
      ['Yasalara ve yaş sınırlarına uy', 'Duckie’yi yasa dışı faaliyetleri düzenlemek, gerçek dünyada zarar vermek, çocukları istismar etmek veya kendine ya da başkasına zarar vermeyi teşvik etmek için kullanma. Yaş kısıtlamalı içerikleri ilgili alanların dışına taşıma.'],
      ['Toplulukları kötüye kullanma', 'Spam, dolandırıcılık, sahte çekiliş, kimlik taklidi, izinsiz reklam, hizmeti bozma ve güvenlik açıklarını kötüye kullanma yasaktır. Sunucu yöneticileri bu kurallara uygun ve tutarlı moderasyon sağlamalıdır.'],
      ['Sorunları bildir', 'Bir içerik veya davranış kuralları ihlal ediyorsa, mümkünse ilgili mesajı ya da hesabı Duckie destek ekibine bildir. Bildirimleri misilleme veya şaka amacıyla kullanma; inceleme sürecini yanıltmaya çalışma.'],
    ],
    note: 'İhlallerin niteliğine ve tekrarına göre içerik kaldırma, sunucu kısıtlaması veya hesabı askıya alma uygulanabilir. Acil ve yakın bir fiziksel tehlike varsa yerel acil yardım birimlerine başvur.',
  },
  safety: {
    eyebrow: 'GÜVENLİK VE GÜVEN', title: 'Güvenli bir topluluk için', intro: 'Hesabını koru, kişisel bilgilerini dikkatle paylaş ve şüpheli bir durumu erken bildir. Güvenlik özellikleri ve moderasyon araçları Duckie’de geliştirilmeye devam ediyor.',
    sections: [
      ['Hesabını koru', 'Duckie şifreni başka sitelerde kullanma ve hiç kimseyle paylaşma. Şüpheli bağlantılarda giriş yapma; giriş sayfasının duckie.com.tr alan adında olduğunu kontrol et.'],
      ['Özel bilgileri paylaşma', 'Ev adresi, telefon, ödeme bilgisi, kimlik belgesi ve özel görüntüler gibi bilgileri herkese açık kanallara koyma. Başkasının bilgilerini de izni olmadan yayımlama.'],
      ['Sunucu ve mesaj kontrolleri', 'Tanımadığın kişilerin davetlerini ve dosyalarını dikkatle değerlendir. İstenmeyen bir kullanıcıyı engelle veya arkadaşlıktan çıkar; sunucu yöneticileri uygunsuz içeriği kaldırıp üyeleri kısıtlayabilir.'],
      ['Bir güvenlik sorunu bildir', 'Hesabının ele geçirildiğini düşünüyorsan şifreni değiştir ve destek ekibine ulaş. Teknik bir güvenlik açığını kamuya açık paylaşmadan önce bize özel olarak bildir.'],
    ],
    note: 'Duckie güvenlik ve moderasyon araçlarını güncelliyor. Bu sayfa, mevcut kullanıcı önerilerini açıklar; her maddede adı geçen bir özelliğin uygulamada bulunduğu anlamına gelmez.',
  },
  support: {
    eyebrow: 'DUCKIE DESTEK', title: 'Nasıl yardımcı olabiliriz?', intro: 'Hesap, giriş, ses, mesaj veya sunucu sorunlarında önce aşağıdaki kısa adımları dene. Sorun devam ederse destek ekibine ayrıntılarla ulaş.',
    sections: [
      ['Giriş yapamıyorum', 'duckie.com.tr adresini kullandığını, ağ bağlantını ve e-posta/şifre bilgilerini kontrol et. Şifreni kimseyle paylaşma. Hesabınla ilgili yardım isterken şifreni veya doğrulama kodunu e-postaya ekleme.'],
      ['Ses çalışmıyor', 'Duckie içindeki doğru mikrofon ve çıkış aygıtını seçtiğini, sessize alma veya kulaklığı kapatma düğmelerinin etkin olmadığını kontrol et. Mikrofon erişimi işletim sistemi ve tarayıcı/WebView tarafından yönetilir.'],
      ['Hata bildirirken ekle', 'Hangi sayfada veya uygulama sürümünde olduğunu, sorunun ne zaman başladığını, gördüğün hata metnini ve tekrar oluşturma adımlarını yaz. Parola, oturum anahtarı, özel mesaj içeriği veya ödeme bilgisi gönderme.'],
      ['Bize ulaş', 'Destek e-postası: destek@duckie.com.tr. Mesajında Duckie kullanıcı adını ve sorunun kısa açıklamasını belirt; hassas hesap sırlarını ekleme.'],
    ],
    note: 'Destek bağlantısı e-posta uygulamanı açar. Duckie içinde henüz bir destek talep formu yoktur.',
  },
}

export default function PublicInfoPage({ page = 'rules' }) {
  const content = pages[page] || pages.rules
  return <main className={styles.page} data-public-page="true">
    <header className={styles.header}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /> DUCKIE</Link>
      <nav aria-label="Duckie bilgi sayfaları"><Link to="/topluluk-kurallari">Kurallar</Link><Link to="/guvenlik">Güvenlik</Link><Link to="/destek">Destek</Link></nav>
      <Link className={styles.login} to="/login">Giriş yap</Link>
    </header>
    <article className={styles.content}>
      <Link className={styles.back} to="/">← Duckie ana sayfası</Link>
      <span className={styles.eyebrow}>{content.eyebrow}</span>
      <h1>{content.title}</h1>
      <p className={styles.intro}>{content.intro}</p>
      <div className={styles.sections}>{content.sections.map(([title, body], index) => <section key={title}><span>{String(index + 1).padStart(2, '0')}</span><div><h2>{title}</h2><p>{body}</p></div></section>)}</div>
      <p className={styles.note}>{content.note}</p>
      {page === 'support' && <a className={styles.supportButton} href="mailto:destek@duckie.com.tr?subject=Duckie%20Destek">Destek ekibine e-posta gönder <span>↗</span></a>}
    </article>
    <footer className={styles.footer}><span>© Duckie · Birlikte daha yakın.</span><div><Link to="/topluluk-kurallari">Topluluk kuralları</Link><Link to="/guvenlik">Güvenlik</Link><Link to="/destek">Destek</Link></div></footer>
  </main>
}
