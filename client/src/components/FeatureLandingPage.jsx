import styles from './FeatureLandingPage.module.css'

export default function FeatureLandingPage({ eyebrow, title, description, icon }) {
  return <main className={styles.page}>
    <div className={styles.glow} aria-hidden="true" />
    <section className={styles.card}>
      <div className={styles.brand}><img src="/assets/duckie-logo.png" alt="" /></div>
      <div className={styles.art} aria-hidden="true"><span>{icon}</span><i /><i /><i /></div>
      <p className={styles.eyebrow}>{eyebrow}</p>
      <h1>{title}</h1>
      <p className={styles.description}>{description}</p>
      <div className={styles.status}><span />Bu alan üzerinde çalışıyoruz</div>
    </section>
  </main>
}
