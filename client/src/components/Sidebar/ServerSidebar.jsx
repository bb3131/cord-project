import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import { createGuildInvite } from '../../utils/guildInvites'
import ChannelModal from '../Modals/ChannelModal'
import Avatar from '../Avatar/Avatar'
import styles from './ServerSidebar.module.css'
import { useUserAudioMenu } from '../Voice/UserAudioMenu'
import { getUserAudioPrefs, subscribeUserAudioPrefs } from '../Voice/voiceEngine'
import ContextMenu, { CopyIdItem, MenuItem } from '../ContextMenu/ContextMenu'
import { isDeveloperMode } from '../../utils/developerMode'

export default function ServerSidebar({ server }) {
  const navigate = useNavigate()
  const { channelId } = useParams()
  const me = useStore(s => s.me)
  const openProfileModal = useStore(s => s.openProfileModal)
  const voicePresence = useStore(s => s.voicePresence)
  const [audioMenu, openAudioMenu] = useUserAudioMenu()
  const [, setAudioPrefsRevision] = useState(0)
  useEffect(() => subscribeUserAudioPrefs(() => setAudioPrefsRevision(value => value + 1)), [])
  const voiceParticipants = useStore(s => s.voiceParticipants)
  const inVoiceChannel = useStore(s => s.inVoiceChannel)
  const voiceConnectionState = useStore(s => s.voiceConnectionState)
  const joinVoice = useStore(s => s.joinVoice)
  const setVoiceViewOpen = useStore(s => s.setVoiceViewOpen)
  const addChannel = useStore(s => s.addChannel)
  const updateChannel = useStore(s => s.updateChannel)
  const removeChannel = useStore(s => s.removeChannel)
  const updateServer = useStore(s => s.updateServer)
  const [collapsed, setCollapsed] = useState({})
  const [channelDialog, setChannelDialog] = useState(null)
  const [inviteStatus, setInviteStatus] = useState('')
  const [inviteLink, setInviteLink] = useState('')
  const [channelMenu, setChannelMenu] = useState(null)
  const closeChannelMenu = useCallback(() => setChannelMenu(null), [])

  if (!server) return null

  const categories = [...(server.categories || [])].map((category, index) => ({ category, index })).sort((a, b) => (a.category.position ?? a.index) - (b.category.position ?? b.index)).map(item => item.category)
  const orderedChannels = [...server.channels].map((channel, index) => ({ channel, index })).sort((a, b) => (a.channel.position ?? a.index) - (b.channel.position ?? b.index)).map(item => item.channel)
  const categoryIds = new Set(categories.map(category => category.id))
  const textChannels = orderedChannels.filter(c => ['text', 'suggestions', 'changelog', 'announcements'].includes(c.type) && !categoryIds.has(c.categoryId))
  const voiceChannels = orderedChannels.filter(c => c.type === 'voice' && !categoryIds.has(c.categoryId))
  const currentMember = server.members?.find(member => member.id === me?.id)
  const currentPermissions = (currentMember?.roleIds || []).flatMap(id => server.roles?.find(role => role.id === id)?.permissions || [])
  const canManageServer = Boolean(me?.id === server.ownerId || currentPermissions.some(permission => ['manageServer', 'administrator'].includes(permission)))
  const canManageChannels = canManageServer || currentPermissions.includes('manageChannels')
  const voiceMembershipConfirmed = ['joined', 'reconnecting'].includes(voiceConnectionState)

  const openChannelMenu = (event, channel) => {
    event.preventDefault()
    if (!canManageChannels && !isDeveloperMode()) return
    setChannelMenu({ channel, x: event.clientX, y: event.clientY })
  }

  const handleVoiceClick = (ch) => {
    joinVoice(ch.id, ch.name, server.id)
    setVoiceViewOpen(true)
  }

  const renderChannel = (channel) => {
    const occupants = new Map()
    if (channel.type === 'voice') {
      const matches = (entry, voice) => {
        const state = voice?.voice || (voice?.serverId || voice?.channelId ? voice : entry?.user?.voice || entry?.voice)
        return String(state?.serverId || '') === String(server.id) && String(state?.channelId || '') === String(channel.id) && entry?.id
      }
      for (const user of voicePresence) if (matches(user, user.voice)) occupants.set(String(user.id), user)
      for (const participant of voiceParticipants) if (matches(participant.user, participant)) {
        const previous = occupants.get(String(participant.user.id))
        occupants.set(String(participant.user.id), { ...previous, ...participant.user, voice: { ...(previous?.voice || {}), ...(participant.user.voice || {}) } })
      }
      // The server's join acknowledgement is authoritative for this client.
      // Keep the local member visible even if the separate friend/server
      // presence broadcast is delayed or a stale snapshot arrives afterward.
      if (me?.id && voiceMembershipConfirmed
        && String(inVoiceChannel?.serverId || '') === String(server.id)
        && String(inVoiceChannel?.channelId || '') === String(channel.id)) {
        const previous = occupants.get(String(me.id))
        occupants.set(String(me.id), {
          ...me,
          ...previous,
          voice: { ...(me.voice || {}), ...(previous?.voice || {}), ...inVoiceChannel, connectionState: voiceConnectionState },
        })
      }
      // This is a local-only join intent, not a claim about server membership.
      // It gives immediate feedback while the authoritative ACK is in flight;
      // a rejected/failed join removes it automatically with the state change.
      if (me?.id && ['joining', 'connecting'].includes(voiceConnectionState)
        && String(inVoiceChannel?.serverId || '') === String(server.id)
        && String(inVoiceChannel?.channelId || '') === String(channel.id)) {
        occupants.set(String(me.id), {
          ...me,
          ...occupants.get(String(me.id)),
          voice: { ...(me.voice || {}), ...(occupants.get(String(me.id))?.voice || {}), ...inVoiceChannel, connectionState: 'joining' },
        })
      }
      // The current server snapshot is the only authority for voice membership.
      // REST-cached `member.voice` values may outlive a socket session and must
      // never add an occupant by themselves. Use server member data only to fill
      // in profile fields for users already confirmed by the live voice state.
      const serverMembers = new Map((server.members || []).map(member => [String(member.id), member]))
      for (const [userId, occupant] of occupants) {
        const profile = serverMembers.get(userId)
        if (!profile) continue
        occupants.set(userId, {
          ...profile,
          ...occupant,
          voice: { ...(profile.voice || {}), ...(occupant.voice || {}) },
        })
      }
    }
    const sortedOccupants = [...occupants.values()].sort((left, right) => {
      if (String(left.id) === String(me?.id)) return -1
      if (String(right.id) === String(me?.id)) return 1
      return String(left.displayName || left.username || '').localeCompare(String(right.displayName || right.username || ''), 'tr', { sensitivity: 'base', numeric: true })
    })
    return <div className={styles.channelEntry} key={channel.id}>
    <div className={`${styles.channelRow} ${channel.type === 'voice' ? styles.voiceRow : ''}`}>
      <button
        type="button"
        className={`${styles.channel} ${channel.type === 'voice' ? styles.voice : ''} ${channelId === channel.id ? styles.active : ''} ${voiceMembershipConfirmed && inVoiceChannel?.channelId === channel.id && inVoiceChannel?.serverId === server.id ? styles.activeVoice : ''}`}
        onClick={() => {
          if (channel.type === 'voice') handleVoiceClick(channel)
          else {
            setVoiceViewOpen(false)
            navigate(`/servers/${server.id}/channels/${channel.id}`)
          }
        }}
        onContextMenu={event => openChannelMenu(event, channel)}
      >
        <span className={styles.channelIcon}>{channel.type === 'voice' ? <SpeakerIcon /> : channel.type === 'suggestions' ? '✦' : channel.type === 'changelog' ? '↻' : channel.type === 'announcements' ? '▤' : '#'}</span>
        <span className={styles.channelText}>{channel.name}</span>
        {voiceMembershipConfirmed && inVoiceChannel?.channelId === channel.id && inVoiceChannel?.serverId === server.id && <span className={styles.connected}>●</span>}
      </button>
      {canManageChannels && <button className={styles.channelSettings} onClick={() => setChannelDialog({ mode: 'settings', channel })} title="Kanalı Düzenle" aria-label={`${channel.name} kanal ayarları`}>
        <SettingsGlyph />
      </button>}
    </div>
    {/* Kanalın açık alt başlıkları, kanalın hemen altında girintili gösterilir */}
    {channel.type === 'text' && orderedChannels.filter(item => item.type === 'thread' && String(item.parentId) === String(channel.id) && !item.archived).map(thread => <button type="button" key={thread.id} className={`${styles.threadRow} ${String(channelId) === String(thread.id) ? styles.threadRowActive : ''}`} onClick={() => navigate(`/servers/${server.id}/channels/${thread.id}`)} onContextMenu={event => openChannelMenu(event, thread)} title={thread.name}><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M6 3v9a3 3 0 0 0 3 3h9" /></svg><span>{thread.name}</span></button>)}
    {channel.type === 'voice' && occupants.size > 0 && <div className={styles.voiceOccupants} aria-label={`${occupants.size} kişi ses kanalında`}>
      {sortedOccupants.map(member => {
        const joining = member.voice?.connectionState === 'joining'
        return <button type="button" className={`${styles.voiceOccupant} ${joining ? styles.voiceOccupantJoining : ''}`} key={member.id} title={joining ? 'Ses kanalına bağlanılıyor' : `${member.displayName || member.username || 'Üye'} profilini görüntüle`} aria-label={`${member.displayName || member.username || 'Üye'}${joining ? ', ses kanalına bağlanılıyor' : ''}`} onClick={() => openProfileModal({ userId: member.id, serverId: server.id })} onContextMenu={event => { if (String(member.id) === String(me?.id)) return; openAudioMenu(event, member, { showStream: Boolean(member.voice?.streaming) }) }}><Avatar user={member} size={24} showStatus speaking={Boolean(member.voice?.isSpeaking)} /><span>{member.displayName || member.username || 'Üye'}</span>{joining && <i className={styles.voiceConnecting}>Bağlanıyor…</i>}{!joining && String(member.id) !== String(me?.id) && getUserAudioPrefs(member.id).voiceMuted && <i title="Bu kişiyi senin için susturdun" className={styles.localMuted}>sessiz</i>}{!joining && (member.voice?.muted || member.voice?.deafened) && <span className={styles.voiceStateIcons}>{member.voice?.muted && <MutedMicIcon />}{member.voice?.deafened && <DeafenedIcon />}</span>}</button>
      })}
    </div>}
    </div>
  }

  const createChannel = async (details) => {
    const channel = await addChannel(server.id, details)
    setChannelDialog(null)
    if (channel?.type === 'text') navigate(`/servers/${server.id}/channels/${channel.id}`)
  }

  const deleteChannel = (channel) => {
    const fallback = server.channels.find(item => item.id !== channel.id)
    removeChannel(server.id, channel.id)
    setChannelDialog(null)
    if (channelId === channel.id && fallback) navigate(`/servers/${server.id}/channels/${fallback.id}`)
    else if (channelId === channel.id) navigate('/friends')
  }

  const copyInvite = async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me?.username }
    const nextServer = { ...server, invites: [...(server.invites || []), invite] }
    const registered = await createGuildInvite(nextServer, code)
    if (!registered.ok) { setInviteStatus(registered.error); return }
    updateServer(server.id, { invites: nextServer.invites }, 'Davet bağlantısı oluşturuldu')
    setInviteLink(registered.url)
    try {
      await navigator.clipboard.writeText(registered.url)
      setInviteStatus('Davet bağlantısı kopyalandı')
    } catch {
      setInviteStatus('Bağlantı kopyalanamadı. Aşağıdaki alandan seçip kopyalayabilirsin.')
    }
    window.setTimeout(() => setInviteStatus(''), 2200)
  }

  return (
    <div className={styles.sidebar}>
      {audioMenu}
      <div className={styles.header}>
        <div className={styles.serverMenuButton}>
          <span className={styles.serverName}>{server.name}</span>
          {server.verified && <img className={styles.verifiedMark} src="/assets/badges/verified-server.webp" alt="Doğrulanmış sunucu" title="Duckie tarafından doğrulanmış sunucu" />}
        </div>
        <button className={styles.inviteButton} onClick={copyInvite} title="Sunucu davet bağlantısını kopyala" aria-label="Sunucu davet bağlantısını kopyala">
          <InviteIcon />
        </button>
      </div>
      {inviteStatus && <div className={styles.inviteStatus} role="status">{inviteStatus}{inviteLink && <input aria-label="Sunucu davet bağlantısı" readOnly value={inviteLink} onFocus={event => event.currentTarget.select()} />}</div>}

      <div className={styles.channels}>
        {categories.map((category, index) => {
          const categoryChannels = orderedChannels.filter(channel => channel.categoryId === category.id && channel.type !== 'thread')
          const key = `category:${category.id}`
          return <div className={styles.categorySection} key={category.id} style={{ '--category-index': index }}>
            <div className={styles.sectionHead}>
              <button className={`${styles.sectionToggle} ${styles.categoryToggle}`} onClick={() => setCollapsed(state => ({ ...state, [key]: !state[key] }))}>
                <span className={`${styles.chevron} ${collapsed[key] ? styles.folded : ''}`} aria-hidden="true" /><span className={styles.categoryName}>{category.name}</span><small>{categoryChannels.length}</small>
              </button>
              {canManageChannels && <button className={styles.addChannel} title={`${category.name} kategorisinde kanal oluştur`} onClick={() => setChannelDialog({ mode: 'create', type: 'text', categoryId: category.id })}>+</button>}
            </div>
            <div className={`${styles.sectionContent} ${collapsed[key] ? styles.sectionCollapsed : ''}`}>
              <div className={styles.sectionInner}>{categoryChannels.length ? categoryChannels.map(renderChannel) : <div className={styles.emptyCategory}>Buraya kanal ekle</div>}</div>
            </div>
          </div>
        })}
        <div className={styles.section}>
          <div className={styles.sectionHead}>
            <button className={styles.sectionToggle} onClick={() => setCollapsed(state => ({ ...state, text: !state.text }))}>
              <span className={`${styles.chevron} ${collapsed.text ? styles.folded : ''}`} aria-hidden="true" /> METİN KANALLARI
            </button>
            {canManageChannels && <button className={styles.addChannel} title="Metin kanalı oluştur" onClick={() => setChannelDialog({ mode: 'create', type: 'text' })}>+</button>}
          </div>
          <div className={`${styles.sectionContent} ${collapsed.text ? styles.sectionCollapsed : ''}`}>
            <div className={styles.sectionInner}>{textChannels.map(renderChannel)}</div>
          </div>
        </div>

        {/* Resmi Duckie sunucusunda ses kanalı yok; boş bölüm gösterilmez */}
        {!(server.isOfficial && !voiceChannels.length) && <div className={styles.section}>
          <div className={styles.sectionHead}>
            <button className={styles.sectionToggle} onClick={() => setCollapsed(state => ({ ...state, voice: !state.voice }))}>
              <span className={`${styles.chevron} ${collapsed.voice ? styles.folded : ''}`} aria-hidden="true" /> SES KANALLARI
            </button>
            {canManageChannels && <button className={styles.addChannel} title="Ses kanalı oluştur" onClick={() => setChannelDialog({ mode: 'create', type: 'voice' })}>+</button>}
          </div>
          <div className={`${styles.sectionContent} ${collapsed.voice ? styles.sectionCollapsed : ''}`}>
            <div className={styles.sectionInner}>{voiceChannels.map(renderChannel)}</div>
          </div>
        </div>}
      </div>

      {channelMenu && <ContextMenu x={channelMenu.x} y={channelMenu.y} onClose={closeChannelMenu} label={`${channelMenu.channel.name} kanal işlemleri`}>
        {canManageChannels && channelMenu.channel.type !== 'thread' && <MenuItem onClick={() => { setChannelDialog({ mode: 'settings', channel: channelMenu.channel }); closeChannelMenu() }}>Kanalı Düzenle</MenuItem>}
        <CopyIdItem label="Kanal ID'sini Kopyala" id={channelMenu.channel.id} onDone={closeChannelMenu} />
      </ContextMenu>}

      {channelDialog && (
        <ChannelModal
          mode={channelDialog.mode}
          initialChannel={channelDialog.channel}
          initialType={channelDialog.type}
          initialCategories={server.categories || []}
          initialCategoryId={channelDialog.categoryId}
          server={server}
          onClose={() => setChannelDialog(null)}
          onCreate={createChannel}
          onSave={updates => {
            updateChannel(server.id, channelDialog.channel.id, updates)
            setChannelDialog(null)
          }}
          onDelete={() => deleteChannel(channelDialog.channel)}
        />
      )}
    </div>
  )
}

const InviteIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M15 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0-6a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm-8 7v-3H5v3H2v2h3v3h2v-3h3v-2zm12-1.5v2a4.5 4.5 0 0 1 4.5 4.5h-2a2.5 2.5 0 0 0-2.5-2.5h-2v-2h2z"/></svg>
const SpeakerIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor"/><path d="M16 9a5 5 0 0 1 0 6m2-9a9 9 0 0 1 0 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
const SettingsGlyph = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 1.2 2.9 1.7 1.7 0 0 0-2.4 2.4 1.7 1.7 0 0 0-2.9-1.2 1.7 1.7 0 0 0-3.4 0 1.7 1.7 0 0 0-2.9 1.2 1.7 1.7 0 0 0-2.4-2.4A1.7 1.7 0 0 0 7.8 15a1.7 1.7 0 0 0 0-3.4 1.7 1.7 0 0 0-1.2-2.9 1.7 1.7 0 0 0 2.4-2.4 1.7 1.7 0 0 0 2.9 1.2 1.7 1.7 0 0 0 3.4 0 1.7 1.7 0 0 0 2.9-1.2 1.7 1.7 0 0 0 2.4 2.4 1.7 1.7 0 0 0-1.2 2.9 1.7 1.7 0 0 0 0 3.4Z"/></svg>

