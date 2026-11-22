import useStickToBottom from '../utils/useStickToBottom'
import { getAuthToken } from '../utils/authSession'
import { apiUrl } from '../utils/api'
import GifPicker, { GifButton, MessageGif } from '../components/Gifs/GifPicker'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ProfileBadges, ProfileStats } from '../components/Profile/ProfileSummaryBlock'
import Avatar from '../components/Avatar/Avatar'
import { NAME_STYLES, nameEffectCss, nameStyleCss, normalizeProfileTheme } from '../store/profileStyles'
import useStore from '../store/useStore'
import { requestDirectCall } from '../components/Voice/DirectCallListener'
import MentionInput from '../components/MentionInput'
import MentionText from '../components/MentionText'
import { resolveMentionIds } from '../utils/mentions'
import ServerInviteEmbed from '../components/ServerInviteEmbed'
import { ProfileEffect } from '../components/CosmeticEffects'
import MessageAttachment from '../components/MessageAttachment'
import { extractInviteCodes } from '../utils/guildInvites'
import { uploadMessageMedia, MAX_MESSAGE_UPLOAD_BYTES, SUPPORTED_MESSAGE_MEDIA_TYPES } from '../utils/messageMedia'
import { playDirectCallRingtone } from '../utils/directCallAudio'
import { resolveProfileMediaUrl } from '../utils/profileMediaUrl'
import { getRealtimeSocket } from '../components/Voice/DirectCallListener'
import styles from './DirectMessagePage.module.css'
import { useUserAudioMenu } from '../components/Voice/UserAudioMenu'
import { SecurityBadge } from '../components/Voice/VoiceSecurity'
import { RichMessage, hasCodeBlocks } from '../components/CodeBlock'
import { EphemeralNote, InteractionHeader, LoadingResponse, MessageComponents, MessageEmbeds, MessageExtras, SlashSuggestions, parseSlashInput, sendInteraction, useChannelCommands } from '../components/Bots/BotMessageParts'
import { setVisibleInterval } from '../utils/visibleInterval'
import { DmE2eeHeader, DmUnlockCard, EncryptedMessageState, KeyChangeWarning, MessageE2eeMark, SafetyNumberModal, isEncryptingMode, isUnreadableE2ee, useDmE2ee } from '../components/E2ee/E2eeDm'
import { refreshPeer } from '../utils/e2ee'
import { MAX_E2EE_ATTACHMENT_BYTES, uploadEncryptedAttachment } from '../utils/e2ee/dm'
import { CopyIdItem } from '../components/ContextMenu/ContextMenu'

// Bu kodlarla gönderim, anahtar kilidi açılınca düzelir (bkz. DmUnlockCard)
const E2EE_LOCK_CODES = new Set(['LOCKED', 'E2EE_REQUIRED', 'E2EE_NO_KEYS'])

