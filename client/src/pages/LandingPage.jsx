import { Link } from 'react-router-dom'
import styles from './LandingPage.module.css'

const downloadUrl = '/downloads/Duckie-Setup.exe'

const Icon = ({ d, children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
const icons = {
  voice: <Icon><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z" /><path d="M19 11a7 7 0 0 1-14 0M12 18v3" /></Icon>,
  screen: <Icon><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Icon>,
  lock: <Icon><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Icon>,
  community: <Icon><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 19a6 6 0 0 1 12 0M14 19a5 5 0 0 1 7-4.6" /></Icon>,
  game: <Icon d="M7 8h10a4 4 0 0 1 3.8 5l-1 3.4a2.5 2.5 0 0 1-4.1 1.1l-2.1-1.8h-3.2l-2.1 1.8a2.5 2.5 0 0 1-4.1-1.1l-1-3.4A4 4 0 0 1 7 8Zm1 3v4m-2-2h4m6-1h.01M18 14h.01" />,
  overlay: <Icon><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="7.5" cy="9" r="1.6" /><circle cx="7.5" cy="14" r="1.6" /><path d="M11 9h4M11 14h3" /></Icon>,
  bot: <Icon><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16h5" /></Icon>,
  style: <Icon d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8-4.3-4.1 5.9-.9L12 3Z" />,
  shield: <Icon d="M12 3l8 3v6c0 4.6-3.4 8.4-8 9-4.6-.6-8-4.4-8-9V6l8-3Z" />,
  code: <Icon d="m8 8-4 4 4 4m8-8 4 4-4 4M14 5l-4 14" />,
  download: <Icon d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  check: <Icon d="m5 12 4 4 10-10" />,
}

const features = [
  ['voice', 'Sesli sohbet', 'Ses kanallarına tek tıkla katıl. Konuşanı yeşil halkadan anla, herkesin ses düzeyini ayrı ayarla.'],
  ['screen', 'Yayın ve ekran paylaşımı', 'Oyununu ya da ekranını 1080p 60 fps kalitesine kadar paylaş. İzleyenler "Yayını İzle" ile anında katılır.'],
  ['lock', 'Uçtan uca şifreli DM', 'Direkt mesajların ve eklerin yalnızca senin ve konuştuğun kişinin cihazında açılır. Sesli görüşmeler de uçtan uca korunur.'],
  ['community', 'Kendi topluluğun', 'Sunucunu kur; kanallar, roller, izinler ve otomatik moderasyonla topluluğunu istediğin gibi yönet.'],
  ['overlay', 'Oyun içi katman', 'Oyundan çıkmadan kanalda kimin konuştuğunu gör. Oyuna hiçbir şey eklemez, ayrı ve hafif bir pencere olarak çalışır.'],
  ['game', 'Oyun etkinliği', 'Oynadığın oyun profilinde güncel resmî görseliyle görünür; arkadaşlarının ne oynadığını da görürsün.'],
  ['bot', 'Botlar ve uygulamalar', 'Sunucuna bot ekle ya da kendi botunu geliştir. Eğik çizgi komutları, butonlar ve anketler hazır.'],
  ['style', 'Kendini ifade et', 'Profil temaları, avatar çerçeveleri, isim plakaları ve profil efektleriyle tarzını göster.'],
]

const safety = [
  'Direkt mesajlarda uçtan uca şifreleme ve güvenlik kodu doğrulaması',
  'Sesli görüşmelerde imzalı bağlantı; araya girme denemesi algılanır',
  'İki adımlı doğrulama ve cihaza bağlı oturumlar',
  'Dijital imzalı masaüstü güncellemeleri',
]

const devFeatures = ['Bot API ve gerçek zamanlı ağ geçidi', 'duckie.js kütüphanesi', 'Eğik çizgi komutları ve etkileşimler', 'Duckie ile Giriş Yap (OAuth)']

function AppPreview() {
  return <div className={styles.preview} aria-label="Duckie masaüstü uygulama önizlemesi">
    <div className={styles.serverRail}><img src="/assets/duckie-logo.png" alt="" /><b /><b className={styles.railActive} /><b /><i>+</i></div>
    <aside className={styles.channelRail}>
      <strong>Duckie Topluluğu</strong>
      <small>METİN KANALLARI</small>
      <div className={`${styles.channel} ${styles.channelActive}`}># genel</div>
      <div className={styles.channel}># oyun</div>
      <small>SES KANALLARI</small>
      <div className={styles.channel}>Sohbet odası</div>
      <div className={styles.voiceUser}><i className={styles.speaking}>D</i>Deniz</div>
      <div className={styles.voiceUser}><i>M</i>Mira <em>CANLI</em></div>
    </aside>
    <section className={styles.chat}>
      <header># genel</header>
      <div className={styles.messages}>
        <div className={styles.message}><i>A</i><div><b>Atlas</b><p>Bu akşam turnuva var, kim geliyor?</p></div></div>
        <div className={styles.message}><i className={styles.alt}>M</i><div><b>Mira</b><p>Ben buradayım. Ses kanalında yayın açtım.</p></div></div>
        <div className={styles.message}><i>D</i><div><b>Deniz</b><p>Geliyorum, izliyorum şu an.</p></div></div>
      </div>
      <div className={styles.composer}>#genel kanalına mesaj gönder</div>
    </section>
  </div>
}

export default function LandingPage() {
  return <main className={styles.page} data-public-page="true">
    <div className={styles.glowA} aria-hidden="true" /><div className={styles.glowB} aria-hidden="true" />
    <header className={styles.header}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>DUCKIE</span></Link>
      <nav aria-label="Ana menü">
        <a href="#ozellikler">Özellikler</a>
        <a href="#guvenlik">Güvenlik</a>
        <Link to="/developers" className={styles.navDev}>Geliştiriciler</Link>
        <Link to="/destek">Destek</Link>
        <a href="#indir">İndir</a>
      </nav>
      <div className={styles.headerActions}><Link className={styles.ghost} to="/login">Giriş yap</Link><Link className={styles.primarySmall} to="/register">Hesap oluştur</Link></div>
    </header>

    <section className={styles.hero}>
      <div className={styles.heroCopy}>
        <span className={styles.eyebrow}><i /> SOHBET · SES · YAYIN · TOPLULUK</span>
        <h1>Arkadaşlarınla<br /><span className={styles.gradientText}>daha yakın.</span></h1>
        <p>Sesli sohbet et, oyununu yayınla, kendi topluluğunu kur. Direkt mesajların uçtan uca şifreli. Duckie tarayıcıda da çalışır, Windows'a kurup da kullanabilirsin.</p>
        <div className={styles.actions}>
          <a className={styles.primary} href={downloadUrl} download="Duckie-Setup.exe">{icons.download}<span><b>Windows için indir</b><small>Ücretsiz masaüstü uygulaması</small></span></a>
          <Link className={styles.secondary} to="/login">Tarayıcıda aç <b>→</b></Link>
        </div>
        <ul className={styles.chips}><li>{icons.lock}Uçtan uca şifreli DM</li><li>{icons.screen}1080p 60 fps yayın</li><li>{icons.check}Tamamen ücretsiz</li></ul>
      </div>
      <div className={styles.heroVisual}><AppPreview /></div>
    </section>

    <section className={styles.section} id="ozellikler">
      <div className={styles.intro}><span className={styles.eyebrow}>ÖZELLİKLER</span><h2>İyi vakit geçirmek için<br /><span className={styles.gradientText}>gereken her şey.</span></h2></div>
      <div className={styles.featureGrid}>{features.map(([icon, title, body]) => <article key={title} className={styles.card}><i className={styles.cardIcon}>{icons[icon]}</i><h3>{title}</h3><p>{body}</p></article>)}</div>
    </section>

    <section className={styles.section} id="guvenlik">
      <div className={styles.split}>
        <div>
          <span className={styles.eyebrow}>GÜVENLİK VE GİZLİLİK</span>
          <h2>Konuşmaların<br /><span className={styles.gradientText}>sana ait.</span></h2>
          <p className={styles.lead}>Duckie'yi gizliliği öncelik alarak tasarladık. Neleri koruduğumuzu, hangi verileri tuttuğumuzu ve güncellemeleri nasıl doğruladığımızı açıkça anlatıyoruz.</p>
          <div className={styles.linkRow}><Link className={styles.secondary} to="/guvenlik">Güvenlik merkezi <b>→</b></Link><Link className={styles.textLink} to="/gizlilik">Gizlilik</Link><Link className={styles.textLink} to="/guvenlik#durum">Hizmet durumu</Link></div>
        </div>
        <ul className={styles.checkList}>{safety.map(item => <li key={item}><i>{icons.shield}</i>{item}</li>)}</ul>
      </div>
    </section>

    <section className={styles.section} id="gelistiriciler">
      <div className={`${styles.split} ${styles.devPanel}`}>
        <div>
          <span className={styles.eyebrow}>GELİŞTİRİCİLER</span>
          <h2>Duckie üzerinde<br /><span className={styles.gradientText}>bir şey inşa et.</span></h2>
          <p className={styles.lead}>Bot yaz, uygulama geliştir, kullanıcılarına "Duckie ile Giriş Yap" sun. Belgeler ve örnek kodlar herkese açık.</p>
          <div className={styles.linkRow}><Link className={styles.primaryInline} to="/developers">{icons.code}Geliştirici belgeleri</Link><Link className={styles.secondary} to="/developer">Geliştirici portalı <b>→</b></Link></div>
        </div>
        <div className={styles.codeCard} aria-label="duckie.js örnek kodu">
          <div className={styles.codeTop}><span /><span /><span /><small>bot.js</small></div>
          <pre>{`import { Client, Events, Intents } from 'duckie.js'

const client = new Client({ intents: [Intents.Messages] })

client.on(Events.MessageCreate, message => {
  if (message.content === '!merhaba')
    message.reply(\`Merhaba \${message.author.displayName}!\`)
})

client.login(process.env.DUCKIE_BOT_TOKEN)`}</pre>
          <ul>{devFeatures.map(item => <li key={item}>{icons.check}{item}</li>)}</ul>
        </div>
      </div>
    </section>

    <section className={styles.section} id="indir">
      <div className={styles.downloadCard}>
        <div><span className={styles.eyebrow}>İNDİR</span><h2>Duckie'yi her yerde kullan.</h2><p className={styles.lead}>Windows uygulaması kendini otomatik günceller; yayın, oyun içi katman ve oyun etkinliği gibi masaüstüne özel özellikleri içerir. Tarayıcıdan hiçbir şey kurmadan da girebilirsin.</p></div>
        <div className={styles.downloadOptions}>
          <a className={styles.primary} href={downloadUrl} download="Duckie-Setup.exe">{icons.download}<span><b>Windows</b><small>Windows 10 ve 11 · 64 bit</small></span></a>
          <Link className={styles.secondary} to="/login">Web uygulaması <b>→</b></Link>
        </div>
      </div>
    </section>

    <footer className={styles.footer}>
      <div className={styles.footerBrand}><Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>DUCKIE</span></Link><p>Birlikte daha yakın.</p></div>
      <nav className={styles.footerCols} aria-label="Alt bağlantılar">
        <div><b>Ürün</b><a href="#ozellikler">Özellikler</a><a href="#indir">İndir</a><Link to="/login">Giriş yap</Link><Link to="/register">Hesap oluştur</Link></div>
        <div><b>Geliştiriciler</b><Link to="/developers">Belgeler</Link><Link to="/developer">Geliştirici portalı</Link></div>
        <div><b>Güvenlik</b><Link to="/guvenlik">Güvenlik merkezi</Link><Link to="/gizlilik">Gizlilik</Link><Link to="/guvenlik#durum">Hizmet durumu</Link><Link to="/guvenlik#iletisim">Açık bildir</Link></div>
        <div><b>Destek</b><Link to="/destek">Yardım</Link><Link to="/topluluk-kurallari">Topluluk kuralları</Link><a href="mailto:destek@duckie.com.tr">destek@duckie.com.tr</a></div>
      </nav>
      <small className={styles.copy}>© {new Date().getFullYear()} Duckie</small>
    </footer>
  </main>
}
