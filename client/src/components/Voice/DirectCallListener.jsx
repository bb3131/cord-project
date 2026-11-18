import { appAlert } from '../../utils/appDialog'
import { useEffect } from 'react'
import { io } from 'socket.io-client'
import Avatar from '../Avatar/Avatar'
import useStore from '../../store/useStore'
import { apiUrl, getSocketUrl } from '../../utils/api'
import { createSocketProof } from '../../utils/deviceProof'
import { getAuthToken } from '../../utils/authSession'
import { normalizeVoiceServerIds } from '../../utils/voiceServerIds'
import { playDirectCallRingtone, stopDirectCallRingtone } from '../../utils/directCallAudio'
import { rejectDmCall, startDmCall } from './voiceEngine'
import styles from './DirectCallListener.module.css'

// Ses kanalında çalınan ses efekti (soundboard). Ses dosyası oturumla alınır, çalınıp bırakılır.
async function playSoundboardSound(payload) {
  const sound = payload?.sound
  if (!sound?.url) return
  try {
    const response = await fetch(apiUrl(sound.url), { headers: { Authorization: `Bearer ${getAuthToken()}` }, cache: 'force-cache' })
    if (!response.ok) return
    const url = URL.createObjectURL(await response.blob())
    const audio = new Audio(url)
    audio.volume = Math.max(0, Math.min(1, Number(sound.volume ?? 1)))
    audio.onended = () => URL.revokeObjectURL(url)
    await audio.play()
  } catch {}
}

let dmSocket = null
let dmSocketToken = ''

// One authenticated Socket.IO connection is shared by DMs, presence and voice.
// Keeping voice on its own connection caused duplicate polling/reconnect loops.
export function getRealtimeSocket() {
  const token = getAuthToken() || ''
  if (dmSocket && dmSocketToken === token) {
    if (!dmSocket.connected) dmSocket.connect()
    return dmSocket
  }
  if (dmSocket) dmSocket.disconnect()
  dmSocketToken = token
  dmSocket = io(getSocketUrl(), {
    // Her bağlanma denemesinde bu cihazdan taze imza gönderilir
    auth: callback => { createSocketProof(token).then(proof => callback({ token, ...proof })).catch(() => callback({ token })) },
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    rememberUpgrade: true,
    timeout: 12000,
    reconnection: true,
    // Keep retrying through temporary outages; a finite attempt limit leaves
    // voice permanently disconnected until the user reloads the application.
    reconnectionAttempts: Infinity,
    reconnectionDelay: 750,
    reconnectionDelayMax: 4000,
  })
  // Sunucu bağlantıyı kendisi keserse socket.io otomatik yeniden bağlanmaz.
  dmSocket.on('disconnect', reason => { if (reason === 'io server disconnect' && getAuthToken()) dmSocket?.connect() })
  return dmSocket
}

// Bire bir arama: mikrofonu ve ICE ayarını hazırlar, aramayı sunucuya bildirir.
export async function requestDirectCall({ peer }) {
  try {
    const result = await startDmCall(peer)
    return { ok: true, callId: result.callId, channelId: result.channelId }
  } catch (error) {
    return { ok: false, message: error?.message || 'Arama başlatılamadı.' }
  }
}

// Bir arkadaş "Duckie üzerinden katıl" dediğinde oyuncuya haber ver
const handleJoinRequest = request => {
  if (!request?.from?.displayName) return
  void appAlert(`${request.from.displayName}, ${request.label} oyununa katılmak istiyor.${request.from.gameName ? ` Oyun içi adı: ${request.from.gameName}` : ''}`, { title: 'Katılma isteği' })
}

