import { ActivityFrame, ActivityLauncher, platformCall } from '../Platform/PlatformParts'
import { useEffect, useRef, useState } from 'react'
import useStore from '../../store/useStore'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import { applyVoiceProcessing, getVoiceProcessingPreferences } from '../../utils/voiceProcessing'
import { playDirectCallRingtone, stopDirectCallRingtone } from '../../utils/directCallAudio'
import Avatar from '../Avatar/Avatar'
import { getRealtimeSocket } from './DirectCallListener'
import {
  VOICE_REALTIME_EVENTS,
  acceptDmCall,
  applyScreenShareQuality,
  changeScreenShare,
  configureVoiceEngine,
  getVoiceSnapshot,
  handleVoiceRealtimeEvent,
  joinServerVoice,
  leaveVoice as leaveVoiceEngine,
  onVoiceSessionLost,
  replaceMicrophone,
  setScreenCaptureProvider,
  getUserAudioPrefs,
  setUserAudioPrefs,
  subscribeUserAudioPrefs,
  setCameraStream as setEngineCameraStream,
  setScreenShareQualityPreference,
  setVoiceDeafened,
  setVoiceMuted,
  setVoiceOutputDevice,
  startScreenShare,
  stopScreenShare,
  refreshVoicePeer,
  setWatchedStream,
} from './voiceEngine'
import { syncGameOverlay } from '../../utils/gameOverlay'
import { resolveProfileMediaUrl } from '../../utils/profileMediaUrl'
import styles from './VoiceBar.module.css'
import { lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { WORLD_MAP_LIST } from '../../world3d/catalog'
import GameIcon from '../../world3d/GameIcons'
import { useUserAudioMenu } from './UserAudioMenu'
import ScreenSharePicker from './ScreenSharePicker'
import { ChannelE2eeLabel, SecurityBadge, SecurityIcon, securityText } from './VoiceSecurity'
import { nativeCaptureAvailable } from '../../utils/nativeCapture'
import { registerSelfPreview } from '../../utils/performanceMode'
const World3D = lazy(() => import('../../world3d/World3D'))

export async function voiceApi(path, method = 'GET', body) {
  const token = getAuthToken()
  const response = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(result?.message || `Ses sunucusu isteği başarısız (${response.status}).`)
    error.status = response.status
    error.code = result?.code
    throw error
  }
  return result
}


function readStreamQuality(userId) {
  try {
    const saved = JSON.parse((userId && localStorage.getItem(`cord-stream-quality:${userId}`)) || '{}')
    return { resolution: [480, 720, 1080, 1440, 2160].includes(Number(saved.resolution)) ? Number(saved.resolution) : 1080, fps: [15, 30, 60].includes(Number(saved.fps)) ? Number(saved.fps) : 60 }
  } catch { return { resolution: 1080, fps: 60 } }
}

