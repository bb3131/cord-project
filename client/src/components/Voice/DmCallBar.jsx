// DM araması: sunucu ses kanalından ayrı, kendi ses motoru (dmVoiceEngine.js) ve kendi uçtan uca medya şifreleme
// oturumuyla yürür. Böylece kullanıcı bir sunucu ses kanalındayken aynı anda bir DM aramasında olabilir.
// Susturma, kulaklık, kamera ve yayın bu aramaya özeldir; durum mağazada dmVoice alanında tutulur.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../../store/useStore'
import { playDirectCallRingtone, stopDirectCallRingtone } from '../../utils/directCallAudio'
import { applyVoiceProcessing, getVoiceProcessingPreferences } from '../../utils/voiceProcessing'
import { nativeCaptureAvailable } from '../../utils/nativeCapture'
import { getRealtimeSocket } from './DirectCallListener'
import dmEngine, { dmMedia, isDmVoiceEvent } from './dmVoiceEngine'
import { CameraIcon, HeadphoneIcon, HeadphoneOffIcon, LeaveIcon, MicIcon, MicOffIcon, SignalIcon, StreamIcon, readStreamQuality, voiceApi } from './VoiceBar'
import ScreenSharePicker from './ScreenSharePicker'
import { ChannelE2eeLabel } from './VoiceSecurity'
import styles from './VoiceBar.module.css'

const RING_MS = 45000

