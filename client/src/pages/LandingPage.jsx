import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiUrl } from '../utils/api'
import styles from './LandingPage.module.css'

const downloadUrl = '/downloads/Duckie-Setup.exe'

// Tanıtım sayfası: yüzen üst menü, akan sohbetin üstünde büyük başlık, sayılarla anlatılan özellik
// bölümleri ve HTML ile çizilmiş Duckie arayüz görüntüleri (ekran görüntüsü dosyası kullanılmaz).
const Icon = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
const icons = {
  arrow: <Icon><path d="M5 12h14m-5-5 5 5-5 5" /></Icon>,
  download: <Icon><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></Icon>,
  browser: <Icon><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M7 6.5h.01M10 6.5h.01" /></Icon>,
  windows: <Icon><path d="M4 5.5 11 4.5v7H4zM13 4.2 20 3v8.5h-7zM4 13h7v7l-7-1zM13 13h7v8l-7-1.2z" /></Icon>,
  phone: <Icon><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></Icon>,
  globe: <Icon><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Icon>,
  lock: <Icon><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Icon>,
  mouse: <Icon><rect x="7" y="3" width="10" height="18" rx="5" /><path d="M12 7v3" /></Icon>,
}

// Hero arka planında akan örnek sohbet (gerçek kişiler değil)
const feed = [
  ['Ada', '#e8a33c', 'bu akşam kim var?'], ['Kerem', '#5865f2', 'ben 21.00 gibi gelirim'], ['Su', '#3ba55c', 'sinema salonunu açalım mı'],
  ['Mavi', '#eb459e', 'açtım, ses kanalındayım'], ['Arda', '#00a8fc', 'ekranı paylaşıyorum bir dk'], ['Ada', '#e8a33c', 'kararı oylamaya koydum'],
  ['Deniz', '#f47b67', 'evet dedim'], ['Kerem', '#5865f2', 'kapsülü yılbaşında açalım'], ['Su', '#3ba55c', 'haritada en çok sen konuşmuşsun'],
  ['Mavi', '#eb459e', 'normal, ben ördek sesini seviyorum'], ['Arda', '#00a8fc', 'turnuva listesini sabitledim'], ['Deniz', '#f47b67', 'geliyorum, beni de ekleyin'],
]

const security = [
  ['E2EE', 'Uçtan uca şifreli DM', 'Direkt mesajlar ve ekler yalnızca senin ve konuştuğun kişinin cihazında açılır.'],
  ['Passkey', 'Şifresiz ve iki adımlı giriş', 'Passkey, doğrulama kodu ve tek kullanımlık kurtarma kodlarıyla hesabın kilitli kalır.'],
  ['Uyarı', 'Yeni cihazdan giriş haberi', 'Tanımadığımız bir girişte e-posta gelir; tek tuşla tüm cihazlardan çıkarsın.'],
]

const nextGen = ['Konuşma haritası', 'Mesaj oynatma', 'Sohbet dalları', 'Karar odaları', 'Bilgi kütüphanesi', 'Zaman kapsülü', 'Akıllı mesaj kartları', 'Konuşma devri', 'Topluluklar arası aktarım', 'Profil alanı']
const rooms = ['Sinema Salonu', 'Kamp Adası', 'Tekne Turu', 'Balık Tutma', 'Ekran paylaşımı', 'Birlikte izle', 'Gürültü engelleme', 'Oyun içi katman']

const inside = [
  ['Sunucular ve kanallar', 'Roller, izinler, alt başlıklar, anketler ve otomatik moderasyon.'],
  ['Sesli ve görüntülü arama', 'Konuşanı halkasından anla, ekranını yüksek kalitede paylaş.'],
  ['Profil kartları', 'Banner, kart teması ve biri profilini açınca oynayan efektler.'],
  ['İsim plakaları', 'Adın DM listesinde ve üye listesinde kendi hareketli arka planıyla görünür.'],
  ['Avatar süsleri', 'Avatarının etrafında duran hareketli çerçeveler.'],
  ['Yeni Nesil', 'Konuşma haritası, karar odaları, zaman kapsülü ve fazlası.'],
  ['Geliştiriciler için', "Bot API, duckie.js ve Duckie ile Giriş Yap."],
]

const faq = [
  ['Duckie ücretli mi?', 'Hayır. Sohbet, sesli görüşme, yayın ve topluluk özellikleri ücretsiz.'],
  ['Mesajlarım nerede saklanıyor?', "Duckie'nin kendi sunucularında, diskte şifreli olarak. Uçtan uca şifreli DM'leri yalnızca sohbetteki cihazlar okuyabilir."],
  ['Hesabımı nasıl korurum?', 'Ayarlar > Hesabım bölümünden passkey ekle ve iki adımlı doğrulamayı aç. Kurtarma kodlarını güvenli bir yere kaydet.'],
  ['Masaüstü uygulaması ne fark eder?', 'Sekmeler, oyun içi katman, oyun etkinliği ve görev çubuğu bildirimleri Windows uygulamasında. Uygulama kendini günceller.'],
]

