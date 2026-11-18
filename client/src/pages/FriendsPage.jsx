import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar/Avatar'
import useStore from '../store/useStore'
import styles from './FriendsPage.module.css'

const TABS = [
  { id: 'online', label: 'Çevrimiçi' },
  { id: 'all', label: 'Tümü' },
  { id: 'add', label: 'Arkadaş Ekle' },
  { id: 'requests', label: 'Mesaj İstekleri' },
]

export default function FriendsPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('online')
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const friends = useStore(state => state.friends)
  const me = useStore(state => state.me)
  const pendingIn = useStore(state => state.pendingIn)
  const pendingOut = useStore(state => state.pendingOut)
  const pendingDmRequests = useStore(state => state.pendingDmRequests)
  const send = useStore(state => state.sendFriendRequest)
  const loadRelationships = useStore(state => state.loadRelationships)
  const loadDirectMessageRequests = useStore(state => state.loadDirectMessageRequests)
  const decideDirectMessageRequest = useStore(state => state.decideDirectMessageRequest)
  const accept = useStore(state => state.acceptFriend)
  const decline = useStore(state => state.declineFriend)
  const cancelRequest = useStore(state => state.cancelFriendRequest)
  const removeFriend = useStore(state => state.removeFriend)
  useEffect(() => {
    loadRelationships()
    loadDirectMessageRequests()
    return undefined
  }, [loadRelationships, loadDirectMessageRequests])
  const onlineFriends = useMemo(() => friends.filter(friend => !['offline', 'invisible'].includes(friend.status)), [friends])
  const visibleFriends = useMemo(() => (tab === 'online' ? onlineFriends : friends).filter(friend => {
    const query = search.trim().toLocaleLowerCase('tr-TR')
    return !query || `${friend.displayName || ''} ${friend.username || ''}`.toLocaleLowerCase('tr-TR').includes(query)
  }), [friends, onlineFriends, search, tab])

  const submit = async event => {
    event.preventDefault()
    const result = await send(name)
    setNotice(result.msg)
    if (result.ok) setName('')
  }

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div className={styles.heading}><span aria-hidden="true">•</span><h1>Arkadaşlar</h1></div>
        <nav className={styles.tabs} aria-label="Arkadaşlar">
          {TABS.map(item => <button key={item.id} type="button" className={`${styles.tab} ${tab === item.id ? styles.activeTab : ''} ${item.id === 'add' ? styles.addTab : ''}`} onClick={() => { setTab(item.id); setNotice('') }}>{item.label}{item.id === 'requests' && pendingDmRequests.length > 0 ? ` · ${pendingDmRequests.length}` : ''}</button>)}
        </nav>
      </header>

      <main className={styles.content}>
        {tab === 'requests' ? <>
          <h2>MESAJ İSTEKLERİ — {pendingDmRequests.length}</h2>
          <p>Tanımadığın kullanıcılardan gelen ilk mesajları burada inceleyebilirsin.</p>
          {pendingDmRequests.length ? <section className={styles.requests}>
            {pendingDmRequests.map(request => <div className={styles.dmRequest} key={request.id}>
              <FriendRow friend={request.sender} subtitle={new Date(request.createdAt).toLocaleString('tr-TR')} />
              <p className={styles.dmRequestBody}>{request.body}</p>
              <div className={styles.dmRequestActions}>
                <button type="button" onClick={async () => {
                  const result = await decideDirectMessageRequest(request.id, 'accept')
                  if (!result.ok) { setNotice(result.message); return }
                  useStore.getState().openDirectMessage(request.sender)
                  await useStore.getState().loadDirectMessages(request.sender.id)
                  navigate(`/dm/${encodeURIComponent(request.sender.id)}`)
                }}>Kabul Et</button>
                <button type="button" className={styles.secondary} onClick={async () => {
                  const result = await decideDirectMessageRequest(request.id, 'decline')
                  setNotice(result.ok ? 'Mesaj isteği reddedildi.' : result.message)
                }}>Reddet</button>
              </div>
            </div>)}
          </section> : <div className={styles.empty}>Bekleyen mesaj isteğin yok.</div>}
          {notice && <p className={styles.notice} role="status">{notice}</p>}
        </> : tab === 'add' ? <>
          <h2>ARKADAŞ EKLE</h2>
          <p>Kullanıcı adını yazarak arkadaşlık isteği gönder.</p>
          <form className={styles.addForm} onSubmit={submit}>
            <input value={name} onChange={event => setName(event.target.value)} placeholder="Kullanıcı adı" aria-label="Arkadaş eklenecek kullanıcı adı" />
            <button type="submit">Arkadaşlık İsteği Gönder</button>
          </form>
          {notice && <p className={styles.notice} role="status">{notice}</p>}
          {pendingIn.length > 0 && <section className={styles.requests}>
            <h2>GELEN İSTEKLER — {pendingIn.length}</h2>
            {pendingIn.map(friend => <FriendRow key={friend.id} friend={friend} actions={<><button onClick={async () => { const result = await accept(friend.id); setNotice(result?.ok ? `${result.user?.displayName || result.user?.username || friend.displayName || friend.username} artık arkadaşın.` : result?.message || 'İstek kabul edilemedi.') }}>Kabul Et</button><button className={styles.secondary} onClick={() => decline(friend.id)}>Reddet</button></>} />)}
          </section>}
          {pendingOut.length > 0 && <section className={styles.requests}>
            <h2>GÖNDERİLEN İSTEKLER — {pendingOut.length}</h2>
            {pendingOut.map(friend => <FriendRow key={friend.id} friend={friend} subtitle="Bekliyor" actions={<button type="button" className={styles.cancelRequest} title="İsteği iptal et" aria-label={`${friend.displayName || friend.username} isteğini iptal et`} onClick={async () => { const result = await cancelRequest(friend.id); setNotice(result.ok ? 'Arkadaşlık isteği iptal edildi.' : result.message) }}>×</button>} />)}
          </section>}
        </> : <>
          <label className={styles.search}><span aria-hidden="true">⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ara" aria-label="Arkadaşlarda ara" /></label>
          <h2>{tab === 'online' ? `ÇEVRİM İÇİ — ${visibleFriends.length}` : `TÜM ARKADAŞLAR — ${visibleFriends.length}`}</h2>
          {visibleFriends.length ? <>
            <div className={styles.friendList}>
              {visibleFriends.map(friend => <FriendRow key={friend.id} friend={friend} onClick={() => {
                useStore.getState().openDirectMessage(friend)
                navigate(`/dm/${encodeURIComponent(friend.id)}`)
              }} subtitle={friend.customStatus || statusLabel(friend.status)} onRemove={() => removeFriend(friend.id)} />)}
            </div>
          </> : <div className={styles.empty}>{tab === 'online' ? 'Şu anda çevrimiçi arkadaşın yok.' : 'Henüz arkadaşın yok.'}</div>}
        </>}
      </main>
    </section>
  )
}

