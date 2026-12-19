import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { apiUrl } from '../utils/api'
import { SitePage, site, icons, DOWNLOAD_URL, ANDROID_URL, MAC_URL, LINUX_URL, LINUX_DEB_URL, MAIL_URL, usePageMeta } from '../components/Site/SiteChrome'
import styles from './LandingPage.module.css'

// Tüm görseller gerçek Duckie arayüzünden alınmış ekran görüntüleridir (demo hesaplarla, kişiler gerçek değil).
const img = name => `/assets/site/${name}.webp`

// [başlık, açıklama, ikon, görsel, x0, y0, genişlik]: kartta görselin hangi bölgesi görünecek (0-1 arası oran)
const FEATURES = [
  ['Gerçek zamanlı mesajlaşma', 'Mesajlar anında düşer; yazıyor göstergesi, bahsetme, yanıt ve okundu bilgisi.', 'chat', 'sohbet', 0.2, 0.06, 0.55],
  ['Sunucular ve kanallar', 'Topluluğunu metin ve ses kanallarına, kategorilere ve rollere ayır.', 'hash', 'sohbet', 0, 0, 0.45],
  ['Direkt mesajlar', 'Arkadaşınla birebir sohbet; DM’ler uçtan uca şifreli.', 'dm', 'dm', 0.2, 0.04, 0.6],
  ['Dosya ve medya paylaşımı', 'Fotoğraf, video ve dosyaları sürükle bırak; sohbetin içinde açılır.', 'file', 'dosya', 0.16, 0.12, 0.42],
  ['Sesli kanallar', 'Kanala gir, konuş, çık. Kim konuşuyor halkasından anla.', 'mic', 'ses', 0.18, 0.04, 0.8],
  ['Sesli arama', 'Arkadaşını DM’den tek tıkla ara; görüşme de uçtan uca şifreli.', 'phone', 'arama', 0.17, 0.04, 0.5],
  ['Ekran paylaşımı', 'Oyununu ya da masaüstünü yüksek kalitede ses kanalına yayınla.', 'screen', 'yayin', 0.18, 0.04, 0.82],
  ['Yayın izleme', 'Bir arkadaşının yayınını büyüt, sesini ayarla, istediğin an çık.', 'play', 'yayin', 0.5, 0, 0.5],
  ['3D odalar', 'Ses kanalındakilerle aynı haritada karakterinle dolaş.', 'cube', '3d-kamp', 0.05, 0.05, 0.9],
  ['Birlikte aktiviteler', 'Görevleri birlikte bitir, balık tut, eşya fırlat, DuckCoin kazan.', 'party', '3d-balik', 0, 0, 0.55],
  ['Aktivite algılama', 'Masaüstü uygulaması oynadığın oyunu görür; arkadaşların ne yaptığını bilir.', 'game', 'etkinlik', 0.6, 0.04, 0.4],
  ['Kullanıcı durumları', 'Çevrimiçi, boşta, rahatsız etmeyin ve kendi durum mesajın.', 'status', 'sohbet', 0.6, 0.08, 0.4],
]

const TOUR = [
  ['Sohbet', 'sohbet', 'Kanallar solda, üyeler ve durumları sağda. Üstte tarayıcıdaki gibi sekmeler.'],
  ['Sunucu ve kanallar', 'dosya', 'Kategoriler, metin ve ses kanalları; medya kanalın içinde açılır.'],
  ['Sesli oda', 'ses', 'Herkesin kutucuğu, şifreleme göstergesi ve tek tuşla kamera, yayın ve 3D.'],
  ['Ekran paylaşımı', 'yayin', 'Yayını büyüt, sesini ayrı ayarla. Burada yayınlanan, uygulamanın kendi 3D odası.'],
  ['Profil', 'profil', 'Profil kartı, ortak sunucular, hakkında ve şu an oynadığı oyun.'],
  ['Yeni Nesil', 'harita', 'Kanalın konuşma haritası: kim kiminle konuşuyor, ne zaman, ne hakkında.'],
]

