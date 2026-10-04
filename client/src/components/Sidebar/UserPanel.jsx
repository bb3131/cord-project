import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import styles from './UserPanel.module.css'

export default function UserPanel() {
  const me = useStore(s => s.me)
  const muted = useStore(s => s.muted)
  const deafened = useStore(s => s.deafened)
  const isSpeaking = useStore(s => s.isSpeaking)
  const toggleMute = useStore(s => s.toggleMute)
  const toggleDeaf = useStore(s => s.toggleDeaf)
  const openProfileModal = useStore(s => s.openProfileModal)
  const logout = useStore(s => s.logout)
  const navigate = useNavigate()

  if (!me) return null

  return (
    <div className={styles.panel}>
      <div className={styles.user} onClick={() => openProfileModal('self')} title="Profilini görüntüle">
        <Avatar user={me} size={32} showStatus speaking={isSpeaking} />
        <div className={styles.info}>
          <div className={styles.displayName}>{me.displayName}</div>
          <div className={styles.username}>#{me.username}</div>
        </div>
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
          onClick={() => navigate('/settings')}
          title="Kullanıcı Ayarları"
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
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
  </svg>
)
