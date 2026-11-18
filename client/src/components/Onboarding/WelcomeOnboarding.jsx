import { useEffect, useState } from 'react'
import useStore from '../../store/useStore'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import styles from './WelcomeOnboarding.module.css'

// Yeni hesap karşılaması: film/dizi ve sanatçı seçimi, ardından Duckie tanıtımı.
const PENDING_KEY = id => `duckie:welcome-pending:${id}`
export const markWelcomePending = userId => { try { if (userId) localStorage.setItem(PENDING_KEY(userId), '1') } catch {} }
const clearWelcomePending = userId => { try { localStorage.removeItem(PENDING_KEY(userId)) } catch {} }
export const isWelcomePending = userId => { try { return Boolean(userId) && localStorage.getItem(PENDING_KEY(userId)) === '1' } catch { return false } }

const MOVIES = [
  ['invincible', 'Invincible'], ['iron-man', 'Iron Man'], ['moon-knight', 'Moon Knight'], ['spider-man', 'Spider Man'],
  ['uykucu', 'Uykucu'], ['fight-club', 'Fight Club'], ['smile', 'Smile'],
].map(([id, name]) => ({ id, name, image: `/assets/interests/movies/${id}.png` }))
const ARTISTS = [
  ['uzi', 'UZI'], ['blok3', 'BLOK3'], ['lvbl-c5', 'LVBL C5'], ['killoki', 'KILLOKI'],
  ['wegh', 'Wegh'], ['keskin', 'Keskin'], ['rihenna', 'Rihenna'], ['madonna', 'Madonna'],
].map(([id, name]) => ({ id, name, image: `/assets/interests/artists/${id}.png` }))
const SLIDES = [
  { eyebrow: 'ARKADAŞLARIN', title: 'Sohbet edeceğin kişileri bul.', copy: 'Kullanıcı adıyla ara, arkadaşlık isteği gönder. Gelen istekleri yönet ve arkadaşlarınla özel mesajlara geç.', tags: ['Kullanıcı adıyla ara', 'İstekleri yönet', 'Özel mesaj'] },
  { eyebrow: 'ÖZEL SOHBETLER', title: 'Sohbetini istediğin gibi sürdür.', copy: 'Özel mesajlarda yazı, fotoğraf ve video paylaş. Kendi mesajlarını düzenleyebilir veya silebilirsin.', tags: ['Yazı ve medya', 'Dosya paylaşımı', 'Düzenle veya sil'] },
  { eyebrow: 'SUNUCULAR', title: 'Topluluğunu birlikte kur.', copy: 'Sunucu oluştur veya davet bağlantısıyla katıl. Metin ve ses kanalları aç; yöneticisi olduğun sunucularda rollerle izinleri düzenle.', tags: ['Davet bağlantısı', 'Metin ve ses kanalları', 'Roller ve izinler'] },
  { eyebrow: 'SES', title: 'Sesli sohbete katıl.', copy: 'Sunucuların ses kanallarında konuş veya arkadaşını bire bir sesli ara. Ses kanalına ya da aramaya bağlandıktan sonra ekranını paylaşabilirsin.', tags: ['Ses kanalı', 'Bire bir sesli arama', 'Mikrofon ve ses kontrolleri'], note: 'Ekran paylaşımı tarayıcı desteğine ve verdiğin ekran iznine bağlıdır.' },
  { eyebrow: 'KEŞFET', title: 'Yeni topluluklar bul.', copy: 'Keşfet bölümünde herkese açık sunuculara göz at, çevrimiçi üyeleri ve sunucu etiketlerini gör, tek tıkla katıl.', tags: ['Herkese açık sunucular', 'Sunucu etiketleri', 'Tek tıkla katıl'] },
  { eyebrow: 'PROFİLİN', title: 'Profilini kendine göre düzenle.', copy: 'Görünen adını ve hakkında yazını güncelle; profil fotoğrafı, banner ve isim plakası ekle.', tags: ['Görünen ad ve hakkında', 'Profil fotoğrafı ve banner', 'İsim plakası'] },
  { eyebrow: 'AYARLAR VE GİZLİLİK', title: 'Duckie’yi ve hesabını yönet.', copy: 'Tema ve arayüz dilini seç, ses aygıtlarını düzenle. Kullanıcıları engelle ve hesaplar arasında geçiş yap.', tags: ['Tema, dil ve ses', 'Engelleme', 'Hesap değiştirme'] },
]

