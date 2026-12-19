import { Link } from 'react-router-dom'
import styles from './Auth.module.css'

// Giriş ve kayıt sayfalarının ortak çerçevesi: solda Duckie tanıtımı, sağda form kartı.
// Sohbet balonları örnek içeriktir, gerçek kişiler değildir.
const bubbles = [
  ['Mert', '#ff7a59', 'Akşam 9 gibi ses odasına geliyor musunuz?'],
  ['Elif', '#5ec8ff', 'Ekranı paylaşıyorum, şuna bakın'],
  ['Deniz', '#b6e35a', 'Sinema salonunu açtım, film başlıyor'],
  ['Ada', '#f5b82e', 'Bu DM kilitli, rahat yaz'],
]
const Icon = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const points = [
  ['M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4', 'Uçtan uca şifreli DM'],
  ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3', 'Sesli arama ve ekran paylaşımı'],
  ['M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', '3D odalar'],
]

export default function AuthShell({ children, mode }) {
  return <main className={styles.page}>
    <div className={styles.bg} aria-hidden="true"><i className={styles.glowA} /><i className={styles.glowB} /></div>
    <aside className={styles.side}>
      <Link className={styles.brand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>Duckie</span></Link>
      <div className={styles.sideCopy}>
        <h2>{mode === 'register' ? <>Grubun seni<br /><em>bekliyor.</em></> : <>Kaldığın yerden<br /><em>devam et.</em></>}</h2>
        <p>Sohbet, sesli arama, ekran paylaşımı ve 3D odalar tek yerde.</p>
        <ul className={styles.points}>{points.map(([d, text]) => <li key={text}><Icon d={d} />{text}</li>)}</ul>
      </div>
      <div className={styles.chat} aria-hidden="true">
        {bubbles.map(([name, color, text], index) => <div key={name} className={styles.bubble} style={{ '--i': index }}>
          <span className={styles.avatar} style={{ background: color }}>{name[0]}</span>
          <div><b style={{ color }}>{name}</b><p>{text}</p></div>
        </div>)}
      </div>
    </aside>
    <section className={styles.formSide}>
      <Link className={styles.mobileBrand} to="/"><img src="/assets/duckie-logo.png" alt="" /><span>Duckie</span></Link>
      {children}
    </section>
  </main>
}
