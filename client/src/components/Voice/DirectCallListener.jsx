import { useEffect } from 'react'
import { io } from 'socket.io-client'
import Avatar from '../Avatar/Avatar'
import useStore from '../../store/useStore'
import styles from './DirectCallListener.module.css'

let dmSocket = null

export function requestDirectCall({ toUserId, call }) {
  if (!dmSocket) return false
  dmSocket.emit('dm:call', { toUserId, call })
  return true
}

export default function DirectCallListener() {
  const me = useStore(state => state.me)
  const incomingCall = useStore(state => state.incomingDmCall)
  const setIncomingCall = useStore(state => state.setIncomingDmCall)
  const joinVoice = useStore(state => state.joinVoice)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)

  useEffect(() => {
    if (!me?.id) return undefined
    const socketUrl = import.meta.env.VITE_SERVER_URL || `${window.location.protocol}//${window.location.hostname}:3001`
    const socket = io(socketUrl)
    dmSocket = socket
    const register = () => socket.emit('dm:register', me)
    socket.on('connect', register)
    socket.on('dm:incoming-call', call => setIncomingCall(call))
    return () => {
      socket.disconnect()
      if (dmSocket === socket) dmSocket = null
    }
  }, [me?.id, setIncomingCall])

  if (!incomingCall) return null
  const caller = incomingCall.caller || { username: 'Bir arkadaşın' }
  const accept = () => {
    joinVoice(incomingCall.channelId, incomingCall.channelName || 'Direkt arama', incomingCall.serverId)
    setVoiceViewOpen(true)
    setIncomingCall(null)
  }
  return <div className={styles.notice} role="dialog" aria-label="Gelen arama">
    <Avatar user={caller} size={42} showStatus />
    <div className={styles.text}><strong>{caller.displayName || caller.username}</strong><span>seni arıyor</span></div>
    <button className={styles.decline} onClick={() => setIncomingCall(null)}>Reddet</button>
    <button className={styles.accept} onClick={accept}>Katıl</button>
  </div>
}