export default function WelcomeOnboarding({ includeIntro = true, onClose }) {
  const me = useStore(state => state.me)
  const updateMe = useStore(state => state.updateMe)
  const [section, setSection] = useState(0)
  const [slide, setSlide] = useState(0)
  const [movies, setMovies] = useState([])
  const [music, setMusic] = useState([])
  const [transition, setTransition] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [finished, setFinished] = useState(false)

  useEffect(() => {
    if (!transition) return undefined
    const timer = window.setTimeout(() => { setTransition(null); setSection(value => value + 1) }, 1100)
    return () => window.clearTimeout(timer)
  }, [transition])

  const close = () => { clearWelcomePending(me?.id); onClose?.() }
  const stepCount = includeIntro ? 3 : 2
  const isSelection = section < 2
  const items = section === 0 ? MOVIES : ARTISTS
  const selected = section === 0 ? movies : music
  const setSelected = section === 0 ? setMovies : setMusic
  const toggle = id => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= 3 ? current : [...current, id])
  const forward = () => {
    const names = items.filter(item => selected.includes(item.id)).map(item => item.name)
    setTransition({ title: names.length ? 'Seçimin onaylandı' : 'Adım tamamlandı', detail: names.length ? names.join(' · ') : 'İstersen bu adımı daha sonra geçebilirsin.' })
  }
  const save = async () => {
    if (saving) return
    setSaving(true); setError('')
    try {
      if (movies.length || music.length) {
        const response = await fetch(apiUrl('/users/@me/onboarding-choices'), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` }, body: JSON.stringify({ movies, music }) })
        const result = await response.json().catch(() => ({}))
        if (!response.ok && response.status !== 409) throw new Error(result.message || 'Seçimlerin kaydedilemedi.')
        if (result.onboardingChoices) updateMe({ onboardingChoices: result.onboardingChoices })
      }
      setFinished(true)
      window.setTimeout(close, 1250)
    } catch (reason) {
      setError(reason.message || 'Bağlantını kontrol edip yeniden deneyebilirsin.')
    } finally { setSaving(false) }
  }
  const progress = <div className={styles.progress} aria-label={`${stepCount} adımdan ${Math.min(section + 1, stepCount)}. adım`}>{Array.from({ length: stepCount }, (_, index) => <span key={index} className={section >= index ? styles.done : ''} />)}<small>{Math.min(section + 1, stepCount)} / {stepCount}</small></div>
  const top = <div className={styles.topline}><span className={styles.brand}>Duckie<span>.</span></span>{progress}<button type="button" className={styles.skip} onClick={close}>Atla</button></div>

  let content
  if (finished) {
    content = <main className={`${styles.screen} ${styles.final}`}><div className={styles.mark} aria-hidden="true">✓</div><p className={styles.kicker}>DUCKIE’YE HOŞ GELDİN</p><h1>Her şey hazır.</h1><p>Şimdi arkadaşlarınla güzel anlar biriktirmeye başlayabilirsin.</p><div className={styles.orbit} aria-hidden="true"><i /><i /><i /></div></main>
  } else if (transition) {
    content = <main className={`${styles.screen} ${styles.transition}`}><div className={styles.glow} /><div className={styles.mark} aria-hidden="true">✓</div><p className={styles.kicker}>KARŞILAMA</p><h1>{transition.title}</h1><p>{transition.detail}</p></main>
  } else if (isSelection) {
    content = <main className={styles.screen}>{top}<section className={styles.select}>
      <div className={styles.heading}><p className={styles.kicker}>{section === 0 ? 'KÜÇÜK BİR SEÇİM' : 'KULAKLIKLAR HAZIR MI?'}</p><h1>{section === 0 ? 'Sana biraz ilham verelim' : 'Müzik zevkini keşfedelim'}</h1><p>{section === 0 ? 'Sevdiğin film ve dizilerden en fazla 3 tanesini seç.' : 'Sevdiğin sanatçılardan en fazla 3 tanesini seç.'}</p></div>
      <div className={styles.count} aria-live="polite"><span><b>{selected.length}</b> / 3 seçildi</span><small>{selected.length === 3 ? 'En fazla 3 favori seçildi.' : selected.length ? `${3 - selected.length} seçim hakkın kaldı.` : 'İstersen bu adımı atlayabilirsin.'}</small></div>
      <div className={styles.grid}>{items.map(item => {
        const on = selected.includes(item.id)
        return <button key={item.id} type="button" className={`${styles.choice} ${on ? styles.selected : ''}`} aria-pressed={on} disabled={!on && selected.length >= 3} onClick={() => toggle(item.id)}>
          <img src={item.image} alt="" loading="lazy" /><span>{item.name}</span>{on && <i aria-hidden="true">✓</i>}
        </button>
      })}</div>
      <div className={styles.tray}>{selected.length ? <><span>Seçtiklerin</span>{items.filter(item => selected.includes(item.id)).map(item => <button key={item.id} type="button" onClick={() => toggle(item.id)} aria-label={`${item.name} seçimini kaldır`}>{item.name}<i aria-hidden="true">×</i></button>)}</> : <span>Seçtiklerin burada görünecek</span>}</div>
      <div className={styles.actions}>{section > 0 && <button type="button" className={styles.secondary} onClick={() => setSection(value => value - 1)}>Geri</button>}<button type="button" className={styles.primary} onClick={section === 1 && !includeIntro ? save : forward} disabled={saving}>{section === 1 && !includeIntro ? (saving ? 'Kaydediliyor…' : 'Seçimleri kaydet') : 'Devam'}</button></div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section></main>
  } else {
    const current = SLIDES[slide]
    const last = slide === SLIDES.length - 1
    content = <main className={styles.screen}>{top}<section className={styles.intro}>
      <p className={styles.kicker}>{current.eyebrow}</p><h1>{current.title}</h1><p>{current.copy}</p>
      <ul className={styles.features}>{current.tags.map((tag, index) => <li key={tag}><span>{index + 1}</span>{tag}</li>)}</ul>
      {current.note && <p className={styles.note}>{current.note}</p>}
      <div className={styles.dots} aria-label="Tanıtım slaytları">{SLIDES.map((item, index) => <button key={item.eyebrow} type="button" className={index === slide ? styles.dotActive : ''} aria-label={`${index + 1}. slayt`} onClick={() => setSlide(index)} />)}</div>
      <div className={styles.actions}>{slide > 0 && <button type="button" className={styles.secondary} onClick={() => setSlide(value => value - 1)}>Geri</button>}<button type="button" className={styles.primary} onClick={() => last ? save() : setSlide(value => value + 1)} disabled={saving}>{last ? (saving ? 'Kaydediliyor…' : 'Başla') : 'Sonraki'}</button></div>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section></main>
  }
  return <div className={styles.layer} role="dialog" aria-modal="true" aria-label="Duckie karşılama">{content}</div>
}
