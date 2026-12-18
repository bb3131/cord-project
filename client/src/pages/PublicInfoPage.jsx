import { Link } from 'react-router-dom'
import { SitePage, site, usePageMeta } from '../components/Site/SiteChrome'
import styles from './PublicInfoPage.module.css'

const pages = {
  about: {
    eyebrow: 'HAKKIMIZDA', title: 'Duckie nedir?', intro: 'Duckie, arkadaş gruplarının ve toplulukların bir arada sohbet ettiği, sesli konuştuğu, ekran paylaştığı ve 3D odalarda buluştuğu bir platform. Türkiye’de, Türkçe konuşan kullanıcılar için geliştiriliyor.',
    sections: [
      ['Ne yapıyoruz', 'Sunucular ve kanallar, uçtan uca şifreli direkt mesajlar, sesli kanallar ve aramalar, ekran paylaşımı, 3D sohbet odaları ve Yeni Nesil sohbet araçları. Duckie tarayıcıda ve Windows uygulamasında çalışır.'],
      ['Nasıl çalışıyoruz', 'Duckie kendi sunucularında çalışır. Bilgilerini satmayız ve reklam için kullanmayız; neleri neden tuttuğumuz güvenlik merkezinde açıkça yazılıdır.'],
      ['Ekosistem', 'Duckie Mail (myduckie.me) aynı ekibin e-posta hizmetidir. Geliştiriciler Duckie Bot API ve duckie.js ile kendi botlarını yazabilir.'],
      ['Bize ulaş', 'Soru, öneri ve geri bildirimlerin için destek@duckie.com.tr adresine yazabilirsin.'],
    ],
    note: 'Duckie ücretsizdir. Uygulamayı yalnızca duckie.com.tr adresinden indir.',
  },
  terms: {
    eyebrow: 'KULLANIM ŞARTLARI', title: 'Kullanım şartları', intro: 'Duckie’yi kullanarak aşağıdaki şartları kabul etmiş olursun. Şartları sade tutmaya çalıştık; bir sorunun olursa destek ekibine yaz.',
    sections: [
      ['Hesabın', 'Hesap bilgilerinin doğru olmasından ve hesabının güvenliğinden sen sorumlusun. Şifreni ve doğrulama kodlarını kimseyle paylaşma; hesabında şüpheli bir şey görürsen hemen şifreni değiştir.'],
      ['Topluluk kuralları', 'Duckie’deki tüm içerik ve davranışlar topluluk kurallarına tabidir. Kuralları ihlal eden içerikler kaldırılabilir, hesaplar ve sunucular kısıtlanabilir.'],
      ['İçeriklerin', 'Paylaştığın mesajlar, dosyalar ve profil içerikleri sana aittir. Bunları Duckie’de gösterebilmemiz ve iletebilmemiz için gereken ölçüde kullanma izni vermiş olursun. Paylaşma hakkın olmayan içerikleri yükleme.'],
      ['Hizmetin kullanımı', 'Duckie’yi bozmaya, güvenliğini aşmaya, başkalarının hesaplarına erişmeye veya otomatik araçlarla kötüye kullanmaya çalışma. Botlar yalnızca resmî Bot API üzerinden çalıştırılmalıdır.'],
      ['Değişiklikler', 'Hizmeti ve bu şartları zaman zaman güncelleyebiliriz. Önemli değişiklikleri sitede ve uygulamada duyururuz.'],
      ['Gizlilik', 'Hangi bilgileri neden kullandığımız gizlilik bölümünde anlatılır.'],
    ],
    note: 'Sorularını destek@duckie.com.tr adresine gönderebilirsin.',
  },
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
  support: {
    eyebrow: 'DUCKIE DESTEK', title: 'Nasıl yardımcı olabiliriz?', intro: 'Hesap, giriş, ses, mesaj veya sunucu sorunlarında önce aşağıdaki kısa adımları dene. Sorun devam ederse destek ekibine ayrıntılarla ulaş.',
    sections: [
      ['Giriş yapamıyorum', 'duckie.com.tr adresini kullandığını, ağ bağlantını ve e-posta/şifre bilgilerini kontrol et. Şifreni kimseyle paylaşma. Hesabınla ilgili yardım isterken şifreni veya doğrulama kodunu e-postaya ekleme.'],
      ['Ses çalışmıyor', 'Duckie içindeki doğru mikrofon ve çıkış aygıtını seçtiğini, sessize alma veya kulaklığı kapatma düğmelerinin etkin olmadığını kontrol et. Mikrofon izni işletim sisteminin ve tarayıcının ayarlarından da kontrol edilir.'],
      ['Hata bildirirken ekle', 'Hangi sayfada veya uygulama sürümünde olduğunu, sorunun ne zaman başladığını, gördüğün hata metnini ve tekrar oluşturma adımlarını yaz. Parola, oturum anahtarı, özel mesaj içeriği veya ödeme bilgisi gönderme.'],
      ['Bize ulaş', 'Destek e-postası: destek@duckie.com.tr. Mesajında Duckie kullanıcı adını ve sorunun kısa açıklamasını belirt; hassas hesap sırlarını ekleme.'],
    ],
    note: 'Destek bağlantısı e-posta uygulamanı açar. Duckie içinde henüz bir destek talep formu yoktur.',
  },
}

const META = { about: 'Hakkımızda', terms: 'Kullanım şartları', rules: 'Topluluk kuralları', support: 'Destek' }

export default function PublicInfoPage({ page = 'rules' }) {
  const content = pages[page] || pages.rules
  usePageMeta(`${META[page] || META.rules}: Duckie`, content.intro)
  return <SitePage>
    <section className={styles.hero}>
      <div className={site.wrap}>
        <span className={site.eyebrow}>{content.eyebrow}</span>
        <h1>{content.title}</h1>
        <p className={site.lead}>{content.intro}</p>
      </div>
    </section>
    <div className={`${site.wrap} ${styles.content}`}>
      <div className={styles.sections}>{content.sections.map(([title, body], index) => <section key={title} className={site.reveal} style={{ '--d': `${Math.min(index, 5) * 0.05}s` }}><span>{String(index + 1).padStart(2, '0')}</span><div><h2>{title}</h2><p>{body}</p></div></section>)}</div>
      <aside className={styles.side}>
        <p className={styles.note}>{content.note}</p>
        {page === 'support' && <a className={`${site.btn} ${site.primary}`} href="mailto:destek@duckie.com.tr?subject=Duckie%20Destek">Destek ekibine e-posta gönder</a>}
        {page === 'terms' && <Link className={`${site.btn} ${site.ghost}`} to="/gizlilik">Gizlilik bölümünü oku</Link>}
        {page === 'rules' && <Link className={`${site.btn} ${site.ghost}`} to="/kullanim-sartlari">Kullanım şartları</Link>}
        {page === 'about' && <Link className={`${site.btn} ${site.primary}`} to="/register">Ücretsiz hesap oluştur</Link>}
        <nav className={styles.more} aria-label="Diğer sayfalar">
          {[['/hakkimizda', 'Hakkımızda', 'about'], ['/topluluk-kurallari', 'Topluluk kuralları', 'rules'], ['/kullanim-sartlari', 'Kullanım şartları', 'terms'], ['/destek', 'Destek', 'support'], ['/guvenlik', 'Güvenlik merkezi', '']].filter(([, , key]) => key !== page).map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}
        </nav>
      </aside>
    </div>
  </SitePage>
}
