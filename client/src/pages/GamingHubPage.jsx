import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar/Avatar'
import { resolveProfileMediaUrl } from '../utils/profileMediaUrl'
import { normalizeProfileTheme } from '../store/profileStyles'
import useStore from '../store/useStore'
import styles from './GamingHubPage.module.css'
import { useI18n } from '../utils/i18n'
import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'


export default function GamingHubPage() {
  const navigate = useNavigate()
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now())
  const [view, setView] = useState('hub')
  const [selectedFriendId, setSelectedFriendId] = useState('')
  const [previewFriendId, setPreviewFriendId] = useState('')
  const [chatInput, setChatInput] = useState('')
  const [chatNotice, setChatNotice] = useState('')
  const [announcements, setAnnouncements] = useState([])
  const chatBottomRef = useRef(null)
  const observedActivityStarts = useRef(new Map())
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const servers = useStore(state => state.servers)
  const directMessages = useStore(state => state.directMessages)
  const voiceParticipants = useStore(state => state.voiceParticipants)
  const voicePresence = useStore(state => state.voicePresence)
  const inVoiceChannel = useStore(state => state.inVoiceChannel)
  const joinVoice = useStore(state => state.joinVoice)
  const requestVoiceWatch = useStore(state => state.requestVoiceWatch)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)
  const openProfileModal = useStore(state => state.openProfileModal)
  const openModal = useStore(state => state.openModal)
  const loadRelationships = useStore(state => state.loadRelationships)
  const loadDirectMessages = useStore(state => state.loadDirectMessages)
  const sendDirectMessage = useStore(state => state.sendDirectMessage)


  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!me?.id) return undefined
    loadRelationships()
    return undefined
  }, [loadRelationships, me?.id])
  useEffect(() => {
    const token = getAuthToken()
    if (!token) return undefined
    let active = true
    const loadAnnouncements = async () => {
      try {
        const response = await fetch(apiUrl('/api/announcements'), { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        const result = await response.json().catch(() => ({}))
        if (active && response.ok) setAnnouncements(result.announcements || [])
      } catch {}
    }
    loadAnnouncements()
    const timer = window.setInterval(loadAnnouncements, 20000)
    return () => { active = false; window.clearInterval(timer) }
  }, [me?.id])

  const onlineFriends = useMemo(() => friends.filter(friend => {
    if (friend.id === me?.id || friend.status === 'invisible') return false
    const liveVoice = voicePresence.some(user => user.id === friend.id && user.status !== 'invisible' && user.voice?.channelId)
    return liveVoice || (friend.status !== 'offline' && friend.status !== 'invisible')
  }), [friends, me?.id, voicePresence])
  const activities = useMemo(() => {
    const activeKeys = new Set()
    const currentActivities = onlineFriends.map(friend => {
      const presence = voicePresence.find(user => user.id === friend.id)
      const voice = presence?.voice || friend.voice
      const activity = readActivity({ ...friend, voice }) || (voice?.channelId ? { type: 'voice', name: voice.channelName || 'Ses kanalında', live: Boolean(voice.streaming), voice } : null)
      if (!activity || (!isLiveActivity(activity) && !voice?.channelId)) return null
      const key = `${friend.id}:${activity.type}:${activity.name || activity.details}`
      activeKeys.add(key)
      const startedAt = activityStart(activity) || observedActivityStarts.current.get(key) || now
      observedActivityStarts.current.set(key, startedAt)
      return { friend: { ...friend, voice }, activity: { ...activity, voice: { ...(activity.voice || {}), ...(voice || {}) }, live: Boolean(activity.live || voice?.streaming), streamPreviewEnabled: voice?.streamPreviewEnabled !== false, startedAt } }
    }).filter(Boolean)
    for (const key of observedActivityStarts.current.keys()) {
      if (!activeKeys.has(key)) observedActivityStarts.current.delete(key)
    }
    return currentActivities
  }, [onlineFriends, voicePresence, now])
  const filteredActivities = activities
  const selectedFriend = onlineFriends.find(friend => friend.id === selectedFriendId) || friends.find(friend => friend.id === selectedFriendId) || onlineFriends[0] || null
  const conversation = selectedFriend ? directMessages[selectedFriend.id] : null
  const chatMessages = conversation?.messages || []
  const featuredLive = filteredActivities.find(({ activity }) => activity.live)
  const featuredStream = featuredLive && voiceParticipants.find(item => item.user?.id === featuredLive.friend.id)?.stream
  const previewMessages = chatMessages.slice(-4)
  const voiceLounges = useMemo(() => collectVoiceLounges(friends, voicePresence, voiceParticipants), [friends, voicePresence, voiceParticipants])
  const activeLounge = inVoiceChannel
    ? {
        ...inVoiceChannel,
        members: [...new Map([
          ...(me?.id ? [[String(me.id), { ...me, voice: inVoiceChannel }]] : []),
          ...voiceParticipants.map(item => item.user).filter(user => user?.id).map(user => [String(user.id), user]),
        ]).values()],
      }
    : voiceLounges[0]
  const previewActivity = filteredActivities.find(item => String(item.friend.id) === String(previewFriendId)) || null

  useEffect(() => {
    if (view !== 'chat' || !selectedFriend || selectedFriend.id === me?.id) return undefined
    useStore.getState().openDirectMessage(selectedFriend)
    loadDirectMessages(selectedFriend.id)
    const timer = window.setInterval(() => loadDirectMessages(selectedFriend.id), 15000)
    return () => window.clearInterval(timer)
  }, [view, selectedFriend?.id, me?.id, loadDirectMessages])
  useEffect(() => { chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [chatMessages.length, view])

  const openChat = friend => {
    if (!friend?.id || friend.id === me?.id) return
    setSelectedFriendId(friend.id)
    useStore.getState().openDirectMessage(friend)
    setChatNotice('')
    setView('chat')
  }
  const joinFriendVoice = (voice, userId = '') => {
    if (!voice?.channelId || !voice?.serverId) return
    if (userId) requestVoiceWatch(userId)
    joinVoice(voice.channelId, voice.channelName || 'Ses odası', voice.serverId)
    setVoiceViewOpen(true)
  }
  const submitChat = async event => {
    event.preventDefault()
    const recipientId = selectedFriend?.id
    const text = chatInput.trim()
    if (!recipientId || !text) return
    setChatInput('')
    setChatNotice('')
    void sendDirectMessage(recipientId, text).then(result => {
      if (!result?.ok) setChatNotice(result?.message || 'Mesaj gönderilemedi.')
    }).catch(error => setChatNotice(error.message || 'Mesaj gönderilemedi.'))
  }

  return <section className={styles.page}>
    {view === 'hub' ? <div className={styles.workspace}>
      <main className={styles.mainColumn}>
        <header className={styles.homePageHeader}>
          <div className={styles.homeGreeting}>
            <span className={styles.homeEyebrow}>{formatHomeDate(now)}</span>
            <strong><i>{getHomeGreeting(now)}</i>, {me?.displayName || me?.username || 'Duckie'}</strong>
            <small>Topluluğunda neler olup bittiğine göz at.</small>
          </div>
          <button type="button" className={styles.startStreamButton} onClick={() => { if (activeLounge) joinFriendVoice(activeLounge); setVoiceViewOpen(true) }}><MonitorIcon /> Yayın başlat</button>
        </header>
        {announcements.length > 0 && <section className={styles.announcementFeed} aria-label="Duckie duyuruları"><div><span>DUCKIE DUYURULARI</span><strong>Son gelişmeler</strong></div>{announcements.slice(0, 3).map(item => <article key={item.id}><div><strong>{item.title}</strong><p>{item.content}</p><small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></div></article>)}</section>}
        <section className={styles.homeFeature} aria-label="Canlı yayın ve sohbet">
          <article className={styles.streamStage}>
            {featuredLive ? <><span className={styles.streamLive}>● CANLI</span>{featuredStream?.getVideoTracks().some(track => track.readyState === 'live') ? <video className={`${styles.streamArtwork} ${featuredLive.activity.streamPreviewEnabled ? '' : styles.streamArtworkBlurred}`} autoPlay muted playsInline ref={element => { if (element && element.srcObject !== featuredStream) { element.srcObject = featuredStream; element.play().catch(() => {}) } }} /> : (featuredLive.activity.voice?.streamPreview || imageFor(featuredLive.activity) || featuredLive.friend.avatar) && <img className={`${styles.streamArtwork} ${featuredLive.activity.streamPreviewEnabled ? '' : styles.streamArtworkBlurred}`} src={featuredLive.activity.voice?.streamPreview || imageFor(featuredLive.activity) || featuredLive.friend.avatar} alt="" />}{!featuredLive.activity.streamPreviewEnabled && <div className={styles.streamHiddenNotice}>Yayın önizlemesi gizli</div>}<div className={styles.streamOverlay}><span>ARKADAŞININ YAYINI</span><h2>{featuredLive.friend.displayName || featuredLive.friend.username} · {featuredLive.activity.name || featuredLive.activity.details}</h2><button type="button" onClick={() => joinFriendVoice(featuredLive.activity.voice || featuredLive.friend.voice, featuredLive.friend.id)}>İzlemek için sese katıl ↗</button></div></> : <div className={styles.streamEmpty}><span><MonitorIcon /></span><strong>Şu an canlı yayın yok</strong><small>Arkadaşların yayın başlattığında burada görünecek.</small></div>}
          </article>
          <section className={styles.chatPreview}>
            <header><span><ChatMark /></span><strong>Sohbet</strong>{selectedFriend && <button type="button" onClick={() => openChat(selectedFriend)}>Aç ↗</button>}</header>
            {selectedFriend ? <><div className={styles.previewMessages}>{previewMessages.length ? previewMessages.map(message => <article key={message.id}><Avatar user={message.author?.id === me?.id ? me : selectedFriend} size={27} /><div><strong>{message.author?.displayName || message.author?.username || selectedFriend.displayName || selectedFriend.username}</strong><p>{message.content || 'Ek gönderdi'}</p></div></article>) : <p className={styles.previewEmpty}>{selectedFriend.displayName || selectedFriend.username} ile sohbetine buradan ulaş.</p>}</div><button className={styles.openConversation} type="button" onClick={() => openChat(selectedFriend)}>Sohbeti görüntüle <span>→</span></button></> : <div className={styles.previewEmpty}>Sohbete başlamak için bir arkadaş ekle.</div>}
          </section>
        </section>
        <section className={styles.section}>
          <div className={styles.sectionHead}><h2><span className={styles.fire} aria-hidden="true" />Öne çıkan sunucular</h2><button className={styles.textLink} type="button" onClick={() => navigate('/discover')}>Sunucu keşfet →</button></div>
          {servers.length ? <div className={styles.communityGrid}>{servers.slice(0, 3).map(server => <button type="button" key={server.id} className={styles.communityCard} onClick={() => navigate(`/servers/${encodeURIComponent(server.id)}`)}><span className={styles.communityIcon} style={{ background: server.color || 'var(--accent-strong)' }}>{server.icon ? <img src={server.icon} alt="" /> : server.letter || server.name?.slice(0, 1) || 'S'}</span><strong>{server.name}</strong><small>{server.members?.length || 0} üye · sunucuya git</small></button>)}</div> : <div className={styles.emptyActivity}><strong>Henüz bir sunucuya katılmadın.</strong><span>Alt çubuktan sunucu ekleyebilir veya davet bağlantısıyla katılabilirsin.</span></div>}
        </section>
        <button type="button" className={styles.shopRibbon} onClick={() => navigate('/shop')}><span><ShopMark /></span><div><strong>Efekt Mağazası</strong><small>İsim plakalarını keşfet ve önizle</small></div><b>MAĞAZAYI AÇ</b></button>
      </main>

      <aside className={styles.rightRail}>
        <div className={styles.railTitle}><span>HESABIN</span></div>
        <button type="button" className={styles.profileSummary} onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); openProfileModal({ userId: me?.id, anchor: { left: rect.left, top: rect.top, placement: 'left' } }) }}>
          <span className={styles.profileBanner} aria-hidden="true" style={{ background: me?.profileTheme ? `linear-gradient(135deg,${normalizeProfileTheme(me.profileTheme).primary},${normalizeProfileTheme(me.profileTheme).secondary})` : (me?.bannerColor || undefined) }}>
            {me?.banner && (me.bannerMediaType?.startsWith('video/')
              ? <video src={resolveProfileMediaUrl(me.banner)} autoPlay muted loop playsInline />
              : <img src={resolveProfileMediaUrl(me.banner)} alt="" loading="eager" decoding="async" fetchPriority="high" onError={event => { event.currentTarget.style.display = 'none' }} />)}
          </span>
          <span className={styles.profileIdentity}><Avatar user={me} size={56} showStatus loading="eager" /><span><strong>{me?.displayName || me?.username || 'Duckie account'}</strong><small>@{me?.username || 'player'}</small></span></span>
          <span className={styles.profileStatus}><span>{t('Status:')}</span><b>{t(statusLabel(me?.status))}</b></span>
        </button>
        <section className={styles.rosterBlock}><div className={styles.blockTitle}>Arkadaşların ne yapıyor?</div>{filteredActivities.length ? filteredActivities.map(({ friend, activity }) => {
          const gameActivity = activity.type === 'game' || activity.type === 'playing'
          const gameLogo = activity.logoUrl || activity.coverUrl || imageFor(activity)
          const voice = activity.voice || friend.voice
          const voiceServer = voice?.serverId ? servers.find(item => String(item.id) === String(voice.serverId)) : null
          const voiceServerName = voice?.serverName || voiceServer?.name || (voice?.serverId === 'dm' ? 'Direkt arama' : 'Sunucu')
          return <article className={styles.activityFriend} key={`${friend.id}:activity`}>
            <button type="button" className={styles.activityFriendHeading} onClick={() => setPreviewFriendId(friend.id)}><Avatar user={friend} size={32} showStatus loading="eager" /><span><strong>{friend.displayName || friend.username}</strong><small>{gameActivity && voice?.channelId ? 'Oyunda ve seste' : gameActivity ? 'Oyunda' : voice?.channelId ? 'Ses kanalında' : (activity.name || activity.details || 'Etkinlikte')}</small></span><time>{activity.live ? 'CANLI' : 'ŞİMDİ'}</time></button>
            <div className={styles.activityChips}>
              {gameActivity && <span className={styles.activityChip} title={activity.name || 'Oyun'}><span className={styles.activityChipImage}><GamepadMark />{gameLogo && <img src={gameLogo} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.style.display = 'none' }} />}</span><span className={styles.activityChipCopy}><small>Oynuyor · {formatElapsed(activity, now)}</small><strong>{activity.name || activity.details || 'Oyun'}</strong></span></span>}
              {voice?.channelId && <span className={styles.activityChip} title={`${voice.channelName || 'Ses odası'} · ${voiceServerName}`}><span className={styles.activityChipImage}><VoiceIcon />{voiceServer?.icon && <img src={voiceServer.icon} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.style.display = 'none' }} />}</span><span className={styles.activityChipCopy}><small>{voiceServerName}</small><strong>{voice.channelName || 'Ses odası'}</strong></span>{voice.serverId && voice.serverId !== 'dm' && <button type="button" className={styles.activityChipJoin} onClick={() => joinFriendVoice(voice)}>Katıl</button>}</span>}
            </div>
          </article>
        }) : <div className={styles.friendActivityEmpty}><span><GamepadMark /></span><strong>Şu anda gösterilecek arkadaş etkinliği yok.</strong><small>Arkadaşlarının paylaştığı oyunlar ve etkinlikler burada görünür.</small></div>}</section>
        {previewActivity && <div className={styles.activityPreviewBackdrop} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPreviewFriendId('') }}><section className={styles.activityPreview} role="dialog" aria-modal="true" aria-label="Arkadaş etkinliği"><button type="button" className={styles.activityPreviewClose} onClick={() => setPreviewFriendId('')} aria-label="Kapat">×</button><div className={styles.activityPreviewIdentity}><Avatar user={previewActivity.friend} size={52} showStatus /><div><strong>{previewActivity.friend.displayName || previewActivity.friend.username}</strong><small>@{previewActivity.friend.username}</small></div></div>{(previewActivity.activity.type === 'game' || previewActivity.activity.type === 'playing') && <div className={styles.activityPreviewGame}>{imageFor(previewActivity.activity) && <img src={imageFor(previewActivity.activity)} alt="" />}<span><small>Oynuyor</small><strong>{previewActivity.activity.name || previewActivity.activity.details}</strong></span></div>}{(previewActivity.activity.voice?.channelId || previewActivity.friend.voice?.channelId) && <div className={styles.activityPreviewVoice}><VoiceIcon /><span><small>Ses kanalı</small><strong>{previewActivity.activity.voice?.channelName || previewActivity.friend.voice?.channelName || 'Ses odası'}</strong><small>{previewActivity.activity.voice?.serverName || previewActivity.friend.voice?.serverName || 'Duckie sunucusu'}</small></span></div>}<div className={styles.activityPreviewActions}>{(previewActivity.activity.voice?.channelId || previewActivity.friend.voice?.channelId) && <button type="button" onClick={() => { joinFriendVoice(previewActivity.activity.voice || previewActivity.friend.voice, previewActivity.friend.id); setPreviewFriendId('') }}>Ses kanalına katıl</button>}<button type="button" onClick={() => { openChat(previewActivity.friend); setPreviewFriendId('') }}>Mesaj gönder</button></div></section></div>}
      </aside>
    </div> : <div className={styles.chatView}>
      <main className={styles.chatMain}>
        {selectedFriend ? <>
          <div className={styles.chatHeader}><Avatar user={selectedFriend} size={34} showStatus /><div><strong>{selectedFriend.displayName || selectedFriend.username}</strong><small>@{selectedFriend.username}</small></div><button type="button" title="Profili aç" onClick={() => openProfileModal(selectedFriend.id)}>•••</button></div>
          <div className={styles.chatMessages}>
            {chatMessages.length ? chatMessages.map(message => {
              const mine = message.author?.id === me?.id
              const author = mine ? me : selectedFriend
              return <article className={styles.chatMessage} key={message.id}><Avatar user={{ ...author, ...message.author, avatar: message.author?.avatar || author?.avatar, avatarMediaKey: message.author?.avatarMediaKey || author?.avatarMediaKey, avatarMediaType: message.author?.avatarMediaType || author?.avatarMediaType }} size={36} /><div><div className={styles.chatMeta}><strong>{message.author?.displayName || message.author?.username || author?.displayName || author?.username}</strong><time>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.content}</p></div></article>
            }) : <div className={styles.chatEmpty}>{t('Start a conversation with')} {selectedFriend.displayName || selectedFriend.username}.</div>}
            <div ref={chatBottomRef} />
          </div>
          {chatNotice && <div className={styles.chatNotice}>{chatNotice}</div>}
          <form className={styles.chatComposer} onSubmit={submitChat}><input value={chatInput} onChange={event => setChatInput(event.target.value)} placeholder={`${t('Send a message to')} @${selectedFriend.username}...`} aria-label={t('Direkt mesaj yaz')} /><button disabled={!chatInput.trim()} aria-label={t('Mesaj gönder')}>➤</button></form>
        </> : <div className={styles.chatEmpty}>{t('Add a friend to start a focused chat.')}</div>}
      </main>
      {selectedFriend && <aside className={styles.chatProfile}><div className={styles.chatProfileBanner} style={{ background: selectedFriend.banner ? `center / cover url("${resolveProfileMediaUrl(selectedFriend.banner)}")` : selectedFriend.bannerColor || undefined }} /><Avatar user={selectedFriend} size={76} showStatus /><h2>{selectedFriend.displayName || selectedFriend.username}</h2><span>@{selectedFriend.username}</span><div className={styles.profileDivider} /><h3>{t('ABOUT')}</h3><p>{selectedFriend.bio || t('No profile information yet.')}</p><div className={styles.profileDivider} /><h3>{t('DUCKIE MEMBER SINCE')}</h3><p>{selectedFriend.createdAt ? new Date(selectedFriend.createdAt).toLocaleDateString() : t('Member')}</p><button type="button" onClick={() => openProfileModal(selectedFriend.id)}>{t('View Full Profile')}</button></aside>}
    </div>}
  </section>
}