function FriendRow({ friend, subtitle, actions, onClick, onRemove }) {
  const [menuOpen, setMenuOpen] = useState(false)
  return <div className={`${styles.friendRow} ${onClick ? styles.clickableFriend : ''}`} onClick={onClick} onKeyDown={event => {
    if (event.target === event.currentTarget && onClick && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onClick() }
  }} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>
    <Avatar user={friend} size={34} showStatus />
    <div className={styles.friendIdentity}>
      <strong>{friend.displayName || friend.username}</strong>
      <span>{subtitle || `@${friend.username}`}</span>
    </div>
    {actions && <div className={styles.rowActions}>{actions}</div>}
    {onRemove && <div className={styles.rowActions}>
      <button className={styles.iconAction} title="Diğer seçenekler" aria-haspopup="menu" aria-expanded={menuOpen} onClick={event => { event.stopPropagation(); setMenuOpen(value => !value) }}>⋮</button>
      {menuOpen && <div className={styles.friendMenu} role="menu" onClick={event => event.stopPropagation()}>
        <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onClick?.() }}>Mesaj Gönder</button>
        <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onRemove() }}>Arkadaşlığı Kaldır</button>
      </div>}
    </div>}
  </div>
}

function statusLabel(status) {
  if (status === 'idle') return 'Boşta'
  if (status === 'dnd') return 'Rahatsız Etmeyin'
  if (status === 'invisible') return 'Çevrimdışı'
  return 'Çevrimiçi'
}
