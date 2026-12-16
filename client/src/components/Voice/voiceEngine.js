// Duckie ses motoru.
// Medya tarayıcılar arasında doğrudan RTCPeerConnection ile akar; sunucu SDP/ICE
// sinyallerini karşı tarafa iletir. Bağlantı çekirdeği (mükemmel müzakere,
// transceiver eşleme, uzak ses çalma ve mobil yedek çıkış, ekran paylaşımı)
// çalışan ses sisteminden birebir taşınmıştır; burada yalnızca taşıma katmanı
// (REST + Socket.IO) ve React'e durum bildirimi eklidir.

import { keepFramesFlowing } from '../../utils/keepFramesFlowing'
import { isGameRunning } from '../../utils/performanceMode'
import { applyRnnoise } from '../../utils/noiseSuppression'
import { isDesktopRuntime } from '../../utils/isDesktopRuntime'
import { watchLeak } from '../../utils/leakGuard'
import * as defaultMedia from '../../utils/e2ee/media'
// Bu modülün ikinci bir kopyası DM aramaları için 'voiceEngine.js?instance=dm' ile yüklenir (dmVoiceEngine.js).
// Her kopya kendi medya şifreleme oturumunu kullanır; DM kopyasına 'media.js?instance=dm' verilir.
let media = defaultMedia
let engineName = 'server'

const screenShareOptions = { source: 'screen', fps: 30, width: 1280, height: 720, audio: false }
const voiceIceServers = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun1.l.google.com:19302' },
]
let voiceIceConfigLoaded = false, voiceIceConfigPromise = null

let api = async () => { throw new Error('Ses motoru yapılandırılmadı.') }
let toast = message => console.warn('[voice]', message)
let notify = () => {}
let me = { id: '' }

let voiceSession = null, voiceJoining = false, voiceAttemptId = 0
let voiceStream = null, screenStream = null, cameraStream = null
let voiceMembers = []
let voiceSpeaking = false, voiceStreaming = false, voiceDeafened = false, voiceMuted = false
let voiceHeartbeatTimer = null, voiceActivityTimer = null, voiceAnalyser = null, voiceAudioContext = null
let voicePlaybackContext = null, voiceAudioUnlockBound = false
let pendingVoiceSignals = []
let voiceStateQueue = Promise.resolve(), voiceStateErrorShown = false
let speakerDeviceId = ''
// Sunucuya giden son "ayrıl" bildirimi. Yeni katılım bu bitmeden gönderilmez;
// aksi halde gecikmiş ayrılma isteği yeni oturumu odadan siler.
let pendingLeave = Promise.resolve()
const voicePeers = new Map(), voiceSignalQueues = new Map()
const voiceRemoteAudioTracks = new Map(), voiceRemoteShareStreamIds = new Map(), voiceVideoStreams = new Map()

const idOf = value => String(value ?? '')

// ---------------- Kişi başına ses ayarı ----------------
// Bir kişiden bize gelen konuşma sesi ve yayın sesi ayrı ayrı kısılabilir veya
// susturulabilir. Ayarlar yalnızca bu cihazda saklanır, karşı tarafa gitmez.
const USER_AUDIO_KEY = 'cord-user-audio-prefs'
let userAudioPrefs = {}
try { userAudioPrefs = JSON.parse(localStorage.getItem(USER_AUDIO_KEY) || '{}') || {} } catch { userAudioPrefs = {} }
const userAudioListeners = new Set()
const USER_AUDIO_EVENT = 'duckie:user-audio-prefs'
const userAudioSource = Symbol('voice-engine')
window.addEventListener(USER_AUDIO_EVENT, ({ detail }) => {
  if (!detail || detail.from === userAudioSource) return
  userAudioPrefs = { ...detail.prefs }
  applyUserAudio(detail.id)
  for (const listener of userAudioListeners) { try { listener(detail.id, getUserAudioPrefs(detail.id)) } catch {} }
})
const clampVolume = value => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 1))
export function getUserAudioPrefs(userId) {
  const saved = userAudioPrefs[idOf(userId)] || {}
  return { voice: clampVolume(saved.voice ?? 1), stream: clampVolume(saved.stream ?? 1), voiceMuted: Boolean(saved.voiceMuted), streamMuted: Boolean(saved.streamMuted) }
}
export function setUserAudioPrefs(userId, patch) {
  const id = idOf(userId)
  if (!id) return
  const next = { ...getUserAudioPrefs(id), ...patch }
  next.voice = clampVolume(next.voice); next.stream = clampVolume(next.stream)
  const isDefault = next.voice === 1 && next.stream === 1 && !next.voiceMuted && !next.streamMuted
  if (isDefault) delete userAudioPrefs[id]
  else userAudioPrefs[id] = next
  try { localStorage.setItem(USER_AUDIO_KEY, JSON.stringify(userAudioPrefs)) } catch {}
  // Diğer motor kopyası (sunucu sesi / DM araması) da aynı ayarı uygulasın
  window.dispatchEvent(new CustomEvent(USER_AUDIO_EVENT, { detail: { from: userAudioSource, id, prefs: userAudioPrefs } }))
  // Kullanıcı yayın sesine elle dokunduysa sızıntı bekçisinin bu kişi için yaptığı susturma kalkar
  if ('stream' in patch || 'streamMuted' in patch) for (const trackId of voiceRemoteAudioTracks.get(id)?.keys() || []) leakMutedShareTracks.delete(trackId)
  applyUserAudio(id)
  for (const listener of userAudioListeners) { try { listener(id, next) } catch {} }
}
export function subscribeUserAudioPrefs(listener) {
  userAudioListeners.add(listener)
  return () => userAudioListeners.delete(listener)
}
function audioIsShare(audio) { return Boolean(audio?.dataset?.shareAudioTrack) }
function audioOwner(audio) { return idOf(audio?.dataset?.voiceAudio || audio?.dataset?.shareAudioUser) }
// Yayın sesi yalnızca o yayın izlenirken duyulur (DM aramasında yayın hep ekranda olduğundan hep açık)
function shareAudioUnwatched(userId) { return voiceSession?.kind === 'server' && idOf(userId) !== watchedUserId }
// Sızıntı bekçisinin bu cihazda susturduğu yayın sesi izleri (izleyici yayından kendi sesini duyuyordu)
const leakMutedShareTracks = new Set()
function shareSilenced(userId, trackId) { return getUserAudioPrefs(userId).streamMuted || shareAudioUnwatched(userId) || leakMutedShareTracks.has(trackId) }
function userAudioMuted(audio) {
  const prefs = getUserAudioPrefs(audioOwner(audio))
  return voiceDeafened || (audioIsShare(audio) ? shareSilenced(audioOwner(audio), audio.dataset.shareAudioTrack) : prefs.voiceMuted)
}
function userAudioVolume(audio) {
  const prefs = getUserAudioPrefs(audioOwner(audio))
  return audioIsShare(audio) ? prefs.stream : prefs.voice
}
function applyUserAudio(userId) {
  const id = idOf(userId)
  audioRoot().querySelectorAll('audio[data-voice-audio],audio[data-share-audio-track]').forEach(audio => {
    if (audioOwner(audio) !== id) return
    audio.volume = userAudioVolume(audio)
    audio.muted = userAudioMuted(audio)
  })
  const prefs = getUserAudioPrefs(id)
  for (const entry of voiceRemoteAudioTracks.get(id)?.values() || []) {
    if (!entry.gain) continue
    const muted = voiceDeafened || (entry.isShareAudio ? shareSilenced(id, entry.track.id) : prefs.voiceMuted)
    entry.gain.gain.value = muted ? 0 : entry.isShareAudio ? prefs.stream : prefs.voice
  }
  syncViewerLeakGuards()
}
const idLess = (a, b) => idOf(a) < idOf(b)
const $ = selector => audioRoot().querySelector(selector)
const sameVoiceRoom = (a, b) => idOf(a) === idOf(b)

function emitChange() {
  notify(getVoiceSnapshot())
}

export function configureVoiceEngine(options = {}) {
  if (options.instance) engineName = String(options.instance)
  if (options.media) media = options.media
  if (options.api) api = options.api
  if (options.toast) toast = options.toast
  if (options.onChange) notify = options.onChange
  if (options.self) me = { ...options.self, id: idOf(options.self.id) }
  try { speakerDeviceId = localStorage.getItem('cord-speaker-device-id') || '' } catch {}
  media.configureMediaE2ee({ send: (userId, signal) => voiceSendSignal(userId, signal), toast: message => toast(message), nameOf: memberName, onChange: () => emitChange() })
}

export function getVoiceSnapshot() {
  return {
    session: voiceSession ? { ...voiceSession } : null,
    joining: voiceJoining,
    members: voiceMembers.map(member => ({ ...member })),
    videoStreams: new Map(voiceVideoStreams),
    peerStates: new Map([...voicePeers].map(([id, peer]) => [id, peer.pc.connectionState])),
    speaking: voiceSpeaking,
    streaming: voiceStreaming,
    muted: voiceMuted,
    deafened: voiceDeafened,
    microphone: voiceStream,
    screenStream,
    cameraStream,
    audioBlocked: voiceAudioBlocked,
    hasTurn: voiceHasTurn,
    // Uçtan uca şifreleme: kişi -> { state, frames, reason } ve bu oturumun yetenekleri
    peerSecurity: media.mediaSecurity(),
    e2ee: media.mediaSessionInfo(),
  }
}
const memberName = userId => {
  const member = voiceMembers.find(item => idOf(item.id) === idOf(userId))
  return member?.displayName || member?.username || ''
}
let voiceAudioBlocked = false, voiceHasTurn = true, voiceTurnWarned = false
function setAudioBlocked(value) { if (voiceAudioBlocked !== value) { voiceAudioBlocked = value; emitChange() } }

const sessionBase = session => session.kind === 'dm'
  ? `/api/dm-calls/${session.callId}`
  : `/api/voice/servers/${encodeURIComponent(session.serverId)}/channels/${encodeURIComponent(session.channelId)}`
const sessionEndpoint = (session, action) => {
  if (session.kind === 'dm') return `${sessionBase(session)}/${action === 'leave' ? 'end' : action}`
  return `${sessionBase(session)}/${action}`
}

async function loadVoiceIceConfig() {
  if (voiceIceConfigLoaded) return
  if (!voiceIceConfigPromise) {
    voiceIceConfigPromise = api('/api/rtc-config').then(config => {
      const servers = Array.isArray(config?.iceServers) ? config.iceServers.filter(server => {
        const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls]
        return urls.some(url => typeof url === 'string' && /^(?:stun|stuns|turn|turns):/i.test(url))
      }) : []
      if (!servers.length) throw new Error('Ses sunucusu geçerli ICE ayarları göndermedi.')
      const hasTurn = servers.some(server => {
        const urls = Array.isArray(server.urls) ? server.urls : [server.urls]
        return urls.some(url => /^turns?:/i.test(url))
      })
      // TURN yoksa doğrudan bağlantı denenir; farklı ağlarda ses geçmeyebilir.
      voiceHasTurn = hasTurn
      if (!hasTurn) console.warn('[voice] TURN aktarım ayarı alınamadı. Sunucunun .env TURN ayarlarını kontrol et.')
      voiceIceServers.splice(0, voiceIceServers.length, ...servers)
      voiceIceConfigLoaded = true
    }).finally(() => { voiceIceConfigPromise = null })
  }
  return voiceIceConfigPromise
}

