import styles from './ProfileThemePicker.module.css'

export default function ProfileThemePicker({ theme, onChange }) {
  const update = (key, value) => onChange({ ...theme, id: 'custom', label: 'Özel', [key]: value, accent: theme.accent || value })
  return <div className={styles.picker}>
    <div className={styles.labelRow}><span>Özel profil rengi</span><span>Başlangıç · Bitiş</span></div>
    <div className={styles.colorField} style={{ '--color-a': theme.primary, '--color-b': theme.secondary }}>
      <label className={`${styles.marker} ${styles.markerTop}`} title="Başlangıç rengini seç"><input aria-label="Başlangıç rengini seç" type="color" value={theme.primary} onChange={event => update('primary', event.target.value)} /></label>
      <label className={`${styles.marker} ${styles.markerBottom}`} title="Bitiş rengini seç"><input aria-label="Bitiş rengini seç" type="color" value={theme.secondary} onChange={event => update('secondary', event.target.value)} /></label>
    </div>
    <div className={styles.preview} style={{ background: `linear-gradient(135deg,${theme.primary},${theme.secondary})` }} />
  </div>
}