const SECURITY = [
  ['key', 'Passkey ile giriş', 'Şifre yerine parmak izi, yüz tanıma ya da cihaz PIN’i. Oltalama sitelerinde işe yaramaz.'],
  ['bell', 'Yeni cihaz bildirimi', 'Hesabına yeni bir cihazdan girilince e-posta gelir.'],
  ['radar', 'Şüpheli giriş algılama', 'Alışılmadık ağ, cihaz ya da art arda hatalı şifre girişleri işaretlenir; ek onay istenir.'],
  ['logout', 'Tüm cihazlardan çıkış', 'Tek tuşla her yerden, yalnızca diğer cihazlardan ya da tek bir cihazdan çıkış.'],
  ['refresh', 'Şifre değişince oturumlar kapanır', 'Şifreni değiştirdiğinde diğer cihazlardaki oturumlar sonlanır.'],
  ['list', 'Kurtarma kodları', 'Telefonuna ulaşamazsan hesabını açan tek kullanımlık kodlar; istediğin zaman yenilenir.'],
  ['devices', 'Aktif oturumlar ve son girişler', 'Hangi cihazdan, ne zaman girildiğini gör; tanımadığını kapat.'],
]

const MAIL_FEATURES = ['Beş adrese kadar', 'TLS ile şifreli bağlantı', 'Telefon için uygulama şifreleri', 'Arama ve filtreler', 'İmza ve otomatik yanıt', 'Karanlık tema']
const DEV_CHIPS = ['REST API', 'Socket.IO Gateway', 'Slash komutları', 'Düğme ve menüler', "Webhook'lar", 'AutoMod', 'duckie.js']
const COMMUNITY = [
  ['users', 'Roller ve izinler', 'Kim neyi görür, kim yazabilir; kanal kanal ayarla.'],
  ['shield', 'Otomatik moderasyon', 'Spam ve istenmeyen içerik kurallarla kendiliğinden durur.'],
  ['map', 'Karar odaları ve anketler', 'Topluluk bir şeye karar verecekse oylamaya koy.'],
  ['sparkle', 'Etkinlikler ve davetler', 'Etkinlik planla, kendi davet bağlantını oluştur.'],
]

const BOT_EXAMPLE = [
  ['k', 'import'], ['t', ' { Client, Events, Intents } '], ['k', 'from'], ['s', " 'duckie.js'"], ['n', '\n\n'],
  ['k', 'const'], ['t', ' client = '], ['k', 'new'], ['f', ' Client'], ['t', '({'], ['n', '\n'], ['t', '  intents: [Intents.Messages, Intents.MessageContent],'], ['n', '\n'], ['t', '})'], ['n', '\n\n'],
  ['t', 'client.'], ['f', 'on'], ['t', '(Events.MessageCreate, '], ['k', 'async'], ['t', ' message => {'], ['n', '\n'],
  ['t', '  '], ['k', 'if'], ['t', ' (message.content === '], ['s', "'!selam'"], ['t', ') '], ['k', 'await'], ['t', ' message.'], ['f', 'reply'], ['t', '('], ['s', "'Vak vak!'"], ['t', ')'], ['n', '\n'],
  ['t', '})'], ['n', '\n\n'],
  ['t', 'client.'], ['f', 'login'], ['t', '(process.env.'], ['c', 'DUCKIE_TOKEN'], ['t', ')'],
]

// Mağazadaki gerçek kozmetik sayıları; yüklenemezse satır gizlenir
function useCounts() {
  const [counts, setCounts] = useState(null)
  useEffect(() => {
    let active = true
    Promise.all(['/api/cosmetics', '/api/nameplates'].map(url => fetch(apiUrl(url)).then(response => (response.ok ? response.json() : null)).catch(() => null)))
      .then(([cosmetics, plates]) => {
        if (!active) return
        const list = cosmetics?.cosmetics || []
        setCounts({ decorations: list.filter(item => item.kind === 'decoration').length, effects: list.filter(item => item.kind === 'effect').length, plates: (plates?.nameplates || []).length })
      })
    return () => { active = false }
  }, [])
  return counts
}

// Hafif paralaks: yalnızca transform kullanır, azaltılmış hareket tercihinde kapalıdır
function useParallax() {
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const nodes = [...document.querySelectorAll('[data-parallax]')]
    let frame = 0
    const update = () => {
      frame = 0
      const middle = window.innerHeight / 2
      for (const node of nodes) {
        const rect = node.getBoundingClientRect()
        if (rect.bottom < -200 || rect.top > window.innerHeight + 200) continue
        const offset = (rect.top + rect.height / 2 - middle) * Number(node.dataset.parallax)
        node.style.setProperty('--py', `${offset.toFixed(1)}px`)
      }
    }
    const request = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', request, { passive: true })
    window.addEventListener('resize', request)
    return () => { window.removeEventListener('scroll', request); window.removeEventListener('resize', request); cancelAnimationFrame(frame) }
  }, [])
}