async function getVoiceMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofon için güvenli HTTPS bağlantısı gerekli.')
  let processing = { echoCancellation: true, noiseSuppression: true, aiNoiseSuppression: true }
  try { processing = { ...processing, ...JSON.parse(localStorage.getItem('cord-voice-processing') || '{}') } } catch {}
  const audio = { echoCancellation: processing.echoCancellation !== false, noiseSuppression: processing.noiseSuppression !== false, autoGainControl: true }
  let input = ''
  try { input = localStorage.getItem('cord-microphone-device-id') || '' } catch {}
  let raw
  try { raw = await navigator.mediaDevices.getUserMedia({ audio: input ? { ...audio, deviceId: { exact: input } } : audio }) }
  catch (er) {
    const missingDevice = ['NotFoundError', 'OverconstrainedError', 'DevicesNotFoundError'].includes(er.name)
    if (input && missingDevice) {
      try {
        raw = await navigator.mediaDevices.getUserMedia({ audio })
        toast('Seçili mikrofon bulunamadı; varsayılan mikrofon kullanılıyor.')
      } catch (fallbackError) { er = fallbackError }
    }
    // Bazı sürücüler işleme kısıtlarını (yankı/gürültü) reddeder; en sade isteği dene.
    if (!raw && !['NotAllowedError', 'SecurityError'].includes(er?.name)) {
      try { raw = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch (plainError) { er = plainError }
    }
    // Cihaz başka uygulamada meşgulse (Windows'ta sık) kısa bir bekleyişten sonra bir kez daha dene.
    if (!raw && ['NotReadableError', 'AbortError', 'TrackStartError'].includes(er?.name)) {
      await new Promise(resolve => setTimeout(resolve, 600))
      try { raw = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch (retryError) { er = retryError }
    }
    if (!raw) {
      const hint = ['NotAllowedError', 'SecurityError'].includes(er?.name)
        ? ' Mikrofon izni verilmemiş. Windows Ayarlar > Gizlilik > Mikrofon bölümünden masaüstü uygulamalarına izin ver.'
        : ['NotReadableError', 'AbortError', 'TrackStartError'].includes(er?.name)
          ? ' Mikrofon başka bir uygulama tarafından kullanılıyor olabilir; o uygulamayı kapatıp tekrar dene.'
          : ['NotFoundError', 'DevicesNotFoundError'].includes(er?.name) ? ' Takılı bir mikrofon bulunamadı.' : ''
      throw new Error(`Mikrofon açılamadı: ${er?.message || er}.${hint}`)
    }
  }
  // Gelişmiş gürültü azaltma. Kurulamazsa veya sonradan bozulursa ham mikrofona dönülür.
  if (processing.aiNoiseSuppression === false) return raw
  try { return await applyRnnoise(raw, { onFailure: rawTrack => recoverFromNoiseFailure(rawTrack) }) }
  catch (error) {
    console.warn('[voice] RNNoise başlatılamadı, ham mikrofon kullanılıyor:', error?.message || error)
    return raw
  }
}

// Gürültü engelleme sessizlik üretmeye başlarsa ham mikrofon izine geç.
function recoverFromNoiseFailure(rawTrack) {
  if (!voiceSession || !rawTrack || rawTrack.readyState !== 'live') return
  const processed = voiceStream?.getAudioTracks()[0]
  if (!processed || processed.__duckieRawTrack !== rawTrack) return
  console.warn('[voice] Gürültü engelleme sessizlik üretti; ham mikrofona geçiliyor.')
  processed.__duckieKeepRaw = true
  voiceStream = new MediaStream([rawTrack])
  applyLocalMicState()
  attachMicrophoneWatch(voiceStream)
  Promise.all([...voicePeers.values()].map(peer => sendMicrophoneTo(peer, rawTrack))).catch(() => {})
  try { processed.stop() } catch {}
  startVoiceActivityMonitor()
  emitChange()
}
// Mikrofon çıkarılır veya Windows varsayılan cihazı değişirse yeniden al.
function attachMicrophoneWatch(stream) {
  const track = stream?.getAudioTracks()[0]
  if (!track || track.__duckieWatched) return
  track.__duckieWatched = true
  const raw = track.__duckieRawTrack || track
  raw.addEventListener('ended', () => {
    if (!voiceSession || voiceStream?.getAudioTracks()[0] !== track) return
    replaceMicrophone().catch(error => toast(error.message))
  }, { once: true })
}
// Ses hattı yalnızca-alma (recvonly) açıldıysa mikrofonu ekleyince gönderime aç.
async function sendMicrophoneTo(peer, track) {
  const transceiver = peer?.voiceAudioTransceiver
  if (!transceiver) return
  if (track && (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')) transceiver.direction = 'sendrecv'
  await transceiver.sender.replaceTrack(track).catch(() => {})
}

function applyLocalMicState() {
  voiceStream?.getAudioTracks().forEach(track => { track.enabled = !voiceMuted && !voiceDeafened })
}

// ---------------- WebRTC çekirdeği ----------------
function queueVoiceSignal(fromId, signal) {
  const userId = idOf(fromId)
  if (!userId) return
  const previous = voiceSignalQueues.get(userId) || Promise.resolve()
  const next = previous.then(() => handleVoiceSignal(userId, signal)).catch(er => toast(`Ses sinyali alınamadı: ${er.message}`))
  voiceSignalQueues.set(userId, next)
  return next
}
function flushPendingVoiceSignals(roomKey) {
  const ready = []
  pendingVoiceSignals = pendingVoiceSignals.filter(item => {
    if (sameVoiceRoom(item.roomKey, roomKey)) { ready.push(item); return false }
    return Date.now() - item.receivedAt < 30000
  })
  ready.forEach(item => queueVoiceSignal(item.fromId, item.signal))
}
async function voiceSendSignal(targetId, signal) {
  if (!voiceSession) return
  if (voiceSession.kind === 'dm') {
    await api(`/api/dm-calls/${voiceSession.callId}/signal`, 'POST', signal)
    return
  }
  await api(sessionEndpoint(voiceSession, 'signal'), 'POST', { targetId, ...signal })
}
// Teklif/cevap, hesap anahtarıyla imzalanmış DTLS parmak iziyle gönderilir (utils/e2ee/media.js)
async function sendVoiceDescription(userId, pc) {
  const description = { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
  const auth = await media.signMediaDescription(userId, description)
  await voiceSendSignal(userId, auth ? { description, auth } : { description })
}
async function createVoicePeer(userId, initiate) {
  userId = idOf(userId)
  if (voicePeers.has(userId) || !voiceSession) return voicePeers.get(userId)
  // İmzası tutmayan (ortadaki adam şüphesi) kişiye yeniden bağlanılmaz
  if (media.isMediaPeerRefused(userId)) return undefined
  const pc = new RTCPeerConnection({ iceServers: voiceIceServers, ...media.mediaRtcConfig() })
  const peer = { pc, createdAt: Date.now(), pendingCandidates: [], remoteCandidates: [], descriptionSent: false, initialDescriptionSent: false, makingOffer: false, ignoreOffer: false, isSettingRemoteAnswerPending: false, polite: idLess(userId, me.id), videoTransceiver: null, voiceAudioTransceiver: null, shareAudioTransceiver: null }
  voicePeers.set(userId, peer)
  // Bekçi: teklifi başlatan taraf 18 sn içinde bağlanamazsa bağlantıyı baştan kurar
  // (kaybolan teklif/cevap, yeniden bağlanan soket vb. durumlar için).
  if (idLess(me.id, userId)) {
    peer.watchdog = setTimeout(() => {
      if (!voiceSession || voicePeers.get(userId) !== peer || pc.connectionState === 'connected') return
      const attempts = (peer.reconnectAttempts || 0) + 1
      if (!voiceHasTurn && !voiceTurnWarned) { voiceTurnWarned = true; toast('Bazı kişilerle ses bağlantısı kurulamıyor. Sunucuda TURN aktarım ayarı yapılmadığı için farklı ağlardaki kişiler birbirini duymayabilir.') }
      closeVoicePeer(userId)
      createVoicePeer(userId, true).then(nextPeer => { if (nextPeer) nextPeer.reconnectAttempts = attempts }).catch(er => console.warn('[voice] watchdog', er))
    }, 18000)
  }
  // Transceiver hatlarını yalnızca teklif gönderen taraf açar. Cevaplayan
  // taraf gelen offer'daki hatları alıp kendi mikrofon iziyle eşleştirir.
  if (initiate) {
    peer.voiceAudioTransceiver = pc.addTransceiver('audio', { direction: voiceStream ? 'sendrecv' : 'recvonly' })
    if (voiceStream) await peer.voiceAudioTransceiver.sender.replaceTrack(voiceStream.getAudioTracks()[0] || null)
    peer.videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' })
    preferHardwareVideoCodec(peer.videoTransceiver)
    const outgoingVideo = currentOutgoingVideoTrack()
    if (outgoingVideo) await peer.videoTransceiver.sender.replaceTrack(outgoingVideo)
    if (screenStream) {
      const audioTrack = screenStream.getAudioTracks()[0]
      if (audioTrack && voiceSession.canSpeak) {
        peer.shareAudioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' })
        await peer.shareAudioTransceiver.sender.replaceTrack(screenShareOptions.audio ? audioTrack : null)
        try { peer.videoTransceiver.sender.setStreams?.(screenStream) } catch {}
        await applyShareAudioSenderSettings(peer.shareAudioTransceiver.sender)
      }
    }
    media.attachMediaTransforms(pc, userId)
  }
  pc.onicecandidate = e => {
    if (!e.candidate) return
    if (!peer.descriptionSent) { peer.pendingCandidates.push(e.candidate.toJSON()); return }
    sendVoiceCandidate(userId, peer, e.candidate.toJSON())
  }
  pc.ontrack = e => {
    // Cevaplayan tarafta hatlar uzak teklifle oluşur; dönüşümler ilk kareden önce eklenmeli
    media.attachMediaTransforms(pc, userId)
    try { e.receiver.jitterBufferTarget = 0 } catch {}
    if (e.track.kind === 'video') {
      // Görüntü her zaman kendi akışımızda tutulur. Yayıncı yayını yeniden açınca setStreams ile iz yeni bir
      // uzak akışa taşınıyor ve e.streams[0] boş kalıyordu; izleyen "bağlantı kuruluyor"da takılıyordu.
      const stream = new MediaStream([e.track])
      const participant = voiceMembers.find(member => idOf(member.id) === userId)
      if (participant?.voice?.streamId) voiceRemoteShareStreamIds.set(userId, participant.voice.streamId)
      else if (e.streams[0]?.id) voiceRemoteShareStreamIds.set(userId, e.streams[0].id)
      const removeVideo = () => {
        voiceVideoStreams.delete(userId)
        emitChange()
      }
      const showVideo = () => { voiceVideoStreams.set(userId, stream); emitChange() }
      e.track.onunmute = showVideo
      // Kare gelmediğinde (ekran değişmiyor) iz kısa süre 'sessiz' olur; yayını listeden silme, yoksa
      // izleyen kişi ekran değişene kadar 'bağlantı kuruluyor'da takılı kalıyordu
      e.track.onmute = () => emitChange()
      e.track.onended = removeVideo
      if (!e.track.muted) showVideo()
      return
    }
    const participant = voiceMembers.find(member => idOf(member.id) === userId)
    const isShareAudio = e.transceiver !== firstAudioTransceiver(pc)
    if (isShareAudio) peer.shareAudioTransceiver ||= e.transceiver
    const streamId = isShareAudio ? (participant?.voice?.streamId || e.streams[0]?.id || null) : null
    if (isShareAudio && streamId) voiceRemoteShareStreamIds.set(userId, streamId)
    attachRemoteVoiceTrack(userId, e.track, { streamId, isShareAudio })
    e.track.onended = () => removeRemoteVoiceTrack(userId, e.track.id)
    e.track.onmute = () => { const audio = isShareAudio ? $(`[data-share-audio-track="${e.track.id}"]`) : $(`[data-voice-audio="${userId}"]`); if (audio) audio.__duckieNeedsGesture = true }
    e.track.onunmute = () => { const audio = isShareAudio ? $(`[data-share-audio-track="${e.track.id}"]`) : $(`[data-voice-audio="${userId}"]`); if (audio) playRemoteVoiceAudio(audio) }
  }
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed' && peer.initialDescriptionSent && !peer.restartingIce && voiceSession) {
      peer.restartingIce = true
      pc.restartIce()
      setTimeout(() => { peer.restartingIce = false }, 3000)
    }
  }
  pc.onconnectionstatechange = () => {
    if (!voiceSession || voicePeers.get(userId) !== peer) return
    emitChange()
    if (pc.connectionState === 'connected') {
      clearTimeout(peer.reconnectTimer); peer.reconnectTimer = null
      // Yayın sürerken bağlanan veya yeniden bağlanan kişi de seçili kaliteyi alsın.
      if (screenStream) applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId).catch(() => {})
      // Bağlanan/yeniden bağlanan kişiye onun yayınını izleyip izlemediğimi bildir
      if (voiceSession.kind === 'server') voiceSendSignal(userId, { watch: watchedUserId === userId }).catch(() => {})
      peer.reconnectAttempts = 0
      peer.lastFailureState = null
      if (voiceSession.kind === 'dm' && voiceSession.status !== 'active') {
        voiceSession.status = 'active'
        emitChange()
      }
      return
    }
    if (pc.connectionState === 'connecting' || pc.connectionState === 'new') {
      clearTimeout(peer.reconnectTimer); peer.reconnectTimer = null
      return
    }
    if (pc.connectionState !== 'disconnected' && pc.connectionState !== 'failed') return
    if (peer.lastFailureState !== pc.connectionState) peer.lastFailureState = pc.connectionState
    // Kısa kopmada bağlantıyı yıkmadan önce ICE yenilenir; çoğu ağ değişiminde görüntü saniyeler içinde döner
    if (pc.connectionState === 'disconnected' && idLess(me.id, userId)) refreshVoicePeer(userId)
    clearTimeout(peer.reconnectTimer)
    const reconnectDelay = pc.connectionState === 'failed' ? Math.min(10000, 3500 + (peer.reconnectAttempts || 0) * 1500) : 5000
    // Bağlantıyı yalnızca teklifi başlatan taraf yeniden kurar; diğer taraf yeni teklifi bekler
    // (iki tarafın aynı anda yeniden kurması bağlantıyı kilitliyordu).
    if (!idLess(me.id, userId)) return
    peer.reconnectTimer = setTimeout(() => {
      if (!voiceSession || voicePeers.get(userId) !== peer) return
      if (pc.connectionState === 'connected') return
      const attempts = (peer.reconnectAttempts || 0) + 1
      if (pc.connectionState === 'failed' && !voiceHasTurn && !voiceTurnWarned) { voiceTurnWarned = true; toast('Ses bağlantısı kurulamadı. Sunucuda TURN aktarım ayarı olmadığından farklı ağlardaki kişiler birbirini duymayabilir.') }
      closeVoicePeer(userId)
      createVoicePeer(userId, true).then(nextPeer => { if (nextPeer) nextPeer.reconnectAttempts = attempts })
        .catch(er => toast(`Ses bağlantısı yenilenemedi: ${er.message}`))
    }, reconnectDelay)
  }
  pc.onnegotiationneeded = async () => {
    if (!peer.initialDescriptionSent || pc.signalingState !== 'stable' || !voiceSession || voicePeers.get(userId) !== peer) return
    try {
      peer.makingOffer = true
      peer.descriptionSent = false
      await pc.setLocalDescription()
      await sendVoiceDescription(userId, pc)
      await sendPendingVoiceCandidates(userId, peer)
    } catch (er) { toast(`Yayın bağlantısı kurulamadı: ${er.message}`) }
    finally { peer.makingOffer = false }
  }
  if (initiate) {
    peer.makingOffer = true
    try { await pc.setLocalDescription(await pc.createOffer()) } finally { peer.makingOffer = false }
    try {
      await sendVoiceDescription(userId, pc)
    } catch (er) {
      // Teklif gönderilemediyse yarım kalmış bağlantıyı bırakma.
      if (voicePeers.get(userId) === peer) closeVoicePeer(userId)
      throw er
    }
    await sendPendingVoiceCandidates(userId, peer)
    peer.initialDescriptionSent = true
  }
  emitChange()
  return peer
}
async function sendVoiceCandidate(userId, peer, candidate) {
  if (!voiceSession || voicePeers.get(userId) !== peer) return
  try { await voiceSendSignal(userId, { candidate }) }
  catch (er) { if (voicePeers.get(userId) === peer) toast(`Ağ adayı gönderilemedi: ${er.message}`) }
}
async function sendPendingVoiceCandidates(userId, peer) {
  peer.descriptionSent = true
  for (const candidate of peer.pendingCandidates.splice(0)) await sendVoiceCandidate(userId, peer, candidate)
}
function resumeRemoteVoiceAudio(force = false) {
  if (voiceSession && voicePlaybackContext?.state === 'suspended') voicePlaybackContext.resume().catch(() => {})
  audioRoot().querySelectorAll('audio[data-voice-audio],audio[data-share-audio-track]').forEach(audio => {
    if (!audio.srcObject?.getTracks().length) return
    if (force) audio.__duckieNeedsGesture = true
    if (!audio.__duckieNeedsGesture) return
    audio.__duckieNeedsGesture = false
    playRemoteVoiceAudio(audio)
  })
}
function bindVoiceAudioRecovery() {
  if (voiceAudioUnlockBound) return
  const recover = () => {
    if (document.hidden) return
    if (voiceAudioContext && voiceAudioContext.state !== 'running') voiceAudioContext.resume().catch(() => {})
    const noiseContext = voiceStream?.getAudioTracks()[0]?.__duckieNoiseContext
    if (noiseContext && noiseContext.state === 'suspended') noiseContext.resume().catch(() => {})
    if (voiceSession && voicePlaybackContext && voicePlaybackContext.state !== 'running') voicePlaybackContext.resume().catch(() => {})
    resumeRemoteVoiceAudio(true)
  }
  document.addEventListener('pointerdown', recover, { passive: true })
  document.addEventListener('keydown', recover)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recover() })
  window.addEventListener('pageshow', recover)
  voiceAudioUnlockBound = true
}
function mobileVoicePlaybackRequired() {
  return !!(navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
}
function unlockVoicePlayback() {
  if (!mobileVoicePlaybackRequired()) return
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return
  try {
    if (!voicePlaybackContext || voicePlaybackContext.state === 'closed') voicePlaybackContext = new AudioContextClass({ latencyHint: 'interactive' })
    if (voicePlaybackContext.state !== 'running') voicePlaybackContext.resume().catch(() => {})
    bindVoiceAudioRecovery()
  } catch { voicePlaybackContext = null }
}
function audioRoot() {
  // Her motor örneğinin (sunucu sesi, DM araması) ses öğeleri ayrı kapta: biri çıkınca diğerinin sesi silinmesin
  const existing = document.querySelector(`.duckie-voice-audio[data-engine="${engineName}"]`)
  if (existing) return existing
  const root = Object.assign(document.body.appendChild(document.createElement('div')), { className: 'duckie-voice-audio', hidden: true })
  root.dataset.engine = engineName
  return root
}
async function applyVoiceOutput(audio, deviceId = speakerDeviceId) {
  if (!audio?.setSinkId) return
  await audio.setSinkId(deviceId || '')
}
function remoteVoiceAudio(userId) {
  let audio = $(`[data-voice-audio="${userId}"]`)
  if (audio) return audio
  bindVoiceAudioRecovery()
  audio = document.createElement('audio')
  audio.dataset.voiceAudio = userId; audio.autoplay = true; audio.playsInline = true; audio.setAttribute('aria-hidden', 'true')
  audio.volume = userAudioVolume(audio); audio.muted = userAudioMuted(audio)
  audio.srcObject = new MediaStream()
  audioRoot().append(audio)
  audio.__duckieSinkReady = applyVoiceOutput(audio).catch(async () => {
    speakerDeviceId = ''
    try { await audio.setSinkId?.('') } catch {}
  })
  return audio
}
function playRemoteVoiceAudio(audio) {
  if (!audio.srcObject?.getTracks().length) return
  const userId = idOf(audio.dataset.voiceAudio || audio.dataset.shareAudioUser)
  audio.muted = userAudioMuted(audio)
  audio.volume = userAudioVolume(audio)
  if (voiceDeafened) { audio.pause(); for (const entry of voiceRemoteAudioTracks.get(userId)?.values() || []) if (entry.gain) entry.gain.gain.value = 0; return }
  Promise.resolve(audio.__duckieSinkReady).then(() => audio.play()).then(() => {
    audio.__duckieNeedsGesture = false
    if (![...audioRoot().querySelectorAll('audio')].some(item => item.__duckieNeedsGesture)) setAudioBlocked(false)
    if (mobileVoicePlaybackRequired()) stopMobileVoiceFallback(userId)
  }).catch(() => {
    audio.__duckieNeedsGesture = true
    if (voiceSession) setAudioBlocked(true)
    if (mobileVoicePlaybackRequired()) startMobileVoiceFallback(userId)
  })
}
function startMobileVoiceFallback(userId) {
  if (!mobileVoicePlaybackRequired() || !voiceSession) return
  unlockVoicePlayback()
  const context = voicePlaybackContext
  if (!context || context.state === 'closed') return
  for (const entry of voiceRemoteAudioTracks.get(userId)?.values() || []) {
    if (entry.source || entry.track.muted || entry.track.readyState !== 'live') continue
    try {
      const source = context.createMediaStreamSource(new MediaStream([entry.track]))
      const gain = context.createGain()
      const prefs = getUserAudioPrefs(userId)
      gain.gain.value = voiceDeafened || (entry.isShareAudio ? shareSilenced(userId, entry.track.id) : prefs.voiceMuted) ? 0 : entry.isShareAudio ? prefs.stream : prefs.voice
      source.connect(gain)
      gain.connect(context.destination)
      entry.source = source
      entry.gain = gain
      entry.playbackContext = context
    } catch (er) { console.warn('Mobil ses yedek çıkışı açılamadı.', er) }
  }
  if (context.state !== 'running') context.resume().catch(() => {})
}
function stopMobileVoiceFallback(userId) {
  for (const entry of voiceRemoteAudioTracks.get(userId)?.values() || []) {
    if (!entry.source) continue
    try { entry.source.disconnect() } catch {}
    try { entry.gain?.disconnect() } catch {}
    entry.source = null
    entry.gain = null
    entry.playbackContext = null
  }
}
function attachRemoteVoiceTrack(userId, track, metadata) {
  const tracks = voiceRemoteAudioTracks.get(userId) || new Map()
  if (tracks.has(track.id)) return
  const entry = { track, ...metadata }
  tracks.set(track.id, entry)
  voiceRemoteAudioTracks.set(userId, tracks)
  if (metadata.isShareAudio) {
    // Ekran sesini ayrı medya öğesinde tut; tarayıcılar birden çok ses izi olan
    // bir MediaStream'de yalnızca mikrofon izini seçebiliyor.
    const audio = document.createElement('audio')
    audio.dataset.shareAudioUser = userId; audio.dataset.shareAudioTrack = track.id
    audio.autoplay = true; audio.playsInline = true
    audio.volume = userAudioVolume(audio); audio.muted = userAudioMuted(audio)
    audio.setAttribute('aria-hidden', 'true'); audio.srcObject = new MediaStream([track])
    audioRoot().append(audio)
    bindVoiceAudioRecovery()
    audio.__duckieSinkReady = applyVoiceOutput(audio).catch(async () => { try { await audio.setSinkId?.('') } catch {} })
    playRemoteVoiceAudio(audio)
    syncViewerLeakGuards()
    return
  }
  const audio = remoteVoiceAudio(userId), stream = audio.srcObject
  // WebView2'de sonradan eklenen iz bazen çalınmıyor: akışı yeni izle yeniden ata.
  if (!stream?.getTracks().some(item => item.id === track.id)) audio.srcObject = new MediaStream([...(stream?.getTracks() || []), track])
  playRemoteVoiceAudio(audio)
}
function removeRemoteVoiceTrack(userId, trackId) {
  const tracks = voiceRemoteAudioTracks.get(userId), entry = tracks?.get(trackId)
  if (!entry) return
  try { entry.source?.disconnect() } catch {}
  try { entry.gain?.disconnect() } catch {}
  tracks.delete(trackId)
  if (!tracks.size) voiceRemoteAudioTracks.delete(userId)
  if (entry.isShareAudio) {
    $(`[data-share-audio-track="${trackId}"]`)?.remove()
    leakMutedShareTracks.delete(trackId)
    syncViewerLeakGuards()
    return
  }
  const audio = $(`[data-voice-audio="${userId}"]`), stream = audio?.srcObject
  const track = stream instanceof MediaStream && stream.getTracks().find(item => item.id === trackId)
  if (track) stream.removeTrack(track)
}
function firstAudioTransceiver(pc) {
  return pc.getTransceivers().find(t => t.receiver?.track?.kind === 'audio' && t.direction !== 'stopped') || null
}
async function bindAnsweringTransceivers(peer) {
  const live = peer.pc.getTransceivers().filter(t => t.direction !== 'stopped')
  const audios = live.filter(t => t.receiver?.track?.kind === 'audio')
  const videos = live.filter(t => t.receiver?.track?.kind === 'video')
  const micTrack = voiceStream?.getAudioTracks()[0] || null
  if (!peer.voiceAudioTransceiver && audios[0]) {
    peer.voiceAudioTransceiver = audios[0]
    audios[0].direction = micTrack ? 'sendrecv' : 'recvonly'
    if (micTrack) await audios[0].sender.replaceTrack(micTrack)
  }
  if (!peer.videoTransceiver && videos[0]) {
    peer.videoTransceiver = videos[0]
    videos[0].direction = 'sendrecv'
    preferHardwareVideoCodec(videos[0])
    const outgoingVideo = currentOutgoingVideoTrack()
    if (outgoingVideo) await videos[0].sender.replaceTrack(outgoingVideo)
  }
  if (!peer.shareAudioTransceiver && audios[1]) {
    peer.shareAudioTransceiver = audios[1]
    const screenAudio = screenStream?.getAudioTracks()[0]
    if (screenAudio && voiceSession?.canSpeak) {
      audios[1].direction = 'sendrecv'
      await audios[1].sender.replaceTrack(screenShareOptions.audio ? screenAudio : null)
    }
  }
  const localScreenAudio = screenStream?.getAudioTracks()[0]
  if (!peer.shareAudioTransceiver && localScreenAudio && voiceSession?.canSpeak) {
    peer.shareAudioTransceiver = peer.pc.addTransceiver('audio', { direction: 'sendrecv' })
    await peer.shareAudioTransceiver.sender.replaceTrack(screenShareOptions.audio ? localScreenAudio : null)
  }
}
const sdpFingerprint = sdp => (String(sdp || '').match(/a=fingerprint:[^\r\n]+/) || [''])[0]
async function handleVoiceSignal(userId, signal) {
  if (typeof signal?.watch === 'boolean') {
    viewerWatchState.set(idOf(userId), signal.watch)
    const peer = voicePeers.get(idOf(userId))
    if (peer && screenStream) {
      await applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId)
      // Çözünürlük değişimi kodlayıcıyı yeniden kurar ve sonraki kare anahtar kare olur; ekran durağansa o kare
      // 1 sn sonra gelirdi. Son kare hemen tekrarlanır. Her izleyicinin kodlayıcısı ayrı olduğu için yalnız bu kişi etkilenir.
      if (signal.watch) screenStream.getVideoTracks()[0]?.duckieRefresh?.()
    }
    return
  }
  // Uçtan uca şifreleme: göndericinin mühürlü kare anahtarı
  if (signal?.mediaKey) { await media.receiveMediaKey(userId, signal.mediaKey); return }
  if (media.isMediaPeerRefused(userId)) return
  const isOffer = signal.description?.type === 'offer'
  let existing = voicePeers.get(idOf(userId))
  // Yeni bir teklif eski/bozuk bağlantıya uygulanmasın: karşı taraf bağlantıyı baştan kurdu.
  if (existing && isOffer) {
    const state = existing.pc.connectionState
    const remote = existing.pc.remoteDescription
    const newFingerprint = sdpFingerprint(signal.description.sdp)
    // Çakışma: iki taraf aynı anda teklif verdi ve biz kibar tarafız. Kendi cevapsız teklifimizi geri almak yerine
    // bağlantı baştan cevaplayan olarak kurulur. Geri almada kendi mikrofon hattımız eşleşmeden kalıyor, mikrofon
    // sonradan ayrı bir hat olarak ekleniyor ve karşı taraf onu yayın sesi sanıp bizi duymuyordu.
    const unansweredGlare = existing.polite && !remote && existing.pc.signalingState === 'have-local-offer'
    if (unansweredGlare || ['failed', 'disconnected', 'closed'].includes(state) || (remote && newFingerprint && sdpFingerprint(remote.sdp) !== newFingerprint)) {
      closeVoicePeer(userId)
      existing = null
    }
  }
  // Cevap veya aday, bağlantı yokken gelirse yok say (eski bağlantıdan kalmış sinyal).
  if (!existing && !isOffer) return
  // İmzalı DTLS parmak izi uygulanmadan önce doğrulanır; tutmazsa bu kişiye bağlanılmaz
  if (signal.description && !(await media.verifyMediaDescription(userId, signal.description, signal.auth))) {
    closeVoicePeer(userId)
    return
  }
  const peer = existing || await createVoicePeer(userId, false)
  if (!peer) return
  const pc = peer.pc
  if (signal.description) {
    const readyForOffer = !peer.makingOffer && (pc.signalingState === 'stable' || peer.isSettingRemoteAnswerPending)
    const offerCollision = signal.description.type === 'offer' && !readyForOffer
    peer.ignoreOffer = !peer.polite && offerCollision
    if (peer.ignoreOffer) return
    // Çakışmada geri alınmış teklifin cevabı sonradan gelebilir; bağlantı zaten kararlıdır
    if (signal.description.type === 'answer' && pc.signalingState !== 'have-local-offer') return
    peer.isSettingRemoteAnswerPending = signal.description.type === 'answer'
    await pc.setRemoteDescription({ type: signal.description.type, sdp: boostMediaSdp(signal.description.sdp) })
    peer.isSettingRemoteAnswerPending = false
    media.attachMediaTransforms(pc, userId)
    if (signal.description.type === 'offer') await bindAnsweringTransceivers(peer)
    media.attachMediaTransforms(pc, userId)
    for (const candidate of peer.remoteCandidates.splice(0)) await pc.addIceCandidate(candidate).catch(() => {})
    if (signal.description.type === 'offer') {
      peer.descriptionSent = false
      await pc.setLocalDescription()
      await sendVoiceDescription(userId, pc)
      await sendPendingVoiceCandidates(userId, peer)
    }
    peer.initialDescriptionSent = true
  } else if (signal.candidate && !peer.ignoreOffer) {
    if (!pc.remoteDescription) peer.remoteCandidates.push(signal.candidate)
    else await pc.addIceCandidate(signal.candidate)
  }
}
function closeVoicePeer(userId) {
  userId = idOf(userId)
  const peer = voicePeers.get(userId)
  if (!peer) return
  peer.pc.ontrack = null; clearTimeout(peer.reconnectTimer); clearTimeout(peer.watchdog); peer.pc.close(); voicePeers.delete(userId); voiceSignalQueues.delete(userId); voiceVideoStreams.delete(userId)
  media.forgetMediaPeer(userId)
  for (const trackId of [...(voiceRemoteAudioTracks.get(userId)?.keys() || [])]) removeRemoteVoiceTrack(userId, trackId)
  voiceRemoteShareStreamIds.delete(userId)
  $(`[data-voice-audio="${userId}"]`)?.remove()
  emitChange()
}

