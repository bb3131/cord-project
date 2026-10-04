import { useEffect, useRef, useState } from 'react'
import { NavLink, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import ServerSidebar from './ServerSidebar'
import UserPanel from './UserPanel'
import VoiceBar from '../Voice/VoiceBar'
import styles from './Sidebar.module.css'

function HomeSidebar() {
  const directMessages = useStore(state => state.directMessages)
  const { friendId } = useParams()
  const conversations = Object.entries(directMessages).filter(([, item]) => item.user)
  const items = [
    ['friends', '◉', 'Arkadaşlar'],
    ['quests', '◌', 'Görevler'],
  ]
  return <div className={styles.homeSidebar}>
    <div className={styles.homeSearch}>Sohbet bul ya da başlat</div>
    <nav className={styles.homeNav}>
      {items.map(([path, icon, label]) => <NavLink key={path} to={`/${path}`} className={({ isActive }) => `${styles.homeItem} ${isActive ? styles.homeActive : ''}`}><span>{icon}</span>{label}</NavLink>)}
    </nav>
    <div className={styles.homeDivider} />
    <div className={styles.directTitle}>Direkt Mesajlar <span>+</span></div>
    {conversations.length ? <nav className={styles.dmList} aria-label="Direkt mesajlar">
      {conversations.map(([id, conversation]) => <NavLink key={id} to={`/dm/${encodeURIComponent(id)}`} className={`${styles.dmItem} ${friendId === id ? styles.dmActive : ''}`} title={conversation.user.displayName || conversation.user.username}>
        <span>{(conversation.user.displayName || conversation.user.username || '?').slice(0, 1).toUpperCase()}</span>
        <strong>{conversation.user.displayName || conversation.user.username}</strong>
      </NavLink>)}
    </nav> : <p className={styles.emptyDm}>Henüz direkt mesaj yok.</p>}
  </div>
}

export default function Sidebar() {
  const { serverId } = useParams()
  const server = useStore(s => s.servers.find(x => x.id === serverId))
  const [width, setWidth] = useState(() => Math.max(190, Math.min(440, Number(localStorage.getItem('cord-sidebar-width')) || 240)))
  const widthRef = useRef(width)
  useEffect(() => { widthRef.current = width }, [width])
  const resize = event => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = widthRef.current
    const move = nextEvent => {
      widthRef.current = Math.max(190, Math.min(440, startWidth + nextEvent.clientX - startX))
      setWidth(widthRef.current)
    }
    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      localStorage.setItem('cord-sidebar-width', String(widthRef.current))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, { once: true })
  }
  return <aside className={styles.wrap} style={{ width, flexBasis: width, '--cord-sidebar-width': `${width}px` }}>
    {server ? <ServerSidebar server={server} /> : <HomeSidebar />}
    <VoiceBar />
    <UserPanel />
    {server && <div className={styles.resizeHandle} onPointerDown={resize} role="separator" aria-label="Sunucu sütununun genişliğini ayarla" />}
  </aside>
}