export default function VoiceBar() {
  const inVoiceChannel = useStore(s => s.inVoiceChannel)
  const voiceConnectionState = useStore(s => s.voiceConnectionState)
  const me = useStore(s => s.me)
  const muted = useStore(s => s.muted)
  const deafened = useStore(s => s.deafened)
  const cameraOn = useStore(s => s.cameraOn)
  const streaming = useStore(s => s.streaming)
  const voiceParticipants = useStore(s => s.voiceParticipants)
  const dmCall = useStore(s => s.dmCall)
  const setDmCall = useStore(s => s.setDmCall)
  const voiceViewOpen = useStore(s => s.voiceViewOpen)
  const setVoiceViewOpen = useStore(s => s.setVoiceViewOpen)
  const navigate = useNavigate()
  // Gömülü etkinlik: ses kanalındaki herkes aynı uygulamayı görür (sunucu: platformFeatures.js)
  const [activityPickerOpen, setActivityPickerOpen] = useState(false)
  const [voiceActivity, setVoiceActivity] = useState(null)
  const [activityAppsAvailable, setActivityAppsAvailable] = useState(false)
  useEffect(() => {
    setVoiceActivity(null)
    const serverId = inVoiceChannel?.serverId, channelId = inVoiceChannel?.channelId
    if (!serverId || serverId === 'dm' || !channelId) return undefined
    let active = true
    platformCall(`/api/servers/${encodeURIComponent(serverId)}/voice/${encodeURIComponent(channelId)}/activities`).then(result => { if (active) { setVoiceActivity(result.activity || null); setActivityAppsAvailable((result.applications || []).length > 0) } }).catch(() => {})
    const socket = getRealtimeSocket()
    const onActivity = payload => { if (String(payload?.serverId) === String(serverId) && String(payload?.channelId) === String(channelId)) setVoiceActivity(payload.activity || null) }
    socket.on('voice:activity', onActivity)
    return () => { active = false; socket.off('voice:activity', onActivity) }
  }, [inVoiceChannel?.serverId, inVoiceChannel?.channelId])
  const location = useLocation()
  // Ses görünümü her zaman bulunduğun sunucunun sayfasında açılır: solda kanallar, sağda ses.
  // Başka bir sayfadayken (DM, ana sayfa) açılırsa önce o sunucuya geçilir.
  // Yalnızca görünüm AÇILDIĞI anda yönlendirilir; sonra ana sayfaya veya başka yere geçilirse görünüm kapanır
  // (MainLayout), kullanıcı geri sunucuya çekilmez.
  const viewWasOpen = useRef(false)
  useEffect(() => {
    const serverId = inVoiceChannel?.serverId
    const opened = voiceViewOpen && !viewWasOpen.current
    viewWasOpen.current = voiceViewOpen
    if (!opened || !serverId || serverId === 'dm') return
    const target = `/servers/${encodeURIComponent(serverId)}`
    if (location.pathname !== target && !location.pathname.startsWith(`${target}/`)) navigate(target)
  }, [voiceViewOpen, inVoiceChannel?.serverId, location.pathname, navigate])
  const cameraStream = useStore(s => s.cameraStream)
  const screenStream = useStore(s => s.screenStream)
  const mediaError = useStore(s => s.mediaError)
  const setCameraStream = useStore(s => s.setCameraStream)
  const setScreenStream = useStore(s => s.setScreenStream)
  const setMediaError = useStore(s => s.setMediaError)
  const setCameraOn = useStore(s => s.setCameraOn)
  const setStreaming = useStore(s => s.setStreaming)
  const setVoiceParticipants = useStore(s => s.setVoiceParticipants)
  const upsertVoicePresence = useStore(s => s.upsertVoicePresence)
  const setVoiceConnectionState = useStore(s => s.setVoiceConnectionState)
  const setVoiceMediaState = useStore(s => s.setVoiceMediaState)
  const setVoiceSession = useStore(s => s.setVoiceSession)
  const pendingVoiceWatchUserId = useStore(s => s.pendingVoiceWatchUserId)
  const clearVoiceWatchRequest = useStore(s => s.clearVoiceWatchRequest)
  const isSpeaking = useStore(s => s.isSpeaking)
  const setSpeaking = useStore(s => s.setSpeaking)
  const toggleMute = useStore(s => s.toggleMute)
  const toggleDeaf = useStore(s => s.toggleDeaf)
  const leaveVoice = useStore(s => s.leaveVoice)
  const setVoiceActionHandlers = useStore(s => s.setVoiceActionHandlers)
  const openProfileModal = useStore(s => s.openProfileModal)
  const [microphoneStream, setMicrophoneStream] = useState(null)
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [micRetrying, setMicRetrying] = useState(false)
  const [, setAudioPrefsRevision] = useState(0)
  useEffect(() => subscribeUserAudioPrefs(() => setAudioPrefsRevision(value => value + 1)), [])
  const [voiceJoined, setVoiceJoined] = useState(false)
  const [watchingParticipantId, setWatchingParticipantId] = useState(null)
  // İzlenen yayının görüntüsü birkaç saniyede gelmezse bağlantıyı yeniden anlaştır (en çok 4 deneme)
  const watchedParticipant = voiceParticipants?.find(participant => participant.id === watchingParticipantId)
  // Yayıncıya kimi izlediğimizi bildir: izlenen tam kalite, diğerleri küçük önizleme gönderir
  useEffect(() => { setWatchedStream(watchingParticipantId) }, [watchingParticipantId])
  // Oyun içi katman: ses kanalındaki herkes (ben dahil), konuşma ve susturma durumuyla
  const selfSpeaking = useStore(s => s.isSpeaking)
  useEffect(() => {
    // Video avatar katmanda oynatılmaz (hafif kalsın): baş harf gösterilir
    const entry = (user, state) => ({ id: String(user.id), name: user.displayName || user.username || '', avatar: String(user.avatarMediaType || '').startsWith('video/') ? '' : resolveProfileMediaUrl(user.avatar), color: user.avatarColor || '', ...state })
    const members = voiceJoined && me ? [
      entry(me, { speaking: Boolean(selfSpeaking && !muted), muted: Boolean(muted), deafened: Boolean(deafened) }),
      ...(voiceParticipants || []).filter(participant => participant.user).map(participant => entry(participant.user, { speaking: Boolean(participant.user.voice?.isSpeaking), muted: Boolean(participant.user.voice?.muted), deafened: Boolean(participant.user.voice?.deafened) })),
    ] : []
    syncGameOverlay({ inVoice: Boolean(inVoiceChannel && voiceJoined), members })
  }, [voiceJoined, me, selfSpeaking, muted, deafened, voiceParticipants, inVoiceChannel])
  const watchedWaiting = Boolean(watchedParticipant?.user?.voice?.streaming && !watchedParticipant?.stream?.getVideoTracks().some(track => track.readyState === 'live' && !track.muted))
  useEffect(() => {
    if (!watchedWaiting || !watchingParticipantId) return
    let tries = 0
    const timer = setInterval(() => { if (++tries > 4) return clearInterval(timer); refreshVoicePeer(watchingParticipantId) }, 4000)
    return () => clearInterval(timer)
  }, [watchedWaiting, watchingParticipantId])
  const [expandedWatch, setExpandedWatch] = useState(false)
  const [compactShareMenuOpen, setCompactShareMenuOpen] = useState(false)
  // Kayıtlı kalite ilk render'da okunur; effect ile sonradan yüklenince kaydetme effect'i önce varsayılanı
  // (1080/60) yazıp kullanıcının seçimini siliyordu
  const [streamQuality, setStreamQuality] = useState(() => readStreamQuality(me?.id))
  const [streamPreviewEnabled, setStreamPreviewEnabled] = useState(true)
  const [worldPickerOpen, setWorldPickerOpen] = useState(false)
  const [worldMap, setWorldMap] = useState(null)
  const [audioMenu, openAudioMenu] = useUserAudioMenu()
  const [pickerRequest, setPickerRequest] = useState(null)
  // Masaüstünde yayın kaynağını Duckie'nin kendi penceresinden seç
  useEffect(() => {
    if (!nativeCaptureAvailable()) return undefined
    setScreenCaptureProvider(options => new Promise(resolve => setPickerRequest({ ...options, resolve })))
    // Yakalayıcı uyarıları (ör. sistem sesi sohbet seslerinden ayrılamadı) kullanıcıya gösterilir
    const onWarning = event => useStore.getState().setMediaError(String(event.detail?.message || ''))
    window.addEventListener('duckie:capture-warning', onWarning)
    return () => { setScreenCaptureProvider(null); window.removeEventListener('duckie:capture-warning', onWarning) }
  }, [])
  const [joinAttempt, setJoinAttempt] = useState(0)
  const voiceActionsRef = useRef(null)
  const retryVoiceJoinRef = useRef(null)
  const socketConnected = true
  retryVoiceJoinRef.current = () => {
    setMediaError('')
    setJoinAttempt(value => value + 1)
  }

  // Ses motorunu bu hesap ve Duckie API'si ile yapılandır; motorun durumunu
  // mağazaya (store) yansıt. Arayüz yalnızca mağazadaki durumu okur.
  useEffect(() => {
    if (!me?.id) return undefined
    configureVoiceEngine({
      api: voiceApi,
      self: me,
      toast: message => useStore.getState().setMediaError(String(message || '')),
      onChange: snapshot => {
        const selfId = String(me.id)
        const participants = snapshot.members
          .filter(member => member?.id && String(member.id) !== selfId)
          .map(member => ({
            id: String(member.id),
            user: member,
            voiceSessionId: member.voice?.voiceSessionId || null,
            state: 'joined',
            connectionState: snapshot.peerStates.get(String(member.id)) || 'new',
            // Uçtan uca şifreleme durumu (utils/e2ee/media.js)
            security: snapshot.peerSecurity?.get(String(member.id)) || null,
            // Görüntü yalnızca karşı taraf gerçekten yayın/kamera açtığını bildirdiğinde gösterilir;
            // boş görüntü kanalı "yayın açık" gibi görünmesin.
            stream: (member.voice?.streaming || member.voice?.cameraOn) ? snapshot.videoStreams.get(String(member.id)) || null : null,
          }))
        useStore.getState().setVoiceParticipants(participants)
        for (const participant of participants) {
          if (participant.user?.voice?.serverId) useStore.getState().upsertVoicePresence(participant.user)
        }
        useStore.getState().setSpeaking(Boolean(snapshot.speaking))
        setMicrophoneStream(snapshot.microphone || null)
        setAudioBlocked(Boolean(snapshot.audioBlocked && snapshot.session))
        const session = snapshot.session
        const joined = Boolean(session && (session.kind === 'server' || session.status === 'active' || [...snapshot.peerStates.values()].some(state => state === 'connected')))
        setVoiceJoined(joined)
        if (session?.sessionId) useStore.getState().setVoiceSession(session.sessionId)
        const state = useStore.getState()
        if (!state.inVoiceChannel) return
        if (snapshot.joining) state.setVoiceConnectionState('joining')
        else if (session && joined) {
          state.setVoiceConnectionState('joined')
          state.setVoiceMediaState(snapshot.peerStates.size && [...snapshot.peerStates.values()].every(value => value === 'failed') ? 'failed' : 'connected')
        } else if (session) state.setVoiceConnectionState('connecting')
        if (!snapshot.screenStream && state.screenStream) {
          state.setScreenStream(null)
          state.setStreaming(false)
        }
      },
    })
    onVoiceSessionLost(session => {
      const state = useStore.getState()
      const current = state.inVoiceChannel
      if (!current) return
      const sameDm = session?.kind === 'dm' && current.serverId === 'dm' && String(current.channelId) === String(session.channelId)
      const sameServer = session?.kind === 'server' && String(current.serverId) === String(session.serverId) && String(current.channelId) === String(session.channelId)
      if (sameDm || sameServer) {
        stopDirectCallRingtone()
        state.leaveVoice()
      }
    })
    return undefined
  }, [me?.id])

  // Ses olaylarını gerçek zamanlı bağlantıdan motora ilet.
  useEffect(() => {
    if (!me?.id) return undefined
    const socket = getRealtimeSocket()
    const handlers = VOICE_REALTIME_EVENTS.map(event => [event, data => handleVoiceRealtimeEvent(event, data)])
    for (const [event, handler] of handlers) socket.on(event, handler)
    return () => { for (const [event, handler] of handlers) socket.off(event, handler) }
  }, [me?.id])

  // Mağazadaki ses kanalı seçimi değişince motoru katıl/ayrıl.
  useEffect(() => {
    if (!inVoiceChannel || !me) {
      setVoiceParticipants([])
      setVoiceJoined(false)
      return undefined
    }
    let active = true
    const target = inVoiceChannel
    setVoiceJoined(false)
    setVoiceConnectionState('joining')
    const run = async () => {
      try {
        if (target.serverId === 'dm') {
          const call = useStore.getState().dmCall
          const snapshot = getVoiceSnapshot()
          if (snapshot.session?.kind === 'dm' && String(snapshot.session.channelId) === String(target.channelId)) return
          if (call?.outgoing) {
            // Giden arama: istek DirectMessagePage tarafından gönderildi; motor oturumu orada açtı.
            if (!snapshot.session) throw new Error('Arama başlatılamadı.')
            return
          }
          if (!call?.callId) throw new Error('Arama bilgisi bulunamadı.')
          await acceptDmCall({ callId: call.callId, channelId: target.channelId, peer: call.peer })
        } else {
          const { muted: wantMuted, deafened: wantDeafened } = useStore.getState()
          await joinServerVoice({ serverId: target.serverId, channelId: target.channelId, channelName: target.channelName, muted: wantMuted, deafened: wantDeafened, streamPreviewEnabled })
        }
        if (!active) return
        // Mikrofon açılamadıysa sessizce yalnızca dinleme modunda kalma; uyarıyı göster.
        const joined = getVoiceSnapshot()
        if (joined.session?.canSpeak && !joined.microphone) setMediaError('Mikrofon açılamadı; yalnızca dinleme modundasın. Tarayıcı mikrofon iznini ve Ses ve Görüntü ayarlarındaki mikrofon seçimini kontrol et.')
      } catch (error) {
        if (!active) return
        setVoiceConnectionState('failed')
        setMediaError(error?.message || 'Ses kanalına katılamadın.')
        if (target.serverId === 'dm') {
          stopDirectCallRingtone()
          useStore.getState().leaveVoice()
        }
      }
    }
    run()
    return () => {
      active = false
      const current = useStore.getState().inVoiceChannel
      const stillSame = current && String(current.serverId) === String(target.serverId) && String(current.channelId) === String(target.channelId)
      if (!stillSame) {
        const session = getVoiceSnapshot().session
        const sameDm = target.serverId === 'dm' && session?.kind === 'dm' && String(session.channelId) === String(target.channelId)
        const sameServer = target.serverId !== 'dm' && session?.kind === 'server' && String(session.serverId) === String(target.serverId) && String(session.channelId) === String(target.channelId)
        if (sameDm || sameServer || !session) void leaveVoiceEngine(true)
      }
    }
  }, [inVoiceChannel?.serverId, inVoiceChannel?.channelId, inVoiceChannel?.joinRequestId, me?.id, joinAttempt])

  useEffect(() => {
    if (!inVoiceChannel) return
    setVoiceMuted(muted)
  }, [muted, inVoiceChannel?.serverId, inVoiceChannel?.channelId, voiceJoined])
  useEffect(() => {
    if (!inVoiceChannel) return
    setVoiceDeafened(deafened)
  }, [deafened, inVoiceChannel?.serverId, inVoiceChannel?.channelId, voiceJoined])
  useEffect(() => {
    const onOutput = event => { void setVoiceOutputDevice(event.detail || '') }
    window.addEventListener('duckie:voice-output', onOutput)
    return () => window.removeEventListener('duckie:voice-output', onOutput)
  }, [])

  useEffect(() => {
    if (!me?.id) return
    try {
      const saved = JSON.parse(localStorage.getItem(`cord-stream-quality:${me.id}`) || '{}')
      setStreamQuality(readStreamQuality(me.id))
      setStreamPreviewEnabled(localStorage.getItem(`cord-stream-preview:${me.id}`) !== 'false')
    } catch { setStreamQuality({ resolution: 1080, fps: 60 }) }
  }, [me?.id])
  useEffect(() => {
    if (me?.id) localStorage.setItem(`cord-stream-preview:${me.id}`, String(streamPreviewEnabled))
  }, [me?.id, streamPreviewEnabled])
  useEffect(() => {
    if (me?.id) localStorage.setItem(`cord-stream-quality:${me.id}`, JSON.stringify(streamQuality))
    setScreenShareQualityPreference(streamQuality)
    if (!screenStream) return
    applyScreenShareQuality(streamQuality.fps, Number(streamQuality.resolution) || 720).catch(error => setMediaError(error.message))
  }, [screenStream, streamQuality, me?.id])
  useEffect(() => {
    if (watchingParticipantId && !voiceParticipants.some(participant => participant.id === watchingParticipantId)) {
      setWatchingParticipantId(null)
      setExpandedWatch(false)
    }
  }, [voiceParticipants, watchingParticipantId])

  useEffect(() => {
    if (!inVoiceChannel || inVoiceChannel.serverId !== 'dm' || !dmCall || dmCall.channelId !== inVoiceChannel.channelId) {
      stopDirectCallRingtone()
      return undefined
    }
    if (voiceJoined && voiceParticipants.some(participant => participant.connectionState === 'connected')) {
      stopDirectCallRingtone()
      if (dmCall.outgoing && !dmCall.answered) setDmCall({ ...dmCall, answered: true })
      return undefined
    }
    if (!dmCall.outgoing || dmCall.answered) {
      stopDirectCallRingtone()
      return undefined
    }
    playDirectCallRingtone()
    const remaining = Math.max(0, 45000 - (Date.now() - Number(dmCall.startedAt || Date.now())))
    const timeout = window.setTimeout(() => {
      stopDirectCallRingtone()
      leaveVoice()
    }, remaining)
    return () => window.clearTimeout(timeout)
  }, [dmCall, inVoiceChannel, leaveVoice, setDmCall, voiceParticipants, voiceJoined])

  useEffect(() => () => stopDirectCallRingtone(), [])

  useEffect(() => {
    if (!pendingVoiceWatchUserId) return
    const participant = voiceParticipants.find(item => item.user?.id === pendingVoiceWatchUserId && item.user?.voice?.streaming)
    if (!participant) return
    setWatchingParticipantId(participant.id)
    setExpandedWatch(false)
    setVoiceViewOpen(true)
    clearVoiceWatchRequest()
  }, [pendingVoiceWatchUserId, voiceParticipants, setVoiceViewOpen, clearVoiceWatchRequest])

  useEffect(() => {
    const applyProcessing = preferences => { void applyVoiceProcessing(microphoneStream, preferences) }
    const usesRnnoise = Boolean(microphoneStream?.getAudioTracks?.()[0]?.__duckieRawTrack)
    const onPreferences = event => {
      const preferences = event.detail || getVoiceProcessingPreferences()
      // Gelişmiş gürültü azaltma açılıp kapatılınca mikrofon bağlantı kopmadan yenilenir.
      if (microphoneStream && (preferences.aiNoiseSuppression !== false) !== usesRnnoise) {
        replaceMicrophone().catch(error => setMediaError(error?.message || 'Mikrofon yenilenemedi.'))
        return
      }
      applyProcessing(preferences)
    }
    applyProcessing(getVoiceProcessingPreferences())
    window.addEventListener('duckie:voice-processing', onPreferences)
    return () => window.removeEventListener('duckie:voice-processing', onPreferences)
  }, [microphoneStream])

  // Ayarlardan mikrofon değişince sesten çıkmadan yeni mikrofona geç.
  useEffect(() => {
    const onInputChange = () => {
      if (!voiceJoined) return
      replaceMicrophone().then(ok => { if (ok) setMediaError('') }).catch(error => setMediaError(error?.message || 'Mikrofon değiştirilemedi.'))
    }
    window.addEventListener('duckie:voice-input', onInputChange)
    return () => window.removeEventListener('duckie:voice-input', onInputChange)
  }, [voiceJoined])

  const retryMic = () => {
    setMicRetrying(true)
    replaceMicrophone().then(ok => { if (ok) setMediaError('') }).catch(error => setMediaError(error?.message || 'Mikrofon açılamadı.')).finally(() => setMicRetrying(false))
  }

  const handleCameraToggle = async () => {
    if (cameraOn) {
      await setEngineCameraStream(null)
      cameraStream?.getTracks().forEach(track => track.stop())
      setCameraStream(null)
      setCameraOn(false)
      return
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera capture is unavailable')
      let cameraId = ''
      try { cameraId = localStorage.getItem('cord-camera-device-id') || '' } catch {}
      const stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { ideal: cameraId } } : true })
      setCameraStream(stream)
      setCameraOn(true)
      setMediaError('')
      await setEngineCameraStream(stream)
    } catch {
      setMediaError('Kameraya erişim izni verilemedi.')
    }
  }

  const handleStreamToggle = async () => {
    if (streaming) {
      await stopScreenShare()
      setScreenStream(null)
      setStreaming(false)
      return
    }
    try {
      setMediaError('')
      setScreenShareQualityPreference(streamQuality)
      const stream = await startScreenShare({ audio: true })
      if (!stream) return
      setScreenStream(stream)
      setStreaming(true)
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenStream(null)
        setStreaming(false)
      }, { once: true })
    } catch (error) {
      setMediaError(error?.message || 'Ekran paylaşımı başlatılamadı. Tarayıcı izinlerini ve ekran yakalama desteğini kontrol et.')
    }
  }

  // Yalnızca gerçekten ekran paylaşanlar yayıncı sayılır; kamera açmak yayın değildir.
  // Yayın düğmesi her zaman kendi yayınını açar/kapatır; başkası yayındayken de aynı anda yayın açılabilir.
  // Başkasının yayınını izlemek için ses görünümündeki kutucukta "Yayını İzle" kullanılır.
  const handleStreamAction = () => handleStreamToggle()

  voiceActionsRef.current = {
    camera: handleCameraToggle,
    stream: handleStreamToggle,
    mute: toggleMute,
    deaf: toggleDeaf,
  }
  useEffect(() => {
    const handlers = Object.fromEntries(['camera', 'stream', 'mute', 'deaf'].map(action => [action, (...args) => voiceActionsRef.current?.[action]?.(...args)]))
    setVoiceActionHandlers(handlers)
    return () => setVoiceActionHandlers(null)
  }, [setVoiceActionHandlers])

  const replaceScreenShare = async () => {
    try {
      const changed = await changeScreenShare()
      if (!changed) return
      const nextStream = getVoiceSnapshot().screenStream
      setScreenStream(nextStream)
      setStreaming(Boolean(nextStream))
      setMediaError('')
      nextStream?.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (useStore.getState().screenStream !== nextStream) return
        setScreenStream(null)
        setStreaming(false)
      }, { once: true })
    } catch {
      setMediaError('Yayın değiştirilemedi veya ekran seçimine izin verilmedi.')
    }
  }

  // Ses kanalından çıkınca 3D dünya da kapanır.
  if (!inVoiceChannel) return null
  const canUseWorld = inVoiceChannel.serverId !== 'dm' && voiceJoined

  return (
    <div className={styles.bar}>
      <div className={styles.header}>
        <div className={styles.info}>
              <div className={`${styles.connected} ${!(socketConnected && voiceJoined) ? styles.connecting : ''}`}>
                <span className={styles.connectionIcon}><SignalIcon /></span>
                <span>{socketConnected && voiceJoined
                  ? 'Ses kanalı bağlı'
                  : voiceConnectionState === 'failed' ? 'Ses kanalına katılamadın'
                    : voiceConnectionState === 'disconnected' ? 'Sunucu bağlantısı kesildi'
                      : voiceConnectionState === 'reconnecting' ? 'Ses bağlantısı yeniden kuruluyor…'
                        : 'Ses kanalına katılıyor…'}</span>
          </div>
          <button className={styles.channel} onClick={() => setVoiceViewOpen(true)} title="Ses kanalını aç">{inVoiceChannel.channelName} <span aria-hidden="true">↗</span></button>
          <ChannelE2eeLabel participants={voiceParticipants} />
        </div>
        <button className={`${styles.btn} ${styles.leave}`} onClick={leaveVoice} title="Kanaldan Ayrıl">
          <LeaveIcon />
        </button>
      </div>

      {!voiceViewOpen && voiceParticipants.filter(participant => participant.user && participant.user.id !== me?.id).length > 0 && (
        <div className={styles.participants} aria-label="Ses kanalındaki diğer kişiler">
          {voiceParticipants.filter(participant => participant.user && participant.user.id !== me?.id).map(participant => (
            <button key={participant.id} type="button" className={`${styles.participantAvatar} ${participant.user.voice?.isSpeaking ? styles.avatarSpeaking : ''}`} title={`${participant.user.displayName || participant.user.username}${participant.security && participant.security.state !== 'pending' ? ` · ${securityText(participant.security)}` : ''}`} aria-label={`${participant.user.displayName || participant.user.username} profilini aç`} onClick={() => openProfileModal(participant.user.id)}>
              <Avatar user={participant.user} size={28} />
              {participant.security && participant.security.state !== 'pending' && <span className={styles.securityDot}><SecurityIcon state={participant.security.state} size={11} /></span>}
            </button>
          ))}
        </div>
      )}

      {!voiceViewOpen && voiceParticipants.some(participant => participant.stream?.getVideoTracks().some(track => track.readyState === 'live')) && (
        <div className={styles.streamNotice}>
          <span>{voiceParticipants.find(participant => participant.stream?.getVideoTracks().some(track => track.readyState === 'live'))?.user?.displayName || 'Bir üye'} yayın yapıyor</span>
          <button onClick={() => {
            const publisher = voiceParticipants.find(participant => participant.stream?.getVideoTracks().some(track => track.readyState === 'live'))
            setWatchingParticipantId(publisher?.id || null)
            setVoiceViewOpen(true)
          }}>Yayını İzle</button>
        </div>
      )}

      <div className={styles.controls}>
        <button
          className={`${styles.btn} ${cameraOn ? styles.on : ''}`}
          onClick={handleCameraToggle}
          title={cameraOn ? 'Kamerayı Kapat' : 'Kamerayı Aç'}
        >
          <CameraIcon />
        </button>
        <button
          className={`${styles.btn} ${streaming ? styles.on : ''}`}
          onClick={handleStreamAction}
          title={streaming ? 'Yayını Durdur' : 'Yayın Başlat'}
        >
          <StreamIcon />
        </button>
        <button
          className={`${styles.btn} ${muted ? styles.off : ''}`}
          onClick={toggleMute}
          title={muted ? 'Sesi Aç' : 'Mikrofonu Kapat'}
        >
          {muted ? <MicOffIcon /> : <MicIcon />}
        </button>
        <button
          className={`${styles.btn} ${deafened ? styles.off : ''}`}
          onClick={toggleDeaf}
          title={deafened ? 'Kulaklığı Aç' : 'Kulaklığı Kapat'}
        >
          {deafened ? <HeadphoneOffIcon /> : <HeadphoneIcon />}
        </button>
      </div>
      {canUseWorld && <button type="button" className={styles.world3dCompact} onClick={() => setWorldPickerOpen(true)} title="3D sohbet odasına gir"><GameIcon name="cube" size={16} />3D Sohbet</button>}
      {!voiceViewOpen && (screenStream || cameraStream) && (
        <div className={styles.previewWrap}>
          <video className={styles.preview} ref={element => {
            const next = screenStream || cameraStream
            if (element && element.srcObject !== next) element.srcObject = next
            // Oyun öndeyken / pencere gizliyken duraklatılır (performanceMode.js)
            registerSelfPreview(element)
          }} autoPlay playsInline muted onClick={() => setVoiceViewOpen(true)} title="Yayını büyüt" />
          {screenStream && <div className={styles.compactShareMenuAnchor}>
            <button type="button" className={styles.shareMenuToggle} aria-label="Yayın ayarları" aria-expanded={compactShareMenuOpen} onClick={() => setCompactShareMenuOpen(open => !open)}>•••</button>
            {compactShareMenuOpen && <ShareSettingsMenuBody onReplaceStream={replaceScreenShare} streamQuality={streamQuality} onQualityChange={setStreamQuality} streamPreviewEnabled={streamPreviewEnabled} onPreviewChange={setStreamPreviewEnabled} />}
          </div>}
        </div>
      )}
      {audioBlocked && <button type="button" className={styles.audioUnlock} onClick={() => setAudioBlocked(false)}>Diğerlerini duymak için tıkla</button>}
      {mediaError && <div className={styles.mediaError} role="status"><span>{mediaError}</span>{voiceConnectionState === 'failed' && <button type="button" onClick={() => retryVoiceJoinRef.current?.()}>Yeniden dene</button>}{voiceJoined && !microphoneStream && voiceConnectionState !== 'failed' && <button type="button" disabled={micRetrying} onClick={retryMic}>{micRetrying ? 'Deneniyor…' : 'Mikrofonu yeniden dene'}</button>}</div>}
      {voiceViewOpen && inVoiceChannel.serverId !== 'dm' && <div className={styles.callOverlay} role="dialog" aria-label={`${inVoiceChannel.channelName} ses kanalı`}>
        <header className={styles.callHeader}>
          <div><strong>◖ {inVoiceChannel.channelName}</strong><small>{voiceConnectionState === 'joined' ? 'Ses bağlantısı aktif' : 'Ses kanalına katılıyor…'} <ChannelE2eeLabel participants={voiceParticipants} /></small></div>
          <div className={styles.callHeaderActions}><span>{voiceParticipants.length + 1} kişi</span>{activityAppsAvailable && <button type="button" className={styles.activityButton} onClick={() => setActivityPickerOpen(true)} title="Etkinlik başlat" aria-label="Etkinlik başlat"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 5h8a6 6 0 0 1 0 12h-1.2l-2.8 2.8L9.2 17H8A6 6 0 0 1 8 5Zm-1 4v2H5v2h2v2h2v-2h2v-2H9V9H7Zm9 1a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm2.5 2.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z" /></svg></button>}</div>
        </header>
        {activityPickerOpen && <ActivityLauncher serverId={inVoiceChannel.serverId} channelId={inVoiceChannel.channelId} onClose={() => setActivityPickerOpen(false)} onStarted={setVoiceActivity} />}
        {voiceActivity && <ActivityFrame activity={voiceActivity} serverId={inVoiceChannel.serverId} channelId={inVoiceChannel.channelId} me={me} onStop={() => { platformCall(`/api/servers/${encodeURIComponent(inVoiceChannel.serverId)}/voice/${encodeURIComponent(inVoiceChannel.channelId)}/activities`, 'DELETE').catch(error => setMediaError(error.message)) }} />}
        <main className={`${styles.callStage} ${expandedWatch ? styles.callStageExpanded : ''}`}>
          {!expandedWatch && <>
            <VoiceTile user={me} self speaking={isSpeaking} />
            {screenStream && <VoiceTile user={me} self stream={screenStream} label="Yayın önizlemen" watched onReplaceStream={replaceScreenShare} streamQuality={streamQuality} onQualityChange={setStreamQuality} streamPreviewEnabled={streamPreviewEnabled} onPreviewChange={setStreamPreviewEnabled} />}
            {!screenStream && cameraStream && <VoiceTile user={me} self stream={cameraStream} label="Kamera önizlemen" watched />}
          </>}
          {voiceParticipants.filter(participant => !expandedWatch || participant.id === watchingParticipantId).map(participant => <VoiceTile
            onContextMenu={event => openAudioMenu(event, participant.user, { showStream: Boolean(participant.stream || participant.user?.voice?.streaming) })}
            key={participant.id}
            user={participant.user}
            security={participant.security}
            me={me}
            stream={participant.stream}
            speaking={Boolean(participant.user?.voice?.isSpeaking)}
            watched={watchingParticipantId === participant.id}
            expanded={watchingParticipantId === participant.id && expandedWatch}
            onWatch={() => { setWatchingParticipantId(participant.id); setExpandedWatch(false) }}
            onResizeWatch={() => setExpandedWatch(value => !value)}
            onStopWatch={() => { setWatchingParticipantId(null); setExpandedWatch(false) }}
          />)}
        </main>
        <footer className={styles.callControls}>
          <button className={muted ? styles.controlOff : ''} onClick={toggleMute} title={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}>{muted ? <MicOffIcon /> : <MicIcon />}<span>{muted ? 'Sesi Aç' : 'Sessize Al'}</span></button>
          <button className={cameraOn ? styles.controlOn : ''} onClick={handleCameraToggle} title={cameraOn ? 'Kamerayı kapat' : 'Kamerayı aç'}><CameraIcon /><span>{cameraOn ? 'Kamerayı Kapat' : 'Kamera'}</span></button>
          <button className={streaming ? styles.controlOn : ''} onClick={handleStreamAction} title={streaming ? 'Yayını durdur' : 'Ekran paylaş'}><StreamIcon /><span>{streaming ? 'Yayını Durdur' : 'Ekran Paylaş'}</span></button>
          <button className={styles.world3dButton} disabled={!canUseWorld} onClick={() => setWorldPickerOpen(true)} title="3D sohbet odasına gir"><GameIcon name="cube" size={18} /><span>3D Sohbet</span></button>
          <button className={styles.leaveCall} onClick={leaveVoice} title="Ses kanalından ayrıl"><LeaveIcon /><span>Bağlantıyı Kes</span></button>
        </footer>
      </div>}
      {audioMenu}
      {pickerRequest && <ScreenSharePicker request={pickerRequest} onDone={result => {
        // Seçicide seçilen kalite yayın kalitesi tercihine yazılır; yoksa kayıtlı eski tercih (varsayılan 720p) yayına uygulanıp seçimi eziyordu
        if (result?.height) setStreamQuality({ resolution: result.height, fps: result.fps || 30 })
        pickerRequest.resolve(result); setPickerRequest(null)
      }} />}
      {worldPickerOpen && canUseWorld && createPortal(<div className={styles.worldPickerBackdrop} role="presentation" onClick={() => setWorldPickerOpen(false)}><section className={styles.worldPicker} role="dialog" aria-label="3D harita seç" onClick={event => event.stopPropagation()}><header><strong>3D Sohbet</strong><small>Bir harita seç. Aynı ses kanalındaki herkes istediği haritaya girebilir.</small></header><div className={styles.worldPickerGrid}>{WORLD_MAP_LIST.map(item => <button type="button" key={item.id} onClick={() => { setWorldMap(item.id); setWorldPickerOpen(false); setVoiceViewOpen(false) }}><span><GameIcon name={item.icon} size={30} /></span><strong>{item.name}</strong><small>{item.description}</small></button>)}</div></section></div>, document.body)}
      {worldMap && canUseWorld && createPortal(<Suspense fallback={<div className={styles.worldLoading}>3D dünya yükleniyor…</div>}><World3D serverId={inVoiceChannel.serverId} channelId={inVoiceChannel.channelId} map={worldMap} onClose={() => setWorldMap(null)} /></Suspense>, document.body)}
    </div>
  )
}

