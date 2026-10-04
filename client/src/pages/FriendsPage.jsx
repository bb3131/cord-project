import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Avatar from '../components/Avatar/Avatar'
import useStore from '../store/useStore'
import styles from './FriendsPage.module.css'

const TABS = [
  { id: 'online', label: 'Çevrimiçi' },
  { id: 'all', label: 'Tümü' },
  { id: 'add', label: 'Arkadaş Ekle' },
]

export default function FriendsPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('online')
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const friends = useStore(state => state.friends)
  const pendingIn = useStore(state => state.pendingIn)
  const pendingOut = useStore(state => state.pendingOut)
  const send = useStore(state => state.sendFriendRequest)
  const loadRelationships = useStore(state => state.loadRelationships)
  const accept = useStore(state => state.acceptFriend)
  const decline = useStore(state => state.declineFriend)
  const removeFriend = useStore(state => state.removeFriend)
  useEffect(() => {
    loadRelationships()
    const timer = window.setInterval(loadRelationships, 5000)
    return () => window.clearInterval(timer)
  }, [loadRelationships])
  const onlineFriends = useMemo(() => friends.filter(friend => (friend.status || 'online') === 'online'), [friends])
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
        <div className={styles.heading}><span aria-hidden="true">♟</span><h1>Arkadaşlar</h1></div>
        <nav className={styles.tabs} aria-label="Arkadaşlar">
          {TABS.map(item => <button key={item.id} type="button" className={`${styles.tab} ${tab === item.id ? styles.activeTab : ''} ${item.id === 'add' ? styles.addTab : ''}`} onClick={() => { setTab(item.id); setNotice('') }}>{item.label}</button>)}
        </nav>
      </header>

      <main className={styles.content}>
        {tab === 'add' ? <>
          <h2>ARKADAŞ EKLE</h2>
          <p>Kullanıcı adını yazarak arkadaşlık isteği gönder.</p>
          <form className={styles.addForm} onSubmit={submit}>
            <input value={name} onChange={event => setName(event.target.value)} placeholder="Kullanıcı adı" aria-label="Arkadaş eklenecek kullanıcı adı" />
            <button type="submit">Arkadaşlık İsteği Gönder</button>
          </form>
          {notice && <p className={styles.notice} role="status">{notice}</p>}
          {pendingIn.length > 0 && <section className={styles.requests}>
            <h2>GELEN İSTEKLER — {pendingIn.length}</h2>
            {pendingIn.map(friend => <FriendRow key={friend.id} friend={friend} actions={<><button onClick={() => accept(friend.id)}>Kabul Et</button><button className={styles.secondary} onClick={() => decline(friend.id)}>Reddet</button></>} />)}
          </section>}
          {pendingOut.length > 0 && <section className={styles.requests}>
            <h2>GÖNDERİLEN İSTEKLER — {pendingOut.length}</h2>
            {pendingOut.map(friend => <FriendRow key={friend.id} friend={friend} subtitle="Bekliyor" />)}
          </section>}
        </> : <>
          <label className={styles.search}><span aria-hidden="true">⌕</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ara" aria-label="Arkadaşlarda ara" /></label>
          <h2>{tab === 'online' ? `ÇEVRİM İÇİ — ${visibleFriends.length}` : `TÜM ARKADAŞLAR — ${visibleFriends.length}`}</h2>
          {visibleFriends.length ? <div className={styles.friendList}>
            {visibleFriends.map(friend => <FriendRow key={friend.id} friend={friend} onClick={() => {
              useStore.getState().openDirectMessage(friend)
              navigate(`/dm/${encodeURIComponent(friend.id)}`)
            }} subtitle={friend.customStatus || statusLabel(friend.status)} onRemove={() => removeFriend(friend.id)} />)}
          </div> : <div className={styles.empty}>{tab === 'online' ? 'Şu anda çevrimiçi arkadaşın yok.' : 'Henüz arkadaşın yok.'}</div>}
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
