import { useEffect, useState } from 'react'
import Avatar from '../Avatar/Avatar'
import styles from './ProfileModal.module.css'
import { apiUrl } from '../../utils/api'
import { badgeImageUrl } from '../../utils/badgeImage'
import { getAuthToken } from '../../utils/authSession'

const BADGE_LABELS = {
  'duckie-admin': 'Duckie Yönetici',
  'early-supporter': 'Erken Destekçi',
  'duckie-official': 'Duckie Resmî',
  creator: 'İçerik Üreticisi',
  'verified-bot-developer': 'Doğrulanmış Bot Geliştiricisi',
}

let badgeCatalogPromise = null
function loadBadgeCatalog() {
  badgeCatalogPromise ||= fetch(apiUrl('/api/badges'), { cache: 'no-store' })
    .then(response => response.ok ? response.json() : Promise.reject(new Error('Rozet kataloğu alınamadı.')))
    .then(payload => Array.isArray(payload.badges) ? payload.badges : [])
    .catch(error => { badgeCatalogPromise = null; throw error })
  return badgeCatalogPromise
}

// Profil rozetleri: küçük, oval bir kapsül içinde yan yana.
export function ProfileBadges({ badges }) {
  const [catalog, setCatalog] = useState([])
  useEffect(() => {
    let active = true
    loadBadgeCatalog().then(list => { if (active) setCatalog(list) }).catch(() => {})
    return () => { active = false }
  }, [])
  if (!Array.isArray(badges) || !badges.length) return null
  return <div className={styles.badgeStrip} aria-label="Duckie rozetleri">{badges.map(badge => {
    const entry = catalog.find(item => item.id === badge)
    const label = entry?.name || BADGE_LABELS[badge] || 'Duckie rozeti'
    return <img key={badge} src={badgeImageUrl(entry?.image, badge)} alt={label} title={label} loading="lazy" />
  })}</div>
}

// Arkadaş sayısı, ortak arkadaş/sunucu ve katılım tarihi kartı.
export function ProfileStats({ user, isSelf = false }) {
  const [summary, setSummary] = useState(null)
  useEffect(() => {
    const userId = user?.id
    const token = getAuthToken()
    if (!userId || !token || token === 'local-token' || user?.isBot) { setSummary(null); return undefined }
    let active = true
    fetch(apiUrl(`/users/${encodeURIComponent(userId)}/profile-summary`), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (active) setSummary(result) })
      .catch(() => { if (active) setSummary(null) })
    return () => { active = false }
  }, [user?.id, user?.isBot])
  if (!summary || String(summary.userId) !== String(user?.id)) return null
  return <section className={styles.profileStats} aria-label="Profil bilgileri">
    <div className={styles.profileStatRow}>
      <div><b>{summary.friendCount}</b><small>Arkadaş</small></div>
      {!isSelf && <div><b>{summary.mutualFriendCount}</b><small>Ortak arkadaş</small></div>}
      {!isSelf && <div><b>{summary.mutualServerCount}</b><small>Ortak sunucu</small></div>}
      {summary.createdAt && <div><b>{new Date(summary.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}</b><small>Duckie'ye katıldı</small></div>}
    </div>
    {!isSelf && summary.mutualFriends?.length > 0 && <div className={styles.mutualList}><strong>Ortak arkadaşlar</strong><div>{summary.mutualFriends.map(friend => <span key={friend.id} title={friend.displayName || friend.username}><Avatar user={friend} size={26} /></span>)}</div></div>}
    {!isSelf && summary.mutualServers?.length > 0 && <div className={styles.mutualList}><strong>Ortak sunucular</strong><div>{summary.mutualServers.map(server => <span key={server.id} className={styles.mutualServer} title={server.name}>{server.icon ? <img src={server.icon} alt="" /> : server.letter}</span>)}</div></div>}
  </section>
}
