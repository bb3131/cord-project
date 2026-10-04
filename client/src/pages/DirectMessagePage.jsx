import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Avatar from '../components/Avatar/Avatar'
import useStore from '../store/useStore'
import { requestDirectCall } from '../components/Voice/DirectCallListener'
import styles from './DirectMessagePage.module.css'

export default function DirectMessagePage() {
  const { friendId } = useParams()
  const [input, setInput] = useState('')
  const [notice, setNotice] = useState('')
  const bottomRef = useRef(null)
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const conversation = useStore(state => state.directMessages[friendId])
  const messages = conversation?.messages || []
  const friend = useMemo(() => conversation?.user || friends.find(item => item.id === friendId), [conversation?.user, friendId, friends])
  const loadDirectMessages = useStore(state => state.loadDirectMessages)
  const sendDirectMessage = useStore(state => state.sendDirectMessage)
  const openProfileModal = useStore(state => state.openProfileModal)
  const joinVoice = useStore(state => state.joinVoice)
  const setVoiceViewOpen = useStore(state => state.setVoiceViewOpen)

  useEffect(() => {
    if (friend) useStore.getState().openDirectMessage(friend)
    loadDirectMessages(friendId)
    const timer = window.setInterval(() => loadDirectMessages(friendId), 2500)
    return () => window.clearInterval(timer)
  }, [friend, friendId, loadDirectMessages])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length])

  const submit = async event => {
    event.preventDefault()
    const result = await sendDirectMessage(friendId, input)
    if (!result.ok) { setNotice(result.message); return }
    setInput('')
    setNotice('')
  }

  const startCall = () => {
    if (!me?.id || !friend?.id) return
    const pairId = [me.id, friend.id].sort().join('-')
    const call = { serverId: 'dm', channelId: pairId, channelName: `${friend.displayName || friend.username} ile arama`, caller: me }
    requestDirectCall({ toUserId: friend.id, call })
    joinVoice(call.channelId, call.channelName, call.serverId)
    setVoiceViewOpen(true)
  }

  if (!friend) return <section className={styles.page}><div className={styles.missing}>Bu direkt mesaj bulunamadı. Arkadaşlar bölümünden bir arkadaş seç.</div></section>

  return <section className={styles.page}>
    <header className={styles.header}>
      <Avatar user={friend} size={34} showStatus />
      <div><strong>{friend.displayName || friend.username}</strong><span>@{friend.username}</span></div>
      <button className={styles.callButton} type="button" title={`${friend.displayName || friend.username} kullanıcısını ara`} aria-label={`${friend.displayName || friend.username} kullanıcısını ara`} onClick={startCall}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.56 3.57.56.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.24.19 2.45.56 3.57a1 1 0 0 1-.25 1.02l-2.19 2.2z"/></svg>
      </button>
    </header>
    <div className={styles.contentArea}>
    <div className={styles.conversation}>
    <main className={styles.messages}>
      {messages.map((message, index) => {
        const mine = message.author?.id === me?.id
        const author = message.author?.id === me?.id ? me : message.author?.id === friend.id ? friend : (message.author || me)
        const previous = messages[index - 1]
        const gap = previous ? new Date(message.timestamp).getTime() - new Date(previous.timestamp).getTime() : Infinity
        const grouped = Boolean(previous && previous.author?.id === message.author?.id && gap >= 0 && gap < 60 * 60 * 1000)
        return <article key={message.id} className={`${styles.message} ${grouped ? styles.grouped : ''} ${mine ? styles.mine : ''}`}>
          {grouped ? <time className={styles.groupTime}>{new Date(message.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</time> : <Avatar user={{ ...author, ...message.author, avatar: message.author?.avatar || author?.avatar, avatarMediaKey: message.author?.avatarMediaKey || author?.avatarMediaKey, avatarMediaType: message.author?.avatarMediaType || author?.avatarMediaType }} size={34} />}
          <div className={styles.messageBody}>
            {!grouped && <div className={styles.meta}><strong>{message.author?.displayName || message.author?.username || (mine ? me?.displayName : friend.displayName) || 'Kullanıcı'}</strong><time>{new Date(message.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</time></div>}
            <p>{message.content}</p>
          </div>
        </article>
      })}
      <div ref={bottomRef} />
    </main>
    {notice && <div className={styles.notice} role="status">{notice}</div>}
    <form className={styles.composer} onSubmit={submit}>
      <input value={input} onChange={event => setInput(event.target.value)} placeholder={`${friend.displayName || friend.username} kullanıcısına mesaj gönder`} aria-label="Direkt mesaj" />
      <button type="submit" disabled={!input.trim()} aria-label="Mesaj gönder">➤</button>
    </form>
    </div>
    <aside className={styles.profile}>
      <div className={styles.profileBanner} style={{ background: friend.banner ? `center / cover url(${friend.banner})` : friend.bannerColor || 'var(--panel-raised)' }} />
      <Avatar user={friend} size={78} showStatus />
      <h2>{friend.displayName || friend.username}</h2>
      <p className={styles.profileUsername}>@{friend.username}</p>
      {friend.customStatus && <p className={styles.profileStatus}>{friend.customStatus}</p>}
      <div className={styles.profileDivider} />
      <h3>HAKKINDA</h3>
      <p className={styles.profileBio}>{friend.bio || 'Henüz bir hakkında bilgisi yok.'}</p>
      <div className={styles.profileDivider} />
      <h3>CORD ÜYELİĞİ</h3>
      <p className={styles.profileBio}>{friend.createdAt ? new Date(friend.createdAt).toLocaleDateString('tr-TR', { year: 'numeric', month: 'long' }) : 'Üyelik tarihi paylaşılmamış'}</p>
      <button className={styles.viewProfile} onClick={() => openProfileModal(friend.id)}>Profilin Tamamını Görüntüle</button>
    </aside>
    </div>
  </section>
}
