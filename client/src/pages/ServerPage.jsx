import useStickToBottom from '../utils/useStickToBottom'
import { CopyIdItem } from '../components/ContextMenu/ContextMenu'
import { isDeveloperMode } from '../utils/developerMode'
import { EventsPanel, MessagePoll, PollComposer, ThreadComposer } from '../components/Platform/PlatformParts'
import NextGenPanel from '../components/NextGen/NextGenPanel'
import { SmartCard, SmartCardComposer } from '../components/NextGen/SmartCards'
import { NotificationMenu, PinsPanel, SearchPanel } from '../components/Platform/ChannelHeaderPanels'
import { getChannelNotificationLevel, subscribeChannelNotifications } from '../utils/channelNotifications'
import GifPicker, { GifButton, MessageGif } from '../components/Gifs/GifPicker'
import { EphemeralNote, InteractionHeader, InteractionModalHost, LoadingResponse, MessageComponents, MessageEmbeds, MessageExtras, SlashSuggestions, parseSlashInput, sendInteraction, useChannelCommands } from '../components/Bots/BotMessageParts'
import { appAlert, appConfirm, appPrompt } from '../utils/appDialog'
import { useState, useRef, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import useStore from '../store/useStore'
import { NAME_STYLES, nameEffectCss, nameStyleCss } from '../store/profileStyles'
import Avatar from '../components/Avatar/Avatar'
import { hasNameplate, Nameplate } from '../components/CosmeticEffects'
import ServerTagIcon from '../components/ServerTagIcon'
import ServerOwnerCrown from '../components/ServerOwnerCrown'
import ServerInviteEmbed from '../components/ServerInviteEmbed'
import { createGuildInvite, extractInviteCodes, invitePath, normalizeInviteCode } from '../utils/guildInvites'
import { resolveMentionIds } from '../utils/mentions'
import MentionInput from '../components/MentionInput'
import MentionText from '../components/MentionText'
import MessageAttachment from '../components/MessageAttachment'
import { uploadMessageMedia, MAX_MESSAGE_UPLOAD_BYTES, SUPPORTED_MESSAGE_MEDIA_TYPES } from '../utils/messageMedia'
import { IconChannel, IconSearch, IconBell, IconPin, IconMembers, IconSend, IconPlus } from '../components/Icons'
import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'
import { getRealtimeSocket } from '../components/Voice/DirectCallListener'
import styles from './ServerPage.module.css'
import { RichMessage } from '../components/CodeBlock'
import { setVisibleInterval } from '../utils/visibleInterval'

const QUICK_REACTIONS = ['GG', '+1', 'LOL', 'WP', 'OK', 'Nice']

export default function ServerPage() {
  const { serverId, channelId } = useParams()
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [gifOpen, setGifOpen] = useState(false)
  // Anket, alt başlık ve etkinlik pencereleri
  const [pollOpen, setPollOpen] = useState(false)
  const [threadFrom, setThreadFrom] = useState(null)
  const [eventsOpen, setEventsOpen] = useState(false)
  // Sağ üst düğmelerin panelleri: 'search' | 'pins' | 'notifications'
  const [headerPanel, setHeaderPanel] = useState('')
  // Yeni Nesil paneli: { tab, message } (mesaj menüsünden açılınca ilgili mesajla)
  const [nextGen, setNextGen] = useState(null)
  const [cardComposerOpen, setCardComposerOpen] = useState(false)
  const [membersHidden, setMembersHidden] = useState(() => { try { return localStorage.getItem('duckie-members-hidden') === 'true' } catch { return false } })
  const [notificationLevel, setNotificationLevel] = useState(() => getChannelNotificationLevel(channelId))
  useEffect(() => { setNotificationLevel(getChannelNotificationLevel(channelId)); return subscribeChannelNotifications(() => setNotificationLevel(getChannelNotificationLevel(channelId))) }, [channelId])
  const toggleMembers = () => setMembersHidden(hidden => { try { localStorage.setItem('duckie-members-hidden', String(!hidden)) } catch {} return !hidden })
  // Uygulama komutları ve etkileşim hataları
  const commands = useChannelCommands(serverId, channelId)
  const [files, setFiles] = useState([])
  const [sending, setSending] = useState(false)
  const [attachmentError, setAttachmentError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [messageMenu, setMessageMenu] = useState(null)
  const [reactionPicker, setReactionPicker] = useState(false)
  const [forwardPicker, setForwardPicker] = useState(false)
  const [editingMessage, setEditingMessage] = useState(null)
  const [editText, setEditText] = useState('')
  const [replyTarget, setReplyTarget] = useState(null)
  const [memberMenu, setMemberMenu] = useState(null)
  const [inviteShareLink, setInviteShareLink] = useState('')
  const [memberRoleMenu, setMemberRoleMenu] = useState(false)
  const [timeoutMenu, setTimeoutMenu] = useState(false)
  const [typingUsers, setTypingUsers] = useState([])
  const bottomRef = useRef(null)
  const fileRef = useRef(null)
  const inputRef = useRef(null)
  const lastTypingSentAt = useRef(0)

  const servers = useStore(s => s.servers)
  const messages = useStore(s => s.messages)
  const sendMessage = useStore(s => s.sendMessage)
  const editMessage = useStore(s => s.editMessage)
  const deleteMessage = useStore(s => s.deleteMessage)
  const toggleMessagePin = useStore(s => s.toggleMessagePin)
  const toggleMessageReaction = useStore(s => s.toggleMessageReaction)
  const forwardMessage = useStore(s => s.forwardMessage)
  const me = useStore(s => s.me)
  const inVoiceChannel = useStore(s => s.inVoiceChannel)
  const friends = useStore(s => s.friends)
  const directMessages = useStore(s => s.directMessages)
  const openProfileModal = useStore(s => s.openProfileModal)
  const openDirectMessage = useStore(s => s.openDirectMessage)
  const voiceParticipants = useStore(s => s.voiceParticipants)
  const voicePresence = useStore(s => s.voicePresence)
  const setMemberRole = useStore(s => s.setMemberRole)
  const timeoutServerMember = useStore(s => s.timeoutServerMember)
  const kickServerMember = useStore(s => s.kickServerMember)
  const banServerMember = useStore(s => s.banServerMember)
  const blockUser = useStore(s => s.blockUser)
  const sendFriendRequest = useStore(s => s.sendFriendRequest)
  const updateServer = useStore(s => s.updateServer)
  const markMentionsRead = useStore(s => s.markMentionsRead)
  const loadChannelMessages = useStore(s => s.loadChannelMessages)
  const refreshJoinedServers = useStore(s => s.refreshJoinedServers)

  const server = servers.find(item => String(item.id) === String(serverId))
  const channel = (server?.channels || []).find(item => String(item.id) === String(channelId))
  // Üye listesi yalnızca bu sunucunun ses görünümü açıkken gizlenir; seste olmak tek başına gizlemez
  const voiceViewOpenHere = useStore(state => state.voiceViewOpen)
  const voiceFocused = Boolean(voiceViewOpenHere && inVoiceChannel?.serverId && String(inVoiceChannel.serverId) === String(server?.id || ''))
  const channelMessages = messages[channelId] || []
  const serverMembers = new Map((server?.members || []).map(member => [String(member.id), member]))
  const mergeVoiceMember = member => {
    const voice = member?.voice
    if (!member?.id || String(voice?.serverId || '') !== String(server?.id || '')) return
    const existing = serverMembers.get(String(member.id))
    serverMembers.set(String(member.id), { ...existing, ...member, voice: { ...(existing?.voice || {}), ...(voice || {}) } })
  }
  voicePresence.forEach(mergeVoiceMember)
  voiceParticipants.forEach(participant => mergeVoiceMember(participant.user))
  const allMembers = [...serverMembers.values()]
  const onlineMembers = allMembers.filter(member => !['offline', 'invisible'].includes(member.status))
  const offlineMembers = allMembers.filter(member => ['offline', 'invisible'].includes(member.status))
  const orderedRoles = [...(server?.roles || [])].map((role, index) => ({ role, index })).sort((left, right) => (left.role.position ?? left.index) - (right.role.position ?? right.index)).map(item => item.role)
  const buildRoleSections = members => {
    const sections = []
    let ungrouped = members
    for (const role of orderedRoles.filter(item => item.separateMembers && item.name !== '@everyone')) {
      const grouped = ungrouped.filter(member => member.id !== server?.ownerId && (member.roleIds || []).includes(role.id))
      if (grouped.length) sections.push({ role, members: grouped })
      const groupedIds = new Set(grouped.map(member => String(member.id)))
      ungrouped = ungrouped.filter(member => !groupedIds.has(String(member.id)))
    }
    if (ungrouped.length) sections.push({ role: null, members: ungrouped })
    return sections
  }
  const roleSections = buildRoleSections(onlineMembers)
  const contextMember = server?.members?.find(member => member.id === memberMenu?.member?.id) || memberMenu?.member
  const currentServerMember = server?.members?.find(member => member.id === me?.id)
  const currentPermissions = (currentServerMember?.roleIds || []).flatMap(id => server?.roles?.find(role => role.id === id)?.permissions || [])
  const isServerOwner = me?.id === server?.ownerId
  const canSendMessages = isServerOwner || !server?.roles?.length || currentPermissions.some(permission => ['sendMessages', 'send', 'manageServer', 'administrator'].includes(permission))
    // Kanal ayarları: "Yalnızca yöneticiler yazabilsin" ve "Herkes mesaj gönderebilsin" kapalıysa yönetici olmayan yazamaz (sunucu da reddeder)
    && (isServerOwner || currentPermissions.some(permission => ['manageServer', 'administrator'].includes(permission)) || !(channel?.readOnly || (channel?.everyoneCanSend === false && !(channel.overwrites || []).length)))
  const canManageRoles = isServerOwner || currentPermissions.some(permission => ['manageRoles', 'manageServer', 'administrator'].includes(permission))
  const canManageMessages = isServerOwner || currentPermissions.some(permission => ['manageMessages', 'manageServer', 'administrator'].includes(permission))
  const canTimeout = isServerOwner || currentPermissions.some(permission => ['moderateMembers', 'manageServer', 'administrator'].includes(permission))
  const canKick = isServerOwner || currentPermissions.some(permission => ['kickMembers', 'manageServer', 'administrator'].includes(permission))
  const canBan = isServerOwner || currentPermissions.some(permission => ['banMembers', 'manageServer', 'administrator'].includes(permission))

  useEffect(() => {
    if (serverId) void refreshJoinedServers()
  }, [serverId, refreshJoinedServers])

  useEffect(() => {
    if (!server) {
      void refreshJoinedServers()
      return
    }
    const firstTextChannel = (server.channels || []).find(item => item.type === 'text')
    // Öneriler, yamalar ve duyurular kendi görünümüyle açılır; yalnızca kanal yoksa veya ses kanalıysa ilk metin kanalına geçilir
    if ((!channel || !['text', 'suggestions', 'changelog', 'announcements'].includes(channel.type)) && firstTextChannel) {
      navigate(`/servers/${encodeURIComponent(server.id)}/channels/${encodeURIComponent(firstTextChannel.id)}`, { replace: true })
    }
  }, [channel, navigate, refreshJoinedServers, server, serverId])

  useStickToBottom(bottomRef, channelId, channelMessages.length)
  useEffect(() => { if (channelId) markMentionsRead(`channel:${channelId}`) }, [channelId, channelMessages.length, markMentionsRead])
  useEffect(() => {
    if (!serverId || !channelId || channel?.type !== 'text') return undefined
    loadChannelMessages(serverId, channelId)
    // New messages are pushed over Socket.IO. Keep a slower recovery fetch for
    // brief disconnects instead of reloading the whole channel every few seconds.
    return setVisibleInterval(() => loadChannelMessages(serverId, channelId), 30000)
  }, [serverId, channelId, channel?.type, loadChannelMessages])

  useEffect(() => {
    if (!serverId || !channelId || channel?.type !== 'text' || !me?.id) return undefined
    // Sunucu odası aboneliğini DirectCallListener yönetir; burada yalnızca yazıyor bilgisi dinlenir.
    const socket = getRealtimeSocket()
    const active = new Map()
    const publishActive = () => {
      const next = [...active.values()]
      setTypingUsers(current => current.length === next.length && current.every((user, index) => user.id === next[index]?.id && user.expiresAt === next[index]?.expiresAt) ? current : next)
    }
    const onTyping = event => {
      if (String(event?.serverId) !== String(serverId) || String(event?.channelId) !== String(channelId) || !event.user?.id || String(event.user.id) === String(me.id)) return
      active.set(String(event.user.id), { ...event.user, expiresAt: event.expiresAt || Date.now() + 4500 })
      publishActive()
      // Süre dolumu denetimi yalnızca yazan biri varken çalışır
      if (!cleanup) cleanup = window.setInterval(expire, 500)
    }
    let cleanup = 0
    const expire = () => {
      const now = Date.now()
      let changed = false
      for (const [id, user] of active) if (user.expiresAt <= now) { active.delete(id); changed = true }
      if (changed) publishActive()
      if (!active.size) { window.clearInterval(cleanup); cleanup = 0 }
    }
    socket.on('channel:typing', onTyping)
    return () => {
      socket.off('channel:typing', onTyping)
      window.clearInterval(cleanup)
      active.clear()
    }
  }, [serverId, channelId, channel?.type, me?.id])

  const handleTyping = value => {
    setInput(value)
    if (!value.trim() || !serverId || !channelId || !me?.id) return
    const now = Date.now()
    if (now - lastTypingSentAt.current < 900) return
    lastTypingSentAt.current = now
    getRealtimeSocket().emit('channel:typing', { serverId: String(serverId), channelId: String(channelId) })
  }

  useEffect(() => {
    const onFailed = event => { if (!event.detail?.channelId || String(event.detail.channelId) === String(channelId)) setAttachmentError(event.detail?.message || 'Uygulama yanıt vermedi.') }
    window.addEventListener('duckie:interaction-failed', onFailed)
    return () => window.removeEventListener('duckie:interaction-failed', onFailed)
  }, [channelId])

  // GIF gönderimi: mesaj sunucuya gider, yanıt kanala eklenir (diğerlerine canlı olayla ulaşır)
  const sendGif = async gif => {
    setAttachmentError('')
    try {
      const response = await fetch(apiUrl(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/messages`), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` }, body: JSON.stringify({ gif, ...(replyTarget ? { replyTo: { messageId: replyTarget.id } } : {}) }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'GIF gönderilemedi.')
      useStore.getState().receiveOwnChannelMessage(channelId, result.message)
      setReplyTarget(null)
    } catch (error) { setAttachmentError(error.message) }
  }

  const handleSend = async () => {
    if (!canSendMessages || sending || (!input.trim() && files.length === 0)) return
    const slash = input.trim().startsWith('/') && commands.length ? parseSlashInput(input, commands) : null
    // Komutta ek seçeneği varsa yazma alanındaki ilk dosya o seçeneğe yüklenir
    if (slash?.command && (files.length === 0 || slash.attachmentOption)) {
      const parsed = slash
      setAttachmentError('')
      try {
        const options = [...parsed.options]
        if (parsed.attachmentOption && files.length) options.push({ name: parsed.attachmentOption.name, value: (await uploadMessageMedia(files[0], { kind: 'channel', serverId, channelId })).id })
        await sendInteraction({ type: 'command', serverId, channelId, commandId: parsed.command.id, commandName: parsed.command.name, applicationId: parsed.command.applicationId, subcommandGroup: parsed.subcommandGroup, subcommand: parsed.subcommand, options })
        setInput('')
        setFiles([])
      } catch (error) { setAttachmentError(error.message) }
      return
    }
    if (files.length === 0 && input.trim().startsWith('/') && commands.length) {
      const parsed = slash
      if (parsed?.error && (parsed.known || (/^\/\S+/.test(input.trim()) && !input.trim().includes(' ')))) { setAttachmentError(parsed.error); return }
    }
    if (files.length === 0) {
      const content = input
      const reply = replyTarget ? { id: replyTarget.id, author: replyTarget.author.displayName || replyTarget.author.username, content: replyTarget.content } : null
      const mentionUsers = [me, ...(server.members || []), ...(friends || [])].filter(Boolean)
      const mentions = resolveMentionIds(content, mentionUsers)
      setInput('')
      setReplyTarget(null)
      setAttachmentError('')
      void sendMessage(channelId, content, [], reply, mentions).then(result => {
        // Gönderilemeyen metin kaybolmasın: kutu boşsa geri yazılır
        if (!result?.ok) { setAttachmentError(result?.message || 'Mesaj gönderilemedi.'); setInput(current => current || content) }
      }).catch(error => { setAttachmentError(error.message || 'Mesaj gönderilemedi.'); setInput(current => current || content) })
      return
    }
    setSending(true)
    setAttachmentError('')
    try {
      const attachments = []
      for (const file of files) attachments.push(await uploadMessageMedia(file, { kind: 'channel', serverId, channelId }))
      const mentionUsers = [me, ...(server.members || []), ...(friends || [])].filter(Boolean)
      const result = await sendMessage(channelId, input, attachments, replyTarget ? { id: replyTarget.id, author: replyTarget.author.displayName || replyTarget.author.username, content: replyTarget.content } : null, resolveMentionIds(input, mentionUsers))
      if (!result?.ok) throw new Error(result?.message || 'Mesaj gönderilemedi.')
      setInput('')
      setFiles([])
      setReplyTarget(null)
    } catch (error) {
      setAttachmentError(error.message || 'Dosyalar gönderilemedi.')
    } finally { setSending(false) }
  }

  const handleFileChange = (e) => {
    addFiles(Array.from(e.target.files))
    e.target.value = ''
  }

  const addFiles = (selected) => {
    const valid = selected.filter(file => SUPPORTED_MESSAGE_MEDIA_TYPES.has(file.type))
    const oversized = valid.find(file => file.size > MAX_MESSAGE_UPLOAD_BYTES)
    if (selected.length !== valid.length) setAttachmentError('Yalnızca fotoğraf ve video ekleyebilirsin.')
    else if (oversized) setAttachmentError(`${oversized.name}: dosya başına en fazla 40 MB yükleyebilirsin.`)
    else setFiles(prev => {
      if (prev.length + valid.length > 10) { setAttachmentError('Bir mesaja en fazla 10 dosya ekleyebilirsin.'); return prev }
      setAttachmentError('')
      return [...prev, ...valid]
    })
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const dropped = Array.from(e.dataTransfer.files)
    const valid = dropped.filter(file => SUPPORTED_MESSAGE_MEDIA_TYPES.has(file.type) && file.size <= MAX_MESSAGE_UPLOAD_BYTES)
    if (valid.length !== dropped.length) setAttachmentError('Yalnızca 40 MB altındaki fotoğraf ve videoları ekleyebilirsin.')
    setFiles(prev => [...prev, ...valid].slice(0, 10))
  }

  const removeFile = (i) => setFiles(prev => prev.filter((_, idx) => idx !== i))

  const openMessageMenu = (event, message) => {
    event.preventDefault()
    setReactionPicker(false)
    setForwardPicker(false)
    setMessageMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 274)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - (isDeveloperMode() ? 510 : 430))),
      message,
    })
  }

  const openMemberMenu = (event, member) => {
    event.preventDefault()
    event.stopPropagation()
    setMemberRoleMenu(false)
    setTimeoutMenu(false)
    setMemberMenu({
      member,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 324)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - (isDeveloperMode() ? 630 : 590))),
    })
  }

  const closeMemberMenu = () => { setMemberMenu(null); setMemberRoleMenu(false); setTimeoutMenu(false) }

  const copyServerInvite = async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me?.username }
    const updated = { ...server, invites: [...(server.invites || []), invite] }
    const result = await createGuildInvite(updated, code)
    if (!result.ok) { closeMemberMenu(); return }
    updateServer(server.id, { invites: updated.invites }, 'Davet bağlantısı oluşturuldu')
    setInviteShareLink(result.url)
    try { await navigator.clipboard.writeText(result.url) } catch {}
    closeMemberMenu()
  }

  // Etkinlik satırı: "Oynuyor X", "İzliyor X" … ya da özel durum
  const ACTIVITY_LABELS = { playing: 'Oynuyor', streaming: 'Yayında', listening: 'Dinliyor', watching: 'İzliyor', competing: 'Yarışıyor' }
  const memberActivityText = profile => {
    const activity = profile?.activity
    if (activity?.type === 'custom') return activity.state || activity.name || ''
    if (activity?.name && (profile.isBot || activity.source === 'bot' || activity.source === 'activity')) return `${ACTIVITY_LABELS[activity.type] || 'Oynuyor'} ${activity.name}${activity.details ? ` · ${activity.details}` : ''}`
    return profile?.customStatus || ''
  }
  const renderMember = member => {
    const friendProfile = (friends || []).find(friend => String(friend.id) === String(member.id))
    const dmProfile = directMessages?.[member.id]?.user
    const profiles = String(member.id) === String(me?.id) ? [me, dmProfile, friendProfile, member] : [dmProfile, friendProfile, member]
    const activeNameplate = profiles.find(candidate => hasNameplate(candidate?.nameplate))?.nameplate || ''
    const profile = { ...member, ...(friendProfile || {}), ...(dmProfile || {}), ...(String(member.id) === String(me?.id) ? me : {}) }
    return <button key={member.id} type="button" className={`${styles.memberRow} ${hasNameplate(activeNameplate) ? styles.memberRowPlated : ''}`} onClick={() => openProfileModal({ userId: member.id, serverId: server.id })} onContextMenu={event => openMemberMenu(event, member)}>
      <Avatar user={member} size={32} showStatus />
      {hasNameplate(activeNameplate) && <Nameplate nameplate={activeNameplate} wide backgroundOnly />}
      <div><div className={`${styles.memberName} ${member.id === server.ownerId ? styles.memberNameOwner : ''}`}>{profile.displayName || profile.username}{member.isBot && <span className={styles.botTag}>BOT</span>}{member.id === server.ownerId && <ServerOwnerCrown />}{getMemberRole(member, server) && <span className={styles.memberRole} style={{ color: getMemberRole(member, server).color }}>{getMemberRole(member, server).name}</span>}{server.tag?.enabled && (server.memberTags?.[member.id] || member.serverTagClaimed) && <span className={styles.guildTag} style={{ color: server.tag.color, borderColor: `${server.tag.color}66`, background: `${server.tag.color}24` }}><ServerTagIcon icon={server.tag.icon} size={15} /> {server.tag.text}</span>}</div>{memberActivityText(profile) && <span className={styles.memberActivity} title={memberActivityText(profile)}>{memberActivityText(profile)}</span>}</div>
    </button>
  }

  const reactToMessage = (message, emoji) => {
    toggleMessageReaction(channelId, message.id, emoji, me?.id)
    setMessageMenu(null)
    setReactionPicker(false)
  }

  const beginReply = message => {
    setReplyTarget(message)
    setMessageMenu(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const beginEdit = message => {
    setEditingMessage(message.id)
    setEditText(message.content || '')
    setMessageMenu(null)
  }

  const saveEdit = event => {
    event.preventDefault()
    if (editText.trim()) editMessage(channelId, editingMessage, editText.trim())
    setEditingMessage(null)
  }

  if (!server) {
    return (
      <div className={styles.noChannel}>
        <p>Sunucu bulunamadı veya henüz yükleniyor.</p>
        <button type="button" onClick={() => navigate('/friends')}>Sunucu listesine dön</button>
      </div>
    )
  }
  if (channel?.type === 'suggestions') return <SuggestionsChannel server={server} />
  if (channel?.type === 'announcements' || channel?.type === 'changelog') return <OfficialFeedChannel type={channel.type} />
  if (!channel || channel.type !== 'text') {
    const hasTextChannel = (server.channels || []).some(item => item.type === 'text')
    return <div className={styles.noChannel}><p>{hasTextChannel ? 'Metin kanalı açılıyor…' : 'Bu sunucuda henüz metin kanalı yok.'}</p><button type="button" onClick={() => navigate('/friends')}>Sunucu listesine dön</button></div>
  }

  return (
    <div
      className={`${styles.page} ${voiceFocused ? styles.voiceViewOpen : ''}`}
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <InteractionModalHost />
      {pollOpen && <PollComposer serverId={serverId} channelId={channelId} onClose={() => setPollOpen(false)} onError={setAttachmentError} />}
      {threadFrom && <ThreadComposer serverId={serverId} channelId={channel?.type === 'thread' ? channel.parentId : channelId} message={threadFrom === 'new' ? null : threadFrom} onClose={() => setThreadFrom(null)} onError={setAttachmentError} onCreated={thread => navigate(`/servers/${serverId}/channels/${thread.id}`)} />}
      {nextGen && server && channel && <NextGenPanel server={server} channel={channel} me={me} servers={servers} messages={channelMessages} initial={nextGen} onNavigate={threadId => navigate(`/servers/${serverId}/channels/${threadId}`)} onClose={() => setNextGen(null)} />}
      {cardComposerOpen && <SmartCardComposer serverId={serverId} channelId={channelId} onClose={() => setCardComposerOpen(false)} onError={setAttachmentError} />}
      {headerPanel === 'search' && <SearchPanel serverId={serverId} channelId={channelId} channelName={channel?.name || ''} onClose={() => setHeaderPanel('')} />}
      {headerPanel === 'pins' && <PinsPanel serverId={serverId} channelId={channelId} canManage={canManageMessages} onClose={() => setHeaderPanel('')} />}
      {headerPanel === 'notifications' && <NotificationMenu channelId={channelId} onClose={() => setHeaderPanel('')} />}
      {eventsOpen && <EventsPanel server={server} canManage={isServerOwner || currentPermissions.some(permission => ['manageEvents', 'manageServer', 'administrator'].includes(permission))} onClose={() => setEventsOpen(false)} />}
      {inviteShareLink && <div className={styles.inviteShareToast} role="status"><span>Davet bağlantısı hazır</span><input aria-label="Sunucu davet bağlantısı" readOnly value={inviteShareLink} onFocus={event => event.currentTarget.select()} /><button type="button" onClick={() => setInviteShareLink('')} aria-label="Kapat">×</button></div>}
      {dragging && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropBox}>
            <div className={styles.dropIcon} aria-hidden="true">▱</div>
            <p># {channel.name} kanalına dosya yükle</p>
          </div>
        </div>
      )}

      {/* Topbar */}
      <div className={styles.topbar}>
        <IconChannel size={20} color="var(--channel-icon)" />
        <span className={styles.channelName}>{channel.name}</span>
        <div className={styles.topbarActions}>
          <button className={styles.iconBtn} title="Yeni Nesil: harita, oynatma, dallar, bilgi, kararlar" aria-label="Yeni Nesil özellikleri" onClick={() => setNextGen({ tab: 'map' })}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M6 7a2 2 0 1 0 0-.01M18 5a2 2 0 1 0 0-.01M12 19a2 2 0 1 0 0-.01M18 15a2 2 0 1 0 0-.01M7.7 8.2l3.2 8.6M8 6.6l8-1.4M13.6 17.8l2.9-1.7M18 7v6" /></svg></button>
          <button className={styles.iconBtn} title="Ara" aria-label="Kanalda ara" onClick={() => setHeaderPanel('search')}><IconSearch size={18} /></button>
          <button className={styles.iconBtn} title="Etkinlikler" aria-label="Etkinlikler" onClick={() => setEventsOpen(true)}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2Zm12 8H5v9h14v-9ZM5 8h14V6H5v2Zm2 4h4v4H7v-4Z" /></svg></button>
          <button className={`${styles.iconBtn} ${notificationLevel !== 'all' ? styles.iconBtnActive : ''}`} title={notificationLevel === 'none' ? 'Bildirimler kapalı' : notificationLevel === 'mentions' ? 'Yalnızca bahsedilmeler' : 'Bildirimler'} aria-label="Kanal bildirimleri" onClick={() => setHeaderPanel('notifications')}>{notificationLevel === 'none' ? <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5-6.7V3.5a2 2 0 0 0-4 0v.8A7 7 0 0 0 5 11v5l-2 2v1h16.2l-.2-.2V16ZM3.3 2 2 3.3l18.7 18.7 1.3-1.3L3.3 2Z" /></svg> : <IconBell size={18} />}</button>
          <button className={styles.iconBtn} title="Sabitlenmişler" aria-label="Sabitlenmiş mesajlar" onClick={() => setHeaderPanel('pins')}><IconPin size={18} /></button>
          {!voiceFocused && <button className={`${styles.iconBtn} ${!membersHidden ? styles.iconBtnActive : ''}`} title={membersHidden ? 'Üye listesini göster' : 'Üye listesini gizle'} aria-label="Üye listesi" aria-pressed={!membersHidden} onClick={toggleMembers}><IconMembers size={18} /></button>}
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.messageColumn}>
          {/* Mesaj Alanı */}
          <div className={styles.msgArea}>
            <div className={styles.welcome}>
              <div className={styles.welcomeIconWrap}>
                <IconChannel size={36} color="white" />
              </div>
              <h2 className={styles.welcomeTitle}># {channel.name} kanalına hoş geldin!</h2>
              <p className={styles.welcomeSub}>Bu kanalın başlangıcı. Sürükle-bırak ile dosya yükleyebilirsin.</p>
            </div>

            {channelMessages.map((msg, i) => {
              const prev = channelMessages[i - 1]
              const grouped = prev && !msg.interaction && !msg.ephemeral && prev.author.id === msg.author.id &&
                new Date(msg.timestamp) - new Date(prev.timestamp) < 5 * 60 * 1000
              const authorMember = server.members?.find(member => member.id === msg.author.id)
              const messageAuthor = [me, ...(server.members || []), ...(friends || [])].find(member => member?.id === msg.author.id) || msg.author
              const authorRole = getMemberRole(authorMember, server)
              const hasServerTag = Boolean(server.tag?.enabled && (server.memberTags?.[msg.author.id] || authorMember?.serverTagClaimed))
              return (
                <div key={msg.id} data-message-id={msg.id} className={`${styles.msgRow} ${grouped ? styles.grouped : ''} ${msg.pinned ? styles.pinned : ''}`} onContextMenu={event => openMessageMenu(event, msg)}>
                  {!grouped ? <button type="button" className={styles.profileTrigger} aria-label={`${messageAuthor.displayName || messageAuthor.username} profilini aç`} onClick={() => openProfileModal({ userId: messageAuthor.id, serverId: server.id })}><Avatar user={messageAuthor} size={40} /></button> : <div className={styles.msgTimestamp}>{formatTime(msg.timestamp)}</div>}
                  <div className={styles.msgContent}>
                    {!grouped && (
                      <div className={styles.msgMeta}>
                        <button type="button" className={styles.profileName} onClick={() => openProfileModal({ userId: messageAuthor.id, serverId: server.id })}><span className={styles.msgUser} style={{ ...nameStyleCss(NAME_STYLES.find(style => style.id === messageAuthor.nameStyle) || NAME_STYLES[0]), ...nameEffectCss(messageAuthor.nameEffect, messageAuthor.nameColor || authorRole?.color || '#f2f3f5'), ...(authorRole?.style === 'solid' ? { color: authorRole.color } : {}) }}>{messageAuthor.displayName || messageAuthor.username}{messageAuthor.id === server.ownerId && <ServerOwnerCrown />}</span></button>
                        {(msg.author.isBot || messageAuthor.isBot) && <span className={styles.botTag}>BOT</span>}
                        {authorRole && <span className={`${styles.roleBadge} ${styles[`role_${authorRole.style || 'solid'}`]}`} style={{ '--role-color': authorRole.color }}>{authorRole.icon && <img src={authorRole.icon} alt="" />}{authorRole.name}</span>}
                        {hasServerTag && <span className={styles.guildTag} style={{ color: server.tag.color, borderColor: `${server.tag.color}66`, background: `${server.tag.color}24` }}><ServerTagIcon icon={server.tag.icon} size={15} /> {server.tag.text}</span>}
                        <span className={styles.msgTime}>{formatTime(msg.timestamp)}</span>
                        {msg.edited && <span className={styles.editedLabel}>(düzenlendi)</span>}
                      </div>
                    )}
                    {msg.forwardedFrom && <div className={styles.forwardedLabel}>↗ {msg.forwardedFrom} tarafından iletildi</div>}
                    <InteractionHeader message={msg} />
                    {msg.replyTo && <div className={styles.replyQuote}><strong>{msg.replyTo.author}</strong><span>{msg.replyTo.content || 'Ek'}</span></div>}
                    {editingMessage === msg.id ? (
                      <form className={styles.editForm} onSubmit={saveEdit}>
                        <input autoFocus value={editText} onChange={event => setEditText(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setEditingMessage(null) }} aria-label="Mesajı düzenle" />
                        <div><button type="submit">Kaydet</button><button type="button" onClick={() => setEditingMessage(null)}>İptal</button></div>
                      </form>
                    ) : msg.content && !msg.card && <RichMessage content={msg.content} renderText={(text, key) => <MessageContent key={key} content={text} className={styles.msgText} mentionIds={msg.mentionIds} users={[me, ...(server.members || []), ...(friends || [])]} onInviteClick={code => navigate(invitePath(code))} />} />}
                    <LoadingResponse message={msg} />
                    <MessageGif gif={msg.gif} />
                    <MessagePoll message={msg} serverId={serverId} channelId={channelId} meId={me?.id} />
                    {msg.card && <SmartCard message={msg} serverId={serverId} channelId={channelId} meId={me?.id} members={server.members || []} />}
                    {msg.thread?.id && <button type="button" className={styles.threadLink} onClick={() => navigate(`/servers/${serverId}/channels/${msg.thread.id}`)}>Alt başlık: {msg.thread.name}</button>}
                    <MessageExtras message={msg} />
                    <MessageEmbeds embeds={msg.embeds} message={msg} />
                    <MessageComponents message={msg} server={server} channelId={channelId} />
                    <EphemeralNote message={msg} />
                    {msg.attachments?.map((att, i) => (
                      <div key={i} className={styles.attachment}>
                        <MessageAttachment attachment={att} imageClassName={styles.attachImg} videoClassName={styles.attachVideo} fileClassName={styles.attachFile} />
                      </div>
                    ))}
                    {msg.reactions?.length > 0 && <div className={styles.reactions}>{msg.reactions.map(reaction => (
                      <button key={reaction.emoji} className={`${styles.reaction} ${(reaction.userIds || []).includes(me?.id) ? styles.reactionActive : ''}`} onClick={() => toggleMessageReaction(channelId, msg.id, reaction.emoji, me?.id)} title={`${(reaction.userIds || []).length} tepki`}>{reaction.emoji} <span>{(reaction.userIds || []).length}</span></button>
                    ))}</div>}
                  </div>
                </div>
              )
            })}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className={styles.inputArea} style={{ position: 'relative' }}>
            {gifOpen && <GifPicker onClose={() => setGifOpen(false)} onPick={sendGif} />}
            {!canSendMessages ? <div className={styles.readOnlyNotice}>Bu sunucuda kanalları görüntüleyebilirsin; mesaj gönderme iznin yok.</div> : <>
            <SlashSuggestions input={input} commands={commands} onPick={command => setInput(`/${command.name} `)} />
            {typingUsers.length > 0 && <div className={styles.typingIndicator} aria-live="polite"><span className={styles.typingDots}><i /><i /><i /></span>{typingUsers.length <= 2 ? `${typingUsers.map(user => user.displayName || user.username).join(' ve ')} yazıyor` : `${typingUsers.slice(0, 2).map(user => user.displayName || user.username).join(', ')} ve ${typingUsers.length - 2} kişi daha yazıyor`}</div>}
            {attachmentError && <div role="alert" className={styles.uploadError}>{attachmentError}</div>}
            {replyTarget && <div className={styles.replyComposer}><span><strong>{replyTarget.author.displayName || replyTarget.author.username}</strong> kişisine yanıt veriyorsun</span><button onClick={() => setReplyTarget(null)} aria-label="Yanıtı iptal et">×</button></div>}
            {files.length > 0 && (
              <div className={styles.filePreview}>
                {files.map((f, i) => (
                  <div key={i} className={styles.fileChip}>
                    <span><span aria-hidden="true">{f.type.startsWith('image/') ? '▧' : '↳'}</span> {f.name}</span>
                    <button onClick={() => removeFile(i)} aria-label="Dosyayı kaldır" title="Dosyayı kaldır">✕</button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.inputWrap}>
              <input type="file" ref={fileRef} onChange={handleFileChange} accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple hidden />
              <button type="button" className={styles.inputBtn} onClick={() => fileRef.current.click()} title="Fotoğraf veya video ekle" disabled={sending}>
                <IconPlus size={22} color="currentColor" />
              </button>
              <MentionInput
                inputRef={inputRef}
                className={styles.input}
                placeholder={`# ${channel.name} kanalına mesaj gönder`}
                value={input}
                users={[me, ...(server.members || []), ...(friends || [])].filter(Boolean)}
                onChange={handleTyping}
                onPasteFiles={addFiles}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void handleSend() } }}
              />
              <button type="button" className={styles.inputBtn} onClick={() => setCardComposerOpen(true)} title="Akıllı kart gönder" aria-label="Akıllı kart gönder"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M4 5h16v14H4zM8 10l2 2 4-4M8 15h8" /></svg></button>
              <button type="button" className={styles.inputBtn} onClick={() => setPollOpen(true)} title="Anket oluştur" aria-label="Anket oluştur"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M4 4h10v3H4V4Zm0 6.5h16v3H4v-3ZM4 17h7v3H4v-3Z" /></svg></button>
              <GifButton active={gifOpen} onClick={() => setGifOpen(value => !value)} />
              <button
                type="button"
                className={`${styles.inputBtn} ${(input.trim() || files.length > 0) ? styles.sendActive : ''}`}
                onClick={() => void handleSend()}
                disabled={sending}
                title={sending ? 'Dosyalar sıkıştırılıyor ve yükleniyor…' : 'Gönder'}
              >
                {sending ? '…' : <IconSend size={20} color="currentColor" />}
              </button>
            </div>
            </>}
          </div>
        </div>

        {/* Ses görünümünde roster ana çalışma alanını daraltmasın. */}
        {!voiceFocused && !membersHidden && <div className={styles.membersPanel}>
          <div className={styles.membersTitle}>Çevrimiçi — {onlineMembers.length}</div>
          {roleSections.map(section => <div className={styles.memberSection} key={section.role?.id || 'remaining'}>
            {section.role && <div className={styles.memberSectionTitle} style={{ color: section.role.color }}>{`${section.role.name} — ${section.members.length}`}</div>}
            {section.members.map(renderMember)}
          </div>)}
          {offlineMembers.length > 0 && <div className={styles.memberSection}>
            <div className={styles.memberSectionTitle}>ÇEVRİMDIŞI — {offlineMembers.length}</div>
            {offlineMembers.map(renderMember)}
          </div>}
        </div>}
      </div>

      {memberMenu && <div className={styles.contextBackdrop} onClick={closeMemberMenu} onContextMenu={event => { event.preventDefault(); closeMemberMenu() }}>
        <div className={styles.memberContextMenu} style={{ left: memberMenu.x, top: memberMenu.y }} onClick={event => event.stopPropagation()} role="menu">
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Profil</button>
          <button onClick={() => { navigator.clipboard?.writeText(`<@${memberMenu.member.id}>`).catch(() => {}); closeMemberMenu() }}>Bahset</button>
          <button onClick={() => { openDirectMessage(memberMenu.member); navigate(`/dm/${encodeURIComponent(memberMenu.member.id)}`); closeMemberMenu() }}>Mesaj Gönder</button>
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Bir Arama Başlat</button>
          {commands.filter(command => command.type === 'user').map(command => <button key={command.id} onClick={() => { sendInteraction({ type: 'command', commandType: 'user', serverId, channelId, commandId: command.id, commandName: command.name, targetId: memberMenu.member.id }).catch(error => setAttachmentError(error.message)); closeMemberMenu() }}>{command.name}</button>)}
          <button className={styles.noteAction} onClick={async () => { const note = await appPrompt(`${memberMenu.member.username} için not`, server.memberNotes?.[memberMenu.member.id] || ''); if (note !== null) updateServer(server.id, { memberNotes: { ...(server.memberNotes || {}), [memberMenu.member.id]: note } }, 'Üye notu güncellendi'); closeMemberMenu() }}>Not Ekle<small>Sadece sana görünür</small></button>
          <hr />
          <button onClick={async () => { const nickname = await appPrompt('Sunucu takma adı', memberMenu.member.serverNickname || memberMenu.member.displayName || memberMenu.member.username); if (nickname !== null) updateServer(server.id, { members: server.members.map(item => item.id === memberMenu.member.id ? { ...item, serverNickname: nickname.trim() } : item) }, 'Üye takma adı güncellendi'); closeMemberMenu() }}>Takma Ad Değiştir</button>
          <button onClick={() => { sendFriendRequest(memberMenu.member.username); closeMemberMenu() }}>Arkadaş Ekle</button>
          <button onClick={copyServerInvite}>Sunucuya Davet Et</button>
          <button onClick={() => { const ignored = new Set(server.ignoredMemberIds || []); ignored.has(memberMenu.member.id) ? ignored.delete(memberMenu.member.id) : ignored.add(memberMenu.member.id); updateServer(server.id, { ignoredMemberIds: [...ignored] }, 'Üye yok sayma ayarı güncellendi'); closeMemberMenu() }}>{server.ignoredMemberIds?.includes(memberMenu.member.id) ? 'Yoksaymayı Bırak' : 'Yok Say'}</button>
          <button className={styles.memberDanger} onClick={() => { blockUser(memberMenu.member.id); closeMemberMenu() }}>Engelle</button>
          {canManageRoles && memberMenu.member.id !== server.ownerId && <div className={styles.memberMenuSection}>
            <button onClick={() => setMemberRoleMenu(open => !open)}>Roller <b>›</b></button>
            {memberRoleMenu && <div className={styles.memberSubmenu} role="menu">{(server.roles || []).filter(item => item.name !== '@everyone').map(role => {
              const assigned = (contextMember.roleIds || []).includes(role.id)
              return <button key={role.id} onClick={() => setMemberRole(server.id, contextMember.id, role.id, !assigned)}><i style={{ background: role.color }} />{role.name}<span>{assigned ? '✓' : ''}</span></button>
            })}{!(server.roles || []).some(item => item.name !== '@everyone') && <small>Bu sunucuda atanabilir rol yok.</small>}</div>}
          </div>}
          <hr />
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Mod Görünümünde Aç</button>
          {canTimeout && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <div className={styles.memberMenuSection}>
            <button className={styles.memberDanger} onClick={() => setTimeoutMenu(open => !open)}>Zaman Aşımı Uygula <b>›</b></button>
            {timeoutMenu && <div className={styles.memberSubmenu} role="menu">{[['10m', 10 * 60 * 1000], ['1s', 60 * 60 * 1000], ['1g', 24 * 60 * 60 * 1000], ['7g', 7 * 24 * 60 * 60 * 1000]].map(([label, duration]) => <button key={label} onClick={() => { timeoutServerMember(server.id, memberMenu.member.id, duration); closeMemberMenu() }}>{label} boyunca</button>)}</div>}
          </div>}
          {canKick && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <button className={styles.memberDanger} onClick={async () => { if (await appConfirm(`${memberMenu.member.username} sunucudan atılsın mı?`)) kickServerMember(server.id, memberMenu.member.id); closeMemberMenu() }}>Sunucudan At</button>}
          {canBan && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <button className={styles.memberDanger} onClick={async () => { if (await appConfirm(`${memberMenu.member.username} sunucudan engellensin mi?`)) banServerMember(server.id, memberMenu.member.id); closeMemberMenu() }}>Sunucudan Engelle</button>}
          <CopyIdItem label="Kullanıcı ID'sini Kopyala" id={memberMenu.member.id} onDone={closeMemberMenu} />
        </div>
      </div>}

      {messageMenu && <div className={styles.menuBackdrop} onClick={() => setMessageMenu(null)}>
        <div className={styles.messageMenu} style={{ left: messageMenu.x, top: messageMenu.y }} onClick={event => event.stopPropagation()} role="menu">
          <div className={styles.quickReactions}>
            {['GG', '+1', 'LOL', 'WP'].map(reaction => <button key={reaction} onClick={() => reactToMessage(messageMenu.message, reaction)} aria-label={`${reaction} tepkisi ekle`}>{reaction}</button>)}
          </div>
          <button className={styles.menuItem} onClick={() => setReactionPicker(value => !value)}>+ <span>Tepki Ekle</span><b>›</b></button>
          {reactionPicker && <div className={styles.reactionPicker}>{QUICK_REACTIONS.map(reaction => <button key={reaction} onClick={() => reactToMessage(messageMenu.message, reaction)}>{reaction}</button>)}</div>}
          {messageMenu.message.author.id === me?.id && <button className={styles.menuItem} onClick={() => beginEdit(messageMenu.message)}>✎ <span>Mesajı Düzenle</span></button>}
          <button className={styles.menuItem} onClick={() => beginReply(messageMenu.message)}>↶ <span>Yanıtla</span></button>
          {channel?.type !== 'thread' && !messageMenu.message.ephemeral && <button className={styles.menuItem} onClick={() => { setThreadFrom(messageMenu.message); setMessageMenu(null) }}>≡ <span>Alt başlık oluştur</span></button>}
          {!messageMenu.message.ephemeral && commands.filter(command => command.type === 'message').map(command => <button key={command.id} className={styles.menuItem} onClick={() => { sendInteraction({ type: 'command', commandType: 'message', serverId, channelId, commandId: command.id, commandName: command.name, targetId: messageMenu.message.id }).catch(error => setAttachmentError(error.message)); setMessageMenu(null) }}>⌘ <span>{command.name}</span><small>{command.application.name}</small></button>)}
          <button className={styles.menuItem} onClick={() => setForwardPicker(value => !value)}>↗ <span>İlet</span><b>›</b></button>
          {!messageMenu.message.ephemeral && <>
            {channel?.type !== 'thread' && <button className={styles.menuItem} onClick={() => { setNextGen({ tab: 'branches', message: messageMenu.message }); setMessageMenu(null) }}>⑂ <span>Sohbet dalı aç</span></button>}
            <button className={styles.menuItem} onClick={() => { setNextGen({ tab: 'knowledge', message: messageMenu.message }); setMessageMenu(null) }}>▤ <span>Bilgi kütüphanesine ekle</span></button>
            <button className={styles.menuItem} onClick={() => { setNextGen({ tab: 'relay', message: messageMenu.message }); setMessageMenu(null) }}>⇄ <span>Başka topluluğa aktar</span></button>
            <button className={styles.menuItem} onClick={() => { setNextGen({ tab: 'handoff', message: messageMenu.message }); setMessageMenu(null) }}>→ <span>Konuşmayı devret</span></button>
          </>}
          {forwardPicker && <div className={styles.forwardPicker}>{servers.flatMap(item => item.channels.filter(channel => channel.type === 'text').map(target => ({ ...target, serverName: item.name }))).map(target => <button key={target.id} onClick={() => { forwardMessage(messageMenu.message, target.id, messageMenu.message.author.displayName || messageMenu.message.author.username); setMessageMenu(null) }}># {target.serverName} · {target.name}</button>)}</div>}
          <button className={styles.menuItem} onClick={() => { navigator.clipboard?.writeText(messageMenu.message.content || '').catch(() => {}); setMessageMenu(null) }}>▣ <span>Metni Kopyala</span></button>
          <button className={styles.menuItem} onClick={() => { toggleMessagePin(channelId, messageMenu.message.id); setMessageMenu(null) }}>{messageMenu.message.pinned ? '⌁' : '⚑'} <span>{messageMenu.message.pinned ? 'Sabitlemeyi Kaldır' : 'Mesajı Sabitle'}</span></button>
          {(messageMenu.message.author?.id === me?.id || canManageMessages) && <button className={styles.menuItem + ' ' + styles.deleteItem} onClick={async () => { const result = await deleteMessage(channelId, messageMenu.message.id); if (!result?.ok) setAttachmentError(result?.message || 'Mesaj silinemedi.'); setMessageMenu(null) }}>▤ <span>Mesajı Sil</span></button>}
          <CopyIdItem className={styles.menuItem} label="Kullanıcı ID'sini Kopyala" id={messageMenu.message.author?.id} onDone={() => setMessageMenu(null)} />
          <CopyIdItem className={styles.menuItem} label="Mesaj ID'sini Kopyala" id={messageMenu.message.id} onDone={() => setMessageMenu(null)} />
        </div>
      </div>}
    </div>
  )
}

function SuggestionsChannel({ server }) {
  const [content, setContent] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const token = getAuthToken()
  const endpoint = apiUrl(`/api/servers/${encodeURIComponent(server.id)}/suggestions`)
  const refresh = async () => {
    try {
      const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      const result = await response.json().catch(() => ({}))
      if (response.ok) setSuggestions(result.suggestions || [])
    } catch {}
  }
  useEffect(() => {
    refresh()
    return setVisibleInterval(refresh, 15000)
  }, [endpoint, token])
  const submit = async event => {
    event.preventDefault()
    const text = content.trim()
    if (text.length < 10 || busy) return
    setBusy(true); setNotice('')
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text }) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.message || 'Öneri gönderilemedi.')
      setContent(''); setNotice('Önerin Duckie ekibine özel olarak iletildi. Karar bu hesaptaki Duckie mesajlarına gönderilecek.'); await refresh()
    } catch (error) { setNotice(error.message || 'Öneri gönderilemedi.') }
    finally { setBusy(false) }
  }
  return <section className={styles.suggestionPage}>
    <header className={styles.suggestionHeader}><span>ÖZEL GERİ BİLDİRİM</span><h1>{server.name} · Öneri Kutusu</h1><p>Önerin yalnızca Duckie yönetici ekibine görünür. Normal sunucu üyeleri gönderilerini ve değerlendirme durumunu göremez.</p></header>
    <form className={styles.suggestionForm} onSubmit={submit}><label htmlFor="suggestion-content">Duckie için fikrin</label><textarea id="suggestion-content" value={content} onChange={event => setContent(event.target.value)} minLength={10} maxLength={3000} placeholder="Sorunu, fikrini veya geliştirme önerini açıkça anlat…" required /><div><small>{content.trim().length}/3000 · En az 10 karakter</small><button type="submit" disabled={busy || content.trim().length < 10}>{busy ? 'Gönderiliyor…' : 'Öneriyi gönder'} <span>↗</span></button></div>{notice && <p role="status">{notice}</p>}</form>
    <section className={styles.suggestionHistory}><h2>Önerilerim</h2>{suggestions.length ? suggestions.map(item => <article key={item.id}><div><strong>{item.content}</strong><small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></div><span className={item.status === 'approved' ? styles.suggestionApproved : item.status === 'rejected' ? styles.suggestionRejected : ''}>{item.status === 'approved' ? 'Onaylandı' : item.status === 'rejected' ? 'Reddedildi' : 'İnceleniyor'}</span></article>) : <p>Henüz öneri göndermedin.</p>}</section>
  </section>
}

