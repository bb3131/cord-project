import { appAlert, appConfirm, appPrompt } from '../../utils/appDialog'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import { createGuildInvite } from '../../utils/guildInvites'
import ChannelModal from '../Modals/ChannelModal'
import ServerTagIcon from '../ServerTagIcon'
import styles from './ServerContextMenu.module.css'

export default function ServerContextMenu() {
  const navigate = useNavigate()
  const { serverId: activeServerId } = useParams()
  const serverId = useStore(state => state.serverContextMenuId)
  const position = useStore(state => state.serverContextMenuPosition)
  const server = useStore(state => state.servers.find(item => item.id === serverId))
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const sendDirectMessage = useStore(state => state.sendDirectMessage)
  const close = useStore(state => state.closeServerContextMenu)
  const markMentionsRead = useStore(state => state.markMentionsRead)
  const openSettings = useStore(state => state.openServerSettings)
  const addChannel = useStore(state => state.addChannel)
  const updateServer = useStore(state => state.updateServer)
  const claimServerTag = useStore(state => state.claimServerTag)
  const leaveServer = useStore(state => state.leaveServer)
  const deleteServer = useStore(state => state.deleteServer)
  const [channelDialog, setChannelDialog] = useState(false)
  const [categoryDialog, setCategoryDialog] = useState(false)
  const [categoryName, setCategoryName] = useState('')
  const [inviteDialog, setInviteDialog] = useState(null)
  const [muted, setMuted] = useState(false)

  useEffect(() => {
    if (!serverId) return
    try { setMuted(localStorage.getItem(`cord-server-muted:${me?.id}:${serverId}`) === '1') } catch { setMuted(false) }
  }, [serverId, me?.id])
  useEffect(() => {
    const onKeyDown = event => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [close])

  if (!serverId || !server) return inviteDialog
    ? <InviteFriendsDialog invite={inviteDialog} friends={friends} sendDirectMessage={sendDirectMessage} onClose={() => setInviteDialog(null)} />
    : null
  const member = server.members?.find(item => item.id === me?.id)
  const permissions = (member?.roleIds || []).flatMap(id => server.roles?.find(role => role.id === id)?.permissions || [])
  const canManageServer = me?.id === server.ownerId || permissions.some(permission => ['manageServer', 'administrator'].includes(permission))
  const canManageChannels = canManageServer || permissions.includes('manageChannels')
  const left = Math.max(8, Math.min(position?.x ?? 90, window.innerWidth - 254))
  const top = Math.max(8, Math.min(position?.y ?? 90, window.innerHeight - 410))

  const copyInvite = async () => {
    const code = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 12) || `${Date.now()}`
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me?.username }
    const nextServer = { ...server, invites: [...(server.invites || []), invite] }
    const registered = await createGuildInvite(nextServer, code)
    if (!registered.ok) { setInviteDialog({ serverName: server.name, error: registered.error || 'Davet bağlantısı oluşturulamadı.' }); close(); return }
    updateServer(server.id, { invites: nextServer.invites }, 'Davet bağlantısı oluşturuldu')
    setInviteDialog({ serverName: server.name, url: registered.url })
    close()
  }

  const removeFromServer = async () => {
    close()
    if (!await appConfirm(`${server.name} sunucusundan ayrılmak istiyor musun?`)) return
    const result = await leaveServer(server.id)
    if (!result?.ok) void appAlert(result?.message || 'Sunucudan ayrılınamadı.')
    else if (activeServerId === server.id) navigate('/friends')
  }

  const removeServer = async () => {
    close()
    if (!await appConfirm(`“${server.name}” sunucusu kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`)) return
    const result = await deleteServer(server.id)
    if (!result?.ok) void appAlert(result?.message || 'Sunucu silinemedi.')
    else if (activeServerId === server.id) navigate('/friends')
  }

  return <div className={styles.backdrop} onMouseDown={close}>
    <div className={styles.menu} style={{ left, top }} role="menu" aria-label={`${server.name} sunucu menüsü`} onMouseDown={event => event.stopPropagation()}>
      <div className={styles.title}>{server.name}</div>
      <button role="menuitem" onClick={() => { for (const channel of server.channels || []) if (channel.type === 'text') markMentionsRead(`channel:${channel.id}`); close() }}>✓ <span>Okunmuş Olarak İşaretle</span></button>
      <div className={styles.divider} />
      <button role="menuitem" onClick={copyInvite}>↗ <span>Sunucuya Davet Et</span></button>
      <div className={styles.divider} />
      <button role="menuitem" onClick={() => { const next = !muted; setMuted(next); try { localStorage.setItem(`cord-server-muted:${me?.id}:${server.id}`, next ? '1' : '0') } catch {}; close() }}>◖ <span>{muted ? 'Sunucu Susturmasını Kaldır' : 'Sunucuyu Sustur'}</span></button>
      {canManageServer && <button role="menuitem" onClick={() => { openSettings(server.id); close() }}><SettingsGlyph /> <span>Sunucu Ayarları</span></button>}
      {canManageChannels && <>
        <div className={styles.divider} />
        <button role="menuitem" onClick={() => setChannelDialog(true)}># <span>Kanal Oluştur</span></button>
        <button role="menuitem" onClick={() => { setCategoryName(''); setCategoryDialog(true) }}>▤ <span>Kategori Oluştur</span></button>
      </>}
      {server.tag?.enabled && <button role="menuitem" onClick={() => { claimServerTag(server.id, !server.memberTags?.[me?.id]); close() }}>{server.memberTags?.[me?.id] ? '✓' : <ServerTagIcon icon={server.tag.icon} size={16} />} <span>{server.memberTags?.[me?.id] ? 'Etiketi Bırak' : server.tag.text || 'Sunucu Etiketini Al'}</span></button>}
      <div className={styles.divider} />
      {canManageServer ? <button role="menuitem" className={styles.danger} onClick={removeServer}>⌫ <span>Sunucuyu Sil</span></button> : <button role="menuitem" className={styles.danger} onClick={removeFromServer}>↪ <span>Sunucudan Ayrıl</span></button>}
    </div>
    {channelDialog && <ChannelModal mode="create" type="text" onClose={() => setChannelDialog(false)} onCreate={async details => { const channel = await addChannel(server.id, details); setChannelDialog(false); close(); if (channel?.type === 'text') navigate(`/servers/${server.id}/channels/${channel.id}`) }} />}
    {categoryDialog && <form className={styles.categoryBackdrop} onMouseDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) setCategoryDialog(false) }} onSubmit={event => { event.preventDefault(); const name = categoryName.trim(); if (!name) return; updateServer(server.id, { categories: [...(server.categories || []), { id: globalThis.crypto?.randomUUID?.() || `${Date.now()}`, name, position: (server.categories || []).length }] }, 'Sunucu kategorisi oluşturuldu'); setCategoryDialog(false); close() }}><section className={styles.categoryDialog} role="dialog" aria-modal="true" aria-label="Kategori oluştur"><h2>Kategori oluştur</h2><label>Kategori adı<input autoFocus maxLength={40} value={categoryName} onChange={event => setCategoryName(event.target.value)} /></label><footer><button type="button" onClick={() => setCategoryDialog(false)}>Vazgeç</button><button type="submit" disabled={!categoryName.trim()}>Oluştur</button></footer></section></form>}
    {inviteDialog && <InviteFriendsDialog invite={inviteDialog} friends={friends} sendDirectMessage={sendDirectMessage} onClose={() => setInviteDialog(null)} />}
  </div>
}