// Mağazadaki gerçek sayılar: yönetim panelinden eklenen her süs buraya kendiliğinden yansır
function useCosmeticCounts() {
  const [counts, setCounts] = useState(null)
  useEffect(() => {
    let active = true
    Promise.all([
      fetch(apiUrl('/api/cosmetics')).then(response => response.ok ? response.json() : null).catch(() => null),
      fetch(apiUrl('/api/nameplates')).then(response => response.ok ? response.json() : null).catch(() => null),
    ]).then(([cosmetics, plates]) => {
      if (!active) return
      const list = cosmetics?.cosmetics || []
      setCounts({ decorations: list.filter(item => item.kind === 'decoration').length, effects: list.filter(item => item.kind === 'effect').length, plates: (plates?.nameplates || []).length })
    })
    return () => { active = false }
  }, [])
  return counts
}

const Bubble = ({ name, color, text }) => <div className={styles.feedItem}>
  <span className={styles.feedAvatar} style={{ background: color }}>{name[0]}</span>
  <div><b style={{ color }}>{name}</b><p>{text}</p></div>
</div>

// HTML ile çizilmiş masaüstü ve telefon görüntüsü
function AppMock({ variant }) {
  return <div className={styles.mockStage} aria-hidden="true">
    <div className={styles.window}>
      <div className={styles.winBar}><i /><i /><i /><span>Ara veya sohbet başlat</span></div>
      <div className={styles.winBody}>
        <div className={styles.winRail}>{['#e8a33c', '#5865f2', '#3ba55c', '#eb459e'].map(color => <span key={color} style={{ background: color }} />)}</div>
        <div className={styles.winSide}><small>METİN KANALLARI</small><p className={styles.winActive}># genel</p><p># turnuva</p><p># kararlar</p><small>SES</small><p>Sinema Salonu</p></div>
        <div className={styles.winChat}>
          {feed.slice(0, 5).map(([name, color, text], index) => <div key={index} className={styles.winMsg}><span style={{ background: color }} /><div><b style={{ color }}>{name}</b><p>{text}</p></div></div>)}
        </div>
        {variant === 'profile' && <div className={styles.profileCard}>
          <div className={styles.profileBanner} />
          <span className={styles.profileAvatar}><img src="/assets/duckie-logo.png" alt="" /></span>
          <b>Ada</b><small>@ada · çevrimiçi</small>
          <div className={styles.plate}>ELITE</div>
          <div className={styles.sparkles}>{Array.from({ length: 9 }, (_, index) => <i key={index} />)}</div>
        </div>}
        {variant === 'secure' && <div className={styles.lockCard}>{icons.lock}<b>Uçtan uca şifreli</b><small>Bu sohbeti yalnızca siz okuyabilirsiniz</small><code>5A63 697A XM00 8WPT</code></div>}
        {variant === 'map' && <svg className={styles.miniMap} viewBox="0 0 200 130">
          <path d="M100 65 40 30M100 65 160 34M100 65 52 104M100 65 150 102M40 30 160 34" />
          {[[100, 65, 18, '#e8a33c'], [40, 30, 12, '#5865f2'], [160, 34, 14, '#3ba55c'], [52, 104, 11, '#eb459e'], [150, 102, 13, '#00a8fc']].map(([x, y, r, color]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={color} />)}
        </svg>}
      </div>
    </div>
    <div className={styles.phone}>
      <div className={styles.notch} />
      <small>MESAJLAR</small>
      {feed.slice(3, 10).map(([name, color, text], index) => <div key={index} className={styles.phoneRow}><span style={{ background: color }} /><div><b>{name}</b><p>{text}</p></div></div>)}
    </div>
  </div>
}

export default function LandingPage() {
  const counts = useCosmeticCounts()
  return <main className={styles.page} data-public-page="true">
    <a className={styles.skip} href="#icerik">İçeriğe geç</a>
    <header className={styles.topbar}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>Duckie</span></Link>
      <nav aria-label="Ana menü">
        <a href="#ozellikler">Özellikler</a>
        <a href="#guvenlik">Güvenlik</a>
        <a href="#yeni-nesil">Yeni Nesil</a>
        <Link to="/developers">Geliştiriciler</Link>
      </nav>
      <Link className={styles.open} to="/login">Duckie'yi aç</Link>
    </header>

    <section className={styles.hero} id="icerik">
      <div className={styles.feed} aria-hidden="true">
        <div className={styles.feedTrack}>{[...feed, ...feed].map(([name, color, text], index) => <Bubble key={index} name={name} color={color} text={text} />)}</div>
      </div>
      <div className={styles.heroGlow} aria-hidden="true" />
      <div className={styles.heroCopy}>
        <h1>Arkadaşların burada,<br />gerisi bekleyebilir.</h1>
        <p>Grubun için sohbet, sesli arama, ekran paylaşımı ve 3D odalar. Profilini istediğin gibi süsle, DM'lerini uçtan uca şifrele.</p>
        <div className={styles.actions}>
          <Link className={styles.primary} to="/register">Hesap aç {icons.arrow}</Link>
          <a className={styles.secondary} href={downloadUrl} download="Duckie-Setup.exe">{icons.download}Windows için indir</a>
        </div>
      </div>
      <a className={styles.scrollHint} href="#platformlar">{icons.mouse}Kaydır</a>
    </section>

    <section className={styles.platforms} id="platformlar" aria-label="Platformlar">
      <small>NEREDE KULLANILIR</small>
      <ul>
        <li>{icons.browser}Tarayıcı</li>
        <li>{icons.windows}Windows</li>
        <li>{icons.globe}Türkçe</li>
      </ul>
    </section>

    <section className={styles.feature} id="ozellikler">
      <div className={styles.featureCopy}>
        <h2>Kimsenin profili birbirine benzemiyor</h2>
        <p>Adının yazı tipini ve rengini seç; hareketli isim plakası, avatar süsü, banner ve biri profilini açınca oynayan bir efekt ekle.</p>
        <dl className={styles.stats}>
          {[['decorations', 'Avatar süsü', 'Avatarının etrafında duran çerçeveler, çoğu hareketli.'], ['effects', 'Profil efekti', 'Kartının üstünde oynar; profilini açan herkes görür.'], ['plates', 'İsim plakası', 'DM listesinde ve üye listesinde adının arkasında durur.']]
            // Sayı yüklenemezse ya da sıfırsa satır yine görünür ama rakam yerine simge durur
            .map(([key, title, text]) => <div key={key}><dt>{counts?.[key] ? counts[key] : <span className={styles.statIcon}>{icons.arrow}</span>}</dt><dd><b>{title}</b><span>{text}</span></dd></div>)}
        </dl>
        <Link className={styles.textLink} to="/register">Profilini kur {icons.arrow}</Link>
      </div>
      <AppMock variant="profile" />
    </section>

    <section className={`${styles.feature} ${styles.reverse}`} id="guvenlik">
      <div className={styles.featureCopy}>
        <h2>Sohbetini kilitle, Duckie bile okuyamasın</h2>
        <p>İstediğin DM'de uçtan uca şifrelemeyi aç. Kilitlemediğin sohbetler de diskte şifreli durur.</p>
        <dl className={styles.stats}>
          {security.map(([tag, title, text]) => <div key={tag}><dt>{tag}</dt><dd><b>{title}</b><span>{text}</span></dd></div>)}
        </dl>
        <Link className={styles.textLink} to="/guvenlik">Güvenlik merkezi {icons.arrow}</Link>
      </div>
      <AppMock variant="secure" />
    </section>

    <section className={styles.feature} id="yeni-nesil">
      <div className={styles.featureCopy}>
        <h2>Sohbetin bir hafızası var</h2>
        <p>Kim kiminle konuşuyor haritada gör, geçen haftayı oynat, kararı oylamaya koy, mesajı geleceğe mühürle. Hepsi kanalın içinde.</p>
        <small className={styles.chipTitle}>YENİ NESİL</small>
        <ul className={styles.chips}>{nextGen.map(item => <li key={item}>{item}</li>)}</ul>
        <small className={styles.chipTitle}>HER SES ODASINDA</small>
        <ul className={styles.chips}>{rooms.map(item => <li key={item}>{item}</li>)}</ul>
      </div>
      <AppMock variant="map" />
    </section>

    <section className={styles.free}>
      <h2>Hepsi ücretsiz</h2>
      <div className={styles.freeRow}>
        <strong>0 ₺</strong>
        <dl>
          <div><dt>Kart gerekiyor mu</dt><dd>Hayır</dd></div>
          <div><dt>Verin satılıyor mu</dt><dd>Asla</dd></div>
          <div><dt>Nerede çalışıyor</dt><dd>Duckie'nin kendi sunucuları</dd></div>
        </dl>
      </div>
      <div className={styles.actions}>
        <Link className={styles.primary} to="/register">Hesap aç {icons.arrow}</Link>
        <a className={styles.secondary} href="#sorular">Sorular</a>
      </div>
    </section>

    <section className={styles.inside} aria-label="İçinde neler var">
      <h2>İçinde neler var</h2>
      <div className={styles.marquee}>
        <div className={styles.marqueeTrack}>{[...inside, ...inside].map(([title, text], index) => <article key={index} aria-hidden={index >= inside.length}><b>{title}</b><p>{text}</p></article>)}</div>
      </div>
    </section>

    <section className={styles.faq} id="sorular">
      <h2>Sorular</h2>
      {faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>

    <section className={styles.cta}>
      <div className={styles.ctaCard}>
        <div className={styles.floaters} aria-hidden="true">{feed.slice(0, 6).map(([name, color], index) => <span key={index} style={{ background: color, '--i': index }}>{name[0]}</span>)}<img src="/assets/duckie-logo.png" alt="" /></div>
        <h2>Ekibini buraya topla.</h2>
        <div className={styles.ctaActions}>
          <Link className={styles.primary} to="/login">Tarayıcıda aç {icons.arrow}</Link>
          <a className={styles.secondary} href={downloadUrl} download="Duckie-Setup.exe">Windows için indir</a>
          <Link className={styles.secondary} to="/guvenlik">Güvenli mi?</Link>
        </div>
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