function getHomeGreeting(timestamp) {
  const hour = new Date(timestamp).getHours()
  if (hour < 6) return 'İyi geceler'
  if (hour < 12) return 'Günaydın'
  if (hour < 18) return 'İyi günler'
  return 'İyi akşamlar'
}

function formatHomeDate(timestamp) {
  const value = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(new Date(timestamp))
  return value.charAt(0).toLocaleUpperCase('tr-TR') + value.slice(1)
}

function ActivityCard({ friend, activity, now, onMessage, onLaunch, onJoinVoice, onWatch }) {
  const { t } = useI18n()
  const type = activity.type === 'game' || activity.type === 'playing' ? 'game' : 'other'
  const voice = friend.voice || activity.voice
  const image = imageFor(activity)
  return <article className={styles.activityCard}>
    <div className={styles.activityCardHead}><button type="button" className={styles.activityIdentity} onClick={onMessage}><Avatar user={friend} size={40} showStatus /><span><strong>{friend.displayName || friend.username}</strong><small>{t(type === 'game' ? 'Playing' : 'Active')} {activity.name || activity.details || t('Duckie activity')}</small></span></button><i className={styles.onlineDot}>●</i></div>
    {image ? <div className={styles.activityImage}><img src={image} alt={activity.name || t('Activity artwork')} />{activity.live && <b>{t('LIVE STREAM')}</b>}{type === 'game' && <span className={styles.activityElapsed}>{formatElapsed(activity, now)}</span>}</div> : <div className={styles.activityDetails}><span>{activity.details || activity.name || t('Shared activity')}</span>{type === 'game' && <strong>{formatElapsed(activity, now)}</strong>}</div>}
    <button className={styles.activityButton} type="button" disabled={type === 'game' && !canLaunch(activity) && !(voice?.channelId && voice?.serverId)} onClick={type === 'game' ? (canLaunch(activity) ? onLaunch : onJoinVoice) : activity.live ? onWatch : onMessage}>{t(type === 'game' ? (canLaunch(activity) ? '▶ Launch Game' : voice?.channelId && voice?.serverId ? 'Join Voice Room' : 'No launch link') : activity.live ? '◉ Watch Stream' : voice?.channelId && voice?.serverId ? 'Join Voice Room' : 'Message Friend')}</button>
  </article>
}