function InviteFriendsDialog({ invite, friends, sendDirectMessage, onClose }) {
  const [selected, setSelected] = useState([])
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState(invite.error || '')
  const toggle = id => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  const send = async () => {
    if (!selected.length || !invite.url) return
    setSending(true)
    const text = `${invite.serverName} sunucusuna davetlisin: ${invite.url}`
    const results = await Promise.all(selected.map(id => sendDirectMessage(id, text)))
    const failed = results.find(result => !result?.ok)
    setSending(false)
    if (failed) { setMessage(failed.message || 'Davet mesajı gönderilemedi.'); return }
    setMessage('Davet bağlantısı seçilen arkadaşlarına gönderildi.')
    window.setTimeout(onClose, 900)
  }
  return <div className={styles.inviteBackdrop} onMouseDown={onClose}>
    <section className={styles.inviteDialog} role="dialog" aria-modal="true" aria-label="Arkadaşlarını sunucuya davet et" onMouseDown={event => event.stopPropagation()}>
      <header><div><small>SUNUCU DAVETİ</small><h2>{invite.serverName} sunucusuna davet et</h2></div><button type="button" onClick={onClose} aria-label="Kapat">×</button></header>
      {invite.url && <label className={styles.inviteUrl}>Davet bağlantısı<input readOnly value={invite.url} onFocus={event => event.currentTarget.select()} /></label>}
      {invite.error ? <p className={styles.inviteMessage}>{invite.error}</p> : <div className={styles.inviteFriends}>{friends.length ? friends.map(friend => <label key={friend.id}><input type="checkbox" checked={selected.includes(friend.id)} onChange={() => toggle(friend.id)} /><span className={styles.inviteAvatar}>{(friend.displayName || friend.username || '?').slice(0, 1).toUpperCase()}</span><span><strong>{friend.displayName || friend.username}</strong><small>@{friend.username}</small></span></label>) : <p>Henüz davet edebileceğin bir arkadaşın yok.</p>}</div>}
      {message && <p className={styles.inviteMessage} role="status">{message}</p>}
      <footer><button type="button" onClick={onClose}>Kapat</button><button type="button" className={styles.inviteSend} disabled={sending || !selected.length || !invite.url} onClick={send}>{sending ? 'Gönderiliyor…' : 'Davet gönder'}</button></footer>
    </section>
  </div>
}

function SettingsGlyph() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 1.2 2.9 1.7 1.7 0 0 0-2.4 2.4 1.7 1.7 0 0 0-2.9-1.2 1.7 1.7 0 0 0-3.4 0 1.7 1.7 0 0 0-2.9 1.2 1.7 1.7 0 0 0-2.4-2.4A1.7 1.7 0 0 0 7.8 15a1.7 1.7 0 0 0 0-3.4 1.7 1.7 0 0 0-1.2-2.9 1.7 1.7 0 0 0 2.4-2.4 1.7 1.7 0 0 0 2.9 1.2 1.7 1.7 0 0 0 3.4 0 1.7 1.7 0 0 0 2.9-1.2 1.7 1.7 0 0 0 2.4 2.4 1.7 1.7 0 0 0-1.2 2.9 1.7 1.7 0 0 0 0 3.4Z"/></svg> }
