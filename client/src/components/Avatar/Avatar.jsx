import styles from './Avatar.module.css'
import { useEffect, useState } from 'react'
import { loadProfileMedia } from '../../utils/profileMediaStorage'
import { AvatarDecoration } from '../CosmeticEffects'
import { resolveProfileMediaUrl } from '../../utils/profileMediaUrl'

export default function Avatar({ user, size = 40, showStatus = false, speaking = false, loading = 'lazy' }) {
  const [failedUrls, setFailedUrls] = useState(() => new Set())
  const [storedAvatar, setStoredAvatar] = useState('')
  const [loadStoredAvatar, setLoadStoredAvatar] = useState(false)
  const name = user?.displayName || user?.username || '?'
  const presence = user?.status || 'offline'
  const remoteAvatar = resolveProfileMediaUrl(user?.avatar)
  useEffect(() => {
    setFailedUrls(new Set())
    setLoadStoredAvatar(false)
  }, [user?.avatar, user?.avatarMediaKey])
  useEffect(() => {
    let active = true
    let objectUrl = ''
    setStoredAvatar('')
    // Remote profile images are the normal path. Only consult IndexedDB when
    // there is no remote URL or that URL failed, avoiding a storage read for
    // every avatar rendered in member and DM lists.
    if (user?.avatarMediaKey && (!remoteAvatar || loadStoredAvatar)) {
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
  }, [user?.avatar, user?.avatarMediaKey, remoteAvatar, loadStoredAvatar])
  const avatar = remoteAvatar && !failedUrls.has(remoteAvatar)
    ? remoteAvatar
    : storedAvatar && !failedUrls.has(storedAvatar)
      ? storedAvatar
      : ''
  const mediaType = user?.avatarMediaType || ''
  const failCurrentAvatar = event => {
    const failed = event.currentTarget.currentSrc || event.currentTarget.src || avatar
    setFailedUrls(previous => new Set(previous).add(failed))
    if (user?.avatarMediaKey) setLoadStoredAvatar(true)
  }
  return (
    <span className={`${styles.wrap} ${speaking ? styles.speaking : ''}`} style={{ width: size, height: size }}>
      <span className={styles.avatar} style={{ background: user?.avatarColor || '#5865f2', fontSize: Math.max(12, size * 0.42) }}>
        {avatar && mediaType.startsWith('video/')
          ? <video src={avatar} autoPlay muted loop playsInline aria-hidden="true" onError={failCurrentAvatar} />
          : avatar ? <img src={avatar} alt="" loading={loading} decoding="async" fetchpriority={loading === 'eager' ? 'high' : 'auto'} onError={failCurrentAvatar} /> : name[0]?.toUpperCase()}
      </span>
      {user?.avatarDecoration && <AvatarDecoration effect={user.avatarDecoration} />}
      {showStatus && <span className={`${styles.status} ${styles[`status_${presence}`] || styles.status_offline}`} />}
    </span>
  )
}