// ---------------- Konuşma göstergesi ve durum yayını ----------------
function publishVoiceState() {
  if (!voiceSession) return Promise.resolve()
  const session = voiceSession
  const state = { speaking: voiceSpeaking, streaming: voiceStreaming, streamId: voiceStreaming ? screenStream?.id || null : null, muted: voiceMuted, deafened: voiceDeafened, cameraOn: !!cameraStream }
  voiceMembers = voiceMembers.map(participant => idOf(participant.id) === me.id ? { ...participant, voice: { ...(participant.voice || {}), ...state, isSpeaking: state.speaking } } : participant)
  emitChange()
  if (session.kind === 'dm' && session.status !== 'active' && !voicePeers.size) return Promise.resolve()
  const operation = voiceStateQueue.catch(() => {}).then(() => api(sessionEndpoint(session, 'state'), 'POST', state))
  voiceStateQueue = operation.catch(() => {})
  return operation.then(result => { voiceStateErrorShown = false; return result })
    .catch(er => {
      if (!voiceStateErrorShown && voiceSession === session) { toast(`Ses durumu eşitlenemedi: ${er.message}`); voiceStateErrorShown = true }
      throw er
    })
}
function startVoiceActivityMonitor() {
  if (!voiceStream?.getAudioTracks().length || !(window.AudioContext || window.webkitAudioContext)) return
  try {
    clearInterval(voiceActivityTimer)
    voiceActivityTimer = null
    voiceAudioContext?.close().catch(() => {})
    voiceAudioContext = new (window.AudioContext || window.webkitAudioContext)()
    if (voiceAudioContext.state === 'suspended') voiceAudioContext.resume().catch(() => {})
    voiceAnalyser = voiceAudioContext.createAnalyser()
    voiceAnalyser.fftSize = 256
    // Gösterge mikrofonun kendisini ölçsün (gürültü kapısı kapalıyken bile ses algılansın).
    const meterTrack = voiceStream.getAudioTracks()[0]?.__duckieRawTrack || voiceStream.getAudioTracks()[0]
    voiceAudioContext.createMediaStreamSource(new MediaStream([meterTrack])).connect(voiceAnalyser)
    const samples = new Float32Array(voiceAnalyser.fftSize)
    let lastVoiceAt = 0
    voiceActivityTimer = setInterval(() => {
      if (!voiceAnalyser || !voiceStream?.getAudioTracks().some(track => track.enabled)) {
        if (voiceSpeaking) { voiceSpeaking = false; publishVoiceState().catch(() => {}) }
        return
      }
      voiceAnalyser.getFloatTimeDomainData(samples)
      let power = 0
      for (let index = 0; index < samples.length; index++) power += samples[index] * samples[index]
      const volume = Math.sqrt(power / samples.length)
      if (volume > 0.007) {
        lastVoiceAt = Date.now()
        if (!voiceSpeaking) { voiceSpeaking = true; publishVoiceState().catch(() => {}) }
      } else if (voiceSpeaking && Date.now() - lastVoiceAt > 500) {
        voiceSpeaking = false; publishVoiceState().catch(() => {})
      }
    }, 180)
  } catch (er) {
    toast(`Konuşma göstergesi başlatılamadı: ${er.message}`)
  }
}
function startHeartbeat() {
  clearInterval(voiceHeartbeatTimer)
  const session = voiceSession
  if (!session) return
  let failures = 0
  voiceHeartbeatTimer = setInterval(() => api(sessionEndpoint(session, 'heartbeat'), 'POST').then(result => {
    failures = 0
    if (voiceSession === session) reconcileVoicePeers().catch(() => {})
    // Kabul bildirimi soket koparken kaybolduysa arayan "çalıyor"da kalmasın: sunucu aramayı etkin bildiriyor
    if (voiceSession === session && session.kind === 'dm' && session.status === 'calling' && result?.state === 'active' && session.peer?.id) handleVoiceRealtimeEvent('dm-call-accepted', { callId: session.callId, peer: session.peer })
  }).catch(er => {
    if (voiceSession !== session) return
    failures += 1
    // Kısa ağ kesintilerinde (deploy, Wi-Fi) oturumu hemen bitirme; sunucu oturumu
    // gerçekten kapattıysa (404/409) veya üst üste 3 kez ulaşılamazsa çık.
    const gone = [403, 404, 409, 410].includes(er?.status) || /bulunamadı|kapandı|not found/i.test(er?.message || '')
    if (!gone && failures < 3) return
    toast(`${session.kind === 'dm' ? 'Arama' : 'Ses'} bağlantısı kapandı: ${er.message}`)
    leaveVoice(false).finally(() => onSessionLost(session))
  }), 15000)
}
let onSessionLost = () => {}
// İzlenen yayının görüntüsü gelmiyorsa (yayıncının teklifi kaybolduysa) bağlantıyı yeniden
// anlaştır: karşı tarafın cevabı güncel yayın yönünü taşır ve görüntü akmaya başlar.
export function refreshVoicePeer(userId) {
  const peer = voicePeers.get(String(userId))
  if (!peer || !voiceSession || peer.restartingIce || peer.pc.signalingState === 'closed') return false
  peer.restartingIce = true
  try { peer.pc.restartIce() } catch {}
  setTimeout(() => { peer.restartingIce = false }, 3000)
  return true
}