function OfficialFeedChannel({ type }) {
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const isChangelog = type === 'changelog'
  const endpoint = apiUrl(isChangelog ? '/api/changelogs' : '/api/announcements')
  useEffect(() => {
    let active = true
    const refresh = async () => {
      try {
        const response = await fetch(endpoint, { headers: { Authorization: `Bearer ${getAuthToken()}` }, cache: 'no-store' })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.message || 'İçerik yüklenemedi.')
        if (active) {
          setItems(data[isChangelog ? 'changelogs' : 'announcements'] || [])
          setError('')
        }
      } catch (reason) {
        if (active) setError(reason.message || 'İçerik yüklenemedi.')
      }
    }
    void refresh()
    const stopPoll = setVisibleInterval(refresh, 20_000)
    return () => { active = false; stopPoll() }
  }, [endpoint, isChangelog])
  return <section className={styles.suggestionPage}>
    <header className={styles.suggestionHeader}><span>{isChangelog ? 'DUCKIE GÜNCELLEMELERİ' : 'DUCKIE DUYURULARI'}</span><h1>{isChangelog ? 'Yamalar' : 'Duyurular'}</h1><p>{isChangelog ? 'Duckie sürümlerindeki önemli değişiklikler.' : 'Duckie ekibinden topluluk duyuruları.'}</p></header>
    {error && <p role="status">{error}</p>}
    <section className={styles.suggestionHistory}>{items.length ? items.map(item => <article key={item.id}><div><strong>{item.title}</strong><p>{item.content}</p><small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></div>{item.version && <span>{item.version}</span>}</article>) : !error && <p>Henüz yayımlanmış içerik yok.</p>}</section>
  </section>
}

