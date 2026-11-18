import { appAlert, appConfirm, appPrompt } from '../../utils/appDialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import ServerSidebar from './ServerSidebar'
import UserPanel from './UserPanel'
import VoiceBar from '../Voice/VoiceBar'
import Avatar from '../Avatar/Avatar'
import { Nameplate, hasNameplate } from '../CosmeticEffects'
import { getChannelVisitCount } from '../../utils/channelVisits'
import styles from './Sidebar.module.css'
import { useI18n } from '../../utils/i18n'
import { unreadDirectMessageCount } from '../../utils/mentions'
import { isDesktopRuntime } from '../../utils/isDesktopRuntime'
import { isHomeShellRoute } from '../../utils/isHomeShellRoute'

function HomeSidebar() {
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useI18n()
  const directMessages = useStore(state => state.directMessages)
  const me = useStore(state => state.me)
  const mentionReads = useStore(state => state.mentionReads)
  const contactSettings = useStore(state => state.contactSettings)
  const updateContactSettings = useStore(state => state.updateContactSettings)
  const friends = useStore(state => state.friends)
  const servers = useStore(state => state.servers)
  const { friendId } = useParams()
  const [homeSearch, setHomeSearch] = useState('')
  const friendById = new Map(friends.map(friend => [String(friend.id), friend]))
  const dmPeerIds = new Set([...friends.map(friend => String(friend.id)), ...Object.keys(directMessages)])
  const conversations = [...dmPeerIds].flatMap(id => {
    if (id === String(me?.id || '')) return []
    const conversation = directMessages[id]
    const user = friendById.get(id) || conversation?.user
    if (!user) return []
    return [[id, { user, unread: unreadDirectMessageCount(conversation?.messages, me?.id, mentionReads[`dm:${id}`]) }]]
  }).filter(([id, value]) => id !== me?.id && !(contactSettings.hiddenDmUserIds || []).includes(String(id)) && `${value.user.displayName || ''} ${value.user.username || ''} ${contactSettings.personalizations?.[id]?.nickname || ''}`.toLocaleLowerCase('tr-TR').includes(homeSearch.toLocaleLowerCase('tr-TR')))
  const squadChannels = servers.flatMap(server => (server.channels || []).filter(channel => channel.type === 'text').map(channel => ({ ...channel, server, count: getChannelVisitCount(me?.id, server.id, channel.id) }))).filter(channel => channel.count > 0).sort((left, right) => right.count - left.count || (left.position || 0) - (right.position || 0)).slice(0, 2)
  return <div className={styles.homeSidebar}>
    <div className={styles.homeSidebarScroll}>
    <div className={styles.workspaceHeader}><strong>duck<span>ie</span></strong></div>
    <label className={styles.homeSearch}><span aria-hidden="true">⌕</span><input value={homeSearch} onChange={event => setHomeSearch(event.target.value)} placeholder="Ara veya sohbet başlat" aria-label="Ara veya sohbet başlat" /></label>
    <div className={styles.homeDivider} />
    <div className={styles.directTitle}>{t('Sık Kullanılan Kanallar')}</div>
    {squadChannels.length ? <nav className={styles.channelMiniList} aria-label="En çok kullanılan kanallar">
      {squadChannels.map(channel => <NavLink key={channel.id} to={`/servers/${channel.server.id}/channels/${channel.id}`} className={styles.channelMini}><b>#</b><span>{channel.name}</span><small className={styles.channelServer}><i style={{ background: channel.server.color || 'var(--accent)' }} />{channel.server.name}</small></NavLink>)}
    </nav> : <p className={styles.emptyDm}>{t('No channels visited yet.')}</p>}
    <div className={styles.homeDivider} />
    <div className={styles.directTitle}>MESAJLAR <button type="button" onClick={() => navigate('/friends/manage')} title="Yeni mesaj" aria-label="Yeni mesaj">+</button></div>
    {conversations.length ? <nav className={styles.dmList} aria-label="Direkt mesajlar">
      {conversations.map(([id, conversation]) => <div className={styles.dmRow} key={id}><NavLink to={`/dm/${encodeURIComponent(id)}`} className={`${styles.dmItem} ${friendId === id ? styles.dmActive : ''}`} title={conversation.user.displayName || conversation.user.username}>
        {hasNameplate(conversation.user.nameplate) && <span className={styles.dmNameplateLayer} aria-hidden="true"><Nameplate nameplate={conversation.user.nameplate} wide backgroundOnly label={conversation.user.displayName || conversation.user.username} /></span>}
        <Avatar user={conversation.user} size={24} showStatus />
        <span className={styles.dmCopy}><span className={styles.dmNameRow}><strong>{contactSettings.personalizations?.[id]?.nickname || conversation.user.displayName || conversation.user.username}</strong>{(conversation.user.isOfficial || conversation.user.verified) ? <i className={styles.botBadge}>RESMİ</i> : conversation.user.isBot ? <i className={styles.botBadge}>BOT</i> : null}</span><small>{latestMessagePreview(directMessages[id]?.messages, me?.id)}</small></span>
        {conversation.unread > 0 && <small className={styles.dmUnreadBadge}>{conversation.unread > 99 ? '99+' : conversation.unread}</small>}
      </NavLink><button type="button" className={styles.dmHideButton} title="Sohbeti gizle" aria-label={`${conversation.user.displayName || conversation.user.username} sohbetini gizle`} onClick={async () => {
        const result = await updateContactSettings(id, { hidden: true })
        if (!result?.ok) void appAlert(result?.message || 'Sohbet gizlenemedi.')
      }}>×</button></div>)}
      </nav> : <p className={styles.emptyDm}>{t('No direct messages yet.')}</p>}
    </div>
  </div>
}
function latestMessagePreview(messages, userId) {
  const message = Array.isArray(messages) ? messages[messages.length - 1] : null
  if (!message) return 'Sohbeti başlat'
  if (message.content) return `${message.author?.id === userId ? 'Sen: ' : ''}${message.content}`
  return message.attachments?.length ? 'Bir ek gönderdi' : 'Yeni mesaj'
}

export default function Sidebar() {
  const { serverId } = useParams()
  const location = useLocation()
  const server = useStore(s => s.servers.find(x => x.id === serverId))
  const isHomeRoute = isHomeShellRoute(location.pathname)
  const desktop = isDesktopRuntime()
  const [width, setWidth] = useState(() => Math.max(190, Math.min(440, Number(localStorage.getItem('cord-sidebar-width')) || 256)))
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
  // The home shell reserves a 256px grid track. Keep the sidebar's box on that
  // exact width so route changes cannot create a 14px overflow or shift panes.
  const sidebarWidth = server ? width : 256
  return <aside className={`${styles.wrap} ${isHomeRoute ? styles.homeMode : ''} ${desktop ? styles.desktopSidebar : ''}`} style={{ width: sidebarWidth, flexBasis: sidebarWidth, '--cord-sidebar-width': `${sidebarWidth}px` }}>
    {server ? <ServerSidebar server={server} /> : <HomeSidebar />}
    <VoiceBar />
    <div className={styles.homeAccount}><UserPanel homeCard /></div>
    {server && <div className={styles.resizeHandle} onPointerDown={resize} role="separator" aria-label="Sunucu sütununun genişliğini ayarla" />}
  </aside>
}
