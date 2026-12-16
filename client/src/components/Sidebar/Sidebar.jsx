import { appAlert, appConfirm, appPrompt } from '../../utils/appDialog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import ContextMenu, { CopyIdItem, MenuDivider, MenuItem, SubMenu } from '../ContextMenu/ContextMenu'
import { requestDirectCall } from '../Voice/DirectCallListener'
import { playDirectCallRingtone } from '../../utils/directCallAudio'
import { createGuildInvite } from '../../utils/guildInvites'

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
  const [dmMenu, setDmMenu] = useState(null)
  const closeDmMenu = useCallback(() => setDmMenu(null), [])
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
    {/* Masaüstünde logo ve arama başlık çubuğunda; kenar çubuğu doğrudan kanallarla başlar */}
    {!isDesktopRuntime() && <>
      <div className={styles.workspaceHeader}><strong>duck<span>ie</span></strong></div>
      <label className={styles.homeSearch}><span aria-hidden="true">⌕</span><input value={homeSearch} onChange={event => setHomeSearch(event.target.value)} placeholder="Ara veya sohbet başlat" aria-label="Ara veya sohbet başlat" /></label>
      <div className={styles.homeDivider} />
    </>}
    <div className={styles.directTitle}>{t('Sık Kullanılan Kanallar')}</div>
    {squadChannels.length ? <nav className={styles.channelMiniList} aria-label="En çok kullanılan kanallar">
      {squadChannels.map(channel => <NavLink key={channel.id} to={`/servers/${channel.server.id}/channels/${channel.id}`} className={styles.channelMini}><b>#</b><span>{channel.name}</span><small className={styles.channelServer}><i style={{ background: channel.server.color || 'var(--accent)' }} />{channel.server.name}</small></NavLink>)}
    </nav> : <p className={styles.emptyDm}>{t('No channels visited yet.')}</p>}
    <div className={styles.homeDivider} />
    <div className={styles.directTitle}>MESAJLAR <button type="button" onClick={() => navigate('/friends/manage')} title="Yeni mesaj" aria-label="Yeni mesaj">+</button></div>
    {conversations.length ? <nav className={styles.dmList} aria-label="Direkt mesajlar">
      {conversations.map(([id, conversation]) => <div className={styles.dmRow} key={id} onContextMenu={event => { event.preventDefault(); setDmMenu({ id, x: event.clientX, y: event.clientY, invite: false }) }}><NavLink to={`/dm/${encodeURIComponent(id)}`} className={`${styles.dmItem} ${friendId === id ? styles.dmActive : ''}`} title={conversation.user.displayName || conversation.user.username}>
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
    {dmMenu && <DirectMessageMenu menu={dmMenu} setMenu={setDmMenu} onClose={closeDmMenu} conversation={conversations.find(([id]) => id === dmMenu.id)?.[1]} />}
  </div>
}
// DM listesinde sağ tık menüsü (Discord benzeri). Arama başlatma akışı DirectMessagePage startCall ile aynıdır.
function DirectMessageMenu({ menu, setMenu, onClose, conversation }) {
  const navigate = useNavigate()
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const pendingOut = useStore(state => state.pendingOut)
  const servers = useStore(state => state.servers)
  const markMentionsRead = useStore(state => state.markMentionsRead)
  const openProfileModal = useStore(state => state.openProfileModal)
  const updateContactSettings = useStore(state => state.updateContactSettings)
  const sendFriendRequest = useStore(state => state.sendFriendRequest)
  const removeFriend = useStore(state => state.removeFriend)
  const blockUser = useStore(state => state.blockUser)
  const sendDirectMessage = useStore(state => state.sendDirectMessage)
  const updateServer = useStore(state => state.updateServer)
  const setDmCall = useStore(state => state.setDmCall)
  const joinVoice = useStore(state => state.joinVoice)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)
  const user = conversation?.user
  if (!user || !me?.id) return null
  const id = String(user.id)
  const name = user.displayName || user.username || 'Kullanıcı'
  const isFriend = friends.some(friend => String(friend.id) === id)
  const requested = pendingOut.some(friend => String(friend.id) === id)
  const systemUser = Boolean(user.isBot || user.isOfficial)
  const invitableServers = isFriend && !systemUser ? servers.filter(server => {
    if ((server.members || []).some(member => String(member.id) === id)) return false
    if (server.ownerId === me.id) return true
    const roleIds = server.members?.find(member => member.id === me.id)?.roleIds || []
    const permissions = roleIds.flatMap(roleId => server.roles?.find(role => role.id === roleId)?.permissions || [])
    return permissions.some(permission => ['createInvites', 'manageServer', 'administrator'].includes(permission))
  }) : []
  const run = action => async () => { onClose(); await action() }

  const startCall = run(async () => {
    const startedAt = Date.now()
    const pairId = [me.id, user.id].sort().join('-')
    const channelName = `${name} ile arama`
    navigate(`/dm/${encodeURIComponent(id)}`)
    const result = await requestDirectCall({ toUserId: user.id, peer: user, call: { serverId: 'dm', channelId: pairId, channelName, caller: me, startedAt } })
    if (!result?.ok) { void appAlert(result?.message || 'Arama başlatılamadı.'); return }
    playDirectCallRingtone()
    const channelId = result.channelId || pairId
    setDmCall({ channelId, callId: result.callId, peer: user, startedAt, outgoing: true, answered: false })
    joinVoice(channelId, channelName, 'dm')
    setVoiceViewOpen(false)
  })
  const inviteTo = server => run(async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me.username }
    const nextServer = { ...server, invites: [...(server.invites || []), invite] }
    const registered = await createGuildInvite(nextServer, code)
    if (!registered.ok) { void appAlert(registered.error || 'Davet bağlantısı oluşturulamadı.'); return }
    updateServer(server.id, { invites: nextServer.invites }, 'Davet bağlantısı oluşturuldu')
    const result = await sendDirectMessage(id, `${server.name} sunucusuna davetlisin: ${registered.url}`)
    if (!result?.ok) { void appAlert(result?.message || 'Davet mesajı gönderilemedi.'); return }
    navigate(`/dm/${encodeURIComponent(id)}`)
  })

  return <ContextMenu x={menu.x} y={menu.y} onClose={onClose} label={`${name} sohbet işlemleri`}>
    <MenuItem disabled={!conversation.unread} onClick={run(() => markMentionsRead(`dm:${id}`))}>Okunmuş Olarak İşaretle</MenuItem>
    <MenuDivider />
    <MenuItem onClick={run(() => openProfileModal(user.id))}>Profil</MenuItem>
    {isFriend && !systemUser && <MenuItem onClick={startCall}>Bir Arama Başlat</MenuItem>}
    <MenuItem onClick={run(async () => {
      const result = await updateContactSettings(id, { hidden: true })
      if (!result?.ok) void appAlert(result?.message || 'Sohbet gizlenemedi.')
    })}>DM'yi Kapat</MenuItem>
    {invitableServers.length > 0 && <>
      <MenuItem aria-expanded={menu.invite} onClick={() => setMenu(current => current && { ...current, invite: !current.invite })}>Sunucuya Davet Et <b aria-hidden="true">›</b></MenuItem>
      {menu.invite && <SubMenu>{invitableServers.map(server => <MenuItem key={server.id} onClick={inviteTo(server)}>{server.name}</MenuItem>)}</SubMenu>}
    </>}
    {!systemUser && <>
      <MenuDivider />
      {isFriend
        ? <MenuItem onClick={run(async () => {
            if (!await appConfirm(`${name} arkadaşlıktan çıkarılsın mı?`)) return
            const result = await removeFriend(user.id)
            if (!result?.ok) void appAlert(result?.message || 'Arkadaş kaldırılamadı.')
          })}>Arkadaşlıktan Çıkar</MenuItem>
        : <MenuItem disabled={requested} onClick={run(async () => {
            const result = await sendFriendRequest(user.username)
            if (result?.msg) void appAlert(result.msg)
          })}>{requested ? 'Arkadaşlık İsteği Gönderildi' : 'Arkadaş Ekle'}</MenuItem>}
      <MenuItem danger onClick={run(async () => {
        if (!await appConfirm(`${name} engellensin mi? Engellediğin kişi sana mesaj gönderemez ve arkadaş listenden çıkarılır.`)) return
        const result = await blockUser(user.id)
        if (!result?.ok) void appAlert(result?.message || 'Kullanıcı engellenemedi.')
      })}>Engelle</MenuItem>
    </>}
    <CopyIdItem label="Kullanıcı ID'sini Kopyala" id={id} onDone={onClose} />
    {/* DM'nin sunucudaki kimliği: iki kullanıcı kimliği sıralanıp ':' ile birleştirilir (server/src/directMessages.js conversationKey) */}
    <CopyIdItem label="Kanal ID'sini Kopyala" id={[String(me.id), id].sort().join(':')} onDone={onClose} />
  </ContextMenu>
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
