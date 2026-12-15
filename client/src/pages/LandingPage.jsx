import { Link } from 'react-router-dom'
import styles from './LandingPage.module.css'

const downloadUrl = '/downloads/Duckie-Setup.exe'

// Sade tanıtım sayfası: tek sütun, az renk, büyük başlıklar, kısa bölümler.
const Icon = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const icons = {
  lock: <Icon><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Icon>,
  key: <Icon><circle cx="8" cy="15" r="4" /><path d="m10.8 12.2 8.2-8.2M16 7l3 3M14 9l2 2" /></Icon>,
  device: <Icon><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Icon>,
  arrow: <Icon><path d="M5 12h14m-5-5 5 5-5 5" /></Icon>,
  download: <Icon><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></Icon>,
}

const platforms = ['Tarayıcı', 'Windows']

const expression = [
  ['Profil kartı', 'Banner, kart teması ve biri profilini açınca oynayan efektler.'],
  ['İsim plakası', 'Adının yazı tipini, rengini ve efektini seç; her yerde öyle görünsün.'],
  ['Profil alanı', 'Profiline vitrin, bağlantılar ve sabit notlar ekleyerek kendi köşeni kur.'],
]

const security = [
  ['lock', 'E2EE', 'Uçtan uca şifreli DM', 'Direkt mesajlar ve ekler yalnızca senin ve konuştuğun kişinin cihazında açılır.'],
  ['key', 'Passkey', 'Şifresiz ve iki adımlı giriş', 'Passkey, authenticator kodu ve tek kullanımlık kurtarma kodlarıyla hesabın kilitli kalır.'],
  ['device', 'Cihaz', 'Cihaza bağlı oturumlar', 'Yeni cihaz girişinde e-posta alırsın; tek tuşla tüm cihazlardan çıkabilirsin.'],
]

const callExtras = ['Ekran paylaşımı', 'Oyun içi katman', 'Gürültü engelleme', 'Ses düzeyi kişi başına', 'Etkinlikler', 'Anketler', 'Botlar']

const nextGen = ['Konuşma haritası', 'Sohbet dalları', 'Mesaj oynatma', 'Karar odaları', 'Bilgi kütüphanesi', 'Zaman kapsülü', 'Akıllı mesaj kartları', 'Konuşma devri']

const faq = [
  ['Duckie ücretli mi?', 'Hayır. Sohbet, sesli görüşme, yayın ve topluluk özellikleri ücretsiz.'],
  ['Mesajlarım nerede saklanıyor?', "Duckie'nin kendi sunucularında, diskte şifreli olarak. Uçtan uca şifreli DM'leri yalnızca sohbetteki cihazlar okuyabilir."],
  ['Hesabımı nasıl korurum?', 'Ayarlar > Hesabım bölümünden passkey ekle ve iki adımlı doğrulamayı aç. Kurtarma kodlarını güvenli bir yere kaydet.'],
  ['Masaüstü uygulaması ne fark eder?', 'Oyun içi katman, oyun etkinliği ve görev çubuğu bildirimleri yalnızca Windows uygulamasında var. Uygulama kendini günceller.'],
]

const features = [
  ['Sunucular ve kanallar', 'Roller, izinler, alt başlıklar ve otomatik moderasyon.'],
  ['Sesli ve görüntülü arama', 'Konuşanı yeşil halkadan anla, ekranını paylaş.'],
  ['Direkt mesajlar', 'Yanıt, tepki, dosya ve GIF; istersen uçtan uca şifreli.'],
  ['Geliştiriciler için', 'Bot API, duckie.js ve Duckie ile Giriş Yap.'],
]

