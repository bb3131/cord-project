import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { apiUrl } from '../utils/api'
import { SitePage, site, icons, usePageMeta } from '../components/Site/SiteChrome'
import styles from './SecurityPage.module.css'

// Herkese açık güvenlik merkezi. Kullanıcıya ne korunduğunu anlatır; sunucu altyapısına dair ayrıntı vermez.
const SECTIONS = [
  ['hesap', 'Hesap güvenliği'],
  ['guvenlik', 'Güvenlik'],
  ['gizlilik', 'Gizlilik'],
  ['veri-koruma', 'Veri koruma'],
  ['masaustu', 'Masaüstü güvenliği'],
  ['guncellemeler', 'Güncellemeler'],
  ['olay-gecmisi', 'Olay geçmişi'],
  ['durum', 'Hizmet durumu'],
  ['iletisim', 'Güvenlik bildirimi'],
]

const INCIDENTS = [
  ['20 Kasım 2026', 'Ses kanalı bağlantısı', 'Ses kanalından çıkıp hemen geri giren kullanıcıların bazen diğer katılımcılarla bağlantı kuramaması.', 'Bağlantı kurulamadığında taraflardan biri birkaç saniye içinde bağlantıyı kendisi başlatacak şekilde düzeltildi.'],
  ['20 Kasım 2026', 'Aynı ağdan bağlanan kullanıcılar', 'Aynı internet bağlantısını paylaşan birden çok kişinin ses kanalına girerken kötüye kullanım korumasına takılıp geçici olarak engellenmesi.', 'Ses bağlantısı kurulurken yapılan istekler için ayrı ve uygun sınırlar tanımlandı.'],
  ['19 Kasım 2026', 'Yayın sesi', 'Bazı tarayıcılarda tüm ekran sesiyle yayın açıldığında sesli sohbetteki konuşmaların yayına karışabilmesi.', 'Tarayıcı sohbet seslerini ayıramıyorsa yayın sesi kapatılıyor; ayrıca yayın sesinde sohbet sesi algılayan otomatik bir koruma eklendi.'],
  ['18 Kasım 2026', 'Sunucu rolleri', 'Rol yönetme izni olan bir üyenin rol sıralamasını değiştirerek kendi yetkisini artırabilmesine olanak veren bir hata.', 'Rol hiyerarşisi her işlemde sunucuda denetleniyor; üyeler kendi rollerinden yüksek rolleri değiştiremiyor.'],
  ['18 Kasım 2026', 'Dosya yükleme', 'Özel hazırlanmış bir medya dosyasının işlenirken izin verilmeyen kaynaklara erişmeye çalışabilmesi.', 'Yüklenen dosyalar artık yalnızca bilinen medya biçimleri olarak işleniyor.'],
]

// Hesap koruması: her madde sunucuda gerçekten uygulanan bir önlemdir (auth.js, webauthn.js)
const ACCOUNT = [
  ['key', 'Passkey ile giriş', 'Şifre yerine cihazının kilidini (parmak izi, yüz tanıma ya da PIN) kullan. Passkey yalnızca duckie.com.tr ve Duckie uygulamasında çalışır; sahte bir sitede işe yaramaz.'],
  ['bell', 'Yeni cihaz giriş bildirimi', 'Hesabına daha önce görmediğimiz bir cihazdan girildiğinde e-posta adresine haber veririz. Bu bildirimi ayarlardan kapatabilirsin.'],
  ['radar', 'Şüpheli giriş algılama', 'Alışılmadık bir ağ, yeni bir cihaz ya da art arda hatalı şifre denemesi girişi şüpheli yapar. İki adımlı doğrulaman yoksa girişi e-postana gelen kodla onaylaman istenir.'],
  ['logout', 'Tüm cihazlardan çıkış', 'Tek tuşla her yerden, yalnızca diğer cihazlardan ya da listeden seçtiğin tek bir cihazdan çıkış yapabilirsin. Çıkış yapılan cihazın bağlantısı hemen kesilir.'],
  ['refresh', 'Şifre değişince diğer oturumlar kapanır', 'Şifreni değiştirdiğinde diğer cihazlardaki oturumlar sonlanır; şifreni bilen biri içerideyse dışarıda kalır.'],
  ['list', 'Kurtarma kodları', 'Doğrulama uygulamana ulaşamazsan hesabını açan tek kullanımlık kodlar. Kodlar yalnızca özetleri tutularak saklanır; istediğin an yenileyip eskilerini geçersiz kılabilirsin.'],
  ['devices', 'Aktif oturumlar ve son girişler', 'Ayarlar > Ana Profil > Hesap Koruması bölümünde son girişleri cihaz, tarih ve yöntemle görürsün. Tanımadığın bir giriş varsa o oturumu kapat ve şifreni değiştir.'],
]

