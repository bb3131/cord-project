import { useEffect, useState } from 'react'
import { getAuthToken } from '../../utils/authSession'
import { connectionRequest, joinFriendGame, ProviderMark } from './GameConnections'
import styles from './GameConnections.module.css'

// Profil kartında bağlı hesaplar; arkadaşlar için "Katıl" düğmesi.
export default function ProfileConnections({ userId, isBot = false }) {
  const [connections, setConnections] = useState([])
  const [joining, setJoining] = useState('')
  useEffect(() => {
    setConnections([])
    const token = getAuthToken()
    if (!userId || isBot || !token || token === 'local-token') return undefined
    let active = true
    connectionRequest(`/api/users/${encodeURIComponent(userId)}/connections`).then(result => { if (active) setConnections(result.connections || []) }).catch(() => {})
    return () => { active = false }
  }, [userId, isBot])
  if (!connections.length) return null
  const join = async provider => { setJoining(provider); await joinFriendGame(userId, provider); setJoining('') }
  return <div className={styles.profileList}>
    <h4>Bağlantılar</h4>
    {connections.map(connection => <div key={connection.provider} className={styles.profileItem}>
      <ProviderMark provider={connection.provider} small />
      <div>
        <strong>{connection.url ? <a href={connection.url} target="_blank" rel="noreferrer">{connection.name}</a> : connection.name}</strong>
        <small>{connection.label}{connection.verified ? ' · Doğrulandı' : ''}</small>
      </div>
      {connection.canJoin && <button type="button" className={styles.buttonPrimary} disabled={joining === connection.provider} onClick={() => join(connection.provider)}>Katıl</button>}
    </div>)}
  </div>
}