function readActivity(friend) {
  const raw = friend?.activity || friend?.currentActivity || null
  if (!raw || raw.active === false) return null
  if (typeof raw === 'string') return { type: 'other', name: raw, startedAt: null }
  return raw.name || raw.details ? raw : null
}
function isLiveActivity(activity) { return ['game', 'playing'].includes(activity.type) || Boolean(activity.live) }
function activityStart(activity) {
  const raw = activity?.startedAt || activity?.startTime || activity?.since
  if (!raw) return null
  const timestamp = typeof raw === 'number' ? raw : new Date(raw).getTime()
  return Number.isFinite(timestamp) ? timestamp : null
}
function collectVoiceLounges(friends, presence, participants) {
  const groups = new Map()
  const friendById = new Map(friends.map(friend => [String(friend.id), friend]))
  const friendIds = new Set(friendById.keys())
  const add = user => {
    if (!user?.id) return
    const friend = friendById.get(String(user.id))
    if (!friend) return
    const member = { ...friend, ...user }
    const voice = user?.voice || user?.activity?.voice || friend?.voice || friend?.activity?.voice
    if (!voice?.channelId) return
    const id = `${voice.serverId || ''}:${voice.channelId}`
    const group = groups.get(id) || { ...voice, id, channelName: voice.channelName || 'Ses odası', members: [] }
    if (!group.members.some(item => String(item.id) === String(member.id))) group.members.push({ ...member, voice })
    groups.set(id, group)
  }
  // Presence carries the authoritative channel membership. Friend status can
  // lag briefly during a voice join, so do not gate room visibility on it.
  presence.forEach(add)
  friends.forEach(add)
  participants.forEach(participant => {
    if (friendIds.has(String(participant.user?.id))) add(participant.user)
  })
  return [...groups.values()]
}
function imageFor(activity) {
  const image = activity?.logoUrl || activity?.image || activity?.artwork || activity?.coverUrl || activity?.thumbnail || activity?.largeImageUrl || activity?.artUrl || activity?.gameImage
  if (image) return image
  const steamAppId = String(activity?.steamAppId || '')
  return /^\d+$/.test(steamAppId) ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamAppId}/header.jpg` : ''
}
function GamepadMark() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 8h9a4.5 4.5 0 0 1 4.35 3.35l1.02 3.83a2.4 2.4 0 0 1-3.91 2.38l-2.12-1.8H8.16l-2.12 1.8a2.4 2.4 0 0 1-3.91-2.38l1.02-3.83A4.5 4.5 0 0 1 7.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M7 10.5v4M5 12.5h4m6.5-.5h.01m3 2h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg> }
function launchUrlFor(activity) {
  const launchUrl = activity?.launchUrl || activity?.url || activity?.protocolUrl
  if (launchUrl) return launchUrl
  const steamAppId = String(activity?.steamAppId || '')
  return /^\d+$/.test(steamAppId) ? `steam://run/${steamAppId}` : ''
}
function canLaunch(activity) { return Boolean(launchUrlFor(activity)) }
function activityLabel(activity) { if (!activity) return 'Online & Ready'; if (activity.type === 'game' || activity.type === 'playing') return `Playing ${activity.name}`; return activity.name || 'Active' }
function statusLabel(status) { if (status === 'idle') return 'Away'; if (status === 'dnd') return 'Do Not Disturb'; if (status === 'invisible' || status === 'offline') return 'Invisible'; return 'Online & Ready' }
function friendPresenceLabel(friend) { if (['idle', 'dnd', 'invisible', 'offline'].includes(friend?.status)) return statusLabel(friend.status); return activityLabel(readActivity(friend)) }
function formatElapsed(activity, now) { const raw = activity?.startedAt || activity?.startTime || activity?.since; if (!raw) return '00:00:00'; const start = typeof raw === 'number' ? raw : new Date(raw).getTime(); if (!Number.isFinite(start)) return '00:00:00'; const total = Math.max(0, Math.floor((now - start) / 1000)); const hours = Math.floor(total / 3600); const minutes = Math.floor((total % 3600) / 60); const seconds = total % 60; return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` }

function MonitorIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg> }
function VoiceIcon() { return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/></svg> }
function ChatMark() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v12H9l-5 4z"/></svg> }
function ShopMark() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 9.5 5 4h14l1.5 5.5" /><path d="M3.5 9.5c0 1.4 1.1 2.5 2.6 2.5s2.7-1.1 2.7-2.5c0 1.4 1.2 2.5 2.7 2.5s2.6-1.1 2.6-2.5c0 1.4 1.2 2.5 2.7 2.5s2.6-1.1 2.6-2.5" /><path d="M5 12v8h14v-8" /><path d="M10 20v-4.5h4V20" /></svg> }
