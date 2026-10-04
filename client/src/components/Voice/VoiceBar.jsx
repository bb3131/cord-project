import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import useStore from '../../store/useStore'
import Avatar from '../Avatar/Avatar'
import styles from './VoiceBar.module.css'

export default function VoiceBar() {
  const inVoiceChannel = useStore(s => s.inVoiceChannel)
  const me = useStore(s => s.me)
  const muted = useStore(s => s.muted)
  const deafened = useStore(s => s.deafened)
  const cameraOn = useStore(s => s.cameraOn)
  const streaming = useStore(s => s.streaming)
  const voiceParticipants = useStore(s => s.voiceParticipants)
  const voiceViewOpen = useStore(s => s.voiceViewOpen)
  const setVoiceViewOpen = useStore(s => s.setVoiceViewOpen)
  const cameraStream = useStore(s => s.cameraStream)
  const screenStream = useStore(s => s.screenStream)
  const mediaError = useStore(s => s.mediaError)
  const setCameraStream = useStore(s => s.setCameraStream)
  const setScreenStream = useStore(s => s.setScreenStream)
  const setMediaError = useStore(s => s.setMediaError)
  const setCameraOn = useStore(s => s.setCameraOn)
  const setStreaming = useStore(s => s.setStreaming)
  const setVoiceParticipants = useStore(s => s.setVoiceParticipants)
  const isSpeaking = useStore(s => s.isSpeaking)
  const setSpeaking = useStore(s => s.setSpeaking)
  const toggleMute = useStore(s => s.toggleMute)
  const toggleDeaf = useStore(s => s.toggleDeaf)
  const leaveVoice = useStore(s => s.leaveVoice)
  const openProfileModal = useStore(s => s.openProfileModal)
  const [microphoneStream, setMicrophoneStream] = useState(null)
  const [watchingParticipantId, setWatchingParticipantId] = useState(null)
  const [expandedWatch, setExpandedWatch] = useState(false)
  const socketRef = useRef(null)
  const peersRef = useRef(new Map())
  const peerUsersRef = useRef(new Map())
  const participantsRef = useRef([])
  const remoteStreamsRef = useRef(new Map())
  const pendingCandidatesRef = useRef(new Map())
  const microphoneRef = useRef(null)
  const cameraStreamRef = useRef(null)
  const screenStreamRef = useRef(null)

  useEffect(() => { cameraStreamRef.current = cameraStream }, [cameraStream])
  useEffect(() => { screenStreamRef.current = screenStream }, [screenStream])
  useEffect(() => {
    if (watchingParticipantId && !voiceParticipants.some(participant => participant.id === watchingParticipantId)) {
      setWatchingParticipantId(null)
      setExpandedWatch(false)
    }
  }, [voiceParticipants, watchingParticipantId])

  useEffect(() => {
    if (!inVoiceChannel || !me) {
      setMicrophoneStream(null)
      setVoiceParticipants([])
      return undefined
    }

    let active = true
    let microphone
    let ready = false
    const socketUrl = import.meta.env.VITE_SERVER_URL || `${window.location.protocol}//${window.location.hostname}:3001`
    const socket = io(socketUrl)
    socketRef.current = socket
    participantsRef.current = []

    const addLocalTracks = pc => {
      const streams = [microphoneRef.current, cameraStreamRef.current, screenStreamRef.current].filter(Boolean)
      streams.forEach(stream => stream.getTracks().forEach(track => {
        if (!pc.getSenders().some(sender => sender.track?.id === track.id)) pc.addTrack(track, stream)
      }))
    }

    const sendOffer = async (socketId, pc) => {
      if (pc.signalingState !== 'stable') return
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      socket.emit('voice:signal', { to: socketId, signal: { description: pc.localDescription } })
    }

    const createPeer = (socketId, user, initiator = false) => {
      const existing = peersRef.current.get(socketId)
      if (existing) return existing
      peerUsersRef.current.set(socketId, user)
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      })
      peersRef.current.set(socketId, pc)
      pc.onicecandidate = event => {
        if (event.candidate) socket.emit('voice:signal', { to: socketId, signal: { candidate: event.candidate } })
      }
      pc.ontrack = event => {
        let stream = remoteStreamsRef.current.get(socketId)
        if (!stream) {
          stream = new MediaStream()
          remoteStreamsRef.current.set(socketId, stream)
        }
        if (!stream.getTracks().some(track => track.id === event.track.id)) stream.addTrack(event.track)
        const participant = { id: socketId, user: peerUsersRef.current.get(socketId), stream }
        participantsRef.current = [...participantsRef.current.filter(item => item.id !== socketId), participant]
        setVoiceParticipants(participantsRef.current)
      }
      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
          pc.close()
          peersRef.current.delete(socketId)
          participantsRef.current = participantsRef.current.filter(item => item.id !== socketId)
          setVoiceParticipants(participantsRef.current)
        }
      }
      pc.onnegotiationneeded = () => {
        if (pc.signalingState === 'stable') sendOffer(socketId, pc).catch(() => {})
      }

      if (initiator) {
        addLocalTracks(pc)
        sendOffer(socketId, pc).catch(() => {})
      }
      return pc
    }

    const joinRoom = () => {
      if (!active || !ready) return
      socket.emit('voice:join', {
        serverId: inVoiceChannel.serverId,
        channelId: inVoiceChannel.channelId,
        user: me,
      })
    }

    socket.on('connect', joinRoom)
    socket.on('voice:peers', peers => peers.forEach(peer => createPeer(peer.socketId, peer.user, true)))
    socket.on('voice:peer-joined', ({ socketId, user }) => {
      peerUsersRef.current.set(socketId, user)
      participantsRef.current = [...participantsRef.current.filter(item => item.id !== socketId), { id: socketId, user, stream: null }]
      setVoiceParticipants(participantsRef.current)
    })
    socket.on('voice:peer-left', ({ socketId }) => {
      peersRef.current.get(socketId)?.close()
      peersRef.current.delete(socketId)
      peerUsersRef.current.delete(socketId)
      remoteStreamsRef.current.delete(socketId)
      participantsRef.current = participantsRef.current.filter(item => item.id !== socketId)
      setVoiceParticipants(participantsRef.current)
    })
    socket.on('voice:signal', async ({ from, user, signal }) => {
      try {
        let pc = peersRef.current.get(from)
        if (!pc) pc = createPeer(from, user)
        if (signal.description) {
          await pc.setRemoteDescription(signal.description)
          const pendingCandidates = pendingCandidatesRef.current.get(from) || []
          pendingCandidatesRef.current.delete(from)
          for (const candidate of pendingCandidates) await pc.addIceCandidate(candidate)
          if (signal.description.type === 'offer') {
            addLocalTracks(pc)
            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            socket.emit('voice:signal', { to: from, signal: { description: pc.localDescription } })
          }
        } else if (signal.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate)
          else pendingCandidatesRef.current.set(from, [...(pendingCandidatesRef.current.get(from) || []), signal.candidate])
        }
      } catch {}
    })

    const startAudio = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone unavailable')
        microphone = await navigator.mediaDevices.getUserMedia({ audio: true })
        if (!active) return microphone.getTracks().forEach(track => track.stop())
        microphoneRef.current = microphone
        setMicrophoneStream(microphone)
        setMediaError('')
      } catch {
        setMediaError('Mikrofona erişim izni verilemedi. Ses alabilir, ancak gönderemezsin.')
      }
      ready = true
      joinRoom()
    }

    startAudio()
    return () => {
      active = false
      socket.emit('voice:leave')
      socket.disconnect()
      peersRef.current.forEach(peer => peer.close())
      peersRef.current.clear()
      peerUsersRef.current.clear()
      remoteStreamsRef.current.clear()
      pendingCandidatesRef.current.clear()
      participantsRef.current = []
      microphone?.getTracks().forEach(track => track.stop())
      microphoneRef.current = null
      setMicrophoneStream(null)
      setVoiceParticipants([])
      socketRef.current = null
    }
  }, [inVoiceChannel?.serverId, inVoiceChannel?.channelId, me?.id, setMediaError, setVoiceParticipants])

  useEffect(() => {
    microphoneStream?.getAudioTracks().forEach(track => { track.enabled = !muted && !deafened })
  }, [microphoneStream, muted, deafened])

  useEffect(() => {
    if (!microphoneStream || muted || deafened) {
      setSpeaking(false)
      return
    }

    let stopped = false
    let audioContext
    let frameId

    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass) return

    audioContext = new AudioContextClass()
    const analyser = audioContext.createAnalyser()
    analyser.fftSize = 512
    audioContext.createMediaStreamSource(microphoneStream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)

    const detectSpeech = () => {
      if (stopped) return
      analyser.getByteTimeDomainData(samples)
      const energy = Math.sqrt(samples.reduce((sum, sample) => sum + (sample - 128) ** 2, 0) / samples.length) / 128
      setSpeaking(energy > 0.035)
      frameId = requestAnimationFrame(detectSpeech)
    }

    detectSpeech()
    return () => {
      stopped = true
      cancelAnimationFrame(frameId)
      audioContext?.close()
      setSpeaking(false)
    }
  }, [microphoneStream, muted, deafened, setSpeaking])

  useEffect(() => {
    peersRef.current.forEach(pc => {
      ;[cameraStream, screenStream].filter(Boolean).forEach(stream => stream.getTracks().forEach(track => {
        if (!pc.getSenders().some(sender => sender.track?.id === track.id)) pc.addTrack(track, stream)
      }))
    })
  }, [cameraStream, screenStream])

  const handleCameraToggle = async () => {
    if (cameraOn) {
      cameraStream?.getTracks().forEach(track => track.stop())
      setCameraStream(null)
      setCameraOn(false)
      return
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera capture is unavailable')
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      setCameraStream(stream)
      setCameraOn(true)
      setMediaError('')
    } catch {
      setMediaError('Kameraya erişim izni verilemedi.')
    }
  }

  const handleStreamToggle = async () => {
    if (streaming) {
      screenStream?.getTracks().forEach(track => track.stop())
      setScreenStream(null)
      setStreaming(false)
      return
    }
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen capture is unavailable')
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      setScreenStream(stream)
      setStreaming(true)
      setMediaError('')
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenStream(null)
        setStreaming(false)
      }, { once: true })
    } catch {
      setMediaError('Ekran paylaşımı başlatılamadı veya izin verilmedi.')
    }
  }

  if (!inVoiceChannel) return null

  return (
    <div className={styles.bar}>
      <div className={styles.header}>
        <div className={styles.info}>
          <div className={styles.connected}>
            <span className={styles.connectionIcon}><SignalIcon /></span>
            <span>Ses Bağlantısı Kuruldu</span>
          </div>
          <button className={styles.channel} onClick={() => setVoiceViewOpen(true)} title="Ses kanalını aç">{inVoiceChannel.channelName} <span aria-hidden="true">↗</span></button>
        </div>
        <button className={`${styles.btn} ${styles.leave}`} onClick={leaveVoice} title="Kanaldan Ayrıl">
          <LeaveIcon />
        </button>
      </div>

      {voiceParticipants.filter(participant => participant.user && participant.user.id !== me?.id).length > 0 && (
        <div className={styles.participants} aria-label="Ses kanalındaki diğer kişiler">
          {voiceParticipants.filter(participant => participant.user && participant.user.id !== me?.id).map(participant => (
            <button key={participant.id} type="button" className={styles.participantAvatar} title={participant.user.displayName || participant.user.username} aria-label={`${participant.user.displayName || participant.user.username} profilini aç`} onClick={() => openProfileModal(participant.user.id)}>
              <Avatar user={participant.user} size={28} />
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
          onClick={handleStreamToggle}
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
      {!voiceViewOpen && (screenStream || cameraStream) && (
        <video className={styles.preview} ref={element => {
          if (element) element.srcObject = screenStream || cameraStream
        }} autoPlay playsInline muted />
      )}
      {mediaError && <div className={styles.mediaError} role="status">{mediaError}</div>}
      {voiceParticipants.filter(participant => participant.stream).map(participant => (
        <audio key={participant.id} autoPlay ref={element => {
          if (element && element.srcObject !== participant.stream) {
            element.srcObject = participant.stream
            element.play().catch(() => {})
          }
        }} muted={deafened} />
      ))}
      {voiceViewOpen && <div className={styles.callOverlay} role="dialog" aria-label={`${inVoiceChannel.channelName} ses kanalı`}>
        <header className={styles.callHeader}>
          <div><strong>◖ {inVoiceChannel.channelName}</strong><small>Ses kanalına bağlısın</small></div>
          <div className={styles.callHeaderActions}><span>{voiceParticipants.length + 1} kişi</span><button onClick={() => setVoiceViewOpen(false)} title="Küçült">—</button></div>
        </header>
        <main className={styles.callStage}>
          <VoiceTile user={me} self speaking={isSpeaking} />
          {screenStream && <VoiceTile user={me} self stream={screenStream} label="Yayın önizlemen" watched />}
          {!screenStream && cameraStream && <VoiceTile user={me} self stream={cameraStream} label="Kamera önizlemen" watched />}
          {voiceParticipants.map(participant => <VoiceTile
            key={participant.id}
            user={participant.user}
            stream={participant.stream}
            speaking={participant.speaking}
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
          <button className={streaming ? styles.controlOn : ''} onClick={handleStreamToggle} title={streaming ? 'Yayını durdur' : 'Ekran paylaş'}><StreamIcon /><span>{streaming ? 'Yayını Durdur' : 'Ekran Paylaş'}</span></button>
          <button className={styles.leaveCall} onClick={leaveVoice} title="Ses kanalından ayrıl"><LeaveIcon /><span>Bağlantıyı Kes</span></button>
        </footer>
      </div>}
    </div>
  )
}

function VoiceTile({ user, stream, speaking, label, self = false, watched = false, expanded = false, onWatch, onResizeWatch, onStopWatch }) {
  const videoTrack = stream?.getVideoTracks().find(track => track.readyState === 'live')
  const showVideo = Boolean(videoTrack && (self || watched))
  return <div className={`${styles.callTile} ${showVideo ? styles.videoTile : ''} ${speaking ? styles.speaking : ''} ${expanded ? styles.watchExpanded : ''}`}>
    {showVideo ? <video className={styles.callVideo} ref={element => {
      if (element && element.srcObject !== stream) { element.srcObject = stream; element.play().catch(() => {}) }
    }} autoPlay playsInline muted /> : <div className={styles.callAvatar}><Avatar user={user || { username: 'Kullanıcı' }} size={92} showStatus /></div>}
    <div className={styles.callName}>{label || user?.displayName || user?.username || 'Bağlanıyor…'}</div>
    {speaking && <span className={styles.speakingLabel}>Konuşuyor</span>}
    {!self && videoTrack && !watched && <button className={styles.watchButton} onClick={onWatch}>▷ Yayını İzle</button>}
    {!self && videoTrack && watched && <div className={styles.watchControls}>
      <button onClick={onResizeWatch}>{expanded ? 'Küçült' : 'Büyüt'}</button>
      <button onClick={onStopWatch}>Yayından Çık</button>
    </div>}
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
