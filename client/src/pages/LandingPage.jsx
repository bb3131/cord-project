import { Link } from 'react-router-dom'
import styles from './LandingPage.module.css'

const downloadUrl = '/downloads/Duckie-Setup.exe'

function AppPreview() {
  return <div className={styles.preview} aria-label="Duckie masaüstü uygulama önizlemesi">
    <div className={styles.serverRail}><img src="/assets/duckie-logo.png" alt="Duckie" /><b>⌂</b><b>A</b><b>✦</b><i>＋</i></div>
    <aside className={styles.channelRail}><strong>Arkadaşlar</strong><div className={styles.search}>⌕　Ara veya sohbet başlat</div><div className={styles.navItem}>⌂　Ana Sayfa</div><div className={`${styles.navItem} ${styles.selected}`}>♧　Arkadaşlar</div><small>DİREKT MESAJLAR</small><div className={styles.person}><i>Ｄ</i> Deniz <em /></div><div className={styles.person}><i>Ｍ</i> Mira <em /></div><div className={styles.person}><i>Ａ</i> Atlas <em /></div></aside>
    <section className={styles.chat}><header>✦　Sohbet</header><div className={styles.empty}><span>✧</span><b>Güzel şeyler burada başlar.</b><small>Arkadaşlarınla mesajlaş, ses kanalında buluş.</small></div><div className={styles.composer}>Mesajını yaz… <b>➤</b></div></section>
    <aside className={styles.activity}><small>ARKADAŞ ETKİNLİKLERİ</small><div className={styles.activityCard}><i className={styles.activityIcon}><GamepadIcon /></i><b>Arkadaşlarınla buluş</b><span>Oyun ve sohbet tek yerde.</span></div></aside>
  </div>
}

export default function LandingPage() {
  return <main className={styles.page} data-public-page="true">
    <div className={styles.ambient} aria-hidden="true" />
    <header className={styles.header}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>DUCKIE</span></Link>
      <nav><a href="#ozellikler">Özellikler</a><a href="#topluluk">Topluluk</a><Link to="/topluluk-kurallari">Kurallar</Link><Link to="/guvenlik">Güvenlik</Link><Link to="/destek">Destek</Link><a href="#indir">Masaüstü uygulaması</a></nav>
      <Link className={styles.login} to="/login">Giriş yap</Link>
    </header>
    <section className={styles.hero}>
      <div className={styles.heroCopy}>
        <span className={styles.eyebrow}><i /> SOHBET ET · OYUN OYNA · BİRLİKTE KAL</span>
        <h1>Arkadaşlarınla<br /><em>daha yakın.</em></h1>
        <p>Sesli sohbet et, kendi topluluğunu kur ve oyun anlarını paylaş. Duckie’yi tarayıcıda aç ya da bilgisayarına kur.</p>
        <div className={styles.actions} id="indir"><a className={styles.download} href={downloadUrl} download="Duckie-Setup.exe">↓ <span><b>Windows için indir</b><small>Duckie masaüstü uygulaması</small></span></a><Link className={styles.browser} to="/login">Tarayıcıda oturum aç <b>→</b></Link></div>
        <div className={styles.register}>Duckie’de yeni misin? <Link to="/register">Hesap oluştur</Link></div>
        <div className={styles.platform}>Windows · Web · Ücretsiz</div>
      </div>
      <div className={styles.heroVisual}><div className={styles.ring} /><span className={`${styles.star} ${styles.starOne}`}>✦</span><span className={`${styles.star} ${styles.starTwo}`}>✧</span><AppPreview /><div className={styles.floatTag}><span>●</span> Ses, mesaj ve topluluklar tek yerde</div></div>
    </section>
    <section className={styles.features} id="ozellikler"><div className={styles.sectionIntro}><span className={styles.eyebrow}>DUCKIE’DE BULUŞ</span><h2>İyi vakit geçirmek için<br />aradığın her şey.</h2></div><div className={styles.featureGrid}><article><i>◉</i><h3>Sesli sohbet</h3><p>Arkadaşlarınla aynı kanalda buluş, konuş ve ekranını paylaş.</p></article><article><i>✉</i><h3>Mesajlar hep yanında</h3><p>Tarayıcıdan veya Windows uygulamasından hesabına gir, sohbetine devam et.</p></article><article id="topluluk"><i>✦</i><h3>Kendi topluluğun</h3><p>Sunucunu kur, kanallarını düzenle ve arkadaşlarını davet et.</p></article></div></section>
    <footer className={styles.footer}><Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>DUCKIE</span></Link><span>Birlikte daha yakın.</span><div className={styles.footerLinks}><Link to="/topluluk-kurallari">Topluluk kuralları</Link><Link to="/guvenlik">Güvenlik</Link><Link to="/destek">Destek</Link><Link to="/register">Hemen katıl　→</Link></div></footer>
  </main>
}

function GamepadIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 8h10a4 4 0 0 1 3.8 5l-1 3.4a2.5 2.5 0 0 1-4.1 1.1l-2.1-1.8h-3.2l-2.1 1.8a2.5 2.5 0 0 1-4.1-1.1l-1-3.4A4 4 0 0 1 7 8Z"/><path d="M8 11v4M6 13h4M16 12h.01M18 14h.01"/></svg> }