function VoiceTile({ user, security = null, me = null, stream, speaking, label, self = false, watched = false, expanded = false, onWatch, onResizeWatch, onStopWatch, onReplaceStream, streamQuality, onQualityChange, streamPreviewEnabled, onPreviewChange, onContextMenu }) {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!stream) return
    const update = () => redraw(value => value + 1)
    const tracks = new Set()
    const watchTracks = () => stream.getVideoTracks().forEach(track => { if (tracks.has(track)) return; tracks.add(track); track.addEventListener('unmute', update); track.addEventListener('mute', update) })
    const added = () => { watchTracks(); update() }
    watchTracks()
    stream.addEventListener('addtrack', added); stream.addEventListener('removetrack', update)
    return () => { stream.removeEventListener('addtrack', added); stream.removeEventListener('removetrack', update); tracks.forEach(track => { track.removeEventListener('unmute', update); track.removeEventListener('mute', update) }) }
  }, [stream])
  const videoTrack = stream?.getVideoTracks().find(track => track.readyState === 'live')
  const streamAnnounced = Boolean(user?.voice?.streaming)
  // Kamera görüntüsü doğrudan gösterilir; ekran yayını ise "Yayını İzle" ile açılır.
  const cameraOnly = Boolean(videoTrack && !streamAnnounced && user?.voice?.cameraOn)
  const showVideo = Boolean(videoTrack && (self || (watched && streamAnnounced) || cameraOnly))
  const localPrefs = !self && user?.id ? getUserAudioPrefs(user.id) : null
  return <div className={`${styles.callTile} ${showVideo ? styles.videoTile : ''} ${speaking ? styles.speaking : ''} ${expanded ? styles.watchExpanded : ''} ${self && onReplaceStream ? styles.shareTile : ''}`} onContextMenu={onContextMenu} title={onContextMenu ? 'Ses ayarları için sağ tıkla' : undefined}>
    {showVideo ? <video className={styles.callVideo} ref={element => {
      if (element && element.srcObject !== stream) { element.srcObject = stream; element.play().catch(() => {}) }
    }} autoPlay playsInline muted /> : <div className={styles.callAvatar}><div className={`${styles.avatarRing} ${speaking ? styles.avatarSpeaking : ''}`}><Avatar user={user || { username: 'Kullanıcı' }} size={92} showStatus /></div></div>}
    <div className={styles.callName}>{label || user?.displayName || user?.username || 'Bağlanıyor…'}{!self && <SecurityBadge user={user} security={security} me={me} />}{localPrefs?.voiceMuted && <span className={styles.localMuted} title="Bu kişiyi senin için susturdun">sende sessiz</span>}</div>
    {!self && watched && streamAnnounced && !videoTrack && <span className={styles.streamLoading}>Yayın bağlantısı kuruluyor…</span>}
    {self && stream && onReplaceStream && <ShareSettingsMenu onReplaceStream={onReplaceStream} streamQuality={streamQuality} onQualityChange={onQualityChange} streamPreviewEnabled={streamPreviewEnabled} onPreviewChange={onPreviewChange} className={styles.shareMenuAnchor} />}
    {!self && streamAnnounced && !watched && <button className={styles.watchButton} onClick={onWatch}>▷ Yayını İzle</button>}
    {!self && videoTrack && watched && streamAnnounced && <div className={styles.watchControls}>
      <StreamVolume userId={user?.id} />
      <button onClick={onResizeWatch}>{expanded ? 'Küçült' : 'Büyüt'}</button>
      <button onClick={onStopWatch}>Yayından Çık</button>
    </div>}
  </div>
}