// Güvenlik anahtarı değişikliği onaylandıktan sonra o kişiyle bağlantıyı yeniden dene
export async function retryVoicePeer(userId) {
  const id = idOf(userId)
  if (!voiceMembers.some(member => idOf(member.id) === id)) return
  await media.acceptMediaPeerKey(id)
  if (!voiceSession) return
  closeVoicePeer(id)
  if (idLess(me.id, id)) createVoicePeer(id, true).catch(er => toast(`Ses bağlantısı kurulamadı: ${er.message}`))
}

export function onVoiceSessionLost(handler) { onSessionLost = typeof handler === 'function' ? handler : () => {} }

// ---------------- Sunucu ses kanalı ----------------
export async function joinServerVoice({ serverId, channelId, channelName, muted = false, deafened = false, streamPreviewEnabled = true }) {
  const roomKey = `voice:${serverId}:${channelId}`
  if (voiceJoining) return false
  if (voiceSession && voiceSession.roomKey === roomKey) return true
  const attemptId = ++voiceAttemptId
  voiceJoining = true
  pendingVoiceSignals = pendingVoiceSignals.filter(item => item.roomKey !== roomKey)
  emitChange()
  try {
    unlockVoicePlayback()
    // Sayfa yenilendikten sonra otomatik katılımda ses çalma ilk tıklamada açılsın.
    bindVoiceAudioRecovery()
    if (voiceSession) await leaveVoice(false)
    voiceMuted = !!muted; voiceDeafened = !!deafened
    const iceConfigReady = loadVoiceIceConfig()
    const microphone = getVoiceMicrophone().catch(error => { toast(error.message); return null })
    await iceConfigReady
    voiceStream = await microphone
    attachMicrophoneWatch(voiceStream)
    applyLocalMicState()
    if (attemptId !== voiceAttemptId) { voiceStream?.getTracks().forEach(track => track.stop()); voiceStream = null; return false }
    const draft = { kind: 'server', serverId: idOf(serverId), channelId: idOf(channelId), roomKey }
    await pendingLeave
    // Bağlantılar kurulmadan önce: kare şifreleme kullanılacak mı, imza anahtarı açık mı
    await media.beginMediaE2ee({ selfId: me.id, room: roomKey })
    const details = await api(sessionEndpoint(draft, 'join'), 'POST', { muted: voiceMuted, deafened: voiceDeafened, streamPreviewEnabled })
    if (attemptId !== voiceAttemptId) {
      voiceStream?.getTracks().forEach(track => track.stop()); voiceStream = null
      try { await api(sessionEndpoint(draft, 'leave'), 'POST', { sessionId: details.sessionId }) } catch {}
      return false
    }
    if (!details.canSpeak) {
      voiceStream?.getTracks().forEach(track => track.stop()); voiceStream = null
      toast('Bu ses kanalında konuşma iznin yok; yalnızca dinleyebilirsin. Sunucu yöneticisinden "Konuş" iznini isteyebilirsin.')
    }
    voiceSession = { ...draft, channelName: channelName || '', canSpeak: !!details.canSpeak, sessionId: details.sessionId, status: 'active' }
    voiceMembers = [details.self, ...details.peers.filter(p => idOf(p.id) !== me.id)].filter(Boolean)
    voiceSpeaking = false; voiceStreaming = false
    startHeartbeat()
    // Bir kişiyle bağlantı kurulamaması tüm katılımı bozmasın.
    await Promise.allSettled(details.peers.filter(peer => idLess(me.id, peer.id)).map(peer => createVoicePeer(peer.id, true).catch(er => { closeVoicePeer(peer.id); console.warn('[voice] peer', er) })))
    flushPendingVoiceSignals(roomKey)
    // Katılım sürerken gelen "katıldı" bildirimleri kaçmış olabilir: üyeleri tekrar çek, eksik bağlantıları kur.
    reconcileVoicePeers().catch(() => {})
    if (details.canSpeak && voiceStream) startVoiceActivityMonitor()
    if (cameraStream || voiceMuted || voiceDeafened) publishVoiceState().catch(() => {})
    return true
  } catch (er) {
    if (voiceSession && voiceSession.roomKey === roomKey) await leaveVoice(false)
    else { voiceStream?.getTracks().forEach(track => track.stop()); voiceStream = null }
    throw er
  } finally {
    voiceJoining = false
    if (voiceSession?.roomKey !== roomKey) {
      pendingVoiceSignals = pendingVoiceSignals.filter(item => item.roomKey !== roomKey)
      if (voicePlaybackContext?.state === 'running') voicePlaybackContext.suspend().catch(() => {})
    }
    emitChange()
  }
}

