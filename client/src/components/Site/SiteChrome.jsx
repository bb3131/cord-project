import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import site from './Site.module.css'

export const DOWNLOAD_URL = '/downloads/Duckie-Setup.exe'
export const ANDROID_URL = '/downloads/Duckie.apk'
export const MAC_URL = '/downloads/Duckie.dmg'
export const LINUX_URL = '/downloads/Duckie.AppImage'
export const LINUX_DEB_URL = '/downloads/Duckie.deb'
export const MAIL_URL = 'https://myduckie.me'
export const LOGO = '/assets/duckie-logo-128.webp'

const Svg = ({ children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
// Sitede kullanılan tüm ikonlar tek yerde (emoji yerine SVG)
export const icons = {
  arrow: <Svg><path d="M5 12h14m-5-5 5 5-5 5" /></Svg>,
  download: <Svg><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></Svg>,
  menu: <Svg><path d="M4 7h16M4 12h16M4 17h16" /></Svg>,
  close: <Svg><path d="m6 6 12 12M18 6 6 18" /></Svg>,
  chat: <Svg><path d="M5 18.5V6.8A1.8 1.8 0 0 1 6.8 5h10.4A1.8 1.8 0 0 1 19 6.8v7.4a1.8 1.8 0 0 1-1.8 1.8H8.5z" /><path d="M9 9.5h6M9 12.5h4" /></Svg>,
  hash: <Svg><path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16" /></Svg>,
  dm: <Svg><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 6.5h4.5v6H18l-2 2z" /></Svg>,
  file: <Svg><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z" /><path d="M14 3.5V8h4M9.5 13l2 2 3.5-4" /></Svg>,
  mic: <Svg><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></Svg>,
  phone: <Svg><path d="M5 4h3.5l1.6 4-2.2 1.4a11 11 0 0 0 6.7 6.7l1.4-2.2 4 1.6V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z" /></Svg>,
  screen: <Svg><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Svg>,
  play: <Svg><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5.5 3.5-5.5 3.5z" /></Svg>,
  cube: <Svg><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></Svg>,
  party: <Svg><path d="M4 20 9 7l8 8z" /><path d="M14 4v2M19 9h2M17.5 5.5 16 7M12.5 11 15 8.5" /></Svg>,
  game: <Svg><path d="M7 9h10a4 4 0 0 1 3.9 4.9l-.6 2.7a2 2 0 0 1-3.5.8L15.5 15h-7l-1.3 2.4a2 2 0 0 1-3.5-.8l-.6-2.7A4 4 0 0 1 7 9z" /><path d="M8 11.5v3M6.5 13h3M15.5 12h.01M17.5 14h.01" /></Svg>,
  status: <Svg><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" fill="currentColor" /></Svg>,
  lock: <Svg><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>,
  key: <Svg><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8m-3 3 2 2m-4 0 1.5 1.5" /></Svg>,
  bell: <Svg><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5h4" /></Svg>,
  logout: <Svg><path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" /><path d="M10 8l-4 4 4 4M6 12h9" /></Svg>,
  radar: <Svg><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12 18 6" /></Svg>,
  refresh: <Svg><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v3h3M4 13a8 8 0 0 0 14.6 4.5M20 20v-3h-3" /></Svg>,
  list: <Svg><path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" /></Svg>,
  devices: <Svg><rect x="2.5" y="5" width="13" height="10" rx="1.5" /><path d="M6 19h6M9 15v4" /><rect x="17" y="8" width="4.5" height="11" rx="1.2" /></Svg>,
  mail: <Svg><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></Svg>,
  code: <Svg><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></Svg>,
  bolt: <Svg><path d="M13 3 5 13.5h6L10 21l9-11h-6z" /></Svg>,
  bot: <Svg><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16h5" /></Svg>,
  book: <Svg><path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></Svg>,
  users: <Svg><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 5.5a3.5 3.5 0 0 1 0 6.5M18.5 20a6.5 6.5 0 0 0-2.5-5.1" /></Svg>,
  apple: <Svg><path d="M16.5 12.6c0-2.2 1.8-3.2 1.9-3.3-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.6.8-3.3.8-.7 0-1.7-.8-2.8-.8-1.5 0-2.8.9-3.6 2.2-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.6 2.2 2.7 2.1 1.1 0 1.5-.7 2.8-.7s1.7.7 2.8.7c1.2 0 1.9-1 2.6-2.1.8-1.2 1.2-2.3 1.2-2.4-.1 0-2.2-.9-2.2-3.4zM14.4 5.9c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.6.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2z" /></Svg>,
  linux: <Svg><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3M13 15h4" /></Svg>,
  mobile: <Svg><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></Svg>,
  windows: <Svg><path d="M4 5.5 11 4.5v7H4zM13 4.2 20 3v8.5h-7zM4 13h7v7l-7-1zM13 13h7v8l-7-1.2z" /></Svg>,
  browser: <Svg><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M7 6.5h.01M10 6.5h.01" /></Svg>,
  shield: <Svg><path d="M12 3 5 6v5.5c0 4.4 3 8.2 7 9.5 4-1.3 7-5.1 7-9.5V6z" /><path d="m9 12 2 2 4-4" /></Svg>,
  check: <Svg><path d="m5 12 4 4 10-10" /></Svg>,
  sparkle: <Svg><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></Svg>,
  map: <Svg><circle cx="6" cy="7" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="12" cy="17" r="2.5" /><path d="M8.3 8 10.8 15M15.8 7.3l-2.6 7.6M8.5 6.8l7-.6" /></Svg>,
}

// Öğeler görünür alana girince bir kez ortaya çıkar. Azaltılmış hareket tercihinde CSS hemen gösterir.
export function useReveal() {
  useEffect(() => {
    // React className yazınca sınıf silinir; data özniteliği kalıcıdır
    const nodes = [...document.querySelectorAll(`.${site.reveal}:not([data-shown])`)]
    if (!('IntersectionObserver' in window)) { nodes.forEach(node => { node.dataset.shown = "" }); return undefined }
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return
      entry.target.dataset.shown = ""
      observer.unobserve(entry.target)
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.12 })
    nodes.forEach(node => observer.observe(node))
    return () => observer.disconnect()
  })
}

