import { useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import styles from './ServerBar.module.css'
export default function ServerBar() {
  const navigate = useNavigate(); const { serverId } = useParams(); const servers = useStore(s => s.servers); const openModal = useStore(s => s.openModal)
  return <aside className={styles.bar}>
    <button className={`${styles.home} ${!serverId ? styles.active : ''}`} onClick={() => navigate('/friends')} title="Arkadaşlar">C</button>
    <div className={styles.divider} />
    {servers.map(server => <button key={server.id} className={`${styles.server} ${serverId === server.id ? styles.active : ''}`} style={{ background: server.color }} onClick={() => navigate(`/servers/${server.id}`)} title={server.name}>{server.icon ? <img src={server.icon} alt="" /> : server.letter}</button>)}
    <button className={styles.add} onClick={() => openModal('add-server')} title="Sunucu ekle">+</button>
  </aside>
}
