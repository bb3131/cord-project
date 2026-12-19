import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import { findGuildInvite, joinGuildInvite } from '../utils/guildInvites'
import styles from './ServerInviteEmbed.module.css'

export default function ServerInviteEmbed({ code }) {
  const [server, setServer] = useState(null)
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)
  const navigate = useNavigate()
  const joinServer = useStore(state => state.joinServer)
  const currentServers = useStore(state => state.servers)
  const existing = currentServers.find(item => item.customInviteCode === code || (item.invites || []).some(invite => invite.code === code))

  useEffect(() => {
    let active = true
    findGuildInvite(code).then(value => {
      if (!active) return
      if (!value) setError('Bu sunucu daveti bulunamadı veya geçersiz.')
      else setServer(value)
    }).catch(() => { if (active) setError('Sunucu daveti yüklenemedi.') })
    return () => { active = false }
  }, [code])

  const join = async () => {
    if (!server) return
    setJoining(true)
    try {
      const inviteServer = await joinGuildInvite(code)
      const joined = joinServer(inviteServer)
      if (!joined) throw new Error('Bu daveti kullanarak sunucuya katılamazsın.')
      const channel = (joined.channels || []).find(item => item.type === 'text') || joined.channels?.[0]
      if (!channel) throw new Error('Sunucuya katıldın ancak açılabilecek kanal bulunamadı.')
      navigate(`/servers/${joined.id}/channels/${channel.id}`)
    } catch (joinError) { setError(joinError.message || 'Sunucuya katılınamadı.'); setJoining(false) }
  }

  if (!server && !error) return <div className={styles.loading}>Sunucu daveti yükleniyor…</div>
  if (!server) return <div className={styles.invalid}>{error}</div>
  const icon = server.icon || server.iconUrl || null
  // Sunucu önizlemesi sayıları verir; yerel kayıttaki eski tam sunucu verisi için üye listesinden sayılır
  const online = server.onlineCount ?? (server.members || []).filter(member => member.status && member.status !== 'offline').length
  const memberCount = server.memberCount ?? (server.members || []).length

  return <article className={styles.card}>
    <div className={styles.banner} style={server.banner ? { backgroundImage: `url(${server.banner})` } : undefined} />
    <div className={styles.body}>
      <div className={styles.icon}>{icon ? <img src={icon} alt="" /> : (server.name || 'S').slice(0, 1).toUpperCase()}</div>
      <h3>{server.name}</h3>
      <div className={styles.stats}><span><i />{online} Çevrim içi</span><span>● {memberCount} Üye</span></div>
      <p>{server.description || 'Bu sunucuya davet edildin.'}</p>
      {error && <small className={styles.error}>{error}</small>}
      <button onClick={join} disabled={joining}>{joining ? 'Katılınıyor…' : existing ? 'Sunucuyu Aç' : 'Sunucuya Katıl'}</button>
    </div>
  </article>
}