// Sayfa başlığı ve açıklaması (arama motorları ve paylaşım önizlemesi için)
export function usePageMeta(title, description) {
  useEffect(() => {
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', title)
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', description)
  }, [title, description])
}

const NAV = [['/#ozellikler', 'Özellikler'], ['/#3d', '3D odalar'], ['/guvenlik', 'Güvenlik'], ['/#mail', 'Duckie Mail'], ['/developers', 'Geliştiriciler']]

// Tek indirme butonu: tıklayınca tüm platformların listelendiği küçük menü açılır
const DOWNLOADS = [
  { id: 'windows', label: 'Windows', detail: 'Windows 10 ve 11 · .exe', href: DOWNLOAD_URL, file: 'Duckie-Setup.exe', icon: 'windows' },
  { id: 'mac', label: 'macOS', detail: 'Intel ve Apple Silicon · .dmg', href: MAC_URL, file: 'Duckie.dmg', icon: 'apple' },
  { id: 'linux', label: 'Linux', detail: 'Tüm dağıtımlar · AppImage', href: LINUX_URL, file: 'Duckie.AppImage', icon: 'linux' },
  { id: 'deb', label: 'Linux (Debian, Ubuntu)', detail: '.deb paketi', href: LINUX_DEB_URL, file: 'Duckie.deb', icon: 'linux' },
  { id: 'android', label: 'Android', detail: 'Telefon ve tablet · APK', href: ANDROID_URL, file: 'Duckie.apk', icon: 'mobile' },
]
const detectPlatform = () => {
  if (typeof navigator === 'undefined') return ''
  const agent = navigator.userAgent || ''
  if (/Android/i.test(agent)) return 'android'
  if (/Mac OS X|Macintosh/i.test(agent) && !/iPhone|iPad/i.test(agent)) return 'mac'
  if (/Windows/i.test(agent)) return 'windows'
  if (/Linux|X11/i.test(agent)) return 'linux'
  return ''
}