function formatTime(date) {
  return new Date(date).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
}

function MessageContent({ content, className, onInviteClick, mentionIds = [], users = [] }) {
  const matcher = /(?:https?:\/\/)?(?:www\.)?(?:duckie\.gg|cord\.gg|duckie\.com\.tr)\/(?:join\/)?([%\p{L}\p{N}-]{3,72})/giu
  const pieces = []
  const codes = []
  let cursor = 0
  let match
  while ((match = matcher.exec(content))) {
    if (match.index > cursor) pieces.push(<MentionText key={`text-${match.index}`} content={content.slice(cursor, match.index)} mentionIds={mentionIds} users={users} />)
    const code = normalizeInviteCode(match[1])
    if (!code) {
      pieces.push(<MentionText key={`invalid-invite-${match.index}`} content={match[0]} mentionIds={mentionIds} users={users} />)
      cursor = match.index + match[0].length
      continue
    }
    codes.push(code)
    pieces.push(<a key={`${match.index}-${code}`} href={invitePath(code)} onClick={event => { event.preventDefault(); onInviteClick(code) }}>Duckie davet bağlantısı</a>)
    cursor = match.index + match[0].length
  }
  if (cursor < content.length) pieces.push(<MentionText key={`text-${cursor}`} content={content.slice(cursor)} mentionIds={mentionIds} users={users} />)
  return <>
    <p className={className}>{pieces.length ? pieces : content}</p>
    {[...new Set([...codes, ...extractInviteCodes(content)])].map(code => <ServerInviteEmbed key={code} code={code} />)}
  </>
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function getMemberRole(member, server) {
  if (!member || member.id === server.ownerId) return null
  const roleIds = member.roleIds || []
  const orderedRoles = [...(server.roles || [])].map((role, index) => ({ role, index })).sort((left, right) => (left.role.position ?? left.index) - (right.role.position ?? right.index)).map(item => item.role)
  return orderedRoles.reverse().find(role => roleIds.includes(role.id) && role.name !== '@everyone') || null
}