const Shot = ({ name, alt, eager, className = '' }) => <img className={`${site.shot} ${className}`} src={img(name)} alt={alt} width="1600" height="1000" loading={eager ? 'eager' : 'lazy'} decoding="async" {...(eager ? { fetchpriority: 'high' } : {})} />
// Bölgeyi kartı dolduracak şekilde büyütür: bölgenin sol üst köşesi kartın sol üst köşesine gelir
const crop = (x0, y0, width) => {
  const zoom = 1 / width
  const origin = value => `${(value * zoom / (zoom - 1) * 100).toFixed(1)}%`
  return { '--z': zoom, '--fx': origin(x0), '--fy': origin(y0) }
}
const d = index => ({ '--d': `${Math.min(index, 6) * 0.06}s` })

function Tour() {
  const [active, setActive] = useState(0)
  const tabs = useRef([])
  const select = index => { const next = (index + TOUR.length) % TOUR.length; setActive(next); tabs.current[next]?.focus() }
  const onKey = event => {
    if (event.key === 'ArrowRight') { event.preventDefault(); select(active + 1) }
    if (event.key === 'ArrowLeft') { event.preventDefault(); select(active - 1) }
  }
  const [title, , text] = TOUR[active]
  return <div className={styles.tour}>
    <div className={styles.tourTabs} role="tablist" aria-label="Uygulama ekranları" onKeyDown={onKey}>
      {TOUR.map(([label], index) => <button key={label} ref={node => { tabs.current[index] = node }} type="button" role="tab" id={`tur-${index}`} aria-selected={index === active} aria-controls="tur-panel" tabIndex={index === active ? 0 : -1} className={index === active ? styles.tabOn : ''} onClick={() => setActive(index)}>{label}</button>)}
    </div>
    <div className={styles.tourStage} id="tur-panel" role="tabpanel" aria-labelledby={`tur-${active}`}>
      <div className={styles.tourFrame}>
        <div className={styles.frameBar} aria-hidden="true"><i /><i /><i /><span>Duckie · {title}</span></div>
        {TOUR.map(([label, file], index) => <img key={label} className={`${styles.tourImg} ${index === active ? styles.tourImgOn : ''}`} src={img(file)} alt={index === active ? `Duckie ${label.toLocaleLowerCase('tr')} ekranı` : ''} aria-hidden={index !== active} width="1600" height="1000" loading="lazy" decoding="async" />)}
      </div>
      <div className={styles.tourFoot}>
        <p><b>{title}.</b> {text}</p>
        <div className={styles.tourNav}>
          <button type="button" aria-label="Önceki ekran" onClick={() => select(active - 1)}><span className={styles.flip}>{icons.arrow}</span></button>
          <span aria-live="polite">{active + 1} / {TOUR.length}</span>
          <button type="button" aria-label="Sonraki ekran" onClick={() => select(active + 1)}>{icons.arrow}</button>
        </div>
      </div>
    </div>
  </div>
}

function Rooms() {
  const rooms = [['3d-kamp', 'Kamp Adası', 'Kamp ateşi, çadırlar ve kumsal.'], ['3d-tekne', 'Tekne Turu', 'Körfezde dolaşan teknede takılın.'], ['3d-balik', 'Balık Tutma', 'İskelede olta atıp balık yakalayın.']]
  const [active, setActive] = useState(0)
  return <div className={styles.rooms}>
    <figure className={`${styles.roomMain} ${site.reveal}`}>
      {rooms.map(([file, name], index) => <img key={file} className={`${styles.roomImg} ${index === active ? styles.roomImgOn : ''}`} src={img(file)} alt={index === active ? `${name} 3D odası` : ''} aria-hidden={index !== active} width="1600" height="1000" loading="lazy" decoding="async" />)}
      <figcaption><b>{rooms[active][1]}</b><span>{rooms[active][2]}</span></figcaption>
    </figure>
    <div className={styles.roomPicks} role="group" aria-label="3D haritalar">
      {rooms.map(([file, name, text], index) => <button key={file} type="button" aria-pressed={index === active} className={`${index === active ? styles.pickOn : ''} ${site.reveal}`} style={d(index)} onClick={() => setActive(index)}>
        <img src={img(file)} alt="" width="160" height="100" loading="lazy" decoding="async" /><span><b>{name}</b><small>{text}</small></span>
      </button>)}
      <div className={`${styles.cinema} ${site.reveal}`} style={d(3)}>{icons.screen}<span><b>Sinema Salonu</b><small>Ses kanalındaki yayınları dev perdede birlikte izleyin.</small></span></div>
    </div>
  </div>
}