export default function DirectMessagePage() {
  const { friendId } = useParams()
  const [input, setInput] = useState('')
  const [gifOpen, setGifOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [messageMenu, setMessageMenu] = useState(null)
  const [replyTarget, setReplyTarget] = useState(null)
  const [editingMessageId, setEditingMessageId] = useState(null)
  const [hoveredMessage, setHoveredMessage] = useState(null)
  const [forwardPicker, setForwardPicker] = useState(false)
  const [files, setFiles] = useState([])
  const [sending, setSending] = useState(false)
  const [friendTyping, setFriendTyping] = useState(false)
  const [callExpanded, setCallExpanded] = useState(false)
  const [audioMenu, openAudioMenu] = useUserAudioMenu()
  const [callPanelHeight, setCallPanelHeight] = useState(214)
  const fileInputRef = useRef(null)
  const inputRef = useRef(null)
  const [resolvingFriend, setResolvingFriend] = useState(true)
  const bottomRef = useRef(null)
  const lastTypingSentAt = useRef(0)
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const blocked = useStore(state => state.blocked)
  const conversation = useStore(state => state.directMessages[friendId])
  const messages = conversation?.messages || []
  const inVoiceChannel = useStore(state => state.inVoiceChannel)
  const voiceParticipants = useStore(state => state.voiceParticipants)
  const voicePresence = useStore(state => state.voicePresence)
  const voiceActionHandlers = useStore(state => state.voiceActionHandlers)
  const cameraOn = useStore(state => state.cameraOn)
  const streaming = useStore(state => state.streaming)
  const muted = useStore(state => state.muted)
  const deafened = useStore(state => state.deafened)
  const toggleMute = useStore(state => state.toggleMute)
  const toggleDeaf = useStore(state => state.toggleDeaf)
  const dmCall = useStore(state => state.dmCall)
  // Botla DM: uygulama komutları (contexts: bot_dm) ve zengin mesajlar
  const botCommands = useChannelCommands(null, null, conversation?.user?.isBot || friends.find(item => item.id === friendId)?.isBot ? friendId : null)
  const friend = useMemo(() => {
    const latest = friends.find(item => item.id === friendId)
    return latest || conversation?.user
  }, [conversation?.user, friendId, friends])
  // Uçtan uca şifreleme durumu (bot ve anahtarı olmayan kişiyle sohbet şifrelenmez)
  const e2ee = useDmE2ee(friend)
  const [safetyOpen, setSafetyOpen] = useState(false)
  const uploadDmFile = file => isEncryptingMode(e2ee.mode) ? uploadEncryptedAttachment(file, friendId) : uploadMessageMedia(file, { kind: 'dm', peerId: friendId })
  const profileTheme = normalizeProfileTheme(friend?.profileTheme)
  const messagingBlocked = Boolean(conversation?.blocked || blocked.some(user => user.id === friendId))
  const isFriend = friends.some(item => String(item.id) === String(friendId))
  // Hassas medya filtresi (Gizlilik ve Güvenlik): gelen görseller tıklanana kadar bulanık
  const mediaFilter = me?.privacy?.filterDmMedia || 'non-friends'
  const blurMedia = mediaFilter === 'all' || (mediaFilter === 'non-friends' && !isFriend)
  const [revealed, setRevealed] = useState(() => new Set())
  const needsDmRequest = Boolean(conversation?.requestRequired && !isFriend)
  const dmRequestPending = Boolean(needsDmRequest && conversation?.requestPending)
  const loadDirectMessages = useStore(state => state.loadDirectMessages)
  const loadDirectMessageInbox = useStore(state => state.loadDirectMessageInbox)
  const loadRelationships = useStore(state => state.loadRelationships)
  const sendDirectMessage = useStore(state => state.sendDirectMessage)
  const sendDirectMessageRequest = useStore(state => state.sendDirectMessageRequest)
  const openProfileModal = useStore(state => state.openProfileModal)
  const joinVoice = useStore(state => state.joinVoice)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)
  const setDmCall = useStore(state => state.setDmCall)
  const leaveVoice = useStore(state => state.leaveVoice)
  const markMentionsRead = useStore(state => state.markMentionsRead)
  const deleteDirectMessage = useStore(state => state.deleteDirectMessage)
  const editDirectMessage = useStore(state => state.editDirectMessage)
  const pairId = useMemo(() => [me?.id, friend?.id].filter(Boolean).sort().join('-'), [friend?.id, me?.id])
  const activeDmCall = inVoiceChannel?.serverId === 'dm' && inVoiceChannel.channelId === pairId
  const remoteCallParticipant = activeDmCall ? voiceParticipants.find(participant => participant.user?.id === friend?.id) : null
  const remoteVoicePresence = activeDmCall && voicePresence.some(user => user.id === friend?.id && user.voice?.serverId === 'dm' && user.voice?.channelId === pairId)
  // Karşı taraf çalarken "bağlandı" görünmesin: gerçek bağlantı veya sunucudaki katılım gerekir.
  const remoteConnected = Boolean(remoteCallParticipant?.connectionState === 'connected' || remoteVoicePresence)
  const remoteVideoStream = remoteCallParticipant?.stream?.getVideoTracks().some(track => track.readyState === 'live') ? remoteCallParticipant.stream : null

  useEffect(() => {
    if (remoteVideoStream && callPanelHeight < 290) setCallPanelHeight(320)
  }, [remoteVideoStream, callPanelHeight])
  useEffect(() => {
    if (!activeDmCall) {
      setCallExpanded(false)
      setCallPanelHeight(214)
    } else if (!remoteVideoStream) setCallExpanded(false)
  }, [activeDmCall, remoteVideoStream])

  const resizeCallPanel = event => {
    event.preventDefault()
    const startY = event.clientY
    const startHeight = callPanelHeight
    const move = moveEvent => setCallPanelHeight(Math.max(190, Math.min(window.innerHeight * 0.78, startHeight + moveEvent.clientY - startY)))
    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, { once: true })
  }

  useEffect(() => {
    let active = true
    if (!friend) {
      setResolvingFriend(true)
      Promise.allSettled([loadRelationships(), loadDirectMessageInbox(), loadDirectMessages(friendId)]).finally(() => { if (active) setResolvingFriend(false) })
    } else setResolvingFriend(false)
    if (friend && friend.id !== me?.id) useStore.getState().openDirectMessage(friend)
    if (friend && friendId !== me?.id) loadDirectMessages(friendId)
    const stopPoll = setVisibleInterval(() => { if (friendId !== useStore.getState().me?.id) loadDirectMessages(friendId) }, 15000)
    return () => { active = false; stopPoll() }
  }, [friend, friendId, me?.id, loadDirectMessages, loadRelationships, loadDirectMessageInbox])

  useEffect(() => {
    setFriendTyping(false)
    if (!friendId || friend?.isBot) return undefined
    const socket = getRealtimeSocket()
    let clearTimer
    const onTyping = payload => {
      if (String(payload?.fromUserId) !== String(friendId)) return
      setFriendTyping(true)
      window.clearTimeout(clearTimer)
      clearTimer = window.setTimeout(() => setFriendTyping(false), Math.max(0, Number(payload.expiresAt) - Date.now()))
    }
    socket.on('dm:typing', onTyping)
    return () => {
      window.clearTimeout(clearTimer)
      socket.off('dm:typing', onTyping)
    }
  }, [friend?.isBot, friendId])

  useStickToBottom(bottomRef, friendId, messages.length)
  // Görüldü: sohbet açık ve pencere görünürken karşıdan gelen son mesaj okundu olarak bildirilir
  const showReceipts = me?.privacy?.readReceipts !== false
  const lastIncoming = [...messages].reverse().find(message => message.author?.id === friendId)?.id
  useEffect(() => {
    if (!lastIncoming || friend?.isBot) return undefined
    const report = () => { if (document.visibilityState === 'visible' && document.hasFocus()) fetch(apiUrl(`/users/@me/dms/${encodeURIComponent(friendId)}/read`), { method: 'POST', headers: { Authorization: `Bearer ${getAuthToken()}` } }).catch(() => {}) }
    report()
    window.addEventListener('focus', report)
    document.addEventListener('visibilitychange', report)
    return () => { window.removeEventListener('focus', report); document.removeEventListener('visibilitychange', report) }
  }, [lastIncoming, friendId, friend?.isBot])
  useEffect(() => { if (friendId) markMentionsRead(`dm:${friendId}`) }, [friendId, messages.length, markMentionsRead])
  useEffect(() => {
    const handleAltReply = event => {
      if (event.key !== 'Alt' || event.repeat || !hoveredMessage || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      setReplyTarget(hoveredMessage)
      setEditingMessageId(null)
      setMessageMenu(null)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
    window.addEventListener('keydown', handleAltReply)
    return () => window.removeEventListener('keydown', handleAltReply)
  }, [hoveredMessage])

  // GIF gönderimi (sunucu: server/src/gifs.js ve directMessages.js)
  // Şifreli sohbette GIF de zarfın içinde gider (store: sendDirectMessage)
  const sendGif = async gif => {
    const result = await sendDirectMessage(friendId, '', [], [], null, gif)
    if (!result?.ok) setNotice(result?.message || 'GIF gönderilemedi.')
  }

  const submit = async event => {
    event.preventDefault()
    if (sending || messagingBlocked || friend?.isBot || dmRequestPending) return
    if (needsDmRequest && !editingMessageId) {
      const result = await sendDirectMessageRequest(friendId, input)
      if (!result.ok) { setNotice(result.message); return }
      setInput('')
      setFiles([])
      setNotice('Mesaj isteğin gönderildi. Kullanıcı kabul ettiğinde sohbet açılacak.')
      return
    }
    // Plain text DMs have no upload step. The store inserts them optimistically,
    // so clear the composer and allow the next message without waiting for the
    // encrypted history snapshot to finish writing on the server.
    if (!editingMessageId && friend?.isBot && input.trim().startsWith('/') && botCommands.length) {
      const parsed = parseSlashInput(input, botCommands)
      if (parsed?.command) {
        try {
          const options = [...parsed.options]
          if (parsed.attachmentOption && files.length) options.push({ name: parsed.attachmentOption.name, value: (await uploadMessageMedia(files[0], { kind: 'dm', peerId: friendId })).id })
          await sendInteraction({ type: 'command', context: 'bot_dm', dmUserId: friendId, commandId: parsed.command.id, commandName: parsed.command.name, applicationId: parsed.command.applicationId, subcommandGroup: parsed.subcommandGroup, subcommand: parsed.subcommand, options })
          setInput('')
          setFiles([])
          setNotice('')
        } catch (error) { setNotice(error.message) }
        return
      }
      if (parsed?.known) { setNotice(parsed.error); return }
    }
    if (!editingMessageId && files.length === 0) {
      const text = input
      const reply = replyTarget ? { id: replyTarget.id, author: replyTarget.author, content: replyTarget.content } : null
      if (!text.trim()) return
      setInput('')
      setReplyTarget(null)
      setNotice('')
      void sendDirectMessage(friendId, text, resolveMentionIds(text, [friend].filter(Boolean)), [], reply).then(result => {
        if (result?.ok) return
        // Şifreli sohbet ama anahtar kilitli: kırmızı hata yerine kilit açma kartı; yazılan metin geri gelir
        if (E2EE_LOCK_CODES.has(result?.code)) { setInput(current => current || text); refreshPeer(friendId); return }
        setNotice(result?.message || 'Mesaj gönderilemedi.')
      })
      return
    }
    // Kilitliyken ek düz olarak yüklenmesin; önce kilit açma kartından anahtar açılmalı
    if (e2ee.mode === 'locked') return
    setSending(true)
    try {
      const attachments = []
      for (const file of files) attachments.push(await uploadDmFile(file))
      const result = editingMessageId
        ? await editDirectMessage(friendId, editingMessageId, input)
        : await sendDirectMessage(friendId, input, resolveMentionIds(input, [friend].filter(Boolean)), attachments, replyTarget ? { id: replyTarget.id, author: replyTarget.author, content: replyTarget.content } : null)
      if (!result.ok && E2EE_LOCK_CODES.has(result.code)) { refreshPeer(friendId); return }
      if (!result.ok) throw new Error(result.message)
      setFiles([])
      setInput('')
      setReplyTarget(null)
      setEditingMessageId(null)
      setNotice('')
    } catch (error) { setNotice(error.message || 'Mesaj gönderilemedi.') }
    finally { setSending(false) }
  }

  const handleInputChange = value => {
    setInput(value)
    if (!value.trim() || friend?.isBot || messagingBlocked || needsDmRequest) return
    const now = Date.now()
    if (now - lastTypingSentAt.current < 850) return
    lastTypingSentAt.current = now
    const socket = getRealtimeSocket()
    if (socket.connected) socket.emit('dm:typing', { toUserId: friendId })
  }

  const selectFiles = event => {
    addFiles(Array.from(event.target.files || []))
    event.target.value = ''
  }

  const addFiles = chosen => {
    // Şifreli ekler sunucuda sıkıştırılamaz; bu yüzden sınır 15 MB
    const limit = isEncryptingMode(e2ee.mode) ? MAX_E2EE_ATTACHMENT_BYTES : MAX_MESSAGE_UPLOAD_BYTES
    const accepted = chosen.filter(file => SUPPORTED_MESSAGE_MEDIA_TYPES.has(file.type) && file.size <= limit)
    setFiles(current => [...current, ...accepted].slice(0, 10))
    if (accepted.length !== chosen.length) setNotice(isEncryptingMode(e2ee.mode) ? 'Şifreli sohbette yalnızca 15 MB altındaki fotoğraf, video ve ses dosyaları eklenebilir.' : 'Yalnızca 40 MB altındaki fotoğraf ve videolar eklenebilir.')
    else setNotice('')
  }

  const startCall = async () => {
    if (!me?.id || !friend?.id || friend.isBot || needsDmRequest) return
    const startedAt = Date.now()
    const call = { serverId: 'dm', channelId: pairId, channelName: `${friend.displayName || friend.username} ile arama`, caller: me, startedAt }
    const result = await requestDirectCall({ toUserId: friend.id, peer: friend, call })
    if (!result?.ok) {
      setNotice(result?.message || 'Arama başlatılamadı; sunucu bağlantısı henüz kurulmadı.')
      return
    }
    playDirectCallRingtone()
    call.channelId = result.channelId || pairId
    setDmCall({ channelId: call.channelId, callId: result.callId, peer: friend, startedAt, outgoing: true, answered: false })
    joinVoice(call.channelId, call.channelName, call.serverId)
    setVoiceViewOpen(false)
  }

  const openMessageMenu = (event, message) => {
    event.preventDefault()
    setForwardPicker(false)
    const width = 252
    const height = message.author?.id === me?.id ? 244 : 198
    setMessageMenu({ message, x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)) })
  }

  const removeOwnMessage = async () => {
    const result = await deleteDirectMessage(friendId, messageMenu.message.id)
    if (!result?.ok) setNotice(result?.message || 'Mesaj silinemedi.')
    setMessageMenu(null)
  }

  const beginReply = message => {
    setReplyTarget(message)
    setEditingMessageId(null)
    setMessageMenu(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const beginEdit = message => {
    setEditingMessageId(message.id)
    setReplyTarget(null)
    setInput(message.content || '')
    setFiles([])
    setMessageMenu(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const forwardTo = async destination => {
    const original = messageMenu?.message
    if (!original || !destination) return
    const forwardedContent = original.content || (original.attachments?.length ? '(Ekli mesajın dosyası iletilmedi.)' : '')
    const text = `↗ İletilen mesaj — ${original.author?.displayName || original.author?.username || 'Kullanıcı'}:\n${forwardedContent}`
    const result = await sendDirectMessage(destination.id, text)
    if (!result?.ok) setNotice(result.message || 'Mesaj iletilemedi.')
    else setNotice(original.attachments?.length ? 'Mesaj iletildi; ek dosyalar başka sohbete aktarılmadı.' : `${destination.displayName || destination.username} kullanıcısına iletildi.`)
    setMessageMenu(null)
    setForwardPicker(false)
  }

  if (resolvingFriend && !friend) return <section className={styles.page}><div className={styles.missing}>Direkt mesaj yükleniyor…</div></section>
  if (!friend || friend.id === me?.id || friendId === me?.id) return <section className={styles.page}><div className={styles.missing}>Bu direkt mesaj bulunamadı. Kullanıcıyla arkadaşlığını ve bağlantını kontrol et.</div></section>

  return <section className={styles.page}>
    <header className={styles.header}>
      <Avatar user={friend} size={34} showStatus />
      <div className={styles.headerIdentity}><strong>{friend.displayName || friend.username}{friend.isBot && <span className={styles.officialBotBadge}>{friend.isOfficial ? 'RESMİ BOT' : 'BOT'}</span>}</strong><span>@{friend.username}</span></div>
      <DmE2eeHeader e2ee={e2ee} onOpenSafety={() => setSafetyOpen(true)} />
      {!friend.isBot && !needsDmRequest && <button className={styles.callButton} type="button" title={`${friend.displayName || friend.username} kullanıcısını ara`} aria-label={`${friend.displayName || friend.username} kullanıcısını ara`} onClick={startCall}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.56 3.57.56.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.24.19 2.45.56 3.57a1 1 0 0 1-.25 1.02l-2.19 2.2z"/></svg>
      </button>}
    </header>
    <div className={`${styles.contentArea} ${callExpanded ? styles.callFocus : ''}`}>
    <div className={styles.conversation}>
    {activeDmCall && <section className={`${styles.dmCallPanel} ${callExpanded ? styles.dmCallExpanded : ''}`} style={{ height: callPanelHeight, flexBasis: callPanelHeight }} aria-label="Direkt arama">
      <div className={styles.dmCallTop}>
      <div className={styles.dmCallIdentity}>
        <div className={`${styles.dmCallAvatar} ${remoteConnected ? styles.dmCallConnected : ''} ${remoteCallParticipant?.user?.voice?.isSpeaking ? styles.dmCallTalking : ''}`} onContextMenu={event => openAudioMenu(event, friend, { showStream: Boolean(remoteVideoStream) })} title="Ses ayarları için sağ tıkla"><Avatar user={friend} size={86} showStatus /></div>
        <div className={styles.dmCallText}><strong>{friend.displayName || friend.username}<SecurityBadge user={friend} security={remoteCallParticipant?.security} me={me} /></strong><span>{remoteConnected ? 'Aramaya katıldı' : dmCall?.outgoing ? 'Çalıyor…' : 'Aramaya bağlanıyor…'}</span></div>
      </div>
      <div className={styles.dmCallSide}><Avatar user={me} size={38} showStatus /><span>{remoteConnected ? 'Bağlandı' : 'Bağlanman bekleniyor'}</span><button type="button" onClick={leaveVoice} aria-label="Aramayı bitir" title="Aramayı bitir">×</button></div>
      </div>
      {audioMenu}
      {remoteVideoStream && <button type="button" className={`${styles.dmCallStream} ${callExpanded ? styles.dmCallStreamExpanded : ''}`} aria-label={callExpanded ? 'Yayını küçült' : 'Yayını büyüt ve izle'} onClick={() => setCallExpanded(value => !value)} onContextMenu={event => openAudioMenu(event, friend, { showStream: true })}>
        <video ref={element => { if (element && element.srcObject !== remoteVideoStream) element.srcObject = remoteVideoStream }} autoPlay playsInline muted />
        <span>{callExpanded ? 'Yayından çık' : 'Yayını büyüt'}</span>
      </button>}
      <div className={styles.dmCallActions} aria-label="Arama kontrolleri">
        <button type="button" className={muted ? styles.callActionOff : ''} onClick={toggleMute} aria-label={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'} title={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}><MicIcon /></button>
        <button type="button" className={cameraOn ? styles.callActionOn : ''} onClick={() => voiceActionHandlers?.camera?.()} aria-label={cameraOn ? 'Kamerayı kapat' : 'Kamerayı aç'} title={cameraOn ? 'Kamerayı kapat' : 'Kamerayı aç'}><CameraIcon /></button>
        <button type="button" className={streaming ? styles.callActionOn : ''} onClick={() => voiceActionHandlers?.stream?.()} aria-label={streaming ? 'Yayını durdur' : 'Ekran paylaş'} title={streaming ? 'Yayını durdur' : 'Ekran paylaş'}><ScreenIcon /></button>
        <button type="button" className={deafened ? styles.callActionOff : ''} onClick={toggleDeaf} aria-label={deafened ? 'Kulaklığı aç' : 'Kulaklığı kapat'} title={deafened ? 'Kulaklığı aç' : 'Kulaklığı kapat'}><HeadphonesIcon /></button>
        {callExpanded && <button type="button" className={styles.callActionExit} onClick={() => setCallExpanded(false)} aria-label="Yayından çık" title="Yayından çık">Yayından çık</button>}
      </div>
      <button type="button" className={styles.dmCallResize} onPointerDown={resizeCallPanel} aria-label="Arama alanının yüksekliğini değiştir" title="Sürükleyerek arama alanını büyüt veya küçült" />
    </section>}
    <KeyChangeWarning peer={friend} e2ee={e2ee} />
    <main className={styles.messages}>
      {messages.map((message, index) => {
        const mine = message.author?.id === me?.id
        const author = message.author?.id === me?.id ? me : message.author?.id === friend.id ? friend : (message.author || me)
        const previous = messages[index - 1]
        const gap = previous ? new Date(message.timestamp).getTime() - new Date(previous.timestamp).getTime() : Infinity
        const grouped = Boolean(previous && previous.author?.id === message.author?.id && gap >= 0 && gap < 60 * 60 * 1000)
        return <article key={message.id} className={`${styles.message} ${grouped ? styles.grouped : ''} ${mine ? styles.mine : ''}`} onMouseEnter={() => setHoveredMessage(message)} onMouseLeave={() => setHoveredMessage(current => current?.id === message.id ? null : current)} onContextMenu={event => openMessageMenu(event, message)}>
          {grouped ? <time className={styles.groupTime}>{new Date(message.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</time> : <Avatar user={{ ...author, ...message.author, avatar: message.author?.avatar || author?.avatar, avatarMediaKey: message.author?.avatarMediaKey || author?.avatarMediaKey, avatarMediaType: message.author?.avatarMediaType || author?.avatarMediaType }} size={34} />}
          <div className={styles.messageBody}>
            {!grouped && <div className={styles.meta}><strong style={{ ...nameStyleCss(NAME_STYLES.find(style => style.id === message.author?.nameStyle) || NAME_STYLES[0]), ...nameEffectCss(message.author?.nameEffect, message.author?.nameColor || '#f2f3f5') }}>{message.author?.displayName || message.author?.username || (mine ? me?.displayName : friend.displayName) || 'Kullanıcı'}</strong>{(message.author?.isBot || message.author?.isOfficial) && <span className={styles.officialBotBadge}>{message.author?.isOfficial ? 'RESMİ BOT' : 'BOT'}</span>}<time>{new Date(message.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</time></div>}
            {message.replyTo && (() => { const quoted = message.replyTo.content === undefined ? messages.find(item => item.id === message.replyTo.id) || message.replyTo : message.replyTo; return <div className={styles.replyQuote}><span>↶</span><strong>{quoted.author?.displayName || quoted.author?.username || 'Mesaj'}</strong><small>{quoted.content || 'Ek içeren mesaj'}</small></div> })()}
            {/* Açılamayan şifreli mesaj kilitli bir satır olarak; metni olmayan (yalnızca ek/GIF) mesajda boş balon çizilmez */}
            {isUnreadableE2ee(message) ? <EncryptedMessageState message={message} /> : hasCodeBlocks(message.content) ? <><RichMessage content={message.content} renderText={(text, key) => <p key={key}><MentionText content={text} mentionIds={message.mentionIds} users={[me, friend].filter(Boolean)} /></p>} />{(message.edited || message.pending) && <small className={styles.editedMark}>{message.pending ? ' (gönderiliyor)' : ' (düzenlendi)'}</small>}</> : message.content ? <p><MentionText content={message.content} mentionIds={message.mentionIds} users={[me, friend].filter(Boolean)} /><MessageE2eeMark message={message} />{message.edited && <small className={styles.editedMark}> (düzenlendi)</small>}{message.pending && <small className={styles.editedMark} role="status"> (gönderiliyor)</small>}</p> : (message.edited || message.pending) && <small className={styles.editedMark} role="status">{message.pending ? '(gönderiliyor)' : '(düzenlendi)'}</small>}
            {/* Şifreli mesajda bağlantı önizlemesi yok: davet kodu sunucuya sorulursa içerik sızar */}
            {!message.e2ee && [...new Set(extractInviteCodes(message.content))].map(code => <ServerInviteEmbed key={code} code={code} />)}
            <MessageGif gif={message.gif} />
            {message.author?.isBot && <><InteractionHeader message={message} /><LoadingResponse message={message} /><MessageExtras message={message} /><MessageEmbeds embeds={message.embeds} message={message} /><MessageComponents message={message} dmUserId={friendId} /><EphemeralNote message={message} /></>}
            {mine && !friend.isBot && showReceipts && <ReadReceipt message={message} readAt={conversation?.peerReadAt} online={friend.status && friend.status !== 'offline'} />}
            {message.attachments?.map(attachment => <div className={`${styles.messageAttachment} ${!mine && blurMedia && !revealed.has(attachment.id) ? styles.blurredMedia : ''}`} key={attachment.id} onClickCapture={event => { if (!mine && blurMedia && !revealed.has(attachment.id)) { event.preventDefault(); event.stopPropagation(); setRevealed(current => new Set(current).add(attachment.id)) } }} title={!mine && blurMedia && !revealed.has(attachment.id) ? 'Görmek için tıkla' : undefined}><MessageAttachment attachment={attachment} imageClassName={styles.attachmentImage} videoClassName={styles.attachmentVideo} fileClassName={styles.attachmentFile} /></div>)}
          </div>
        </article>
      })}
      <div ref={bottomRef} />
    </main>
    {friend.isBot && <div className={styles.notice} role="status">Bu sohbet Duckie tarafından gönderilen sistem bildirimlerini içerir. Yanıt gönderilemez.</div>}
    {needsDmRequest && <div className={styles.notice} role="status">{dmRequestPending ? 'Mesaj isteğin gönderildi. Kabul edilmesini bekliyorsun.' : 'Bu kullanıcıyla henüz arkadaş değilsin. İlk mesajın, kabul edilene kadar mesaj isteği olarak gönderilir.'}</div>}
    {friendTyping && <div className={styles.typingIndicator} aria-live="polite"><span className={styles.typingDots}><i /><i /><i /></span>{friend.displayName || friend.username} yazıyor</div>}
    {notice && <div className={styles.notice} role="status">{notice}</div>}
    <DmUnlockCard e2ee={e2ee} />
    <form className={styles.composer} onSubmit={submit} style={{ position: 'relative' }}>
      {gifOpen && <GifPicker onClose={() => setGifOpen(false)} onPick={sendGif} />}
      {(replyTarget || editingMessageId) && <div className={styles.composerContext}><span>{editingMessageId ? 'Mesaj düzenleniyor' : `Yanıtlanan: ${replyTarget.author?.displayName || replyTarget.author?.username || 'Mesaj'}`}</span><button type="button" onClick={() => { setReplyTarget(null); setEditingMessageId(null); setInput('') }} aria-label="İşlemi iptal et">×</button></div>}
      <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/ogg,audio/mpeg,audio/webm,audio/wav,audio/mp4,audio/aac" multiple hidden onChange={selectFiles} />
      {files.length > 0 && <div className={styles.pendingFiles}>{files.map((file, index) => <button key={`${file.name}-${index}`} type="button" onClick={() => setFiles(items => items.filter((_, itemIndex) => itemIndex !== index))} title="Eki kaldır">{file.name} ×</button>)}</div>}
      {!friend.isBot && <>{!needsDmRequest && <button type="button" className={styles.attachButton} onClick={() => fileInputRef.current?.click()} disabled={messagingBlocked || sending} aria-label="Fotoğraf veya video ekle">＋</button>}
      {friend?.isBot && botCommands.length > 0 && <SlashSuggestions input={input} commands={botCommands} onPick={command => setInput(`/${command.name} `)} />}
      <MentionInput inputRef={inputRef} value={input} onChange={handleInputChange} onPasteFiles={addFiles} users={[friend].filter(Boolean)} placeholder={dmRequestPending ? 'Mesaj isteğin yanıt bekliyor' : needsDmRequest ? 'İlk mesajını yaz' : editingMessageId ? 'Mesajını düzenle…' : messagingBlocked ? 'Engel kalkana kadar mesaj gönderemezsin' : `${friend.displayName || friend.username} kullanıcısına mesaj gönder`} aria-label={needsDmRequest ? 'Mesaj isteği' : 'Direkt mesaj'} disabled={messagingBlocked || dmRequestPending || (needsDmRequest && files.length > 0)} />
      {!friend.isBot && !needsDmRequest && !messagingBlocked && <GifButton active={gifOpen} onClick={() => setGifOpen(value => !value)} />}
      <button type="submit" disabled={(!input.trim() && !files.length) || messagingBlocked || sending || dmRequestPending} aria-label={needsDmRequest ? 'Mesaj isteği gönder' : editingMessageId ? 'Düzenlemeyi kaydet' : 'Mesaj gönder'}>{sending ? '…' : needsDmRequest ? 'İstek gönder' : editingMessageId ? '✓' : '➤'}</button></>}
    </form>
    </div>
    {safetyOpen && <SafetyNumberModal me={me} peer={friend} e2ee={e2ee} onClose={() => setSafetyOpen(false)} />}
    {messageMenu && <div className={styles.contextBackdrop} onClick={() => setMessageMenu(null)} onContextMenu={event => { event.preventDefault(); setMessageMenu(null) }}>
      <div className={styles.messageContextMenu} style={{ left: messageMenu.x, top: messageMenu.y }} onClick={event => event.stopPropagation()} role="menu" aria-label="Mesaj işlemleri">
        <div className={styles.menuHeading}>MESAJ İŞLEMLERİ</div>
        <button type="button" role="menuitem" onClick={() => beginReply(messageMenu.message)}><span className={styles.menuIcon}>↶</span><span>Yanıtla</span><kbd>Alt</kbd></button>
        <button type="button" role="menuitem" onClick={() => setForwardPicker(open => !open)}><span className={styles.menuIcon}>↗</span><span>İlet</span><b className={styles.menuChevron}>›</b></button>
        {forwardPicker && <div className={styles.forwardPicker}>{friends.filter(item => item.id !== me?.id && item.id !== friendId).length ? friends.filter(item => item.id !== me?.id && item.id !== friendId).map(destination => <button type="button" key={destination.id} onClick={() => forwardTo(destination)}><Avatar user={destination} size={24} /><span>{destination.displayName || destination.username}</span></button>) : <small>İletecek başka bir arkadaş bulunamadı.</small>}</div>}
        {messageMenu.message.author?.id === me?.id && (!messageMenu.message.e2ee || messageMenu.message.e2eeState === 'ok') && <button type="button" role="menuitem" onClick={() => beginEdit(messageMenu.message)}><span className={styles.menuIcon}>✎</span><span>Mesajı düzenle</span></button>}
        <button type="button" role="menuitem" onClick={() => { navigator.clipboard?.writeText(messageMenu.message.content || '').catch(() => {}); setMessageMenu(null) }}><span className={styles.menuIcon}>▣</span><span>Metni kopyala</span><kbd>Ctrl C</kbd></button>
        <CopyIdItem label="Kullanıcı ID'sini Kopyala" id={messageMenu.message.author?.id} onDone={() => setMessageMenu(null)} />
        <CopyIdItem label="Mesaj ID'sini Kopyala" id={messageMenu.message.id} onDone={() => setMessageMenu(null)} />
        {messageMenu.message.author?.id === me?.id && <><div className={styles.menuDivider} /><button type="button" role="menuitem" className={styles.menuDelete} onClick={removeOwnMessage}><span className={styles.menuIcon}>⌫</span><span>Mesajı sil</span></button></>}
      </div>
    </div>}
    <aside className={styles.profile} style={{ '--profile-theme-primary': profileTheme.primary, background: `linear-gradient(155deg,color-mix(in srgb,${profileTheme.primary} 62%,var(--panel-bg)),color-mix(in srgb,${profileTheme.secondary} 68%,var(--app-bg)))`, borderColor: `color-mix(in srgb,${profileTheme.primary} 35%,var(--border-subtle))` }}>
      <div className={styles.profileBanner} style={{ background: `linear-gradient(135deg,${profileTheme.primary},${profileTheme.secondary})` }}>
        {friend.banner && (friend.bannerMediaType?.startsWith('video/') ? <video src={resolveProfileMediaUrl(friend.banner)} autoPlay muted loop playsInline /> : <img src={resolveProfileMediaUrl(friend.banner)} alt="" loading="eager" decoding="async" fetchPriority="high" />)}
      </div>
      <ProfileEffect effect={friend.profileEffect} />
      <Avatar user={friend} size={78} showStatus />
      <h2 style={{ ...nameStyleCss(NAME_STYLES.find(style => style.id === friend.nameStyle) || NAME_STYLES[0]), ...nameEffectCss(friend.nameEffect, friend.nameColor || profileTheme.accent, profileTheme.accent) }}>{friend.displayName || friend.username}</h2>
      <p className={styles.profileUsername}>@{friend.username}</p>
      <ProfileBadges badges={friend.badges} />
      {friend.customStatus && <p className={styles.profileStatus}>{friend.customStatus}</p>}
      <div className={styles.profileSummaryWrap}><ProfileStats user={friend} /></div>
      {friend.bio && <><div className={styles.profileDivider} /><h3>HAKKINDA</h3><p className={styles.profileBio}>{friend.bio}</p></>}
      <button className={styles.viewProfile} onClick={() => openProfileModal(friend.id)}>Profilin Tamamını Görüntüle</button>
    </aside>
    </div>
  </section>
}

function MicIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm6-3a1 1 0 0 0-2 0 4 4 0 0 1-8 0 1 1 0 0 0-2 0 6 6 0 0 0 5 5.91V20h2v-3.09A6 6 0 0 0 18 11Z" fill="currentColor" /></svg> }
function CameraIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h11a2 2 0 0 1 2 2v1.2l4-2.4v10.4l-4-2.4V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" fill="currentColor" /></svg> }
function ScreenIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v13H3V4Zm7 15h4v2h-4v-2Zm-4-2h12v-2H6v2Z" fill="currentColor" /></svg> }
function HeadphonesIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h3v-9H5v-1a7 7 0 0 1 14 0v1h-4v9h3a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9Z" fill="currentColor" /></svg> }

// Gönderilen mesajın durumu: tek tik = karşı taraf çevrimdışı, çift gri = çevrimiçi ama görmedi, çift mavi = gördü
function ReadReceipt({ message, readAt, online }) {
  if (message.pending || String(message.id).startsWith('local')) return null
  const seen = Boolean(readAt && Date.parse(readAt) >= Date.parse(message.timestamp))
  const label = seen ? 'Görüldü' : online ? 'İletildi' : 'Gönderildi'
  return <span className={`${styles.receipt} ${seen ? styles.receiptSeen : ''}`} title={label} aria-label={label}>
    <svg viewBox="0 0 24 16" width="18" height="12" aria-hidden="true">
      <path d="M1.5 8.5 5.5 12.5 13.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      {(seen || online) && <path d="M9.5 12.5 17.5 3.5M7.6 10.6l1.9 1.9" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  </span>
}
