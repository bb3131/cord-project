import ProfileConnections from '../Connections/ProfileConnections'
import { ProfileSpaceView } from '../NextGen/ProfileSpace'
import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import ServerTagIcon from '../ServerTagIcon'
import ServerOwnerCrown from '../ServerOwnerCrown'
import Avatar from '../Avatar/Avatar'
import { NAME_STYLES, nameEffectCss, nameStyleCss, normalizeProfileTheme } from '../../store/profileStyles'
import styles from './ProfileModal.module.css'
import { ProfileEffect } from '../CosmeticEffects'
import { invitePath } from '../../utils/guildInvites'
import { resolveProfileMediaUrl } from '../../utils/profileMediaUrl'
import ProfileInterests from './ProfileInterests'
import { apiUrl } from '../../utils/api'
import { badgeImageUrl } from '../../utils/badgeImage'
import { getAuthToken } from '../../utils/authSession'
import { canAddDeviceAccount, forgetDeviceAccount, listDeviceAccounts } from '../../utils/deviceAccounts'

const PRESENCE_OPTIONS = [
  { id: 'online', label: 'Çevrimiçi', icon: '●', description: 'Diğerleri seni çevrimiçi görür.' },
  { id: 'idle', label: 'Boşta', icon: '–', description: 'Bir süre etkin olmadığını gösterir.' },
  { id: 'dnd', label: 'Rahatsız Etmeyin', icon: '⊖', description: 'Masaüstü bildirimleri alınmayacak.' },
  { id: 'invisible', label: 'Görünmez', icon: '◯', description: 'Çevrimdışı görüneceksin.' },
]
const PRESENCE_DURATIONS = [
  { label: '15 Dakika', value: 15 * 60 * 1000 },
  { label: '1 Saat', value: 60 * 60 * 1000 },
  { label: '8 Saat', value: 8 * 60 * 60 * 1000 },
  { label: '24 Saat', value: 24 * 60 * 60 * 1000 },
  { label: '3 gün boyunca', value: 3 * 24 * 60 * 60 * 1000 },
  { label: 'Her Zaman', value: null },
]
const BADGE_LABELS = {
  'duckie-admin': 'Duckie Yönetici',
  'early-supporter': 'Erken Destekçi',
  'duckie-official': 'Duckie Resmî',
  creator: 'İçerik Üreticisi',
  'verified-bot-developer': 'Doğrulanmış Bot Geliştiricisi',
}

// Profil kartı, tıklanan yerin yanında açılır (Discord'daki gibi). Son tıklama noktası burada tutulur.
let lastPointer = null
if (typeof window !== 'undefined') window.addEventListener('pointerdown', event => { lastPointer = { x: event.clientX, y: event.clientY, at: Date.now() } }, true)