// Odada olup bağlantısı olmayan (veya takılı kalan) kişilerle bağlantıyı yeniden kur.
const awaitingOffer = new Map()
async function reconcileVoicePeers() {
  const session = voiceSession
  if (!session || session.kind !== 'server') return
  await loadVoiceMembers().catch(() => {})
  if (voiceSession !== session) return
  const present = new Set(voiceMembers.map(member => idOf(member.id)))
  for (const [userId] of voicePeers) if (!present.has(userId)) closeVoicePeer(userId)
  for (const member of voiceMembers) {
    const userId = idOf(member.id)
    if (userId === me.id) continue
    if (!idLess(me.id, userId)) {
      // Teklifi karşı taraf başlatır. Gelmezse (çıkıp hemen geri girişte kaçan katılma olayı, yarış) birkaç saniye
      // sonra biz başlatırız; çakışmayı kibar/kaba müzakere çözer. Eskiden bu kişi hiç bağlanmıyordu (canlı e2e).
      if (voicePeers.has(userId)) { awaitingOffer.delete(userId); continue }
      const since = awaitingOffer.get(userId)
      if (!since) { awaitingOffer.set(userId, Date.now()); setTimeout(() => reconcileVoicePeers().catch(() => {}), 6000); continue }
      if (Date.now() - since < 5000) continue
      awaitingOffer.delete(userId)
      createVoicePeer(userId, true).catch(er => { closeVoicePeer(userId); console.warn('[voice] reconcile', er) })
      continue
    }
    const peer = voicePeers.get(userId)
    const stale = peer && peer.pc.connectionState !== 'connected' && Date.now() - (peer.createdAt || 0) > 20000
    if (peer && !stale) continue
    if (peer) closeVoicePeer(userId)
    createVoicePeer(userId, true).catch(er => { closeVoicePeer(userId); console.warn('[voice] reconcile', er) })
  }
}

async function loadVoiceMembers() {
  const session = voiceSession
  if (!session || session.kind !== 'server') return
  const members = await api(`${sessionBase(session)}/members`)
  if (voiceSession !== session || !Array.isArray(members)) return
  voiceMembers = members.map(member => idOf(member.id) === me.id ? { ...member, voice: { ...member.voice, isSpeaking: voiceSpeaking } } : member)
  emitChange()
}

// ---------------- Bire bir (DM) arama ----------------
// Arama açılırken (şifreleme oturumu hazırlanırken) karşı taraf hemen kabul ederse olay oturumdan önce gelir; bekletilir
let dmCallStarting = false, earlyDmAccept = null
export async function prepareDmCall() {
  unlockVoicePlayback()
  const [, microphone] = await Promise.all([loadVoiceIceConfig(), getVoiceMicrophone()])
  return microphone
}
export async function startDmCall(peer, microphone = null) {
  if (!peer || peer.isBot || peer.bot) throw new Error('Resmi bot hesapları aranamaz.')
  if (voiceSession?.kind === 'dm') {
    if (idOf(voiceSession.peerId) === idOf(peer.id)) return { callId: voiceSession.callId, channelId: voiceSession.channelId }
    throw new Error('Önce açık olan aramayı bitir.')
  }
  let stream = microphone
  try {
    if (!stream) stream = await prepareDmCall()
    if (voiceSession) await leaveVoice(true)
    await pendingLeave
    dmCallStarting = true; earlyDmAccept = null
    const result = await api('/api/dm-calls', 'POST', { targetId: idOf(peer.id) })
    await media.beginMediaE2ee({ selfId: me.id, room: `dm:${result.callId}` })
    voiceStream = stream
    voiceMuted = false; voiceDeafened = false
    applyLocalMicState()
    voiceSession = { kind: 'dm', callId: result.callId, channelId: result.channelId, roomKey: `voice:dm:${result.channelId}`, peerId: idOf(peer.id), peer: result.peer || peer, status: 'calling', canSpeak: true }
    voiceMembers = [{ ...me, voice: {} }, { ...(result.peer || peer), voice: {} }]
    voiceSpeaking = false; voiceStreaming = false
    startHeartbeat()
    emitChange()
    const early = earlyDmAccept?.callId === result.callId ? earlyDmAccept : null
    earlyDmAccept = null
    if (early) handleVoiceRealtimeEvent('dm-call-accepted', early)
    return result
  } catch (er) {
    if (!voiceSession) stream?.getTracks().forEach(track => track.stop())
    if (!voiceSession && voicePlaybackContext?.state === 'running') voicePlaybackContext.suspend().catch(() => {})
    throw er
  } finally { dmCallStarting = false }
}
export async function acceptDmCall({ callId, channelId, peer }) {
  if (voiceSession?.kind === 'dm' && voiceSession.callId === callId) return true
  unlockVoicePlayback()
  const stream = await prepareDmCall()
  if (voiceSession) await leaveVoice(true)
  await media.beginMediaE2ee({ selfId: me.id, room: `dm:${callId}` })
  voiceStream = stream
  voiceMuted = false; voiceDeafened = false
  applyLocalMicState()
  voiceSession = { kind: 'dm', callId, channelId, roomKey: `voice:dm:${channelId}`, peerId: idOf(peer?.id), peer, status: 'connecting', canSpeak: true }
  voiceMembers = [{ ...me, voice: {} }, { ...(peer || {}), voice: {} }]
  voiceSpeaking = false; voiceStreaming = false
  emitChange()
  try {
    await pendingLeave
    const result = await api(`/api/dm-calls/${callId}/accept`, 'POST')
    if (voiceSession?.callId !== callId) return false
    voiceSession.peer = result.peer || peer
    voiceSession.peerId = idOf(voiceSession.peer?.id)
    voiceMembers = [{ ...me, voice: {} }, { ...voiceSession.peer, voice: {} }]
    await createVoicePeer(voiceSession.peerId, false)
    startVoiceActivityMonitor(); startHeartbeat()
    emitChange()
    return true
  } catch (er) {
    await leaveVoice(false).catch(() => {})
    throw er
  }
}
export async function rejectDmCall(callId, missed = false) {
  try { await api(`/api/dm-calls/${callId}/reject`, 'POST', { missed }) }
  catch (er) { if (er.status !== 404) toast(er.message) }
}

// ---------------- Mikrofon / kulaklık ----------------
export function setVoiceMuted(muted) {
  voiceMuted = !!muted
  applyLocalMicState()
  publishVoiceState().catch(() => {})
}
export function setVoiceDeafened(deafened) {
  voiceDeafened = !!deafened
  applyLocalMicState()
  audioRoot().querySelectorAll('audio[data-voice-audio],audio[data-share-audio-track]').forEach(audio => {
    audio.muted = userAudioMuted(audio)
    if (voiceDeafened) audio.pause()
    else playRemoteVoiceAudio(audio)
  })
  for (const userId of voiceRemoteAudioTracks.keys()) applyUserAudio(userId)
  publishVoiceState().catch(() => {})
}
export async function setVoiceOutputDevice(deviceId) {
  speakerDeviceId = deviceId || ''
  await Promise.all([...audioRoot().querySelectorAll('audio')].map(audio => applyVoiceOutput(audio).catch(() => {})))
}
export async function replaceMicrophone() {
  if (!voiceSession || !voiceSession.canSpeak) return false
  const next = await getVoiceMicrophone()
  if (!voiceSession) { next.getTracks().forEach(item => item.stop()); return false }
  const previous = voiceStream
  voiceStream = next
  applyLocalMicState()
  attachMicrophoneWatch(next)
  const track = next.getAudioTracks()[0] || null
  await Promise.all([...voicePeers.values()].map(peer => sendMicrophoneTo(peer, track)))
  if (previous && previous !== next) previous.getTracks().forEach(item => item.stop())
  startVoiceActivityMonitor()
  emitChange()
  return true
}
// Dinleme modundaki kullanıcı mikrofonu yeniden denesin.
export const retryMicrophone = replaceMicrophone

// ---------------- Ayrılma ----------------
export async function leaveVoice(notifyServer = true) {
  const session = voiceSession
  if (!session) {
    voiceAttemptId++
    return
  }
  pendingVoiceSignals = pendingVoiceSignals.filter(item => item.roomKey !== session.roomKey)
  const sharedStream = screenStream
  screenStream = null; voiceStreaming = false
  sharedStream?.getTracks().forEach(track => { track.onended = null; track.stop() })
  const notification = notifyServer
    ? api(sessionEndpoint(session, 'leave'), 'POST', session.sessionId ? { sessionId: session.sessionId } : undefined).catch(er => { if (er.status !== 404) toast(`${session.kind === 'dm' ? 'Arama' : 'Ses bağlantısı'} kapatılırken bildirim gönderilemedi: ${er.message}`) })
    : Promise.resolve()
  pendingLeave = notification
  voiceSession = null; voiceStateQueue = Promise.resolve(); voiceStateErrorShown = false
  clearInterval(voiceHeartbeatTimer); voiceHeartbeatTimer = null
  clearInterval(voiceActivityTimer); voiceActivityTimer = null; voiceAnalyser = null
  const audioContext = voiceAudioContext; voiceAudioContext = null
  audioContext?.close().catch(() => {})
  voicePeers.forEach(peer => { clearTimeout(peer.reconnectTimer); peer.pc.close() }); voicePeers.clear(); voiceSignalQueues.clear()
  media.endMediaE2ee()
  voiceStream?.getTracks().forEach(track => track.stop()); voiceStream = null
  audioRoot().querySelectorAll('audio').forEach(audio => audio.remove())
  voiceRemoteAudioTracks.forEach(tracks => tracks.forEach(entry => entry.source?.disconnect()))
  viewerWatchState.clear(); watchedUserId = null; awaitingOffer.clear()
  shareLeakGuard?.stop(); shareLeakGuard = null
  leakMutedShareTracks.clear(); syncViewerLeakGuards()
  voiceVideoStreams.clear(); voiceRemoteAudioTracks.clear(); voiceRemoteShareStreamIds.clear(); voiceMembers = []; voiceSpeaking = false; voiceStreaming = false
  if (!voiceJoining && voicePlaybackContext?.state === 'running') voicePlaybackContext.suspend().catch(() => {})
  emitChange()
  await notification
}