export function DownloadMenu({ variant = 'ghost', label = 'İndir', align = 'left', up = false }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const button = useRef(null)
  const current = detectPlatform()
  useEffect(() => {
    if (!open) return undefined
    const onPointer = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const onKey = event => { if (event.key === 'Escape') { setOpen(false); button.current?.focus() } }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    // Menü ekrana sığmıyorsa (sabit başlığın altı dahil) görünür olacak kadar kaydırılır
    const panel = root.current?.querySelector('[role="menu"]')
    panel?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    panel?.querySelector('a')?.focus({ preventScroll: true })
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div className={site.dlMenu} ref={root}>
      <button ref={button} type="button" className={`${site.btn} ${site[variant]}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {icons.download}{label}<svg className={site.dlChevron} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className={`${site.dlPanel} ${align === 'center' ? site.dlCenter : ''} ${up ? site.dlUp : ''}`} role="menu" aria-label="İndirme seçenekleri">
          {DOWNLOADS.map(item => (
            <a key={item.id} role="menuitem" className={site.dlItem} href={item.href} download={item.file} onClick={() => setOpen(false)}>
              <span className={site.dlIcon}>{icons[item.icon]}</span>
              <span className={site.dlText}><b>{item.label}</b><small>{item.detail}</small></span>
              {item.id === current && <em className={site.dlTag}>Bu cihaz</em>}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

export function SiteHeader() {
  const location = useLocation()
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const headerRef = useRef(null)
  useEffect(() => {
    // Sayfa ya pencereyle ya da kendi kaydırma kutusuyla kayar; ikisini de dinle
    const scroller = headerRef.current?.closest('[data-site-scroll]')
    const read = () => setScrolled((scroller ? scroller.scrollTop : window.scrollY) > 12)
    read()
    const target = scroller || window
    target.addEventListener('scroll', read, { passive: true })
    return () => target.removeEventListener('scroll', read)
  }, [])
  useEffect(() => { setOpen(false) }, [location.pathname, location.hash])
  useEffect(() => {
    if (!open) return undefined
    const onKey = event => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const current = path => (path === location.pathname ? 'page' : undefined)
  return <header ref={headerRef} className={`${site.header} ${scrolled ? site.scrolled : ''} ${open ? site.open : ''}`}>
    <div className={site.bar}>
      <Link className={site.brand} to="/" aria-label="Duckie ana sayfa"><img src={LOGO} alt="" width="32" height="32" /><span>Duckie</span></Link>
      <nav className={site.nav} aria-label="Ana menü">{NAV.map(([to, label]) => <Link key={to} to={to} aria-current={current(to)}>{label}</Link>)}</nav>
      <div className={site.actions}>
        <Link className={`${site.btn} ${site.ghost} ${site.small} ${site.hideMobile}`} to="/login">Giriş yap</Link>
        <Link className={`${site.btn} ${site.primary} ${site.small} ${site.hideMobile}`} to="/register">Hesap aç</Link>
        <button type="button" className={site.burger} aria-expanded={open} aria-controls="site-drawer" aria-label={open ? 'Menüyü kapat' : 'Menüyü aç'} onClick={() => setOpen(value => !value)}>{open ? icons.close : icons.menu}</button>
      </div>
    </div>
    <nav id="site-drawer" className={site.drawer} aria-label="Mobil menü" hidden={!open}>
      {NAV.map(([to, label]) => <Link key={to} to={to} aria-current={current(to)}>{label}</Link>)}
      <Link to="/destek">Destek</Link>
      <div className={site.drawerActions}>
        <Link className={`${site.btn} ${site.ghost}`} to="/login">Giriş yap</Link>
        <Link className={`${site.btn} ${site.primary}`} to="/register">Hesap aç</Link>
      </div>
    </nav>
  </header>
}

export function SiteFooter() {
  return <footer className={site.footer}>
    <div className={`${site.wrap} ${site.footGrid}`}>
      <div className={site.footAbout}>
        <Link className={site.brand} to="/"><img src={LOGO} alt="" width="32" height="32" loading="lazy" /><span>Duckie</span></Link>
        <p>Arkadaşların ve toplulukların için sohbet, sesli arama, yayın ve 3D odalar. Türkiye'de geliştiriliyor.</p>
      </div>
      <div className={site.footCol}><b>Duckie</b><Link to="/hakkimizda">Hakkımızda</Link><Link to="/topluluk-kurallari">Topluluk kuralları</Link><Link to="/destek">Destek</Link></div>
      <div className={site.footCol}><b>Uygulama</b><a href={DOWNLOAD_URL} download="Duckie-Setup.exe">Windows için indir</a><a href={MAC_URL} download="Duckie.dmg">macOS için indir</a><a href={LINUX_URL} download="Duckie.AppImage">Linux için indir</a><a href={ANDROID_URL} download="Duckie.apk">Android için indir</a><Link to="/login">Tarayıcıda aç</Link><a href={MAIL_URL} target="_blank" rel="noopener">Duckie Mail</a></div>
      <div className={site.footCol}><b>Güven</b><Link to="/guvenlik">Güvenlik merkezi</Link><Link to="/gizlilik">Gizlilik politikası</Link><Link to="/kullanim-sartlari">Kullanım şartları</Link></div>
      <div className={site.footCol}><b>Geliştiriciler</b><Link to="/developers">Geliştirici merkezi</Link><Link to="/developer">Bot oluştur</Link><a href="mailto:destek@duckie.com.tr">destek@duckie.com.tr</a></div>
    </div>
    <div className={`${site.wrap} ${site.footBottom}`}><span>© {new Date().getFullYear()} Duckie</span><span>duckie.com.tr · myduckie.me</span></div>
  </footer>
}

// Ortak sayfa iskeleti: atlama bağlantısı, üst menü, içerik, alt bilgi
export function SitePage({ children, className = '' }) {
  useReveal()
  return <div className={`${site.site} ${className}`} data-public-page="true">
    <a className={site.skip} href="#icerik">İçeriğe geç</a>
    <SiteHeader />
    <main id="icerik">{children}</main>
    <SiteFooter />
  </div>
}

export { site }
