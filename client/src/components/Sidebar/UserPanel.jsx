import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import { Nameplate, useNameplates } from '../CosmeticEffects'
import styles from './UserPanel.module.css'

export default function UserPanel({ rail = false, homeCard = false }) {
  const nameplates = useNameplates()
  const me = useStore(s => s.me)
  const muted = useStore(s => s.muted)
  const deafened = useStore(s => s.deafened)
  const isSpeaking = useStore(s => s.isSpeaking)
  const toggleMute = useStore(s => s.toggleMute)
  const toggleDeaf = useStore(s => s.toggleDeaf)
  const openProfileEditor = useStore(s => s.openProfileEditor)
  const openProfileModal = useStore(s => s.openProfileModal)
  const equippedNameplate = nameplates.some(plate => plate.id === me?.nameplate)

  if (!me) return null

  const actions = <div className={styles.actions}>
    <button type="button" className={`${styles.btn} ${muted ? styles.active : ''}`} onClick={toggleMute} title={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'} aria-label={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'} aria-pressed={muted}>{muted ? <MicOffIcon /> : <MicIcon />}</button>
    <button type="button" className={`${styles.btn} ${deafened ? styles.active : ''}`} onClick={toggleDeaf} title={deafened ? 'Kulaklığı aç' : 'Kulaklığı kapat'} aria-label={deafened ? 'Kulaklığı aç' : 'Kulaklığı kapat'} aria-pressed={deafened}>{deafened ? <HeadphoneOffIcon /> : <HeadphoneIcon />}</button>
    <button type="button" className={styles.btn} onClick={openProfileEditor} title="Profili düzenle" aria-label="Profili düzenle"><SettingsIcon /></button>
  </div>

  // Kenar çubuğundaki kartın tamamı isim plakasıdır; ses düğmeleri kartın içinde değil.
  if (homeCard) return <button data-home-card="true" className={`${styles.homeProfileCard} ${equippedNameplate ? styles.homeProfileCardPlated : ''}`} data-nameplate={equippedNameplate ? 'true' : undefined} type="button" onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); openProfileModal({ userId: me.id, anchor: { left: rect.left, top: rect.top, placement: 'above' } }) }} title="Profili ve çevrimiçi durumunu aç">
    {equippedNameplate && <span className={styles.homeProfileNameplate} aria-hidden="true"><Nameplate nameplate={me.nameplate} wide backgroundOnly label={me.displayName || me.username} /></span>}
    <span className={styles.homeProfileIdentity}><Avatar user={me} size={42} showStatus speaking={isSpeaking} /><span><strong>{me.displayName || me.username}</strong><small>@{me.username}</small></span></span>
  </button>

  if (rail) return <div className={`${styles.panel} ${styles.railPanel}`}>
    <button className={styles.railSettings} type="button" onClick={openProfileEditor} title="Profili düzenle" aria-label="Profili düzenle"><SettingsIcon /></button>
    <div className={styles.railUserWrap}>
      <button className={styles.railUser} type="button" onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); openProfileModal({ userId: me.id, anchor: { left: rect.left, top: rect.top, placement: 'above' } }) }} title="Profili ve çevrimiçi durumunu aç" aria-label="Profili ve çevrimiçi durumunu aç"><Avatar user={me} size={40} showStatus /></button>
    </div>
  </div>

  return (
    <div className={styles.panel}>
      <div className={styles.railUserWrap}>
        <button className={styles.user} type="button" onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); openProfileModal({ userId: me.id, anchor: { left: rect.left, top: rect.top, placement: 'above' } }) }} title="Profilini aç" aria-expanded={false}>
        <Avatar user={me} size={32} showStatus speaking={isSpeaking} />
        <span className={styles.info}>
          <span className={styles.displayName}>{me.displayName}</span>
          <span className={styles.username}>#{me.username}</span>
        </span>
        </button>
      </div>
      <div className={styles.actions}>
        <button
          className={`${styles.btn} ${muted ? styles.active : ''}`}
          onClick={toggleMute}
          title={muted ? 'Sesi Aç' : 'Sesi Kapat'}
        >
          {muted ? <MicOffIcon /> : <MicIcon />}
        </button>
        <button
          className={`${styles.btn} ${deafened ? styles.active : ''}`}
          onClick={toggleDeaf}
          title={deafened ? 'Kulaklığı Aç' : 'Kulaklığı Kapat'}
        >
          {deafened ? <HeadphoneOffIcon /> : <HeadphoneIcon />}
        </button>
        <button
          className={styles.btn}
          onClick={openProfileEditor}
          title="Profili düzenle"
        >
          <SettingsIcon />
        </button>
      </div>
    </div>
  )
}

const MicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/>
  </svg>
)
const MicOffIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.34 3 3 3 .23 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V20c0 .55.45 1 1 1s1-.45 1-1v-2.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/>
  </svg>
)
const HeadphoneIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h1v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-2v8h1c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/>
  </svg>
)
const HeadphoneOffIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h1v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-2v8h1c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/>
  </svg>
)
const SettingsIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" fill="var(--sidebar-bg)" />
    <circle cx="9" cy="17" r="2" fill="var(--sidebar-bg)" />
  </svg>
)