export default function DirectCallListener() {
  const me = useStore(state => state.me)
  const incomingCall = useStore(state => state.incomingDmCall)
  const setIncomingCall = useStore(state => state.setIncomingDmCall)
  const setDmCall = useStore(state => state.setDmCall)
  const leaveVoice = useStore(state => state.leaveVoice)
  const joinVoice = useStore(state => state.joinVoice)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)
  const setVoicePresence = useStore(state => state.setVoicePresence)
  const setVoicePresenceSnapshot = useStore(state => state.setVoicePresenceSnapshot)
  const upsertVoicePresence = useStore(state => state.upsertVoicePresence)
  const updateVoicePreview = useStore(state => state.updateVoicePreview)
  const removeVoicePresence = useStore(state => state.removeVoicePresence)
  const loadRelationships = useStore(state => state.loadRelationships)
  const refreshJoinedServers = useStore(state => state.refreshJoinedServers)
  const servers = useStore(state => state.servers)
  const receiveIncomingMessage = useStore(state => state.receiveIncomingMessage)
  const applyPresence = useStore(state => state.applyPresence)
  const applyAccountUpdate = useStore(state => state.applyAccountUpdate)

  useEffect(() => {
    if (!me?.id) return undefined
    const socket = getRealtimeSocket()
    const register = () => {
      socket.emit('dm:register')
      socket.emit('messages:subscribe-servers', normalizeVoiceServerIds(useStore.getState().servers.map(server => server.id)))
      // The server sends the authoritative voice presence immediately. This
      // also repairs a client that connected before its server list finished
      // loading and therefore missed the initial server-room broadcast.
      socket.emit('voice:presence:request')
      loadRelationships()
      useStore.getState().loadDirectMessageInbox()
      useStore.getState().loadDirectMessageRequests()
    }
    const handleConnectError = error => console.warn('Duckie real-time connection failed:', error?.message || error)
    const handleIncomingCall = data => {
      if (!data?.callId || !data.from) return
      const state = useStore.getState()
      // Zaten bir aramadaysa veya başka bir arama çalıyorsa yeni aramayı reddet.
      if ((state.inVoiceChannel?.serverId === 'dm') || state.incomingDmCall) {
        rejectDmCall(data.callId, false)
        return
      }
      setIncomingCall({ callId: data.callId, channelId: data.channelId, serverId: 'dm', channelName: `${data.from.displayName || data.from.username || 'Arkadaşın'} ile arama`, caller: data.from, startedAt: Date.now() })
    }
    const handleCallEnded = ({ callId, channelId } = {}) => {
      const state = useStore.getState()
      if (state.incomingDmCall && (state.incomingDmCall.callId === callId || state.incomingDmCall.channelId === channelId)) {
        stopDirectCallRingtone()
        setIncomingCall(null)
      }
    }
    const handleRelationshipUpdate = () => loadRelationships()
    const handleDmRequestsUpdate = () => useStore.getState().loadDirectMessageRequests()
    const handleServersChanged = () => refreshJoinedServers()
    const handleVoicePresenceSync = payload => {
      if (Array.isArray(payload)) setVoicePresence(payload)
      else setVoicePresenceSnapshot(payload?.users, payload?.revision, payload?.epoch)
    }
    const handleVoicePresenceUpdate = user => upsertVoicePresence(user)
    const handleVoicePreview = user => updateVoicePreview(user)
    const handleVoicePresenceLeft = ({ userId, voiceSessionId, presenceRevision, presenceEpoch } = {}) => removeVoicePresence(userId, voiceSessionId, presenceRevision, presenceEpoch)
    const handleServerVoiceState = ({ serverId, room, members, presenceRevision, presenceEpoch } = {}) => {
      if (!serverId || !room || !Array.isArray(members)) return
      const [roomType, roomServerId, roomChannelId] = String(room).split(':')
      if (roomType !== 'voice' || roomServerId !== String(serverId)) return
      const seen = new Set()
      for (const member of members) {
        if (!member?.user?.id || member.state !== 'joined') continue
        seen.add(String(member.user.id))
        upsertVoicePresence(member.user)
      }
      // The server-room snapshot is authoritative for this exact channel.
      // Remove users missing from it immediately, without touching members in
      // another voice channel on the same server.
      for (const user of useStore.getState().voicePresence) {
        if (String(user?.voice?.serverId) !== String(serverId)
          || String(user?.voice?.channelId) !== String(roomChannelId)
          || seen.has(String(user.id))) continue
        removeVoicePresence(user.id, user.voice?.voiceSessionId, presenceRevision, presenceEpoch)
      }
    }
    socket.on('connect', register)
    if (socket.connected) register()
    socket.on('connect_error', handleConnectError)
    socket.on('dm-call-incoming', handleIncomingCall)
    socket.on('dm-call-ended', handleCallEnded)
    socket.on('dm-call-rejected', handleCallEnded)
    socket.on('message:new', receiveIncomingMessage)
    socket.on('relationships:updated', handleRelationshipUpdate)
    socket.on('game:join-request', handleJoinRequest)
    const platformEvents = {
      'message:update': payload => useStore.getState().applyMessageUpdate(payload),
      'dm:read': payload => useStore.getState().applyDirectMessageRead(payload),
      'message:delete': payload => useStore.getState().applyMessageDelete(payload),
      'message:delete-bulk': payload => useStore.getState().applyMessageDelete(payload),
      'message:ephemeral': payload => useStore.getState().receiveEphemeralMessage(payload),
      'message:ephemeral:delete': payload => useStore.getState().applyMessageDelete(payload),
      // Uygulama olayları sohbet ekranına iletilir (form penceresi, hata, komut listesi)
      'interaction:modal': payload => window.dispatchEvent(new CustomEvent('duckie:interaction-modal', { detail: payload })),
      'interaction:failed': payload => window.dispatchEvent(new CustomEvent('duckie:interaction-failed', { detail: payload })),
      'commands:changed': payload => window.dispatchEvent(new CustomEvent('duckie:commands-changed', { detail: payload })),
      'soundboard:play': playSoundboardSound,
      // Gömülü etkinlik: katılımcı listesi değişti (SDK participantsUpdate)
      'activity:participants': payload => window.dispatchEvent(new CustomEvent('duckie:activity-participants', { detail: payload })),
    }
    for (const [event, handler] of Object.entries(platformEvents)) socket.on(event, handler)
    socket.on('dm:requests:updated', handleDmRequestsUpdate)
    socket.on('presence:updated', applyPresence)
    socket.on('account:updated', applyAccountUpdate)
    socket.on('servers:changed', handleServersChanged)
    socket.on('voice:presence:sync', handleVoicePresenceSync)
    socket.on('voice:presence:joined', handleVoicePresenceUpdate)
    socket.on('voice:presence:updated', handleVoicePresenceUpdate)
    socket.on('voice:server-state', handleServerVoiceState)
    // Preview frames are larger than ordinary presence and are delivered only
    // to the broadcaster's friends, never in the global presence broadcast.
    socket.on('voice:preview:updated', handleVoicePreview)
    socket.on('voice:presence:left', handleVoicePresenceLeft)
    return () => {
      socket.off('connect', register)
      socket.off('connect_error', handleConnectError)
      socket.off('dm-call-incoming', handleIncomingCall)
      socket.off('dm-call-ended', handleCallEnded)
      socket.off('dm-call-rejected', handleCallEnded)
      socket.off('message:new', receiveIncomingMessage)
      socket.off('relationships:updated', handleRelationshipUpdate)
      socket.off('game:join-request', handleJoinRequest)
      for (const [event, handler] of Object.entries(platformEvents)) socket.off(event, handler)
      socket.off('dm:requests:updated', handleDmRequestsUpdate)
      socket.off('presence:updated', applyPresence)
      socket.off('account:updated', applyAccountUpdate)
      socket.off('servers:changed', handleServersChanged)
      socket.off('voice:presence:sync', handleVoicePresenceSync)
      socket.off('voice:presence:joined', handleVoicePresenceUpdate)
      socket.off('voice:presence:updated', handleVoicePresenceUpdate)
      socket.off('voice:server-state', handleServerVoiceState)
      socket.off('voice:preview:updated', handleVoicePreview)
      socket.off('voice:presence:left', handleVoicePresenceLeft)
      if ((getAuthToken() || '') !== String(socket.auth?.token || '')) {
        socket.disconnect()
        if (dmSocket === socket) {
          dmSocket = null
          dmSocketToken = ''
        }
      }
      if (String(useStore.getState().me?.id ?? '') !== String(me.id)) setVoicePresence([])
    }
  }, [me?.id, setIncomingCall, setDmCall, leaveVoice, setVoicePresence, setVoicePresenceSnapshot, upsertVoicePresence, updateVoicePreview, removeVoicePresence, loadRelationships, refreshJoinedServers, receiveIncomingMessage, applyPresence, applyAccountUpdate])

  // Yalnızca sunucu kimlik kümesi değişince abone ol. `servers` dizisi her
  // presence/account olayında yeniden oluşturulduğu için doğrudan ona bağlanmak
  // sunucuyla sonsuz bir abonelik/yayın döngüsü yaratıyordu.
  const serverIdsKey = normalizeVoiceServerIds(servers.map(server => server.id)).map(String).sort().join(',')
  useEffect(() => {
    if (!me?.id || !dmSocket?.connected) return
    dmSocket.emit('messages:subscribe-servers', serverIdsKey ? serverIdsKey.split(',') : [])
  }, [me?.id, serverIdsKey])

  useEffect(() => {
    if (!incomingCall) return undefined
    playDirectCallRingtone()
    const remaining = Math.max(0, 44000 - (Date.now() - Number(incomingCall.startedAt || Date.now())))
    const timeout = window.setTimeout(() => {
      if (incomingCall.callId) rejectDmCall(incomingCall.callId, true)
      setIncomingCall(null)
    }, remaining)
    return () => {
      window.clearTimeout(timeout)
      stopDirectCallRingtone()
    }
  }, [incomingCall, setIncomingCall])

  if (!incomingCall) return null
  const caller = incomingCall.caller || { username: 'Bir arkadaşın' }
  const accept = () => {
    stopDirectCallRingtone()
    useStore.getState().setDmCall({ channelId: incomingCall.channelId, callId: incomingCall.callId, peer: caller, startedAt: incomingCall.startedAt || Date.now(), outgoing: false })
    joinVoice(incomingCall.channelId, incomingCall.channelName || 'Direkt arama', incomingCall.serverId)
    setVoiceViewOpen(false)
    setIncomingCall(null)
  }
  const decline = () => {
    stopDirectCallRingtone()
    if (incomingCall.callId) rejectDmCall(incomingCall.callId, false)
    setIncomingCall(null)
  }
  return <div className={styles.notice} role="dialog" aria-label="Gelen arama">
    <Avatar user={caller} size={42} showStatus />
    <div className={styles.text}><strong>{caller.displayName || caller.username}</strong><span>seni arıyor</span></div>
    <button className={styles.decline} onClick={decline}>Reddet</button>
    <button className={styles.accept} onClick={accept}>Katıl</button>
  </div>
}