export default function LandingPage() {
  usePageMeta('Duckie: arkadaşların burada, sen de gel', 'Duckie ile arkadaşlarınla sohbet et, sesli konuş, ekranını paylaş ve 3D odalarda buluş. Ücretsiz; tarayıcıda, Windows, macOS, Linux ve Android’de.')
  useParallax()
  const counts = useCounts()
  const { hash } = useLocation()
  // Menüdeki /#bolum bağlantıları başka sayfadan gelince de ilgili bölüme kaydırır
  useEffect(() => {
    if (!hash) return undefined
    const timer = setTimeout(() => document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    return () => clearTimeout(timer)
  }, [hash])
  const countRows = counts ? [['decorations', 'avatar süsü'], ['effects', 'profil efekti'], ['plates', 'isim plakası']].filter(([key]) => counts[key] > 0) : []

  return <SitePage className={styles.page}>
    {/* KARŞILAMA */}
    <section className={styles.hero} aria-labelledby="hero-baslik">
      <div className={styles.glow} aria-hidden="true"><i /><i /><i /></div>
      <div className={`${site.wrap} ${styles.heroGrid}`}>
        <div className={styles.heroCopy}>
          <span className={`${site.eyebrow} ${styles.heroIn}`}>Sohbet · Ses · Yayın · 3D</span>
          <h1 id="hero-baslik" className={styles.heroIn} style={d(1)}>Grubun için<br /><em>tek bir yer.</em></h1>
          <p className={`${site.lead} ${styles.heroIn}`} style={d(2)}>Kanallarda sohbet et, sesli odada buluş, ekranını paylaş, sonra hep birlikte 3D bir kampa geç. Ücretsiz; tarayıcıda, Windows, macOS, Linux ve Android’de.</p>
          <div className={`${styles.heroActions} ${styles.heroIn}`} style={d(3)}>
            <Link className={`${site.btn} ${site.primary}`} to="/register">Ücretsiz hesap oluştur {icons.arrow}</Link>
            <a className={`${site.btn} ${site.ghost}`} href={DOWNLOAD_URL} download="Duckie-Setup.exe">{icons.windows}Windows için indir</a>
            <a className={`${site.btn} ${site.ghost}`} href={ANDROID_URL} download="Duckie.apk">{icons.mobile}APK indir</a>
          </div>
          <ul className={`${styles.platforms} ${styles.heroIn}`} style={d(4)} aria-label="İndir">
            <li><a href={DOWNLOAD_URL} download="Duckie-Setup.exe">{icons.windows}Windows</a></li><li><a href={MAC_URL} download="Duckie.dmg">{icons.apple}macOS</a></li><li><a href={LINUX_URL} download="Duckie.AppImage">{icons.linux}Linux</a></li><li><a href={ANDROID_URL} download="Duckie.apk">{icons.mobile}Android</a></li><li>{icons.lock}Şifreli DM</li>
          </ul>
        </div>
        <div className={styles.heroArt} data-parallax="-0.05">
          <div className={styles.heroWindow}>
            <div className={styles.frameBar} aria-hidden="true"><i /><i /><i /><span>Duckie · #genel</span></div>
            <img src={img('sohbet')} alt="Duckie sohbet ekranı: Oyun Gecesi sunucusunun genel kanalı" width="1600" height="1000" fetchpriority="high" decoding="async" />
          </div>
          <img className={styles.heroPhone} src={img('mobil-dm')} alt="Telefonda Duckie direkt mesajları" width="585" height="1266" loading="lazy" decoding="async" />
          <div className={`${styles.chip} ${styles.chipA}`}><span className={styles.chipIcon}>{icons.game}</span><span><b>Mert</b><small>Minecraft oynuyor</small></span></div>
          <div className={`${styles.chip} ${styles.chipB}`}><span className={`${styles.chipIcon} ${styles.green}`}>{icons.lock}</span><span><b>Uçtan uca şifreli</b><small>Sesli kanal · 4 kişi</small></span></div>
        </div>
      </div>
    </section>

    {/* ÖZELLİKLER */}
    <section className={styles.section} id="ozellikler" aria-labelledby="ozellik-baslik">
      <div className={site.wrap}>
        <div className={`${site.sectionHead} ${site.reveal}`}>
          <span className={site.eyebrow}>Özellikler</span>
          <h2 id="ozellik-baslik" className={site.title}>Arkadaşlarınla yaptığın her şey, aynı uygulamada.</h2>
          <p className={site.lead}>Aşağıdaki her görsel gerçek Duckie arayüzünden alındı.</p>
        </div>
        <div className={styles.features}>
          {FEATURES.map(([title, text, icon, file, x0, y0, width], index) => <article key={title} className={`${styles.feature} ${site.reveal}`} style={d(index % 3)}>
            <div className={styles.featureImg} style={crop(x0, y0, width)}><img src={img(file)} alt="" width="1600" height="1000" loading="lazy" decoding="async" /></div>
            <div className={styles.featureText}><span className={styles.featureIcon}>{icons[icon]}</span><h3>{title}</h3><p>{text}</p></div>
          </article>)}
        </div>
      </div>
    </section>

    {/* UYGULAMA TURU */}
    <section className={`${styles.section} ${styles.tinted}`} id="uygulama" aria-labelledby="uygulama-baslik">
      <div className={`${site.wrap} ${styles.split}`}>
        <div className={`${styles.splitCopy} ${site.reveal}`}>
          <span className={site.eyebrow}>Uygulamalar</span>
          <h2 id="uygulama-baslik" className={site.title}>Her cihazda daha da rahat.</h2>
          <p className={site.lead}>Aynı hesap, aynı sohbetler. Telefon ve tablette Android uygulamasıyla bilgisayardaki arkadaşlarınla aynı sesli odada konuşursun. Masaüstü uygulamasında bunlar da var:</p>
          <ul className={styles.ticks}>
            {['Tarayıcı gibi sekmeler: bir sekmede sunucu, diğerinde DM', 'Oynadığın oyunu algılayıp arkadaşlarına gösterme', 'Oyun içi katman ve görev çubuğunda okunmamış rozeti', 'İmzalı, kendiliğinden kurulan güncellemeler'].map(item => <li key={item}>{icons.check}{item}</li>)}
          </ul>
          <div className={styles.rowActions}>
            <a className={`${site.btn} ${site.primary}`} href={DOWNLOAD_URL} download="Duckie-Setup.exe">{icons.download}Windows için indir</a>
            <a className={`${site.btn} ${site.ghost}`} href={MAC_URL} download="Duckie.dmg">{icons.apple}macOS için indir</a>
            <a className={`${site.btn} ${site.ghost}`} href={LINUX_URL} download="Duckie.AppImage">{icons.linux}Linux için indir</a>
            <a className={`${site.btn} ${site.ghost}`} href={ANDROID_URL} download="Duckie.apk">{icons.mobile}Android için indir (APK)</a>
          </div>
          <p className={styles.appNote}>macOS: ilk açılışta Sistem Ayarları › Gizlilik ve Güvenlik › “Yine de Aç” de. Linux: AppImage dosyasını çalıştırılabilir yap ya da Debian/Ubuntu için <a href={LINUX_DEB_URL} download="Duckie.deb">.deb paketini</a> kur.</p>
        </div>
        <div className={site.reveal} style={d(1)}><Tour /></div>
      </div>
    </section>

    {/* 3D ve YENİ NESİL */}
    <section className={styles.section} id="3d" aria-labelledby="uc-boyut-baslik">
      <div className={site.wrap}>
        <div className={`${site.sectionHead} ${site.center} ${site.reveal}`}>
          <span className={site.eyebrow}>3D odalar</span>
          <h2 id="uc-boyut-baslik" className={site.title}>Ses kanalından çık,<br />aynı haritada buluş.</h2>
          <p className={site.lead}>Sesli kanaldaki herkes tek tuşla 3D sohbete geçer. Karakterinle yürü, otur, eşya fırlat, olta at; görevleri birlikte bitirip DuckCoin kazan. Konuşma sesli kanaldaki gibi sürer.</p>
        </div>
        <Rooms />
        <div className={styles.nextGen}>
          <div className={`${styles.nextCopy} ${site.reveal}`}>
            <span className={site.eyebrow}>Yeni Nesil</span>
            <h3>Sohbetin bir hafızası var.</h3>
            <p>Her kanalda kim kiminle konuşuyor haritada gör, geçen haftayı oynat, kararı oylamaya koy, mesajı geleceğe mühürle.</p>
            <ul className={styles.chips}>{['Konuşma haritası', 'Mesaj oynatma', 'Sohbet dalları', 'Karar odaları', 'Bilgi kütüphanesi', 'Zaman kapsülü', 'Konuşma devri', 'Topluluklar arası aktarım'].map(item => <li key={item}>{item}</li>)}</ul>
          </div>
          <div className={site.reveal} style={d(1)} data-parallax="-0.03"><Shot name="harita" alt="Yeni Nesil konuşma haritası: kişiler, bağlantılar ve en yoğun saat" /></div>
        </div>
      </div>
    </section>

    {/* HESAP GÜVENLİĞİ */}
    <section className={`${styles.section} ${styles.tinted}`} id="guvenlik" aria-labelledby="guvenlik-baslik">
      <div className={site.wrap}>
        <div className={`${site.sectionHead} ${site.reveal}`}>
          <span className={site.eyebrow}>Hesap güvenliği</span>
          <h2 id="guvenlik-baslik" className={site.title}>Hesabın senin. Öyle de kalsın.</h2>
          <p className={site.lead}>Girişler cihazına bağlı, DM’ler uçtan uca şifreli. Üstüne bunlar:</p>
        </div>
        <div className={styles.secGrid}>
          <ul className={styles.secList}>
            {SECURITY.map(([icon, title, text], index) => <li key={title} className={site.reveal} style={d(index)}><span className={styles.secIcon}>{icons[icon]}</span><div><b>{title}</b><p>{text}</p></div></li>)}
          </ul>
          <div className={`${styles.secShot} ${site.reveal}`} style={d(2)}>
            <Shot name="guvenlik" alt="Duckie hesap ayarları: passkey, kurtarma kodları, giriş bildirimleri ve son girişler listesi" />
            <Link className={`${site.btn} ${site.ghost}`} to="/guvenlik">Güvenlik merkezini oku {icons.arrow}</Link>
          </div>
        </div>
      </div>
    </section>

    {/* DUCKIE MAIL */}
    <section className={styles.section} id="mail" aria-labelledby="mail-baslik">
      <div className={site.wrap}>
        <div className={`${styles.mail} ${site.reveal}`}>
          <div className={styles.mailCopy}>
            <span className={site.eyebrow}>Duckie Mail</span>
            <h2 id="mail-baslik" className={site.title}>Adın senin. <em>Kutun da.</em></h2>
            <p className={site.lead}><b>@myduckie.me</b> adresini birkaç saniyede al; tarayıcıda ya da telefonundaki posta uygulamasında kullan. Duckie’nin kendi e-postaları da bu adresten gelir.</p>
            <ul className={styles.mailList}>{MAIL_FEATURES.map(item => <li key={item}>{icons.check}{item}</li>)}</ul>
            <div className={styles.rowActions}>
              <a className={`${site.btn} ${site.primary}`} href={MAIL_URL} target="_blank" rel="noopener">{icons.mail}E-posta adresini oluştur</a>
              <span className={styles.domain}>sen<b>@myduckie.me</b></span>
            </div>
            <small className={styles.note}>Duckie Mail ayrı bir hesapla çalışır; Duckie hesabından bağımsızdır.</small>
          </div>
          <div className={styles.mailArt}>
            <Shot name="mail" alt="Duckie Mail kayıt sayfası: myduckie.me adresini al" />
          </div>
        </div>
      </div>
    </section>

    {/* GELİŞTİRİCİLER */}
    <section className={`${styles.section} ${styles.tinted}`} id="gelistiriciler" aria-labelledby="dev-baslik">
      <div className={`${site.wrap} ${styles.split}`}>
        <div className={`${styles.splitCopy} ${site.reveal}`}>
          <span className={site.eyebrow}>Geliştirici merkezi</span>
          <h2 id="dev-baslik" className={site.title}>Kendi botunu yaz.</h2>
          <p className={site.lead}>Duckie Bot API iki parçadan oluşur: olayları canlı dinleyen Socket.IO Gateway bağlantısı ve işlem yapan REST uç noktaları. Resmî <b>duckie.js</b> kütüphanesiyle birkaç satırda başlarsın.</p>
          <ol className={styles.steps}>
            {[['Uygulama oluştur', 'Geliştirici portalında botunu aç, anahtarını al.'], ['Sunucuna ekle', 'Davet bağlantısıyla botu istediğin izinlerle ekle.'], ['Kodla ve çalıştır', 'Olayları dinle, komutlara yanıt ver.']].map(([title, text], index) => <li key={title}><span>{index + 1}</span><div><b>{title}</b><p>{text}</p></div></li>)}
          </ol>
          <div className={styles.rowActions}>
            <Link className={`${site.btn} ${site.primary}`} to="/developer">{icons.bot}Bot geliştirmeye başla</Link>
            <Link className={`${site.btn} ${site.ghost}`} to="/developers">{icons.book}Dokümantasyon</Link>
          </div>
        </div>
        <div className={`${styles.code} ${site.reveal}`} style={d(1)}>
          <div className={styles.frameBar} aria-hidden="true"><i /><i /><i /><span>bot.js</span></div>
          <pre aria-label="duckie.js ile örnek bot kodu"><code>{BOT_EXAMPLE.map(([kind, text], index) => <span key={index} className={styles[`c${kind}`]}>{text}</span>)}</code></pre>
          <ul className={styles.chips}>{DEV_CHIPS.map(item => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>
    </section>

    {/* TOPLULUK */}
    <section className={styles.section} id="topluluk" aria-labelledby="topluluk-baslik">
      <div className={`${site.wrap} ${styles.split} ${styles.splitFlip}`}>
        <div className={`${styles.splitCopy} ${site.reveal}`}>
          <span className={site.eyebrow}>Topluluk</span>
          <h2 id="topluluk-baslik" className={site.title}>Topluluğunu kur, düzenini sen belirle.</h2>
          <p className={site.lead}>Bir oyun ekibi, bir kitap kulübü ya da sınıf arkadaşların. Sunucunu birkaç saniyede aç, davet bağlantını paylaş.</p>
          <div className={styles.community}>
            {COMMUNITY.map(([icon, title, text], index) => <div key={title} className={site.reveal} style={d(index)}><span className={styles.secIcon}>{icons[icon]}</span><b>{title}</b><p>{text}</p></div>)}
          </div>
          {countRows.length > 0 && <p className={styles.counts}>Profilini süslemek için mağazada şu an {countRows.map(([key, label], index) => <span key={key}><b>{counts[key]}</b> {label}{index < countRows.length - 2 ? ', ' : index === countRows.length - 2 ? ' ve ' : ''}</span>)} var.</p>}
          <div className={styles.rowActions}><Link className={`${site.btn} ${site.ghost}`} to="/topluluk-kurallari">Topluluk kuralları {icons.arrow}</Link></div>
        </div>
        <div className={`${styles.stack} ${site.reveal}`} style={d(1)} data-parallax="-0.04">
          <Shot name="etkinlik" alt="Duckie ana sayfası: öne çıkan sunucular ve arkadaşların ne yaptığı" />
          <Shot name="profil" alt="Bir üyenin profil kartı: ortak sunucular ve oynadığı oyun" className={styles.stackTop} />
        </div>
      </div>
    </section>

    {/* SON ÇAĞRI */}
    <section className={styles.final} aria-labelledby="son-baslik">
      <div className={site.wrap}>
        <div className={`${styles.finalCard} ${site.reveal}`}>
          <div className={styles.glow} aria-hidden="true"><i /><i /></div>
          <img className={styles.finalDuck} src="/assets/duckie-logo-256.webp" alt="" width="256" height="256" loading="lazy" decoding="async" />
          <h2 id="son-baslik">Arkadaşların burada.<br /><em>Sen de gel.</em></h2>
          <p className={site.lead}>Hesap açmak ücretsiz ve bir dakika sürer.</p>
          <div className={styles.finalActions}>
            <Link className={`${site.btn} ${site.primary}`} to="/register">Ücretsiz hesap oluştur {icons.arrow}</Link>
            <a className={`${site.btn} ${site.ghost}`} href={DOWNLOAD_URL} download="Duckie-Setup.exe">{icons.download}Windows için indir</a>
          </div>
          <Link className={styles.loginLink} to="/login">Zaten hesabın var mı? <b>Giriş yap</b></Link>
        </div>
      </div>
    </section>
  </SitePage>
}