// ---------------- Ekran paylaşımı / kamera ----------------
// Yayın izleme durumu. viewerWatchState: bu kişi BENİM yayınımı izliyor mu (karşıdan gelen bildirim).
// Bildirim hiç gelmediyse (eski sunucu/istemci) izliyor sayılır; davranış eskisi gibi tam kalite kalır.
const viewerWatchState = new Map()
let watchedUserId = null
export function setWatchedStream(userId) {
  const next = userId ? idOf(userId) : null
  if (next === watchedUserId) return
  const previous = watchedUserId
  watchedUserId = next
  // Yayın sesi izlenen yayına geçer
  if (previous) applyUserAudio(previous)
  if (next) applyUserAudio(next)
  // DM aramasında yayın her zaman ekranda; yalnızca sunucu ses kanallarında önizlemeye düşülür
  if (voiceSession?.kind !== 'server') return
  if (previous) voiceSendSignal(previous, { watch: false }).catch(() => {})
  if (next) voiceSendSignal(next, { watch: true }).catch(() => {})
}
function currentOutgoingVideoTrack() {
  return screenStream?.getVideoTracks()[0] || cameraStream?.getVideoTracks()[0] || null
}
function screenCaptureConstraints() {
  return {
    video: {
      frameRate: { ideal: screenShareOptions.fps, max: screenShareOptions.fps },
      width: { ideal: screenShareOptions.width, max: screenShareOptions.width },
      height: { ideal: screenShareOptions.height, max: screenShareOptions.height },
      resizeMode: 'crop-and-scale',
      displaySurface: screenShareOptions.source === 'tab' ? 'browser' : 'monitor',
    },
    // İzi baştan iste ki kullanıcı yayın sürerken açabilsin. restrictOwnAudio (Chrome/Edge 141+, Windows/macOS):
    // bu sayfanın çaldığı sesler (sesli sohbetteki kişilerin sesi) sistem sesine girmez; izleyenler kendini duymaz.
    // Desteklenmiyorsa sistem sesi dropLeakySystemAudio ile atılır.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000, restrictOwnAudio: true, suppressLocalAudioPlayback: false },
    // Kendi sekmemiz sohbet seslerini çalar; önerilmez ve seçilemez (selfBrowserSurface ile çelişir)
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
    systemAudio: 'include',
    surfaceSwitching: 'include',
    monitorTypeSurfaces: 'include',
  }
}
// Ekran/pencere seçilince Chromium Windows'ta (ve macOS'ta) TÜM sistem sesini verir; buna bu sayfanın çaldığı
// sohbet sesleri de dahildir. restrictOwnAudio bunları ayırır, ama yalnızca Windows 11 ve macOS 14.2+'da: Windows
// 10'da Chrome kısıtı "destekleniyor" diye bildirip sessizce tüm sistem sesine düşüyor ve izde
// restrictOwnAudio:false raporluyor (Vesktop #1309, Sharkord #637). Bu yüzden destek listesine değil, yalnızca
// izin kendi ayarına güvenilir: ayar true değilse ses izi atılır, görüntü sürer. Sekme sesi yalnızca o
// sekmenindir (selfBrowserSurface:'exclude' Duckie sekmesini dışarıda tutar), korunur.
const LEAKY_AUDIO_MESSAGE = 'Bu tarayıcı veya Windows sürümü sesli sohbeti sistem sesinden ayıramıyor; izleyenler kendi seslerini duymasın diye yayına ses eklenmedi. Ses için ekran yerine bir tarayıcı sekmesi paylaşabilir, Windows 11 kullanabilir ya da Duckie masaüstü uygulamasını kullanabilirsin.'
function dropLeakySystemAudio(stream) {
  const audio = stream?.getAudioTracks()[0]
  if (!audio) return stream
  // Masaüstü uygulamasında yayın sesi yalnızca Duckie'nin kendi yakalayıcısından gelir (Duckie süreçleri hariç).
  // Buraya düşüldüyse yerleşik yakalama kullanılıyordur; Windows 10'da sohbet seslerini de alır.
  const desktop = isDesktopRuntime()
  const tab = !desktop && stream.getVideoTracks()[0]?.getSettings?.().displaySurface === 'browser'
  if (tab || (!desktop && audio.getSettings?.().restrictOwnAudio === true)) return stream
  stream.removeTrack(audio); audio.stop()
  toast(desktop ? 'Sistem sesi sesli sohbetten ayrılamadığı için yayına eklenmedi. Görüntü paylaşılmaya devam ediyor.' : LEAKY_AUDIO_MESSAGE)
  return stream
}
// Masaüstü uygulaması kendi yayın seçicisini ve yakalayıcısını buradan verir;
// böylece WebView'in yerleşik seçicisi ve paylaşım çubuğu hiç açılmaz.
let screenCaptureProvider = null
export function setScreenCaptureProvider(provider) { screenCaptureProvider = typeof provider === 'function' ? provider : null }
async function selectScreenCapture() {
  if (screenCaptureProvider) {
    const result = await screenCaptureProvider({ height: screenShareOptions.height, fps: screenShareOptions.fps, audio: screenShareOptions.audio })
    if (!result?.stream) return null
    screenShareOptions.audio = Boolean(result.audio)
    if (result.height) Object.assign(screenShareOptions, { height: result.height, width: Math.round(result.height * 16 / 9), fps: result.fps || screenShareOptions.fps })
    return result.stream
  }
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Ekran paylaşımı bu tarayıcıda desteklenmiyor.')
  try { return dropLeakySystemAudio(keepFramesFlowing(await navigator.mediaDevices.getDisplayMedia(screenCaptureConstraints()))) }
  catch (er) {
    if (er.name === 'NotAllowedError' || er.name === 'AbortError') return null
    if (er.name === 'NotSupportedError' || er.name === 'OverconstrainedError' || er.name === 'TypeError') {
      try { return keepFramesFlowing(await navigator.mediaDevices.getDisplayMedia({ video: true })) } catch (retry) { if (retry.name === 'NotAllowedError' || retry.name === 'AbortError') return null; er = retry }
    }
    throw new Error(`Ekran seçicisi açılamadı: ${er.message}`)
  }
}
// Karşı tarafın SDP'sine bit hızı ipuçları eklenir. Chromium tabanlı motorlar (WebView2 dahil)
// yayını varsayılan olarak ~300 kbps ile başlatıp yavaşça artırır; bu yüzden yayının ilk
// saniyeleri, hatta zayıf tahminde uzun süre bulanık kalır. Başlangıç ve alt sınır yükseltilir.
// Opus için stereo ve yüksek bit hızı açılır: sistem sesi (müzik, dizi) tek kanala düşmez.
function boostMediaSdp(sdp) {
  if (typeof sdp !== 'string') return sdp
  const lines = sdp.split('\r\n')
  const videoPayloads = new Set(), opusPayloads = new Set()
  for (const line of lines) {
    const match = /^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\//i.exec(line)
    if (match) videoPayloads.add(match[1])
    const opus = /^a=rtpmap:(\d+) opus\//i.exec(line)
    if (opus) opusPayloads.add(opus[1])
  }
  // Yayın ilk saniyeden net başlasın ve ağ dalgalanmasında bulanıklaşmasın: başlangıç ve alt sınır yüksek
  // Alt sınır 300 kbps: 1500 kbps tabanı zayıf bağlantıda ağın taşıyamayacağı hızı zorlayıp paket kaybı ve
  // donmaya yol açıyordu. Sıkışmada kare hızı korunur, gerekirse çözünürlük iner (maintain-framerate).
  const videoParams = 'x-google-start-bitrate=4000;x-google-min-bitrate=300;x-google-max-bitrate=16000'
  const opusParams = 'stereo=1;sprop-stereo=1;maxaveragebitrate=192000'
  const seen = new Set()
  const out = lines.map(line => {
    const fmtp = /^a=fmtp:(\d+) (.*)$/.exec(line)
    if (!fmtp) return line
    seen.add(fmtp[1])
    if (videoPayloads.has(fmtp[1]) && !fmtp[2].includes('x-google-start-bitrate')) return `${line};${videoParams}`
    if (opusPayloads.has(fmtp[1]) && !fmtp[2].includes('maxaveragebitrate')) return `${line};${opusParams}`
    return line
  })
  // fmtp satırı olmayan video kodekleri (ör. VP8) için satırı rtpmap'in hemen ardına ekle
  const result = []
  for (const line of out) {
    result.push(line)
    const match = /^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\//i.exec(line)
    if (match && !seen.has(match[1])) result.push(`a=fmtp:${match[1]} ${videoParams}`)
  }
  return result.join('\r\n')
}
// Yayın sesi: yüksek bit hızı ve öncelik (boğuk ses olmasın)
async function applyShareAudioSenderSettings(sender) {
  if (!sender?.getParameters || !sender?.setParameters) return
  try {
    const parameters = sender.getParameters()
    if (!parameters.encodings?.length) parameters.encodings = [{}]
    parameters.encodings[0].maxBitrate = 192_000
    parameters.encodings[0].priority = 'high'
    parameters.encodings[0].networkPriority = 'high'
    await sender.setParameters(parameters)
  } catch {}
}
// Donanım hızlandırmalı H.264 önce denenir (yayıncıda her izleyici için ayrı kodlama yapıldığından
// işlemci yükünü ciddi azaltır); desteklemeyen taraf olursa VP8/VP9'a düşülür.
// Önce packetization-mode=1 + constrained baseline (42e0..): Windows'taki donanım kodlayıcı (Media Foundation:
// NVENC/AMF/QSV) ve yazılım yedeği (OpenH264) bu profili her zaman kodlar. High/Main yalnızca donanımda
// kodlanabildiği için tercih edilirse donanımsız makinede kodlama başarısız olabiliyor.
function preferHardwareVideoCodec(transceiver) {
  try {
    const codecs = RTCRtpReceiver.getCapabilities?.('video')?.codecs
    if (!codecs?.length || !transceiver?.setCodecPreferences) return
    const h264Rank = fmtp => (/packetization-mode=1/.test(fmtp) ? 0 : 3) + (/profile-level-id=42e0/i.test(fmtp) ? 0 : /profile-level-id=4200/i.test(fmtp) ? 1 : 2)
    const rank = codec => /h264/i.test(codec.mimeType) ? h264Rank(codec.sdpFmtpLine || '') : /vp8/i.test(codec.mimeType) ? 6 : /vp9/i.test(codec.mimeType) ? 7 : 8
    // Kare şifrelemesi H.264 ve VP8 başlıklarını tanır; VP9/AV1 paketleyicisi şifreli yükü ayrıştıramaz
    const usable = media.mediaSessionInfo()?.frames ? codecs.filter(codec => !/vp9|av1/i.test(codec.mimeType)) : codecs
    transceiver.setCodecPreferences([...usable].sort((a, b) => rank(a) - rank(b)))
  } catch {}
}
async function applyScreenShareSenderSettings(sender, options = screenShareOptions, userId = null) {
  if (!sender?.getParameters || !sender?.setParameters) return
  try {
    const parameters = sender.getParameters()
    if (!parameters.encodings?.length) return
    // İzlemeyen kişiye yalnızca küçük önizleme (~270p, 10 fps): yayıncının yükleme bant genişliği izleyici
    // sayısıyla değil, gerçekten izleyen sayısıyla artar.
    if (userId && viewerWatchState.get(idOf(userId)) === false) {
      parameters.encodings[0].maxBitrate = 300_000
      parameters.encodings[0].maxFramerate = 10
      parameters.encodings[0].scaleResolutionDownBy = Math.max(1, captureHeightNow(options) / 270)
      parameters.encodings[0].priority = 'low'
      parameters.encodings[0].networkPriority = 'low'
      parameters.degradationPreference = 'maintain-resolution'
      await sender.setParameters(parameters)
      return
    }
    // Ekran paylaşımında metin ve ayrıntı net kalsın: çözünürlüğe göre yeterli
    // bit hızı ver, çözünürlüğü düşürmek yerine kare hızından feragat et.
    const bitrateByHeight = { 480: 1_200_000, 720: 3_000_000, 1080: 6_000_000, 1440: 10_000_000, 2160: 16_000_000 }
    const fpsFactor = options.fps >= 60 ? 1.5 : options.fps <= 15 ? 0.6 : 1
    const step = CAPTURE_STEPS[captureStep]
    parameters.encodings[0].maxBitrate = Math.round((bitrateByHeight[options.height] || 3_000_000) * fpsFactor * step.bitrate)
    parameters.encodings[0].maxFramerate = Math.max(10, Math.round(options.fps * step.fps))
    parameters.encodings[0].scaleResolutionDownBy = 1
    parameters.encodings[0].priority = 'high'
    parameters.encodings[0].networkPriority = 'high'
    // Seçilen kalite gerçekten gitsin: normalde çözünürlük sabit (maintain-resolution). maintain-framerate her
    // zaman açık olunca kodlayıcı bant tahmini ısınırken bile 1080p'yi sessizce 540p'ye indiriyordu (e2e testi).
    // Bu kişiye giden bağlantı gerçekten sıkışırsa (bant sınırı + kare hızı belirgin düşük) izleyici donmasın diye
    // geçici olarak maintain-framerate'e geçilir; ağ düzelince geri dönülür (bkz. watchCongestion).
    parameters.degradationPreference = userId && congestedPeers.has(idOf(userId)) ? 'maintain-framerate' : 'maintain-resolution'
    await sender.setParameters(parameters)
  } catch {}
}
// Otomatik kalite denetimi (kullanıcıya açık ayar yok). Yayıncının bilgisayarı zorlanıyorsa (oyun / video GPU'yu ve
// işlemciyi dolduruyorsa) kademeli hafifletilir: önce bit hızı, sonra kare hızı (eşit aralıklı), en son çözünürlük.
// 30 sn sorunsuz geçerse bir kademe geri çıkılır; hedef her zaman kullanıcının seçtiği kalitedir. Oyun algılanması tek
// başına kaliteyi düşürmez, yalnızca ölçülen baskıya tepki verilir.
const CAPTURE_STEPS = [
  { bitrate: 1, fps: 1, height: 1 },
  { bitrate: 0.7, fps: 1, height: 1 },
  { bitrate: 0.7, fps: 0.75, height: 1 },
  { bitrate: 0.6, fps: 0.5, height: 1 },
  { bitrate: 0.6, fps: 0.5, height: 0.67 },
]
let captureStep = 0, cpuStrikes = 0, cpuCalm = 0, cpuMonitor = 0, lastCaptureStats = null
// Bağlantısı sıkışan izleyiciler: bu kişilere giden görüntüde akıcılık çözünürlükten önce gelir
const congestedPeers = new Set()
const congestionScore = new Map()
async function watchCongestion() {
  const track = screenStream?.getVideoTracks()[0]
  if (!track) return
  for (const [userId, peer] of voicePeers) {
    const sender = peer.videoTransceiver?.sender
    if (sender?.track !== track || viewerWatchState.get(idOf(userId)) === false) continue
    let report = null
    ;(await sender.getStats().catch(() => null))?.forEach(item => { if (item.type === 'outbound-rtp' && item.kind === 'video') report = item })
    if (!report) continue
    const id = idOf(userId)
    const choked = report.qualityLimitationReason === 'bandwidth' && Number(report.framesPerSecond || 0) < screenShareOptions.fps * 0.6
    const score = Math.max(-10, Math.min(2, (congestionScore.get(id) || 0) + (choked ? 1 : -1)))
    congestionScore.set(id, score)
    // 2 ardışık sıkışık örnekte akıcılığa geç, ~30 sn temiz kalınca seçilen çözünürlüğe dön
    const next = score >= 2 ? true : score <= -10 ? false : congestedPeers.has(id)
    if (next === congestedPeers.has(id)) continue
    if (next) congestedPeers.add(id); else congestedPeers.delete(id)
    await applyScreenShareSenderSettings(sender, screenShareOptions, userId)
  }
}
function captureHeightNow(options = screenShareOptions) { return Math.round((options.height || 1080) * CAPTURE_STEPS[captureStep].height) }
// Baskı sinyalleri: kodlayıcı işlemci sınırı, yerel yakalamada meşguliyetten atılan kareler (GPU / arayüz / tampon),
// kodlayıcıya yetişemeyen kareler ve kodlanan kare hızının gelen kare hızının çok altında kalması.
// Masaüstü durağanken Windows az kare verir; düşük kare hızı tek başına baskı sayılmaz.
export function measureStreamPressure(report, stats, previous, targetFps, seconds) {
  const reasons = []
  if (report?.qualityLimitationReason === 'cpu') reasons.push('cpu')
  let deliveredFps = null
  if (stats && previous && seconds > 0) {
    const delivered = Math.max(0, stats.delivered - previous.delivered)
    const dropped = Math.max(0, stats.nativeDrops - previous.nativeDrops)
    const sinkDropped = Math.max(0, stats.sinkDrops - previous.sinkDrops)
    deliveredFps = delivered / seconds
    if (dropped + delivered >= targetFps && dropped / (dropped + delivered) > 0.15) reasons.push('capture-drops')
    if (delivered > 0 && sinkDropped / delivered > 0.1) reasons.push('encoder-backlog')
    const encodedFps = Number(report?.framesPerSecond || 0)
    if (deliveredFps >= targetFps * 0.8 && encodedFps > 0 && encodedFps < deliveredFps * 0.6) reasons.push('encoder-slow')
  }
  return { reasons, deliveredFps }
}
function streamDebugEnabled() { try { return Boolean(localStorage.getItem('duckie:debug-stream')) } catch { return false } }
async function adaptCaptureToCpu() {
  const track = screenStream?.getVideoTracks()[0]
  const debug = streamDebugEnabled()
  if (!track?.duckieSetCaptureLimits && !debug) return
  // Tam kalite alan (izleyen) kişinin kodlayıcısı önce bakılır; tek örnek yeterli, getStats ucuz değil
  const peers = [...voicePeers].sort(([a], [b]) => (viewerWatchState.get(idOf(a)) === false) - (viewerWatchState.get(idOf(b)) === false))
  let report = null
  for (const [, peer] of peers) {
    const sender = peer.videoTransceiver?.sender
    if (sender?.track !== track) continue
    const stats = await sender.getStats().catch(() => null)
    stats?.forEach(item => { if (item.type === 'outbound-rtp' && item.kind === 'video') report = item })
    if (report) break
  }
  if (screenStream?.getVideoTracks()[0] !== track) return
  const now = performance.now()
  const stats = track.duckieCaptureStats?.() || null
  const previous = lastCaptureStats
  lastCaptureStats = stats ? { ...stats, at: now } : null
  const targetFps = Math.max(10, Math.round(screenShareOptions.fps * CAPTURE_STEPS[captureStep].fps))
  const { reasons, deliveredFps } = measureStreamPressure(report, stats, previous, targetFps, previous ? (now - previous.at) / 1000 : 0)
  // Donanım kodlayıcı gerçekten kullanılıyor mu: localStorage'da 'duckie:debug-stream' varsa konsola yazılır
  if (debug) {
    console.info('[stream]', {
      encoder: report?.encoderImplementation, powerEfficient: report?.powerEfficientEncoder, limitation: report?.qualityLimitationReason,
      encodedFps: report?.framesPerSecond, deliveredFps, targetFps, step: captureStep, pressure: reasons, game: isGameRunning(),
      native: stats, frameSize: report && `${report.frameWidth}x${report.frameHeight}`,
    })
  }
  if (!track.duckieSetCaptureLimits || !report) return
  const pressured = reasons.length > 0
  cpuStrikes = pressured ? cpuStrikes + 1 : 0
  cpuCalm = pressured ? 0 : cpuCalm + 1
  const next = cpuStrikes >= 2 ? Math.min(captureStep + 1, CAPTURE_STEPS.length - 1) : cpuCalm >= 10 ? Math.max(captureStep - 1, 0) : captureStep
  if (next === captureStep) return
  captureStep = next; cpuStrikes = 0; cpuCalm = 0
  const step = CAPTURE_STEPS[captureStep]
  track.duckieSetCaptureLimits(step.fps < 1 || step.height < 1 ? { fps: Math.max(15, Math.round(screenShareOptions.fps * step.fps)), height: captureHeightNow() } : {})
  await Promise.all([...voicePeers].map(([userId, peer]) => applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId)))
}
function startCpuMonitor() {
  clearInterval(cpuMonitor)
  captureStep = 0; cpuStrikes = 0; cpuCalm = 0; lastCaptureStats = null
  congestedPeers.clear(); congestionScore.clear()
  cpuMonitor = setInterval(() => {
    if (!screenStream) { clearInterval(cpuMonitor); return }
    adaptCaptureToCpu().catch(() => {})
    watchCongestion().catch(() => {})
  }, 3000)
}
async function connectVideoToPeers(videoTrack) {
  for (const [userId, peer] of voicePeers) {
    await peer.videoTransceiver?.sender.replaceTrack(videoTrack || null)
    if (screenStream) await applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId)
  }
}
async function connectScreenStreamToPeers(stream, shareAudio = screenShareOptions.audio) {
  const changes = []
  const replace = async (sender, track) => {
    if (!sender) return
    const previous = sender.track
    await sender.replaceTrack(track)
    changes.push([sender, previous])
  }
  const audioTrack = stream.getAudioTracks()[0] || null
  try {
    for (const [userId, peer] of voicePeers) {
      await replace(peer.videoTransceiver?.sender, stream.getVideoTracks()[0] || null)
      if (audioTrack && voiceSession?.canSpeak && !peer.shareAudioTransceiver) {
        peer.shareAudioTransceiver = peer.pc.addTransceiver('audio', { direction: 'sendrecv' })
        media.attachMediaTransforms(peer.pc, userId)
      }
      // Daha önce karşı tarafın yayınını izlerken oluşan kanal yalnızca alma (recvonly) yönündedir;
      // gönderime açılmazsa sistem sesi kanala konur ama karşıya hiç gitmez
      const shareSender = peer.shareAudioTransceiver
      if (audioTrack && shareAudio && shareSender && ['recvonly', 'inactive'].includes(shareSender.direction)) shareSender.direction = 'sendrecv'
      if (peer.videoTransceiver && ['recvonly', 'inactive'].includes(peer.videoTransceiver.direction)) peer.videoTransceiver.direction = 'sendrecv'
      await replace(peer.shareAudioTransceiver?.sender, audioTrack && shareAudio && voiceSession?.canSpeak ? audioTrack : null)
      // Yayın sesi görüntüye eşitlenmez: görüntü bir an takılınca ses de beklemesin (gecikme olmasın).
      try { peer.videoTransceiver?.sender.setStreams?.(stream) } catch {}
      await applyShareAudioSenderSettings(peer.shareAudioTransceiver?.sender)
      await applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId)
    }
  } catch (er) {
    for (const [sender, previous] of changes.reverse()) await sender.replaceTrack(previous).catch(() => {})
    throw er
  }
  ensureShareNegotiated(stream)
}
// negotiationneeded, bağlantı kararsızken veya ilk müzakere bitmeden gelirse yok sayılıyordu; tarayıcı olayı bir daha
// tetiklemeyince yayın sesi vericisi hiç müzakere edilmiyor ve o izleyici yayının sesini hiç duymuyordu (canlı e2e).
// Yayın başlayınca her bağlantı kontrol edilir; müzakere edilmemiş verici varsa teklif yeniden gönderilir.
function ensureShareNegotiated(stream, attempt = 0) {
  if (attempt >= 4) return
  setTimeout(() => {
    if (screenStream !== stream) return
    let pending = false
    for (const peer of voicePeers.values()) {
      const audioMissing = peer.shareAudioTransceiver && !peer.shareAudioTransceiver.mid && peer.shareAudioTransceiver.sender.track
      const videoMissing = peer.videoTransceiver && !['sendrecv', 'sendonly'].includes(peer.videoTransceiver.currentDirection)
      if (!audioMissing && !videoMissing) continue
      pending = true
      if (peer.pc.signalingState === 'stable' && !peer.makingOffer) peer.pc.onnegotiationneeded?.()
    }
    if (pending) ensureShareNegotiated(stream, attempt + 1)
  }, 2000)
}
function bindScreenStream(stream) {
  const track = stream.getVideoTracks()[0]
  // 'detail' kodlayıcıyı kare hızından feragat etmeye zorluyordu; oyun ve video için 'motion'
  // 'detail': zorlanınca çözünürlük korunur, gerekirse kare hızı düşer. 'motion' tam tersini yapıyordu;
  // 1080p yayın izleyenlerde 480p'ye iniyordu.
  track.contentHint = 'detail'
  startCpuMonitor()
  track.onended = () => { if (screenStream === stream) stopScreenShare().catch(er => toast(er.message)) }
  track.onmute = track.onunmute = () => emitChange()
}
// Sızıntı bekçisi (utils/leakGuard.js). Yayıncı: giden yayın sesi, burada çalınan uzak konuşma seslerinin
// gecikmeli kopyasını içeriyorsa yayın sesi hemen kesilir; yeniden açmak için yayın yeniden başlatılır.
let shareLeakGuard = null
function remoteVoiceTracks() {
  const out = []
  for (const tracks of voiceRemoteAudioTracks.values()) for (const entry of tracks.values()) if (!entry.isShareAudio) out.push(entry.track)
  return out
}
function guardShareAudio(stream, enabled) {
  shareLeakGuard?.stop(); shareLeakGuard = null
  const track = stream?.getAudioTracks()[0]
  if (!enabled || !track) return
  shareLeakGuard = watchLeak({ source: track, references: remoteVoiceTracks, maxLagMs: 500, label: 'yayinci', onLeak: () => cutShareAudio(stream) })
}
async function cutShareAudio(stream) {
  if (screenStream !== stream) return
  screenShareOptions.audio = false
  const track = stream.getAudioTracks()[0]
  if (track) track.enabled = false
  await Promise.all([...voicePeers.values()].map(peer => peer.shareAudioTransceiver?.sender.replaceTrack(null).catch(() => {})))
  toast('Yayın sesinde sesli sohbetteki konuşmalar algılandı; izleyenler kendi seslerini duymasın diye yayın sesi kapatıldı. Görüntü sürüyor. Sesi yeniden açmak için yayını yeniden başlat.')
  publishVoiceState().catch(() => {})
  emitChange()
}
// İzleyici: izlenen yayının sesi benim mikrofonumun gecikmeli kopyasını içeriyorsa o yayın sesi yalnızca bu
// cihazda susturulur; sesli sohbet duyulmaya devam eder. Yalnızca duyulan yayın sesleri denetlenir.
const viewerLeakGuards = new Map()
function syncViewerLeakGuards() {
  const wanted = new Map()
  if (voiceSession && !voiceDeafened) {
    for (const [userId, tracks] of voiceRemoteAudioTracks) {
      for (const entry of tracks.values()) if (entry.isShareAudio && !shareSilenced(userId, entry.track.id)) wanted.set(entry.track.id, { userId, track: entry.track })
    }
  }
  for (const [trackId, guard] of viewerLeakGuards) if (!wanted.has(trackId)) { guard.stop(); viewerLeakGuards.delete(trackId) }
  for (const [trackId, { userId, track }] of wanted) {
    if (viewerLeakGuards.has(trackId)) continue
    viewerLeakGuards.set(trackId, watchLeak({
      // Gerçek sızıntı en az iki ağ yolu + yakalama + titreşim tamponu kadar gecikir (>150 ms). Daha kısa gecikme
      // ve ters yön, izleyicinin hoparlöründen mikrofonuna dönen yayın sesidir (yankı); onu sızıntı sanmamak için.
      source: track, references: () => [voiceStream?.getAudioTracks()[0]], minLagMs: 150, maxLagMs: 1500, requireDirection: true, label: `izleyici:${userId}`,
      onLeak: () => {
        viewerLeakGuards.delete(trackId)
        leakMutedShareTracks.add(trackId)
        applyUserAudio(userId)
        toast('Bu yayının sesinde kendi sesin duyuluyor (yayıncının bilgisayarı sesli sohbeti yayına karıştırıyor). Yayın sesi senin için kapatıldı; sesli sohbeti duymaya devam ediyorsun. Yeniden açmak için yayının ses düzeyini değiştir.')
      },
    }))
  }
}
function prepareScreenAudioTrack(track, enabled) {
  if (!track) return
  track.enabled = !!enabled
  try { track.contentHint = 'music' } catch {}
  track.applyConstraints({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }).catch(() => {})
}
export function setScreenShareQualityPreference({ resolution, fps } = {}) {
  const height = Number(resolution) || screenShareOptions.height
  Object.assign(screenShareOptions, { height, width: Math.round(height * 16 / 9), fps: Number(fps) || screenShareOptions.fps })
}
export async function startScreenShare({ audio = true } = {}) {
  if (!voiceSession) throw new Error('Önce bir ses kanalına veya DM aramasına katıl.')
  const session = voiceSession
  screenShareOptions.audio = !!audio
  const stream = await selectScreenCapture()
  if (!stream) return null
  if (voiceSession !== session) {
    stream.getTracks().forEach(item => item.stop())
    throw new Error('Ses bağlantısı yayın seçilirken kapandı.')
  }
  if (!stream.getVideoTracks()[0]) { stream.getTracks().forEach(item => item.stop()); throw new Error('Paylaşılacak ekran seçilemedi.') }
  const audioTrack = stream.getAudioTracks()[0] || null
  const shareAudio = !!(screenShareOptions.audio && audioTrack && session.canSpeak)
  prepareScreenAudioTrack(audioTrack, shareAudio)
  if (screenShareOptions.audio && !shareAudio) screenShareOptions.audio = false
  screenStream = stream; voiceStreaming = true
  bindScreenStream(stream)
  emitChange()
  try {
    await connectScreenStreamToPeers(stream, shareAudio)
    if (voiceSession !== session) throw new Error('Ses bağlantısı yayın başlatılırken kapandı.')
    guardShareAudio(stream, shareAudio)
    await publishVoiceState()
  } catch (er) {
    await stopScreenShare(false)
    throw er
  }
  return stream
}
export async function changeScreenShare({ enableAudio = screenShareOptions.audio } = {}) {
  if (!screenStream || !voiceSession) throw new Error('Etkin bir yayın bulunamadı.')
  const session = voiceSession, previous = screenStream
  const next = await selectScreenCapture()
  if (!next) return false
  if (voiceSession !== session) {
    next.getTracks().forEach(track => track.stop())
    throw new Error('Ses bağlantısı yayın değiştirilirken kapandı.')
  }
  if (!next.getVideoTracks()[0]) { next.getTracks().forEach(track => track.stop()); throw new Error('Yeni paylaşım kaynağı seçilemedi.') }
  const audioTrack = next.getAudioTracks()[0] || null
  const shareAudio = !!(enableAudio && audioTrack && session.canSpeak)
  prepareScreenAudioTrack(audioTrack, shareAudio)
  try { await connectScreenStreamToPeers(next, shareAudio) }
  catch (er) { next.getTracks().forEach(track => track.stop()); throw er }
  screenStream = next
  screenShareOptions.audio = shareAudio
  voiceStreaming = true
  bindScreenStream(next)
  guardShareAudio(next, shareAudio)
  previous.getTracks().forEach(track => { track.onended = null; track.stop() })
  emitChange()
  await publishVoiceState()
  return true
}
export async function applyScreenShareQuality(fps, height) {
  const width = Math.round(height * 16 / 9)
  const track = screenStream?.getVideoTracks()[0]
  Object.assign(screenShareOptions, { fps, width, height })
  if (!track) return
  // Gönderim ayarları (bit hızı, çözünürlüğü koru) her durumda uygulanır
  await Promise.all([...voicePeers].map(([userId, peer]) => applyScreenShareSenderSettings(peer.videoTransceiver?.sender, screenShareOptions, userId)))
  // Masaüstü yakalayıcısının izi (MediaStreamTrackGenerator) kısıt almaz; kalitesi seçicide belirlenir
  if (typeof window.MediaStreamTrackGenerator === 'function' && track instanceof window.MediaStreamTrackGenerator && !track.getSettings?.().deviceId && !track.getCapabilities?.().width) return
  const current = track.getSettings?.() || {}
  if (current.height === height && current.frameRate === fps) return
  try {
    await track.applyConstraints({
      frameRate: { ideal: fps, max: fps }, width: { ideal: width, max: width },
      height: { ideal: height, max: height }, resizeMode: 'crop-and-scale',
    })
  } catch (er) {
    throw new Error(`Bu tarayıcı yayın kalitesini canlı değiştiremedi: ${er.message}`)
  }
}
export async function stopScreenShare(publish = true) {
  const stream = screenStream
  screenStream = null; voiceStreaming = false
  clearInterval(cpuMonitor)
  shareLeakGuard?.stop(); shareLeakGuard = null
  stream?.getTracks().forEach(track => { track.onended = null; track.stop() })
  for (const peer of voicePeers.values()) await peer.shareAudioTransceiver?.sender.replaceTrack(null).catch(() => {})
  await connectVideoToPeers(currentOutgoingVideoTrack()).catch(() => {})
  emitChange()
  if (publish) await publishVoiceState().catch(() => {})
}
export async function setCameraStream(stream) {
  const previous = cameraStream
  cameraStream = stream || null
  if (previous && previous !== cameraStream) previous.getTracks().forEach(track => track.stop())
  if (!screenStream) await connectVideoToPeers(currentOutgoingVideoTrack()).catch(() => {})
  emitChange()
  await publishVoiceState().catch(() => {})
}

