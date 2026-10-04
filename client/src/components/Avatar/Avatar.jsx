import styles from './Avatar.module.css'
import { useEffect, useState } from 'react'
import { loadProfileMedia } from '../../utils/profileMediaStorage'

export default function Avatar({ user, size = 40, showStatus = false, speaking = false }) {
  const [imageFailed, setImageFailed] = useState(false)
  const [storedAvatar, setStoredAvatar] = useState('')
  const name = user?.displayName || user?.username || '?'
  useEffect(() => setImageFailed(false), [user?.avatar])
  useEffect(() => {
    let active = true
    let objectUrl = ''
    setStoredAvatar('')
    if (!user?.avatar && user?.avatarMediaKey) {
      loadProfileMedia(user.avatarMediaKey).then(blob => {
        if (active && blob) {
          objectUrl = URL.createObjectURL(blob)
          setStoredAvatar(objectUrl)
        }
      }).catch(() => {})
    }
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [user?.avatar, user?.avatarMediaKey])
  const avatar = user?.avatar || storedAvatar
  return (
    <span className={`${styles.wrap} ${speaking ? styles.speaking : ''}`} style={{ width: size, height: size }}>
      <span className={styles.avatar} style={{ background: user?.avatarColor || '#5865f2', fontSize: Math.max(12, size * 0.42) }}>
        {avatar && !imageFailed && user.avatarMediaType?.startsWith('video/')
          ? <video src={avatar} autoPlay muted loop playsInline aria-hidden="true" />
          : avatar && !imageFailed ? <img src={avatar} alt="" onError={() => setImageFailed(true)} /> : name[0]?.toUpperCase()}
      </span>
      {showStatus && <span className={`${styles.status} ${styles[`status_${user?.status || 'online'}`] || ''}`} />}
    </span>
  )
}