export default function ProfileModal() {
  const profileModal = useStore(state => state.profileModal)
  const me = useStore(state => state.me)
  const servers = useStore(state => state.servers)
  const friends = useStore(state => state.friends)
  const directMessages = useStore(state => state.directMessages)
  const contactSettings = useStore(state => state.contactSettings)
  const updateContactSettings = useStore(state => state.updateContactSettings)
  const pendingIn = useStore(state => state.pendingIn)
  const pendingOut = useStore(state => state.pendingOut)
  const blocked = useStore(state => state.blocked)
  const sendFriendRequest = useStore(state => state.sendFriendRequest)
  const acceptFriend = useStore(state => state.acceptFriend)
  const blockUser = useStore(state => state.blockUser)
  const unblockUser = useStore(state => state.unblockUser)
  const removeFriend = useStore(state => state.removeFriend)
  const voiceParticipants = useStore(state => state.voiceParticipants)
  const voicePresence = useStore(state => state.voicePresence)
  const inVoiceChannel = useStore(state => state.inVoiceChannel)
  const updateMe = useStore(state => state.updateMe)
  const setMemberRole = useStore(state => state.setMemberRole)
  const setPresence = useStore(state => state.setPresence)
  const openProfileEditor = useStore(state => state.openProfileEditor)
  const closeProfileModal = useStore(state => state.closeProfileModal)
  const logout = useStore(state => state.logout)
  const navigate = useNavigate()
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)
  const [durationFor, setDurationFor] = useState(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [deviceAccounts, setDeviceAccounts] = useState(() => listDeviceAccounts())
  const [accountNotice, setAccountNotice] = useState('')
  const switchDeviceAccount = useStore(state => state.switchDeviceAccount)
  const addDeviceAccount = useStore(state => state.addDeviceAccount)
  const [tagInviteOpen, setTagInviteOpen] = useState(false)
  const [friendMenuOpen, setFriendMenuOpen] = useState(false)
  const [relationshipNotice, setRelationshipNotice] = useState('')
  const [contactNoteDraft, setContactNoteDraft] = useState('')
  const [contactNicknameDraft, setContactNicknameDraft] = useState('')
  // Takma ad ve kişisel not yalnızca ••• menüsünden açılır
  const [contactEditorOpen, setContactEditorOpen] = useState(false)
  const [badgeCatalog, setBadgeCatalog] = useState([])
  const [profileSummary, setProfileSummary] = useState(null)

  useEffect(() => {
    let active = true
    fetch(apiUrl('/api/badges'), { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Rozet kataloğu alınamadı.')))
      .then(payload => { if (active && Array.isArray(payload.badges)) setBadgeCatalog(payload.badges) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const serverProfile = profileModal && typeof profileModal === 'object' ? profileModal : null
  const previewAnchor = serverProfile?.anchor || null
  const profileUserId = serverProfile?.userId || profileModal
  const isSelf = profileModal === 'self' || profileUserId === me?.id
  const activeServer = serverProfile ? servers.find(server => server.id === serverProfile.serverId) : null
  const directMessageUser = Object.values(directMessages || {}).find(conversation => String(conversation?.user?.id || '') === String(profileUserId))?.user
  const cachedUser = isSelf
    ? me
    : (activeServer?.members || []).find(member => member?.id === profileUserId) || [...servers.flatMap(server => server.members || []), ...friends, ...pendingIn, ...pendingOut, ...voiceParticipants.map(participant => participant.user), ...voicePresence].find(member => member?.id === profileUserId) || directMessageUser
  const freshRelationshipUser = [...friends, ...pendingIn, ...pendingOut].find(member => member?.id === profileUserId)
  const foundUser = cachedUser && freshRelationshipUser ? { ...cachedUser, ...freshRelationshipUser } : cachedUser
  const user = foundUser?.id === me?.id ? { ...foundUser, ...me } : foundUser
  const isFriend = friends.some(item => item.id === user?.id)
  useEffect(() => {
    const userId = user?.id
    const token = getAuthToken()
    if (!userId || !token || token === 'local-token' || user?.isBot) { setProfileSummary(null); return undefined }
    let active = true
    fetch(apiUrl(`/users/${encodeURIComponent(userId)}/profile-summary`), { cache: 'no-store', headers: { Authorization: `Bearer ${token}` } })
      .then(response => response.ok ? response.json() : null)
      .then(summary => { if (active) setProfileSummary(summary) })
      .catch(() => { if (active) setProfileSummary(null) })
    return () => { active = false }
  }, [user?.id, user?.isBot])
  const incomingRequest = pendingIn.some(item => item.id === user?.id)
  const outgoingRequest = pendingOut.some(item => item.id === user?.id)
  const isBlocked = blocked.some(item => item.id === user?.id)
  const contactPersonalization = contactSettings.personalizations?.[user?.id] || { note: '', nickname: '' }
  const isDmHidden = (contactSettings.hiddenDmUserIds || []).includes(String(user?.id || ''))
  useEffect(() => {
    setContactNoteDraft(contactPersonalization.note || '')
    setContactNicknameDraft(contactPersonalization.nickname || '')
  }, [user?.id, contactPersonalization.updatedAt])
  const otherActivity = user?.activitySharingEnabled && user?.activity ? user.activity : null
  const profileTheme = normalizeProfileTheme(user?.profileTheme)
  const bannerUrl = resolveProfileMediaUrl(user?.banner)
  const nameVisual = NAME_STYLES.find(style => style.id === user?.nameStyle) || NAME_STYLES[0]
  const currentMember = activeServer?.members?.find(member => member.id === me?.id)
  const canManageRoles = Boolean(activeServer && (me?.id === activeServer.ownerId || (currentMember?.roleIds || []).some(id => {
    const permissions = activeServer.roles?.find(role => role.id === id)?.permissions || []
    return permissions.some(permission => ['manageRoles', 'manageServer', 'administrator', 'manage', 'viewAdmin'].includes(permission))
  })))
  const assignedRoles = activeServer?.roles?.filter(role => role.name !== '@everyone' && user?.roleIds?.includes(role.id)) || []
  const availableRoles = activeServer?.roles?.filter(role => role.name !== '@everyone' && !user?.roleIds?.includes(role.id)) || []
  const claimedTagServer = activeServer?.tag?.enabled && (activeServer.memberTags?.[user?.id] || user?.serverTagClaimed)
    ? activeServer
    : servers.find(server => server.tag?.enabled && (server.memberTags?.[user?.id] || server.members?.find(member => member.id === user?.id)?.serverTagClaimed))
  const hasServerTag = Boolean(claimedTagServer)
  const tagInvite = claimedTagServer?.customInviteCode || claimedTagServer?.invites?.find(invite => !invite.expiresAt || invite.expiresAt > Date.now())?.code
  const anchorStyle = previewAnchor?.placement === 'left'
    ? { left: Math.max(8, previewAnchor.left - 310), right: 'auto', top: Math.max(8, previewAnchor.top), bottom: 'auto', width: 'min(300px, calc(100vw - 32px))' }
    : previewAnchor
      ? { left: Math.max(8, previewAnchor.left), right: 'auto', top: 'auto', bottom: Math.max(82, window.innerHeight - previewAnchor.top + 8), width: 'min(300px, calc(100vw - 32px))' }
      : undefined

  // Kartı tıklama noktasına yerleştir; sağa sığmazsa sola aç, dikeyde ekrandan taşmasın
  const cardRef = useRef(null)
  const [anchor] = useState(() => lastPointer && Date.now() - lastPointer.at < 1500 && window.innerWidth > 760 ? { x: lastPointer.x, y: lastPointer.y } : null)
  useLayoutEffect(() => {
    const card = cardRef.current
    if (!anchor || !card) return
    const place = () => {
      const { width, height } = card.getBoundingClientRect()
      const gap = 14, margin = 12
      let left = anchor.x + gap
      if (left + width > window.innerWidth - margin) left = anchor.x - width - gap
      left = Math.max(margin, Math.min(left, window.innerWidth - width - margin))
      const top = Math.max(margin, Math.min(anchor.y - 60, window.innerHeight - height - margin))
      Object.assign(card.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', margin: '0', transform: 'none' })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(card)
    window.addEventListener('resize', place)
    return () => { observer.disconnect(); window.removeEventListener('resize', place) }
  }, [anchor])

  if (!user) return null

  const openVoice = () => {
    if (!inVoiceChannel) return
    closeProfileModal()
    navigate(`/servers/${inVoiceChannel.serverId}/channels/${inVoiceChannel.channelId}`)
  }

  return (
    <div className={`${styles.overlay} ${anchor ? styles.overlayAnchored : ''}`} onClick={closeProfileModal}>
      <section ref={cardRef} className={`${styles.card} ${serverProfile?.serverId && activeServer ? styles.serverCard : ''} ${styles.profileThemeCard}`} style={{ '--profile-primary': profileTheme.primary, '--profile-secondary': profileTheme.secondary, '--profile-accent': profileTheme.accent, background: `linear-gradient(155deg,${profileTheme.primary},${profileTheme.secondary})`, borderColor: `color-mix(in srgb,${profileTheme.primary} 42%,#303039)`, ...anchorStyle }} onClick={event => event.stopPropagation()} aria-label={`${user.displayName || user.username} profili`}>
        <div className={styles.banner} style={{ background: `linear-gradient(135deg,${profileTheme.primary},${profileTheme.secondary})` }}>
          {bannerUrl && (user.bannerMediaType?.startsWith('video/')
            ? <video src={bannerUrl} autoPlay muted loop playsInline />
            : <img src={bannerUrl} alt="" loading="eager" decoding="async" fetchPriority="high" />)}
          {!isSelf && <div className={styles.bannerActions}>
            <button className={`${styles.bannerAction} ${outgoingRequest ? styles.pendingFriendAction : ''}`} type="button" disabled={outgoingRequest || isBlocked} aria-label={isFriend ? 'Arkadaşı çıkar' : incomingRequest ? 'Arkadaşlık isteğini kabul et' : outgoingRequest ? 'Arkadaşlık isteği bekliyor' : isBlocked ? 'Engellenmiş' : 'Arkadaş ekle'} title={isFriend ? 'Arkadaşı çıkar' : incomingRequest ? 'Arkadaşlık isteğini kabul et' : outgoingRequest ? 'Arkadaşlık isteği bekliyor' : isBlocked ? 'Engellenmiş' : 'Arkadaş ekle'} onClick={async () => {
              if (isFriend) { const result = await removeFriend(user.id); setRelationshipNotice(result?.message || (result?.ok ? 'Arkadaşlıktan çıkarıldı.' : 'Arkadaş kaldırılamadı.')) }
              else if (incomingRequest) { const result = await acceptFriend(user.id); setRelationshipNotice(result?.ok ? 'Arkadaşlık isteği kabul edildi.' : result?.message || 'Arkadaşlık isteği kabul edilemedi.') }
              else if (!outgoingRequest && !isBlocked) { const result = await sendFriendRequest(user.username); setRelationshipNotice(result.msg || '') }
            }}>{isFriend || incomingRequest
              ? <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-6 1.7-6 3.8V20h10.3a6.8 6.8 0 0 1-.3-2c0-1.8.7-3.4 1.9-4.5A11 11 0 0 0 9 13Z"/><path d="M19 13a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm-.7 7.2-2.1-2.1 1.1-1.1 1 1 2.3-2.3 1.1 1.1-3.4 3.4Z"/></svg>
              : outgoingRequest ? <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 3v5.4l3.7 2.2 1-1.7-2.7-1.6V7h-2Z" /></svg> : <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-6 1.7-6 3.8V20h11.1a6 6 0 0 1 2-5.1A10 10 0 0 0 9 13Zm9-1v3h-3v2h3v3h2v-3h3v-2h-3v-3z" /></svg>}</button>
            <div className={styles.bannerMenuWrap}>
              <button className={styles.bannerAction} type="button" aria-label="Diğer kullanıcı işlemleri" aria-expanded={friendMenuOpen} onClick={() => setFriendMenuOpen(value => !value)}>•••</button>
              {friendMenuOpen && <div className={styles.relationshipMenu}>
                {isFriend && !isBlocked && <button type="button" onClick={() => { setContactEditorOpen(true); setFriendMenuOpen(false) }}>Takma ad ve kişisel not</button>}
                <button type="button" onClick={async () => { const result = isBlocked ? await unblockUser(user.id) : await blockUser(user.id); setRelationshipNotice(result?.message || (result?.ok ? (isBlocked ? 'Engel kaldırıldı.' : 'Kullanıcı engellendi.') : 'İşlem tamamlanamadı.')); if (result?.ok) setFriendMenuOpen(false) }}>{isBlocked ? 'Engeli Kaldır' : 'Engelle'}</button>
              </div>}
            </div>
          </div>}
        </div>
        <ProfileEffect effect={user.profileEffect} />
        <div className={styles.identity}>
          <div className={styles.avatarWrap}>
            <div className={styles.avatar} style={{ background: user.avatarColor || '#5865f2' }}><Avatar user={user} size={76} /></div>
            <span className={styles.status} data-presence={user.status || (isSelf ? 'online' : 'offline')} />
          </div>
          {user.customStatus && <span className={styles.statusLabel}>{user.customStatus}</span>}
        </div>

        <div className={styles.body}>
          <h2 className={styles.name} style={{ ...nameStyleCss(nameVisual), ...nameEffectCss(user.nameEffect, user.nameColor || profileTheme.accent, profileTheme.accent) }}>{user.displayName || user.username}{(user.isOfficial || user.verified) ? <span className={styles.officialBadge} title="Duckie tarafından doğrulandı">RESMİ</span> : user.isBot ? <span className={styles.officialBadge} title="Bir kullanıcının yaptığı uygulama">BOT</span> : null}{activeServer?.ownerId === user.id && <ServerOwnerCrown />}{hasServerTag && <button type="button" className={styles.profileTag} style={{ color: claimedTagServer.tag.color, borderColor: `${claimedTagServer.tag.color}66`, background: `${claimedTagServer.tag.color}24` }} onClick={() => setTagInviteOpen(value => !value)}><ServerTagIcon icon={claimedTagServer.tag.icon} size={15} />{claimedTagServer.tag.text}</button>}</h2>
          {tagInviteOpen && claimedTagServer && <div className={styles.tagInvite}><strong>{claimedTagServer.name}</strong><span>{claimedTagServer.description || 'Bu kullanıcının sunucu etiketi.'}</span>{tagInvite && <button type="button" onClick={() => navigate(invitePath(tagInvite))}>Sunucuya Katıl</button>}</div>}
          <div className={styles.username}>{user.username}{user.pronouns && <span> · {user.pronouns}</span>}</div>
          {Array.isArray(user.badges) && user.badges.length > 0 && <div className={styles.badgeStrip} aria-label="Duckie rozetleri">{user.badges.map(badge => {
            const entry = badgeCatalog.find(item => item.id === badge)
            const label = entry?.name || BADGE_LABELS[badge] || 'Duckie rozeti'
            return <img key={badge} src={badgeImageUrl(entry?.image, badge)} alt={label} title={label} loading="lazy" />
          })}</div>}

          {isSelf && inVoiceChannel && (
            <div className={styles.callCard}>
              <div className={styles.callHeading}><span>Bir Aramada</span><span aria-hidden="true">•••</span></div>
              <div className={styles.callInfo}>
                <span className={styles.callAvatar} style={{ background: user.avatarColor }}>
                  {user.avatar && user.avatarMediaType?.startsWith('video/')
                    ? <video src={user.avatar} autoPlay muted loop playsInline aria-hidden="true" />
                    : user.avatar ? <img src={user.avatar} alt="" /> : user.displayName?.[0]?.toUpperCase()}
                </span>
                <span className={styles.callName}>◖ {inVoiceChannel.channelName}</span>
              </div>
              <button className={styles.callButton} onClick={openVoice}>Aramayı Aç</button>
            </div>
          )}

          {profileSummary && String(profileSummary.userId) === String(user.id) && <section className={styles.profileStats} aria-label="Profil bilgileri">
            <div className={styles.profileStatRow}>
              <div><b>{profileSummary.friendCount}</b><small>Arkadaş</small></div>
              {!isSelf && <div><b>{profileSummary.mutualFriendCount}</b><small>Ortak arkadaş</small></div>}
              {!isSelf && <div><b>{profileSummary.mutualServerCount}</b><small>Ortak sunucu</small></div>}
              {profileSummary.createdAt && <div><b>{new Date(profileSummary.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}</b><small>Duckie'ye katıldı</small></div>}
            </div>
            {!isSelf && profileSummary.mutualFriends.length > 0 && <div className={styles.mutualList}><strong>Ortak arkadaşlar</strong><div>{profileSummary.mutualFriends.map(friend => <span key={friend.id} title={friend.displayName || friend.username}><Avatar user={friend} size={26} /></span>)}</div></div>}
            {!isSelf && profileSummary.mutualServers.length > 0 && <div className={styles.mutualList}><strong>Ortak sunucular</strong><div>{profileSummary.mutualServers.map(server => <span key={server.id} className={styles.mutualServer} title={server.name}>{server.icon ? <img src={server.icon} alt="" /> : server.letter}</span>)}</div></div>}
          </section>}
          {!isSelf && user.bio && (
            <div className={styles.about}>
              <h3>Hakkımda</h3>
              <p>{user.bio}</p>
            </div>
          )}
          {!isSelf && isFriend && !isBlocked && contactEditorOpen && <section className={styles.contactSettings} aria-label="Sana özel kişi ayarları">
            <div className={styles.contactSettingsHead}><strong>Sana özel</strong><button type="button" onClick={() => setContactEditorOpen(false)} aria-label="Kişi ayarlarını kapat">×</button></div>
            <label>Takma ad<input maxLength={32} value={contactNicknameDraft} onChange={event => setContactNicknameDraft(event.target.value)} placeholder={user.displayName || user.username} /></label>
            <label>Kişisel not<textarea maxLength={500} rows={2} value={contactNoteDraft} onChange={event => setContactNoteDraft(event.target.value)} placeholder="Bu notu yalnızca sen görürsün." /></label>
            <button type="button" onClick={async () => {
              const result = await updateContactSettings(user.id, { nickname: contactNicknameDraft, note: contactNoteDraft })
              setRelationshipNotice(result?.ok ? 'Kişi ayarların kaydedildi.' : result?.message || 'Kişi ayarları kaydedilemedi.')
            }}>Notu ve takma adı kaydet</button>
            <button type="button" onClick={async () => {
              const result = await updateContactSettings(user.id, { hidden: !isDmHidden })
              setRelationshipNotice(result?.ok ? (isDmHidden ? 'Sohbet tekrar listede gösterilecek.' : 'Sohbet gizlendi; profili açarak geri getirebilirsin.') : result?.message || 'Sohbet görünürlüğü değiştirilemedi.')
            }}>{isDmHidden ? 'Sohbeti listede göster' : 'Sohbeti gizle'}</button>
          </section>}
          {otherActivity && <GameActivityCard activity={otherActivity} />}
          <ProfileConnections userId={user.id} isBot={Boolean(user.isBot)} />
          {!user.isBot && user.id && <ProfileSpaceView userId={user.id} isMe={isSelf} />}
          <ProfileInterests choices={user.onboardingChoices} />

          {serverProfile && activeServer && <section className={styles.serverRoles}>
            <div className={styles.serverRolesHeading}>Sunucu Rolleri</div>
            {assignedRoles.length ? <div className={styles.roleChips}>{assignedRoles.map(role => <span className={styles.roleChip} key={role.id} style={{ '--role-color': role.color || '#9da3ae' }}><i />{role.name}{canManageRoles && user.id !== activeServer.ownerId && <button type="button" onClick={() => setMemberRole(activeServer.id, user.id, role.id, false)} aria-label={`${role.name} rolünü kaldır`}>×</button>}</span>)}</div> : <div className={styles.noRoles}>Bu üyede atanmış rol yok.</div>}
            {canManageRoles && user.id !== activeServer.ownerId && availableRoles.length > 0 && <div className={styles.addRoleRow}>
              <select aria-label="Eklenecek rolü seç" value="" onChange={event => { if (event.target.value) setMemberRole(activeServer.id, user.id, event.target.value, true) }}>
                <option value="">Rol ekle…</option>{availableRoles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
              <span aria-hidden="true">+</span>
            </div>}
          </section>}

          {isSelf ? (
            <>
              <div className={styles.actionGroup}>
                <button className={styles.action} onClick={openProfileEditor}>
                  <span aria-hidden="true">✎</span> Profili Düzenle
                </button>
                <button
                  className={`${styles.action} ${styles.statusAction}`}
                  onClick={() => { setStatusMenuOpen(value => !value); setDurationFor(null) }}
                  aria-expanded={statusMenuOpen}
                >
                  <span className={`${styles.presenceIcon} ${styles[`presence_${user.status || 'online'}`]}`} aria-hidden="true">
                    {PRESENCE_OPTIONS.find(option => option.id === user.status)?.icon || '●'}
                  </span>
                  {PRESENCE_OPTIONS.find(option => option.id === user.status)?.label || 'Çevrimiçi'}
                  <span className={styles.actionEnd} aria-hidden="true">›</span>
                </button>
                {statusMenuOpen && (
                  <div className={styles.statusMenu}>
                    {PRESENCE_OPTIONS.map(option => (
                      <button key={option.id} className={`${styles.statusOption} ${user.status === option.id ? styles.statusSelected : ''}`} onClick={() => {
                        if (option.id === 'online') {
                          setPresence('online')
                          setStatusMenuOpen(false)
                          return
                        }
                        setDurationFor(option.id)
                      }}>
                        <span className={`${styles.presenceIcon} ${styles[`presence_${option.id}`]}`}>{option.icon}</span>
                        <span className={styles.statusOptionCopy}>
                          <strong>{option.label}</strong>
                          <small>{option.description}</small>
                        </span>
                        <span className={styles.actionEnd}>{option.id === durationFor ? '✓' : '›'}</span>
                      </button>
                    ))}
                    {durationFor && (
                      <div className={styles.durationMenu}>
                        {PRESENCE_DURATIONS.map(duration => (
                          <button key={duration.label} onClick={() => {
                            setPresence(durationFor, duration.value)
                            setStatusMenuOpen(false)
                            setDurationFor(null)
                          }}>{duration.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className={styles.actionGroup}>
                <button className={styles.action} aria-expanded={accountMenuOpen} onClick={() => { setDeviceAccounts(listDeviceAccounts()); setAccountNotice(''); setAccountMenuOpen(open => !open); setStatusMenuOpen(false) }}>
                  <span aria-hidden="true">◉</span> Hesap Değiştir
                  <span className={styles.actionEnd} aria-hidden="true">›</span>
                </button>
                {accountMenuOpen && (
                  <div className={`${styles.statusMenu} ${styles.accountMenu}`} role="menu" aria-label="Bu cihazdaki hesaplar">
                    {deviceAccounts.map(account => {
                      const current = String(account.id) === String(me?.id)
                      return <div key={account.id} className={styles.deviceAccount}>
                        <button type="button" role="menuitem" className={styles.deviceAccountMain} disabled={current} onClick={async () => { const result = await switchDeviceAccount(account.id); if (!result?.ok) { setAccountNotice(result?.message || 'Hesaba geçilemedi.'); setDeviceAccounts(listDeviceAccounts()) } }}>
                          <Avatar user={account} size={30} />
                          <span><b>{account.displayName}</b><small>@{account.username}{current ? ' · Bu hesap' : ''}</small></span>
                          {!current && <em aria-hidden="true">→</em>}
                        </button>
                        {!current && <button type="button" className={styles.deviceAccountRemove} title="Bu cihazdan kaldır" aria-label={`${account.displayName} hesabını bu cihazdan kaldır`} onClick={() => { forgetDeviceAccount(account.id); setDeviceAccounts(listDeviceAccounts()) }}>×</button>}
                      </div>
                    })}
                    {canAddDeviceAccount() && <button type="button" role="menuitem" className={styles.addDeviceAccount} onClick={addDeviceAccount}><span aria-hidden="true">＋</span> Hesap ekle</button>}
                    {accountNotice && <p className={styles.deviceAccountNotice} role="status">{accountNotice}</p>}
                    <button type="button" role="menuitem" className={styles.deviceAccountLogout} onClick={logout}>Çıkış yap</button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>{relationshipNotice && <div role="status" className={styles.relationshipNotice}>{relationshipNotice}</div>}</>
          )}
        </div>
      </section>
    </div>
  )
}

function GameActivityCard({ activity }) {
  const startedAt = Number(activity.startedAt) || Date.now()
  const [elapsed, setElapsed] = useState(() => Date.now() - startedAt)
  const [logoFailed, setLogoFailed] = useState(false)
  const [coverFailed, setCoverFailed] = useState(false)

  useEffect(() => {
    setElapsed(Date.now() - startedAt)
    const timer = window.setInterval(() => setElapsed(Date.now() - startedAt), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])

  useEffect(() => {
    setLogoFailed(false)
    setCoverFailed(false)
  }, [activity.gameId, activity.name])

  const artworkUrl = activity.logoUrl && !logoFailed
    ? activity.logoUrl
    : activity.coverUrl && !coverFailed
      ? activity.coverUrl
      : null
  return (
    <div className={styles.gameActivity} aria-label={`${activity.name} oynuyor`}>
      {artworkUrl
        ? <img className={`${styles.gameCover} ${activity.logoUrl && !logoFailed ? styles.gameLogo : ''}`} src={artworkUrl} alt={`${activity.name} oyun görseli`} loading="lazy" decoding="async" onError={() => activity.logoUrl && !logoFailed ? setLogoFailed(true) : setCoverFailed(true)} />
        : <div className={styles.gameCoverFallback} aria-hidden="true"><GamepadIcon /></div>}
      <div className={styles.gameActivityInfo}>
        <strong>Oynuyor</strong>
        <span className={styles.gameName}>{activity.name}{activity.details ? ` · ${activity.details}` : ''}</span>
        <span className={styles.gameElapsed}><GamepadIcon />{formatTrackTime(elapsed)}</span>
        {activity.catalog === 'igdb' && <a className={styles.igdbCredit} href="https://www.igdb.com" target="_blank" rel="noreferrer">Oyun verileri IGDB’den</a>}
      </div>
    </div>
  )
}

function GamepadIcon() {
  return <svg className={styles.gamepadIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M7.2 8.25h9.6a4.1 4.1 0 0 1 3.96 3.03l1 3.67a2.43 2.43 0 0 1-3.93 2.5l-2.08-1.7H8.25l-2.08 1.7a2.43 2.43 0 0 1-3.93-2.5l1-3.67A4.1 4.1 0 0 1 7.2 8.25Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M8 10.5v4M6 12.5h4m5-1h.01M17 13.5h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
}

function formatTrackTime(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}` : `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}