// Ses kanalındaki kişinin kapalı mikrofon / kulaklık simgeleri (kırmızı, üstü çizili, açılırken animasyonlu)
function MutedMicIcon() {
  return <svg className={styles.voiceStateIcon} viewBox="0 0 24 24" role="img" aria-label="Mikrofon kapalı"><title>Mikrofon kapalı</title>
    <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 5.2 2.05" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M15 9.5V6a3 3 0 0 0-5.4-1.8M5.5 11a6.5 6.5 0 0 0 10.4 5.2M18.5 11a6.4 6.4 0 0 1-.6 2.7M12 17.5V21M9 21h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path className={styles.voiceStateSlash} d="M4 4l16 16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
}
function DeafenedIcon() {
  return <svg className={styles.voiceStateIcon} viewBox="0 0 24 24" role="img" aria-label="Kulaklık kapalı"><title>Kulaklık kapalı</title>
    <path d="M4 15v-3a8 8 0 0 1 13.7-5.6M20 12v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M4 14h2.5a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 6.5 20H5.5A1.5 1.5 0 0 1 4 18.5V14ZM20 14h-2.5a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h1a1.5 1.5 0 0 0 1.5-1.5V14Z" fill="currentColor" />
    <path className={styles.voiceStateSlash} d="M4 4l16 16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
}