// İzlenen yayının ses düzeyi; o kişinin konuşma sesinden ayrıdır (yalnızca bu cihazda saklanır)
function StreamVolume({ userId }) {
  const [prefs, setPrefs] = useState(() => getUserAudioPrefs(userId))
  useEffect(() => subscribeUserAudioPrefs(id => { if (String(id) === String(userId)) setPrefs(getUserAudioPrefs(id)) }), [userId])
  if (!userId) return null
  const off = prefs.streamMuted || prefs.stream === 0
  return <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 8px', borderRadius: 6, background: 'rgba(20,20,24,.88)', color: '#fff' }} title="Yayın ses düzeyi">
    <button type="button" style={{ padding: 0, background: 'none', display: 'flex' }} aria-label={off ? 'Yayın sesini aç' : 'Yayın sesini kapat'} onClick={() => setUserAudioPrefs(userId, { streamMuted: !prefs.streamMuted, ...(prefs.stream === 0 ? { stream: 1 } : {}) })}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d={off ? 'M4 9v6h4l5 4V5L8 9H4Zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4L16.6 12Z' : 'M4 9v6h4l5 4V5L8 9H4Zm11.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM13 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z'} /></svg>
    </button>
    <input type="range" min="0" max="100" step="1" value={off ? 0 : Math.round(prefs.stream * 100)} aria-label="Yayın ses düzeyi" style={{ width: 80 }} onChange={event => setUserAudioPrefs(userId, { stream: Number(event.target.value) / 100, streamMuted: false })} />
  </div>
}

