import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import ServerTagIcon from '../ServerTagIcon'
import ServerOwnerCrown from '../ServerOwnerCrown'
import styles from './ProfileModal.module.css'

const PRESENCE_OPTIONS = [
  { id: 'online', label: 'Çevrimiçi', icon: '●', description: 'Diğerleri seni çevrimiçi görür.' },
  { id: 'idle', label: 'Boşta', icon: '☾', description: 'Bir süre etkin olmadığını gösterir.' },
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

export default function ProfileModal() {
  const profileModal = useStore(state => state.profileModal)
  const me = useStore(state => state.me)
  const servers = useStore(state => state.servers)
  const friends = useStore(state => state.friends)
  const voiceParticipants = useStore(state => state.voiceParticipants)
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

  const isSelf = profileModal === 'self'
  const serverProfile = profileModal && typeof profileModal === 'object' ? profileModal : null
  const profileUserId = serverProfile?.userId || profileModal
  const activeServer = serverProfile ? servers.find(server => server.id === serverProfile.serverId) : null
  const foundUser = isSelf
    ? me
    : (activeServer?.members || []).find(member => member?.id === profileUserId) || [...servers.flatMap(server => server.members || []), ...friends, ...voiceParticipants.map(participant => participant.user)].find(member => member?.id === profileUserId)
  const user = foundUser?.id === me?.id ? { ...foundUser, ...me } : foundUser
  const currentMember = activeServer?.members?.find(member => member.id === me?.id)
  const canManageRoles = Boolean(activeServer && (me?.id === activeServer.ownerId || (currentMember?.roleIds || []).some(id => {
    const permissions = activeServer.roles?.find(role => role.id === id)?.permissions || []
    return permissions.some(permission => ['manageRoles', 'manageServer', 'administrator', 'manage', 'viewAdmin'].includes(permission))
  })))
  const assignedRoles = activeServer?.roles?.filter(role => role.name !== '@everyone' && user?.roleIds?.includes(role.id)) || []
  const availableRoles = activeServer?.roles?.filter(role => role.name !== '@everyone' && !user?.roleIds?.includes(role.id)) || []
  const hasServerTag = Boolean(activeServer?.tag?.enabled && (activeServer.memberTags?.[user?.id] || user?.serverTagClaimed))

  if (!user) return null

  const openVoice = () => {
    if (!inVoiceChannel) return
    closeProfileModal()
    navigate(`/servers/${inVoiceChannel.serverId}/channels/${inVoiceChannel.channelId}`)
  }

  return (
    <div className={styles.overlay} onClick={closeProfileModal}>
      <section className={`${styles.card} ${serverProfile ? styles.serverCard : ''}`} onClick={event => event.stopPropagation()} aria-label={`${user.displayName || user.username} profili`}>
        <div className={styles.banner} style={{ background: user.bannerColor || '#111113' }}>
          {user.banner && (user.bannerMediaType?.startsWith('video/')
            ? <video src={user.banner} autoPlay muted loop playsInline />
            : <img src={user.banner} alt="" />)}
        </div>
        <div className={styles.identity}>
          <div className={styles.avatarWrap}>
            <div className={styles.avatar} style={{ background: user.avatarColor || '#5865f2' }}>
              {user.avatar && user.avatarMediaType?.startsWith('video/')
                ? <video src={user.avatar} autoPlay muted loop playsInline aria-hidden="true" />
                : user.avatar ? <img src={user.avatar} alt="" /> : (user.displayName || user.username)?.[0]?.toUpperCase()}
            </div>
            <span className={`${styles.status} ${user.status === 'dnd' ? styles.dnd : ''}`} />
          </div>
          {user.customStatus && <span className={styles.statusLabel}>{user.customStatus}</span>}
        </div>

        <div className={styles.body}>
          <h2 className={styles.name}>{user.displayName || user.username}{activeServer?.ownerId === user.id && <ServerOwnerCrown />}{hasServerTag && <span className={styles.profileTag} style={{ color: activeServer.tag.color, borderColor: `${activeServer.tag.color}66`, background: `${activeServer.tag.color}24` }}><ServerTagIcon icon={activeServer.tag.icon} size={15} />{activeServer.tag.text}</span>}</h2>
          <div className={styles.username}>{user.username}{user.pronouns && <span> · {user.pronouns}</span>}</div>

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

          {!isSelf && user.bio && (
            <div className={styles.about}>
              <h3>Hakkımda</h3>
              <p>{user.bio}</p>
            </div>
          )}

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
                <button className={styles.action} onClick={logout}>
                  <span aria-hidden="true">◉</span> Hesap Değiştir
                  <span className={styles.actionEnd} aria-hidden="true">›</span>
                </button>
              </div>
            </>
          ) : (
            <div className={styles.actionGroup}>
              <button className={styles.action} onClick={closeProfileModal}>Profili Kapat</button>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