export default function DmCallBar() {
  const me = useStore(s => s.me)
  const dmCall = useStore(s => s.dmCall)
  const dmVoice = useStore(s => s.dmVoice)
  const patchDmVoice = useStore(s => s.patchDmVoice)
  const leaveDmCall = useStore(s => s.leaveDmCall)
  const setDmActionHandlers = useStore(s => s.setDmActionHandlers)
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [pickerRequest, setPickerRequest] = useState(null)

  // Motoru bu hesapla ve DM'e ayrılmış medya şifreleme oturumuyla yapılandır; durumu mağazaya yansıt
  useEffect(() => {
    if (!me?.id) return undefined
    const selfId = String(me.id)
    dmEngine.configureVoiceEngine({
      instance: 'dm',
      media: dmMedia,
      api: voiceApi,
      self: me,
      toast: message => setError(String(message || '')),
      onChange: snapshot => {
        const participants = snapshot.members
          .filter(member => member?.id && String(member.id) !== selfId)
          .map(member => ({
            id: String(member.id),
            user: member,
            state: 'joined',
            connectionState: snapshot.peerStates.get(String(member.id)) || 'new',
            security: snapshot.peerSecurity?.get(String(member.id)) || null,
            stream: (member.voice?.streaming || member.voice?.cameraOn) ? snapshot.videoStreams.get(String(member.id)) || null : null,
          }))
        const session = snapshot.session
        const joined = Boolean(session && (session.status === 'active' || [...snapshot.peerStates.values()].some(state => state === 'connected')))
        const state = useStore.getState()
        const patch = { participants, joined, speaking: Boolean(snapshot.speaking), microphone: snapshot.microphone || null, audioBlocked: Boolean(snapshot.audioBlocked && session) }
        if (state.dmCall) patch.connectionState = snapshot.joining ? 'joining' : session && joined ? 'joined' : session ? 'connecting' : state.dmVoice.connectionState
        if (!snapshot.screenStream && state.dmVoice.screenStream) Object.assign(patch, { screenStream: null, streaming: false })
        state.patchDmVoice(patch)
      },
    })
    dmEngine.onVoiceSessionLost(session => {
      const call = useStore.getState().dmCall
      if (!call || session?.kind !== 'dm' || String(call.channelId) !== String(session.channelId)) return
      stopDirectCallRingtone()
      useStore.getState().leaveDmCall()
    })
    return undefined
  }, [me?.id])

  // DM araması olaylarını gerçek zamanlı bağlantıdan bu motora ilet (sunucu kanalı olayları VoiceBar'a gider)
  useEffect(() => {
    if (!me?.id) return undefined
    const socket = getRealtimeSocket()
    const handlers = dmEngine.VOICE_REALTIME_EVENTS.map(event => [event, data => { if (isDmVoiceEvent(event, data)) dmEngine.handleVoiceRealtimeEvent(event, data) }])
    for (const [event, handler] of handlers) socket.on(event, handler)
    return () => { for (const [event, handler] of handlers) socket.off(event, handler) }
  }, [me?.id])

  // Mağazadaki arama değişince motoru katıl/ayrıl. Giden aramada oturumu requestDirectCall açar.
  useEffect(() => {
    if (!dmCall || !me?.id) return undefined
    let active = true
    const target = dmCall
    setError('')
    const run = async () => {
      try {
        const snapshot = dmEngine.getVoiceSnapshot()
        if (snapshot.session?.kind === 'dm' && String(snapshot.session.channelId) === String(target.channelId)) return
        if (target.outgoing) throw new Error('Arama başlatılamadı.')
        if (!target.callId) throw new Error('Arama bilgisi bulunamadı.')
        await dmEngine.acceptDmCall({ callId: target.callId, channelId: target.channelId, peer: target.peer })
        if (active && !dmEngine.getVoiceSnapshot().microphone) setError('Mikrofon açılamadı; karşı taraf seni duyamıyor. Ses ve Görüntü ayarlarındaki mikrofon seçimini kontrol et.')
      } catch (failure) {
        if (!active) return
        setError(failure?.message || 'Aramaya katılamadın.')
        stopDirectCallRingtone()
        useStore.getState().leaveDmCall()
      }
    }
    run()
    return () => {
      active = false
      const current = useStore.getState().dmCall
      if (current && current.callId === target.callId) return
      const session = dmEngine.getVoiceSnapshot().session
      if (!session || String(session.channelId) === String(target.channelId)) void dmEngine.leaveVoice(true)
    }
  }, [dmCall?.callId, dmCall?.channelId, me?.id])

  useEffect(() => { if (dmCall) dmEngine.setVoiceMuted(dmVoice.muted) }, [dmVoice.muted, dmCall?.callId, dmVoice.joined])
  useEffect(() => { if (dmCall) dmEngine.setVoiceDeafened(dmVoice.deafened) }, [dmVoice.deafened, dmCall?.callId, dmVoice.joined])

  // Giden arama: karşı taraf açana kadar çalar, 45 sn sonra kapanır
  const connected = dmVoice.joined && dmVoice.participants.some(participant => participant.connectionState === 'connected')
  useEffect(() => {
    if (!dmCall) { stopDirectCallRingtone(); return undefined }
    if (connected) {
      stopDirectCallRingtone()
      if (dmCall.outgoing && !dmCall.answered) useStore.getState().setDmCall({ ...dmCall, answered: true })
      return undefined
    }
    if (!dmCall.outgoing || dmCall.answered) { stopDirectCallRingtone(); return undefined }
    playDirectCallRingtone()
    const timeout = window.setTimeout(() => { stopDirectCallRingtone(); useStore.getState().leaveDmCall() }, Math.max(0, RING_MS - (Date.now() - Number(dmCall.startedAt || Date.now()))))
    return () => window.clearTimeout(timeout)
  }, [dmCall, connected])
  useEffect(() => () => stopDirectCallRingtone(), [])

  // Hoparlör, mikrofon ve ses işleme ayarları bu aramaya da uygulanır
  useEffect(() => {
    const onOutput = event => { void dmEngine.setVoiceOutputDevice(event.detail || '') }
    window.addEventListener('duckie:voice-output', onOutput)
    return () => window.removeEventListener('duckie:voice-output', onOutput)
  }, [])
  const microphone = dmVoice.microphone
  useEffect(() => {
    const usesRnnoise = Boolean(microphone?.getAudioTracks?.()[0]?.__duckieRawTrack)
    const onPreferences = event => {
      const preferences = event.detail || getVoiceProcessingPreferences()
      if (microphone && (preferences.aiNoiseSuppression !== false) !== usesRnnoise) {
        dmEngine.replaceMicrophone().catch(failure => setError(failure?.message || 'Mikrofon yenilenemedi.'))
        return
      }
      void applyVoiceProcessing(microphone, preferences)
    }
    void applyVoiceProcessing(microphone, getVoiceProcessingPreferences())
    window.addEventListener('duckie:voice-processing', onPreferences)
    return () => window.removeEventListener('duckie:voice-processing', onPreferences)
  }, [microphone])
  useEffect(() => {
    const onInputChange = () => { if (dmVoice.joined) dmEngine.replaceMicrophone().then(ok => { if (ok) setError('') }).catch(failure => setError(failure?.message || 'Mikrofon değiştirilemedi.')) }
    window.addEventListener('duckie:voice-input', onInputChange)
    return () => window.removeEventListener('duckie:voice-input', onInputChange)
  }, [dmVoice.joined])

  // Masaüstünde yayın kaynağı Duckie'nin kendi seçicisinden seçilir
  useEffect(() => {
    if (!nativeCaptureAvailable()) return undefined
    dmEngine.setScreenCaptureProvider(options => new Promise(resolve => setPickerRequest({ ...options, resolve })))
    return () => dmEngine.setScreenCaptureProvider(null)
  }, [])

  const toggleMute = () => { const { muted } = useStore.getState().dmVoice; patchDmVoice({ muted: !muted }) }
  const toggleDeaf = () => { const { muted, deafened } = useStore.getState().dmVoice; patchDmVoice({ deafened: !deafened, muted: !deafened ? true : muted }) }
  const toggleCamera = async () => {
    const { cameraOn, cameraStream } = useStore.getState().dmVoice
    if (cameraOn) {
      await dmEngine.setCameraStream(null)
      cameraStream?.getTracks().forEach(track => track.stop())
      patchDmVoice({ cameraOn: false, cameraStream: null })
      return
    }
    try {
      let cameraId = ''
      try { cameraId = localStorage.getItem('cord-camera-device-id') || '' } catch {}
      const stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { ideal: cameraId } } : true })
      patchDmVoice({ cameraOn: true, cameraStream: stream })
      setError('')
      await dmEngine.setCameraStream(stream)
    } catch { setError('Kameraya erişim izni verilemedi.') }
  }
  const toggleStream = async () => {
    if (useStore.getState().dmVoice.streaming) {
      await dmEngine.stopScreenShare()
      patchDmVoice({ screenStream: null, streaming: false })
      return
    }
    try {
      setError('')
      dmEngine.setScreenShareQualityPreference(readStreamQuality(me?.id))
      const stream = await dmEngine.startScreenShare({ audio: true })
      if (!stream) return
      patchDmVoice({ screenStream: stream, streaming: true })
      stream.getVideoTracks()[0]?.addEventListener('ended', () => patchDmVoice({ screenStream: null, streaming: false }), { once: true })
    } catch (failure) { setError(failure?.message || 'Ekran paylaşımı başlatılamadı.') }
  }
  const actionsRef = useRef(null)
  actionsRef.current = { camera: toggleCamera, stream: toggleStream, mute: toggleMute, deaf: toggleDeaf }
  useEffect(() => {
    setDmActionHandlers(Object.fromEntries(['camera', 'stream', 'mute', 'deaf'].map(action => [action, (...args) => actionsRef.current?.[action]?.(...args)])))
    return () => setDmActionHandlers(null)
  }, [setDmActionHandlers])

  const picker = pickerRequest && <ScreenSharePicker request={pickerRequest} onDone={result => { pickerRequest.resolve(result); setPickerRequest(null) }} />
  const errorNotice = error && <div className={styles.mediaError} role="status"><span>{error}</span><button type="button" onClick={() => setError('')}>Kapat</button></div>
  // Arama kapandıktan sonra da sebebi (ör. katılınamadı) görünsün
  if (!dmCall) return picker || errorNotice ? <>{picker}{errorNotice && <div className={styles.bar}>{errorNotice}</div>}</> : null
  const peer = dmCall.peer || {}
  const peerName = peer.displayName || peer.username || 'Arkadaşın'
  const { muted, deafened, cameraOn, streaming } = dmVoice
  return (
    <div className={styles.bar}>
      <div className={styles.header}>
        <div className={styles.info}>
          <div className={`${styles.connected} ${!connected ? styles.connecting : ''}`}>
            <span className={styles.connectionIcon}><SignalIcon /></span>
            <span>{connected ? 'Direkt arama bağlı' : dmCall.outgoing && !dmCall.answered ? 'Çalıyor…' : 'Aramaya bağlanıyor…'}</span>
          </div>
          <button className={styles.channel} onClick={() => peer.id && navigate(`/dm/${encodeURIComponent(peer.id)}`)} title="Aramayı aç">{peerName} ile arama <span aria-hidden="true">↗</span></button>
          <ChannelE2eeLabel participants={dmVoice.participants} />
        </div>
        <button className={`${styles.btn} ${styles.leave}`} onClick={leaveDmCall} title="Aramayı bitir" aria-label="Aramayı bitir"><LeaveIcon /></button>
      </div>
      <div className={styles.controls}>
        <button className={`${styles.btn} ${cameraOn ? styles.on : ''}`} onClick={toggleCamera} title={cameraOn ? 'Kamerayı Kapat' : 'Kamerayı Aç'}><CameraIcon /></button>
        <button className={`${styles.btn} ${streaming ? styles.on : ''}`} onClick={toggleStream} title={streaming ? 'Yayını Durdur' : 'Yayın Başlat'}><StreamIcon /></button>
        <button className={`${styles.btn} ${muted ? styles.off : ''}`} onClick={toggleMute} title={muted ? 'Aramada mikrofonu aç' : 'Aramada mikrofonu kapat'}>{muted ? <MicOffIcon /> : <MicIcon />}</button>
        <button className={`${styles.btn} ${deafened ? styles.off : ''}`} onClick={toggleDeaf} title={deafened ? 'Aramada kulaklığı aç' : 'Aramada kulaklığı kapat'}>{deafened ? <HeadphoneOffIcon /> : <HeadphoneIcon />}</button>
      </div>
      {dmVoice.audioBlocked && <button type="button" className={styles.audioUnlock} onClick={() => patchDmVoice({ audioBlocked: false })}>Karşı tarafı duymak için tıkla</button>}
      {errorNotice}
      {picker}
    </div>
  )
}