function ShareSettingsMenu({ onReplaceStream, streamQuality, onQualityChange, streamPreviewEnabled, onPreviewChange, className }) {
  const [open, setOpen] = useState(false)
  return <div className={className}>
    <button type="button" className={styles.shareMenuToggle} aria-label="Yayın ayarları" aria-expanded={open} onClick={() => setOpen(value => !value)}>•••</button>
    {open && <ShareSettingsMenuBody onReplaceStream={onReplaceStream} streamQuality={streamQuality} onQualityChange={onQualityChange} streamPreviewEnabled={streamPreviewEnabled} onPreviewChange={onPreviewChange} />}
  </div>
}

function ShareSettingsMenuBody({ onReplaceStream, streamQuality, onQualityChange, streamPreviewEnabled, onPreviewChange }) {
  return <div className={styles.shareMenu}>
    <button type="button" className={styles.replaceShare} onClick={onReplaceStream}>Yayını değiştir</button>
    <label className={styles.previewSetting}><input type="checkbox" checked={streamPreviewEnabled} onChange={event => onPreviewChange(event.target.checked)} /> Ana sayfada yayın önizlemesini göster</label>
    <label>Çözünürlük<select value={streamQuality.resolution} onChange={event => onQualityChange(current => ({ ...current, resolution: Number(event.target.value) }))}><option value={480}>480p</option><option value={720}>720p</option><option value={1080}>1080p</option><option value={1440}>1440p</option><option value={2160}>4K</option></select></label>
    <label>Kare hızı<select value={streamQuality.fps} onChange={event => onQualityChange(current => ({ ...current, fps: Number(event.target.value) }))}><option value={15}>15 FPS</option><option value={30}>30 FPS</option><option value={60}>60 FPS</option></select></label>
  </div>
}

const SignalIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M3 10h2v11H3zm4-4h2v15H7zm4-3h2v18h-2zm4 6h2v12h-2zm4-4h2v16h-2z"/></svg>
const MicIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3c-.49 0-.9.36-.98.85C16.52 14.2 14.47 16 12 16s-4.52-1.8-4.93-4.15c-.08-.49-.49-.85-.98-.85-.61 0-1.09.54-1 1.14.49 3 2.89 5.35 5.91 5.78V20c0 .55.45 1 1 1s1-.45 1-1v-2.08c3.02-.43 5.42-2.78 5.91-5.78.1-.6-.39-1.14-1-1.14z"/></svg>
const MicOffIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.34 3 3 3 .23 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V20c0 .55.45 1 1 1s1-.45 1-1v-2.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/></svg>
const HeadphoneIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h1v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-2v8h1c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/></svg>
const HeadphoneOffIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h1v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-2v8h1c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/></svg>
const CameraIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>
const StreamIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>
const LeaveIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z"/></svg>
