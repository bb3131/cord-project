import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'
import styles from './DiscoverPage.module.css'

export default function DiscoverPage() {
  const navigate = useNavigate()
  const refreshJoinedServers = useStore(state => state.refreshJoinedServers)
  const joined = useStore(state => state.servers)
  const [servers, setServers] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch(apiUrl('/api/discover/servers'), { headers: { Authorization: `Bearer ${getAuthToken()}` }, cache: 'no-store' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Sunucu listesi alınamadı.')
      setServers(result.servers || [])
    } catch (reason) { setError(reason.message || 'Sunucu listesi alınamadı.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  const join = async server => {
    setBusyId(server.id)
    setError('')
    try {
      const response = await fetch(apiUrl(`/api/discover/servers/${encodeURIComponent(server.id)}/join`), {
        method: 'POST', headers: { Authorization: `Bearer ${getAuthToken()}` },
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Sunucuya katılınamadı.')
      await refreshJoinedServers()
      const target = result.server || joined.find(item => String(item.id) === String(server.id))
      const channel = target?.channels?.find(item => item.type === 'text')
      if (channel) navigate(`/servers/${encodeURIComponent(target.id)}/channels/${encodeURIComponent(channel.id)}`)
      else navigate(`/servers/${encodeURIComponent(server.id)}`)
    } catch (reason) { setError(reason.message || 'Sunucuya katılınamadı.') }
    finally { setBusyId('') }
  }

  return <main className={styles.page}>
    <header><div><span>DUCKIE TOPLULUKLARI</span><h1>Sunucu keşfet</h1><p>Katılmaya açık toplulukları bul.</p></div><div className={styles.headerActions}><button type="button" onClick={() => load()} disabled={loading}>Yenile</button><button type="button" onClick={() => navigate('/')}>Ana sayfaya dön</button></div></header>
    {error && <p className={styles.error} role="alert">{error} <button type="button" className={styles.retry} onClick={() => load()}>Yeniden dene</button></p>}
    {loading ? <p className={styles.empty}>Topluluklar yükleniyor…</p> : servers.length ? <section className={styles.grid}>
      {servers.map(server => {
        const isMember = server.isMember || joined.some(item => String(item.id) === String(server.id))
        return <article key={server.id} className={styles.server} style={server.banner ? { '--discover-banner': `url("${String(server.banner).replace(/"/g, '')}")` } : undefined} data-has-banner={server.banner ? 'true' : undefined}>
          <span className={styles.icon}>{server.icon ? <img src={server.icon} alt="" /> : server.letter || 'S'}</span>
          <div className={styles.info}><h2>{server.name}{server.verified && <img className={styles.verifiedMark} src="/assets/badges/verified-server.webp" alt="Doğrulanmış sunucu" title="Duckie tarafından doğrulanmış sunucu" />}</h2><p>{server.description || 'Duckie topluluğu'}</p><small>{server.tag ? <span className={styles.tag} style={{ color: server.tag.color || undefined }}>{server.tag.text}</span> : null}<span className={styles.online}>{Number(server.onlineCount || 0).toLocaleString('tr-TR')} çevrimiçi</span> · {Number(server.memberCount || 0).toLocaleString('tr-TR')} üye</small></div>
          <button type="button" disabled={busyId === server.id} onClick={() => isMember ? navigate(`/servers/${encodeURIComponent(server.id)}`) : join(server)}>{busyId === server.id ? 'Katılıyor…' : isMember ? 'Aç' : 'Katıl'}</button>
        </article>
      })}
    </section> : <p className={styles.empty}>Şu anda keşfe açık topluluk bulunmuyor.</p>}
  </main>
}