const Icon = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const Check = () => <Icon><path d="m5 12 4 4 10-10" /></Icon>

function Points({ items }) {
  return <ul className={styles.points}>{items.map(([title, body]) => <li key={title}><i><Check /></i><div><b>{title}</b><p>{body}</p></div></li>)}</ul>
}

function ServiceStatus() {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let active = true
    const load = () => fetch(apiUrl('/api/health'), { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then(body => active && setState({ ok: body?.ok === true, relay: body?.turnAvailable === true, at: new Date() }))
      .catch(() => active && setState({ ok: false, relay: false, at: new Date(), failed: true }))
    load()
    const timer = setInterval(load, 60000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  const rows = [
    ['Web sitesi ve web uygulaması', true],
    ['Hesaplar ve giriş', state.ok],
    ['Mesajlaşma', state.ok],
    ['Sesli sohbet ve yayın bağlantıları', state.ok],
    ['Farklı ağlar arası ses aktarımı', state.ok && state.relay],
  ]
  const allOk = rows.every(([, ok]) => ok)
  return <div className={styles.status}>
    <div className={`${styles.statusHead} ${state.loading ? '' : allOk ? styles.ok : styles.warn}`}>
      <b>{state.loading ? 'Durum kontrol ediliyor…' : allOk ? 'Tüm sistemler çalışıyor' : 'Bazı hizmetlerde sorun olabilir'}</b>
      {state.at && <small>Son kontrol: {state.at.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</small>}
    </div>
    <ul>{rows.map(([name, ok]) => <li key={name}><span>{name}</span><em className={state.loading ? '' : ok ? styles.ok : styles.warn}>{state.loading ? '…' : ok ? 'Çalışıyor' : 'Sorun var'}</em></li>)}</ul>
    <p className={styles.small}>Bu sayfa durumu her dakika yeniler. Bir sorun yaşıyorsan ve burada her şey çalışıyor görünüyorsa <Link to="/destek">destek sayfasına</Link> göz at.</p>
  </div>
}

export default function SecurityPage({ focus }) {
  usePageMeta(focus === 'gizlilik' ? 'Gizlilik: Duckie' : 'Güvenlik merkezi: Duckie', 'Duckie hesabını, mesajlarını ve görüşmelerini nasıl koruduğumuz: passkey, uçtan uca şifreleme, yeni cihaz bildirimi, oturum yönetimi ve gizlilik.')
  const location = useLocation()
  useEffect(() => {
    const id = (location.hash || '').slice(1) || focus
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }))
  }, [location.hash, focus])

  return <SitePage className={styles.page}>
    <section className={styles.hero}>
      <div className={site.wrap}>
        <span className={site.eyebrow}>Güvenlik merkezi</span>
        <h1>Güvenliğin ve gizliliğin<br /><em>bizim için önemli.</em></h1>
        <p className={site.lead}>Duckie'de neleri nasıl koruduğumuzu, hangi bilgileri tuttuğumuzu, uygulamanın ve güncellemelerin nasıl doğrulandığını burada bulabilirsin.</p>
      </div>
    </section>

    <div className={styles.layout}>
      <nav className={styles.toc} aria-label="Bölümler"><span>BÖLÜMLER</span>{SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
      <div className={styles.content}>
        <section id="hesap">
          <h2>Hesap güvenliği</h2>
          <p className={styles.lead}>Hesabını ele geçirilmeye karşı koruyan önlemler. Hepsi Ayarlar > Ana Profil bölümünden yönetilir.</p>
          <div className={styles.account}>
            <ul className={styles.accountList}>{ACCOUNT.map(([icon, title, body]) => <li key={title}><i>{icons[icon]}</i><div><b>{title}</b><p>{body}</p></div></li>)}</ul>
            <figure className={styles.accountShot}>
              <img className={site.shot} src="/assets/site/guvenlik.webp" alt="Duckie ayarlarında Hesap Koruması: passkey ekleme, kurtarma kodları, yeni cihaz bildirimi ve son girişler" width="1600" height="1000" loading="lazy" decoding="async" />
              <figcaption>Ayarlardaki Hesap Koruması bölümü: passkey, kurtarma kodları, giriş bildirimleri ve son girişler.</figcaption>
            </figure>
          </div>
        </section>

        <section id="guvenlik">
          <h2>Güvenlik</h2>
          <p className={styles.lead}>Hesabını ve konuşmalarını korumak için uygulamada kullandığımız önlemler.</p>
          <Points items={[
            ['Uçtan uca şifreli direkt mesajlar', 'Direkt mesajlar ve ekleri yalnızca senin ve konuştuğun kişinin cihazında açılabilir. Duckie dahil hiç kimse içeriği okuyamaz.'],
            ['Uçtan uca korunan sesli görüşmeler ve yayınlar', 'Ses ve görüntü doğrudan katılımcılar arasında şifreli akar. Bağlantılar hesap anahtarlarıyla imzalanır; araya girme denemesi algılanırsa bağlantı kurulmaz ve uyarı gösterilir.'],
            ['Güvenlik kodu', 'Bir sohbetteki güvenlik kodunu karşındaki kişiyle başka bir yoldan karşılaştırarak gerçekten onunla konuştuğunu doğrulayabilirsin. Bir kişinin anahtarı değişirse sana bildirilir.'],
            ['İki adımlı doğrulama', 'Hesabına bir doğrulama uygulaması bağlayarak girişleri ve sunucu silme gibi kritik işlemleri 6 haneli kodla koruyabilirsin.'],
            ['Cihaza bağlı oturumlar', 'Oturumlar giriş yaptığın cihaza bağlıdır; başka bir yere kopyalanan oturum bilgisi tek başına işe yaramaz.'],
            ['Kötüye kullanım koruması', 'Yoğun istek, spam ve hesap ele geçirme denemeleri otomatik olarak sınırlandırılır.'],
            ['Sunucu güvenliği', 'Rol hiyerarşisi, kanal izinleri, otomatik moderasyon ve bot ekleme izni sunucu yöneticilerine topluluklarını koruma imkânı verir.'],
          ]} />
        </section>

        <section id="gizlilik">
          <h2>Gizlilik</h2>
          <p className={styles.lead}>Hangi bilgileri neden kullandığımız. Bilgilerini satmıyoruz ve reklam amacıyla kullanmıyoruz.</p>
          <div className={styles.table}>
            {[
              ['Hesap bilgileri', 'E-posta adresi, kullanıcı adı, görünen ad.', 'Giriş, hesap kurtarma ve önemli bildirimler için.'],
              ['Profil', 'Avatar, kapak, biyografi, tema ve kozmetikler.', 'Profilini diğer kullanıcılara göstermek için.'],
              ['Sunucu kanalı mesajları', 'Kanallara yazdığın mesajlar ve dosyalar.', 'Topluluk üyelerinin mesajları görebilmesi için. Sunucuda şifreli olarak saklanır.'],
              ['Direkt mesajlar', 'Yalnızca şifreli içerik; okuyamadığımız biçimde.', 'Mesajların karşı tarafa ulaştırılması için.'],
              ['Sesli görüşmeler ve yayınlar', 'Kaydedilmez ve sunucularımızdan geçmez.', 'Yalnızca bağlantı kurulması için gerekli kısa sinyaller iletilir.'],
              ['Oyun etkinliği', 'Masaüstü uygulamasında oynadığın oyunun adı.', 'Yalnızca etkinlik paylaşımı açıksa profilinde gösterilir; ayarlardan kapatabilirsin.'],
              ['Teknik bilgiler', 'IP adresi ve cihaz bilgisi gibi bağlantı verileri.', 'Güvenlik, kötüye kullanımın önlenmesi ve hata giderme için.'],
            ].map(([what, data, why]) => <div key={what} className={styles.row}><b>{what}</b><span>{data}</span><span>{why}</span></div>)}
          </div>
          <p className={styles.small}>Bilgilerinin bir kopyasını hesap ayarlarından dışa aktarabilirsin. Gizlilikle ilgili soruların için <a href="mailto:destek@duckie.com.tr?subject=Gizlilik">destek@duckie.com.tr</a> adresine yazabilirsin.</p>
        </section>

        <section id="veri-koruma">
          <h2>Veri koruma</h2>
          <p className={styles.lead}>Bilgilerinin nasıl korunduğu.</p>
          <Points items={[
            ['Her bağlantı şifreli', 'Duckie ile cihazın arasındaki tüm trafik HTTPS ve güvenli bağlantılarla şifrelenir.'],
            ['Şifreler saklanmaz', 'Hesap şifren düz metin olarak hiçbir yerde tutulmaz; yalnızca geri çevrilemeyen bir özeti saklanır.'],
            ['Diskte şifreleme', 'Mesajlar ve yüklenen dosyalar sunucuda şifreli olarak saklanır.'],
            ['Şifreleme anahtarların', 'Direkt mesaj anahtarların cihazında oluşturulur. Hesaplar arası yedeklemesi yalnızca senin şifrenle veya kurtarma anahtarınla açılabilecek biçimde kilitlenir.'],
            ['En az yetki', 'Duckie ekibinin yönetim araçlarında her ekip üyesi yalnızca kendi görevi için gereken bölümlere erişebilir.'],
          ]} />
        </section>

        <section id="masaustu">
          <h2>Masaüstü güvenliği</h2>
          <p className={styles.lead}>Windows uygulamasının bilgisayarında neler yaptığı ve neler yapmadığı.</p>
          <Points items={[
            ['Oyunlara dokunmaz', 'Oyun içi katman ve oyun algılama, oyunlara kod eklemez veya oyun belleğini okumaz; yalnızca ayrı bir pencere olarak çalışır. Bu, hile koruma yazılımlarıyla çakışma riskini en aza indirir.'],
            ['Yalnızca senin izninle yakalama', 'Ekran ve ses yakalama yalnızca sen yayın başlattığında, seçtiğin ekran veya pencere için çalışır ve yayını bitirdiğinde durur.'],
            ['Sohbet sesi yayına karışmaz', 'Yayın sesi alınırken Duckie\'nin kendi çaldığı sohbet sesleri dışarıda bırakılır; izleyiciler kendi seslerini duymaz.'],
            ['Modern ve korumalı tarayıcı motoru', 'Uygulamanın arayüzü Windows\'un güncel ve korumalı tarayıcı motorunda çalışır.'],
          ]} />
        </section>

        <section id="guncellemeler">
          <h2>Güncellemeler</h2>
          <p className={styles.lead}>Masaüstü uygulamasına gelen her güncelleme kurulmadan önce doğrulanır.</p>
          <Points items={[
            ['Dijital imza', 'Her güncelleme Duckie\'nin özel anahtarıyla imzalanır. Uygulama imzayı kendi içindeki açık anahtarla kontrol eder; imzası tutmayan bir dosya kurulmaz.'],
            ['Yalnızca resmî kaynak', 'Güncellemeler yalnızca duckie.com.tr üzerinden ve şifreli bağlantıyla indirilir.'],
            ['Hızlı güvenlik düzeltmeleri', 'Yeni bir sürüm yayımlandığında açık uygulamalar kısa süre içinde haberdar olur; güncellemeyi istediğin an kurabilirsin.'],
            ['Doğru dosyayı indir', 'Duckie\'yi yalnızca duckie.com.tr adresinden indir. Başka sitelerdeki kurulum dosyalarına güvenme.'],
          ]} />
        </section>

        <section id="olay-gecmisi">
          <h2>Olay geçmişi</h2>
          <p className={styles.lead}>Bulduğumuz ve giderdiğimiz güvenlik ve kararlılık sorunları. Şeffaf olmak için yayımlıyoruz.</p>
          <ol className={styles.timeline}>{INCIDENTS.map(([date, title, issue, fix]) => <li key={date + title}>
            <time>{date}</time>
            <div><b>{title}</b><span className={styles.resolved}>Giderildi</span><p><strong>Sorun:</strong> {issue}</p><p><strong>Çözüm:</strong> {fix}</p></div>
          </li>)}</ol>
        </section>

        <section id="durum">
          <h2>Hizmet durumu</h2>
          <p className={styles.lead}>Duckie hizmetlerinin şu anki durumu.</p>
          <ServiceStatus />
        </section>

        <section id="iletisim">
          <h2>Güvenlik bildirimi</h2>
          <p className={styles.lead}>Bir güvenlik açığı bulduysan bize özel olarak bildir. Sorumlu bildirimleri değerli buluyoruz.</p>
          <Points items={[
            ['Nasıl bildirilir', 'Açığı, nasıl tekrar oluşturulacağını ve olası etkisini anlatan bir e-postayı "Güvenlik açığı" konusuyla gönder.'],
            ['Lütfen yapma', 'Başka kullanıcıların hesaplarına veya verilerine erişme, hizmeti aksatacak testler yapma, açığı düzeltilmeden kamuya açık paylaşma.'],
            ['Bizden beklentin', 'Bildirimini aldığımızı bildirir, inceleme sürecinde seni bilgilendirir ve düzeltme yayımlandığında haber veririz.'],
            ['Hesabın ele geçirildiyse', 'Hemen şifreni değiştir, iki adımlı doğrulamayı aç ve destek ekibine yaz. Şifreni veya doğrulama kodunu hiçbir zaman e-postaya ekleme.'],
          ]} />
          <a className={styles.contact} href="mailto:destek@duckie.com.tr?subject=G%C3%BCvenlik%20a%C3%A7%C4%B1%C4%9F%C4%B1">Güvenlik açığı bildir <span>destek@duckie.com.tr</span></a>
        </section>
      </div>
    </div>

  </SitePage>
}