// ---------------- Gerçek zamanlı olaylar ----------------
export function handleVoiceRealtimeEvent(event, data) {
  switch (event) {
    case 'voice-signal': {
      if (!data?.fromId || !data?.signal) return
      if (voiceSession?.kind === 'server' && sameVoiceRoom(voiceSession.roomKey, data.channelId)) queueVoiceSignal(data.fromId, data.signal)
      else if (voiceJoining) pendingVoiceSignals.push({ roomKey: data.channelId, fromId: data.fromId, signal: data.signal, receivedAt: Date.now() })
      return
    }
    case 'voice-join': {
      if (!voiceSession && voiceJoining) { setTimeout(() => reconcileVoicePeers().catch(() => {}), 1500); return }
      if (!voiceSession || !sameVoiceRoom(voiceSession.roomKey, data?.channelId) || !data.participant) return
      const participant = data.participant
      voiceMembers = [...voiceMembers.filter(member => idOf(member.id) !== idOf(participant.id)), participant]
      emitChange()
      // Yeni gelen önceki kareleri açamasın: gönderici anahtarı yenilenir
      if (voiceSession.kind === 'server' && idOf(participant.id) !== me.id) media.rotateMediaKey()
      // Kimliği küçük olan taraf teklifi başlatır; yeni gelen büyükse mevcut üye başlatmalı.
      if (voiceSession.kind === 'server' && idLess(me.id, participant.id)) {
        const existingPeer = voicePeers.get(idOf(participant.id))
        // Yeniden katılan kişinin eski bağlantısı cevapsız kaldıysa baştan kur.
        if (existingPeer && (!existingPeer.pc.remoteDescription || existingPeer.pc.connectionState !== 'connected')) closeVoicePeer(participant.id)
        if (!voicePeers.has(idOf(participant.id))) createVoicePeer(participant.id, true).catch(er => toast(`Ses bağlantısı kurulamadı: ${er.message}`))
      } else if (voiceSession.kind === 'server' && idOf(participant.id) !== me.id) {
        // Teklifi yeni gelen başlatmalı; gelmezse 6 sn sonra biz başlatırız (bkz. reconcileVoicePeers)
        awaitingOffer.set(idOf(participant.id), Date.now())
        setTimeout(() => reconcileVoicePeers().catch(() => {}), 6000)
      }
      return
    }
    case 'voice-leave': {
      if (!voiceSession || !sameVoiceRoom(voiceSession.roomKey, data?.channelId)) return
      const userId = idOf(data.userId)
      if (userId === me.id) {
        // Eski bir oturuma ait "ayrıldın" bildirimi yeni oturumu kapatmasın.
        if (data.sessionId && voiceSession.sessionId && data.sessionId !== voiceSession.sessionId) return
        if (data.self && voiceSession.kind === 'server') {
          const session = voiceSession
          leaveVoice(false).finally(() => onSessionLost(session))
        }
        return
      }
      closeVoicePeer(userId)
      // Ayrılan sonraki kareleri açamasın
      media.mediaPeerLeft(userId)
      if (voiceSession.kind === 'server') media.rotateMediaKey()
      if (!data.rejoin) voiceMembers = voiceMembers.filter(member => idOf(member.id) !== userId)
      emitChange()
      if (voiceSession.kind === 'server') loadVoiceMembers().catch(() => {})
      return
    }
    case 'voice-state': {
      if (!voiceSession || !sameVoiceRoom(voiceSession.roomKey, data?.channelId)) return
      const userId = idOf(data.userId)
      if (userId === me.id) return
      voiceMembers = voiceMembers.map(member => idOf(member.id) === userId ? { ...member, voice: { ...(member.voice || {}), isSpeaking: !!data.speaking, streaming: !!data.streaming, streamId: data.streamId || null, muted: !!data.muted, deafened: !!data.deafened, cameraOn: !!data.cameraOn, streamPreviewEnabled: data.streamPreviewEnabled !== false } } : member)
      if (!data.streaming) {
        const tracks = voiceRemoteAudioTracks.get(userId)
        for (const [trackId, entry] of tracks || []) if (entry.isShareAudio) removeRemoteVoiceTrack(userId, trackId)
      }
      emitChange()
      return
    }
    case 'dm-call-accepted': {
      if (dmCallStarting && !voiceSession && data?.callId) { earlyDmAccept = data; return }
      if (voiceSession?.kind !== 'dm' || voiceSession.callId !== data?.callId || !data.peer) return
      voiceSession.peer = data.peer
      voiceSession.status = 'connecting'
      voiceMembers = [{ ...me, voice: {} }, { ...data.peer, voice: {} }]
      emitChange()
      createVoicePeer(data.peer.id, true).then(() => {
        if (voiceSession?.kind !== 'dm' || voiceSession.callId !== data.callId) return
        startVoiceActivityMonitor()
        voiceSpeaking = false
        emitChange()
      }).catch(error => {
        if (voiceSession?.kind === 'dm' && voiceSession.callId === data.callId) {
          const session = voiceSession
          leaveVoice(false).finally(() => { toast(error.message); onSessionLost(session) })
        }
      })
      return
    }
    case 'dm-call-signal': {
      if (voiceSession?.kind === 'dm' && voiceSession.callId === data?.callId) queueVoiceSignal(data.fromId, data.signal)
      return
    }
    case 'dm-call-state': {
      if (voiceSession?.kind !== 'dm' || voiceSession.callId !== data?.callId) return
      voiceMembers = voiceMembers.map(member => idOf(member.id) === idOf(data.userId) ? { ...member, voice: { ...(member.voice || {}), isSpeaking: !!data.speaking, streaming: !!data.streaming, streamId: data.streamId || null, cameraOn: !!data.cameraOn, muted: !!data.muted, deafened: !!data.deafened } } : member)
      emitChange()
      return
    }
    case 'dm-call-ended':
    case 'dm-call-rejected': {
      if (voiceSession?.kind !== 'dm' || voiceSession.callId !== data?.callId) return
      const session = voiceSession
      leaveVoice(false).finally(() => onSessionLost(session, data.reason))
      return
    }
    default:
  }
}

export const VOICE_REALTIME_EVENTS = ['voice-signal', 'voice-join', 'voice-leave', 'voice-state', 'dm-call-accepted', 'dm-call-signal', 'dm-call-state', 'dm-call-ended', 'dm-call-rejected']