export default function LandingPage() {
  return <main className={styles.page} data-public-page="true">
    <a className={styles.skip} href="#icerik">İçeriğe geç</a>
    <header className={styles.header}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>Duckie</span></Link>
      <nav aria-label="Ana menü">
        <a href="#ozellikler">Özellikler</a>
        <a href="#guvenlik">Güvenlik</a>
        <Link to="/developers">Geliştiriciler</Link>
      </nav>
      <Link className={styles.open} to="/login">Duckie'yi aç</Link>
    </header>

    <section className={styles.hero} id="icerik">
      <h1>Arkadaşlarınla<br />daha yakın.</h1>
      <p>Grubun için sohbet, sesli arama ve topluluk. Profilini istediğin gibi süsle, DM'lerini uçtan uca şifrele.</p>
      <div className={styles.actions}>
        <Link className={styles.primary} to="/register">Hesap aç {icons.arrow}</Link>
        <a className={styles.secondary} href={downloadUrl} download="Duckie-Setup.exe">{icons.download}Windows için indir</a>
      </div>
      <div className={styles.platforms}><small>Nerede kullanılır</small><ul>{platforms.map(item => <li key={item}>{item}</li>)}</ul></div>
    </section>

    <section className={styles.section} id="ozellikler">
      <h2>Kimsenin profili birbirine benzemez</h2>
      <p className={styles.lead}>Adına yazı tipi ve renk seç, kartına efekt ekle, profil alanını kendine göre düzenle.</p>
      <div className={styles.cards}>{expression.map(([title, body]) => <article key={title}><h3>{title}</h3><p>{body}</p></article>)}</div>
    </section>

    <section className={styles.section} id="guvenlik">
      <h2>Sohbetin sende kalır</h2>
      <p className={styles.lead}>İstediğin DM'de uçtan uca şifrelemeyi aç. Hesabını passkey ve iki adımlı girişle koru.</p>
      <div className={styles.cards}>{security.map(([icon, tag, title, body]) => <article key={title}><span className={styles.tag}>{icons[icon]}{tag}</span><h3>{title}</h3><p>{body}</p></article>)}</div>
      <Link className={styles.textLink} to="/guvenlik">Güvenlik merkezi {icons.arrow}</Link>
    </section>

    <section className={styles.section}>
      <h2>Aramadan çıkmadan</h2>
      <p className={styles.lead}>Ses kanalına tek tıkla gir; ekranını paylaş, oyunun üstünde kimin konuştuğunu gör.</p>
      <ul className={styles.chips}>{callExtras.map(item => <li key={item}>{item}</li>)}</ul>
    </section>

    <section className={styles.section}>
      <h2>Sohbetin yeni hali</h2>
      <p className={styles.lead}>Duckie konuşmaları yalnızca akıtmaz: haritalar, dallara ayırır, kararları kayda geçirir ve gelecekte açılacak mesajlar saklar.</p>
      <ul className={styles.chips}>{nextGen.map(item => <li key={item}>{item}</li>)}</ul>
    </section>

    <section className={styles.section}>
      <h2>Sorular</h2>
      <div className={styles.faq}>{faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
      <p className={styles.lead}>Başka bir sorun mu var? <Link className={styles.inline} to="/destek">Desteğe yaz</Link></p>
    </section>

    <section className={styles.section}>
      <h2>İçinde neler var</h2>
      <div className={styles.list}>{features.map(([title, body]) => <div key={title}><h3>{title}</h3><p>{body}</p></div>)}</div>
    </section>

    <section className={styles.cta}>
      <h2>Hazırsan içeri gel.</h2>
      <div className={styles.actions}>
        <Link className={styles.primary} to="/register">Hesap aç {icons.arrow}</Link>
        <Link className={styles.secondary} to="/login">Giriş yap</Link>
      </div>
    </section>

    <footer className={styles.footer}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>Duckie</span></Link>
      <nav aria-label="Alt bağlantılar">
        <Link to="/guvenlik">Güvenlik</Link>
        <Link to="/gizlilik">Gizlilik</Link>
        <Link to="/topluluk-kurallari">Topluluk kuralları</Link>
        <Link to="/developers">Geliştiriciler</Link>
        <Link to="/destek">Destek</Link>
      </nav>
      <small>© {new Date().getFullYear()} Duckie</small>
    </footer>
  </main>
}
