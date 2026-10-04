import { useState, useRef, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import useStore from '../store/useStore'
import Avatar from '../components/Avatar/Avatar'
import ServerTagIcon from '../components/ServerTagIcon'
import ServerOwnerCrown from '../components/ServerOwnerCrown'
import ServerInviteEmbed from '../components/ServerInviteEmbed'
import { createGuildInvite } from '../utils/guildInvites'
import { IconChannel, IconSearch, IconBell, IconPin, IconMembers, IconSend, IconPlus } from '../components/Icons'
import styles from './ServerPage.module.css'

export default function ServerPage() {
  const { serverId, channelId } = useParams()
  const [input, setInput] = useState('')
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [messageMenu, setMessageMenu] = useState(null)
  const [reactionPicker, setReactionPicker] = useState(false)
  const [forwardPicker, setForwardPicker] = useState(false)
  const [editingMessage, setEditingMessage] = useState(null)
  const [editText, setEditText] = useState('')
  const [replyTarget, setReplyTarget] = useState(null)
  const [memberMenu, setMemberMenu] = useState(null)
  const [memberRoleMenu, setMemberRoleMenu] = useState(false)
  const [timeoutMenu, setTimeoutMenu] = useState(false)
  const bottomRef = useRef(null)
  const fileRef = useRef(null)
  const inputRef = useRef(null)

  const servers = useStore(s => s.servers)
  const messages = useStore(s => s.messages)
  const sendMessage = useStore(s => s.sendMessage)
  const editMessage = useStore(s => s.editMessage)
  const deleteMessage = useStore(s => s.deleteMessage)
  const toggleMessagePin = useStore(s => s.toggleMessagePin)
  const toggleMessageReaction = useStore(s => s.toggleMessageReaction)
  const forwardMessage = useStore(s => s.forwardMessage)
  const me = useStore(s => s.me)
  const friends = useStore(s => s.friends)
  const openProfileModal = useStore(s => s.openProfileModal)
  const voiceParticipants = useStore(s => s.voiceParticipants)
  const setMemberRole = useStore(s => s.setMemberRole)
  const timeoutServerMember = useStore(s => s.timeoutServerMember)
  const kickServerMember = useStore(s => s.kickServerMember)
  const banServerMember = useStore(s => s.banServerMember)
  const blockUser = useStore(s => s.blockUser)
  const sendFriendRequest = useStore(s => s.sendFriendRequest)
  const updateServer = useStore(s => s.updateServer)

  const server = servers.find(s => s.id === serverId)
  const channel = server?.channels.find(c => c.id === channelId)
  const channelMessages = messages[channelId] || []
  const onlineMembers = [...server?.members || [], ...voiceParticipants.map(participant => participant.user).filter(Boolean)]
    .filter((member, index, members) => members.findIndex(item => item.id === member.id) === index)
  const contextMember = server?.members?.find(member => member.id === memberMenu?.member?.id) || memberMenu?.member
  const currentServerMember = server?.members?.find(member => member.id === me?.id)
  const currentPermissions = (currentServerMember?.roleIds || []).flatMap(id => server?.roles?.find(role => role.id === id)?.permissions || [])
  const isServerOwner = me?.id === server?.ownerId
  const canManageRoles = isServerOwner || currentPermissions.some(permission => ['manageRoles', 'manageServer', 'administrator'].includes(permission))
  const canTimeout = isServerOwner || currentPermissions.some(permission => ['moderateMembers', 'manageServer', 'administrator'].includes(permission))
  const canKick = isServerOwner || currentPermissions.some(permission => ['kickMembers', 'manageServer', 'administrator'].includes(permission))
  const canBan = isServerOwner || currentPermissions.some(permission => ['banMembers', 'manageServer', 'administrator'].includes(permission))

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [channelMessages.length])

  const handleSend = () => {
    if (!input.trim() && files.length === 0) return
    const attachments = files.map(f => ({
      name: f.name,
      size: f.size,
      type: f.type,
      url: URL.createObjectURL(f),
    }))
    sendMessage(channelId, input, attachments, replyTarget ? { id: replyTarget.id, author: replyTarget.author.displayName || replyTarget.author.username, content: replyTarget.content } : null)
    setInput('')
    setFiles([])
    setReplyTarget(null)
  }

  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files)
    setFiles(prev => [...prev, ...selected])
    e.target.value = ''
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const dropped = Array.from(e.dataTransfer.files)
    setFiles(prev => [...prev, ...dropped])
  }

  const removeFile = (i) => setFiles(prev => prev.filter((_, idx) => idx !== i))

  const openMessageMenu = (event, message) => {
    event.preventDefault()
    setReactionPicker(false)
    setForwardPicker(false)
    setMessageMenu({
      x: Math.min(event.clientX, window.innerWidth - 252),
      y: Math.min(event.clientY, window.innerHeight - 410),
      message,
    })
  }

  const openMemberMenu = (event, member) => {
    event.preventDefault()
    event.stopPropagation()
    setMemberRoleMenu(false)
    setTimeoutMenu(false)
    setMemberMenu({
      member,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 324)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 590)),
    })
  }

  const closeMemberMenu = () => { setMemberMenu(null); setMemberRoleMenu(false); setTimeoutMenu(false) }

  const copyServerInvite = async () => {
    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    const invite = { code, createdAt: Date.now(), expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, maxUses: null, uses: 0, createdBy: me?.username }
    const updated = { ...server, invites: [...(server.invites || []), invite] }
    const result = await createGuildInvite(updated, code)
    if (!result.ok) { closeMemberMenu(); return }
    updateServer(server.id, { invites: updated.invites }, 'Davet bağlantısı oluşturuldu')
    try { await navigator.clipboard.writeText(result.url) } catch { window.prompt('Sunucu davet bağlantısı', result.url) }
    closeMemberMenu()
  }

  const reactToMessage = (message, emoji) => {
    toggleMessageReaction(channelId, message.id, emoji, me?.id)
    setMessageMenu(null)
    setReactionPicker(false)
  }

  const beginReply = message => {
    setReplyTarget(message)
    setMessageMenu(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const beginEdit = message => {
    setEditingMessage(message.id)
    setEditText(message.content || '')
    setMessageMenu(null)
  }

  const saveEdit = event => {
    event.preventDefault()
    if (editText.trim()) editMessage(channelId, editingMessage, editText.trim())
    setEditingMessage(null)
  }

  if (!server || !channel) {
    return (
      <div className={styles.noChannel}>
        <p>Bir kanal seç</p>
      </div>
    )
  }

  return (
    <div
      className={styles.page}
      onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {dragging && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropBox}>
            <div className={styles.dropIcon}>📁</div>
            <p># {channel.name} kanalına dosya yükle</p>
          </div>
        </div>
      )}

      {/* Topbar */}
      <div className={styles.topbar}>
        <IconChannel size={20} color="var(--channel-icon)" />
        <span className={styles.channelName}>{channel.name}</span>
        <div className={styles.topbarActions}>
          <button className={styles.iconBtn} title="Ara"><IconSearch size={18} /></button>
          <button className={styles.iconBtn} title="Bildirimler"><IconBell size={18} /></button>
          <button className={styles.iconBtn} title="Sabitlenmişler"><IconPin size={18} /></button>
          <button className={styles.iconBtn} title="Üye Listesi"><IconMembers size={18} /></button>
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.messageColumn}>
          {/* Mesaj Alanı */}
          <div className={styles.msgArea}>
            <div className={styles.welcome}>
              <div className={styles.welcomeIconWrap}>
                <IconChannel size={36} color="white" />
              </div>
              <h2 className={styles.welcomeTitle}># {channel.name} kanalına hoş geldin!</h2>
              <p className={styles.welcomeSub}>Bu kanalın başlangıcı. Sürükle-bırak ile dosya yükleyebilirsin.</p>
            </div>

            {channelMessages.map((msg, i) => {
              const prev = channelMessages[i - 1]
              const grouped = prev && prev.author.id === msg.author.id &&
                new Date(msg.timestamp) - new Date(prev.timestamp) < 5 * 60 * 1000
              const authorMember = server.members?.find(member => member.id === msg.author.id)
              const messageAuthor = [me, ...(server.members || []), ...(friends || [])].find(member => member?.id === msg.author.id) || msg.author
              const authorRole = getMemberRole(authorMember, server)
              const hasServerTag = Boolean(server.tag?.enabled && (server.memberTags?.[msg.author.id] || authorMember?.serverTagClaimed))
              return (
                <div key={msg.id} className={`${styles.msgRow} ${grouped ? styles.grouped : ''} ${msg.pinned ? styles.pinned : ''}`} onContextMenu={event => openMessageMenu(event, msg)}>
                  {!grouped ? <button type="button" className={styles.profileTrigger} aria-label={`${messageAuthor.displayName || messageAuthor.username} profilini aç`} onClick={() => openProfileModal({ userId: messageAuthor.id, serverId: server.id })}><Avatar user={messageAuthor} size={40} /></button> : <div className={styles.msgTimestamp}>{formatTime(msg.timestamp)}</div>}
                  <div className={styles.msgContent}>
                    {!grouped && (
                      <div className={styles.msgMeta}>
                        <button type="button" className={styles.profileName} onClick={() => openProfileModal({ userId: messageAuthor.id, serverId: server.id })}><span className={styles.msgUser} style={{ color: authorRole?.style === 'solid' ? authorRole.color : undefined }}>{messageAuthor.displayName || messageAuthor.username}{messageAuthor.id === server.ownerId && <ServerOwnerCrown />}</span></button>
                        {authorRole && <span className={`${styles.roleBadge} ${styles[`role_${authorRole.style || 'solid'}`]}`} style={{ '--role-color': authorRole.color }}>{authorRole.icon && <img src={authorRole.icon} alt="" />}{authorRole.name}</span>}
                        {hasServerTag && <span className={styles.guildTag} style={{ color: server.tag.color, borderColor: `${server.tag.color}66`, background: `${server.tag.color}24` }}><ServerTagIcon icon={server.tag.icon} size={15} /> {server.tag.text}</span>}
                        <span className={styles.msgTime}>{formatTime(msg.timestamp)}</span>
                        {msg.edited && <span className={styles.editedLabel}>(düzenlendi)</span>}
                      </div>
                    )}
                    {msg.forwardedFrom && <div className={styles.forwardedLabel}>↗ {msg.forwardedFrom} tarafından iletildi</div>}
                    {msg.replyTo && <div className={styles.replyQuote}><strong>{msg.replyTo.author}</strong><span>{msg.replyTo.content || 'Ek'}</span></div>}
                    {editingMessage === msg.id ? (
                      <form className={styles.editForm} onSubmit={saveEdit}>
                        <input autoFocus value={editText} onChange={event => setEditText(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setEditingMessage(null) }} aria-label="Mesajı düzenle" />
                        <div><button type="submit">Kaydet</button><button type="button" onClick={() => setEditingMessage(null)}>İptal</button></div>
                      </form>
                    ) : msg.content && <MessageContent content={msg.content} className={styles.msgText} onInviteClick={code => navigate(`/join/${encodeURIComponent(code)}`)} />}
                    {msg.attachments?.map((att, i) => (
                      <div key={i} className={styles.attachment}>
                        {att.type?.startsWith('image/') ? (
                          <img src={att.url} alt={att.name} className={styles.attachImg} />
                        ) : att.type?.startsWith('video/') ? (
                          <video src={att.url} controls className={styles.attachVideo} />
                        ) : (
                          <a href={att.url} download={att.name} className={styles.attachFile}>
                            📎 {att.name} <span>({formatSize(att.size)})</span>
                          </a>
                        )}
                      </div>
                    ))}
                    {msg.reactions?.length > 0 && <div className={styles.reactions}>{msg.reactions.map(reaction => (
                      <button key={reaction.emoji} className={`${styles.reaction} ${(reaction.userIds || []).includes(me?.id) ? styles.reactionActive : ''}`} onClick={() => toggleMessageReaction(channelId, msg.id, reaction.emoji, me?.id)} title={`${(reaction.userIds || []).length} tepki`}>{reaction.emoji} <span>{(reaction.userIds || []).length}</span></button>
                    ))}</div>}
                  </div>
                </div>
              )
            })}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className={styles.inputArea}>
            {replyTarget && <div className={styles.replyComposer}><span><strong>{replyTarget.author.displayName || replyTarget.author.username}</strong> kişisine yanıt veriyorsun</span><button onClick={() => setReplyTarget(null)} aria-label="Yanıtı iptal et">×</button></div>}
            {files.length > 0 && (
              <div className={styles.filePreview}>
                {files.map((f, i) => (
                  <div key={i} className={styles.fileChip}>
                    <span>{f.type.startsWith('image/') ? '🖼️' : '📎'} {f.name}</span>
                    <button onClick={() => removeFile(i)}>✕</button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.inputWrap}>
              <input type="file" ref={fileRef} onChange={handleFileChange} multiple hidden />
              <button className={styles.inputBtn} onClick={() => fileRef.current.click()} title="Dosya Ekle">
                <IconPlus size={22} color="currentColor" />
              </button>
              <input
                ref={inputRef}
                className={styles.input}
                placeholder={`# ${channel.name} kanalına mesaj gönder`}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleSend()}
              />
              <button
                className={`${styles.inputBtn} ${(input.trim() || files.length > 0) ? styles.sendActive : ''}`}
                onClick={handleSend}
                title="Gönder"
              >
                <IconSend size={20} color="currentColor" />
              </button>
            </div>
          </div>
        </div>

        {/* Üye Paneli */}
        <div className={styles.membersPanel}>
          <div className={styles.membersTitle}>Çevrimiçi — {onlineMembers.length}</div>
          {onlineMembers.map(member => (
            <button key={member.id} type="button" className={styles.memberRow} onClick={() => openProfileModal({ userId: member.id, serverId: server.id })} onContextMenu={event => openMemberMenu(event, member)}>
              <Avatar user={member} size={32} showStatus />
              <div>
                <div className={styles.memberName}>{member.displayName || member.username}{member.id === server.ownerId && <ServerOwnerCrown />}{getMemberRole(member, server) && <span className={styles.memberRole} style={{ color: getMemberRole(member, server).color }}>{getMemberRole(member, server).name}</span>}{server.tag?.enabled && (server.memberTags?.[member.id] || member.serverTagClaimed) && <span className={styles.guildTag} style={{ color: server.tag.color, borderColor: `${server.tag.color}66`, background: `${server.tag.color}24` }}><ServerTagIcon icon={server.tag.icon} size={15} /> {server.tag.text}</span>}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {memberMenu && <div className={styles.contextBackdrop} onClick={closeMemberMenu} onContextMenu={event => { event.preventDefault(); closeMemberMenu() }}>
        <div className={styles.memberContextMenu} style={{ left: memberMenu.x, top: memberMenu.y }} onClick={event => event.stopPropagation()} role="menu">
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Profil</button>
          <button onClick={() => { navigator.clipboard?.writeText(`<@${memberMenu.member.id}>`).catch(() => {}); closeMemberMenu() }}>Bahset</button>
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Mesaj Gönder</button>
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Bir Arama Başlat</button>
          <button className={styles.noteAction} onClick={() => { const note = window.prompt(`${memberMenu.member.username} için not`, server.memberNotes?.[memberMenu.member.id] || ''); if (note !== null) updateServer(server.id, { memberNotes: { ...(server.memberNotes || {}), [memberMenu.member.id]: note } }, 'Üye notu güncellendi'); closeMemberMenu() }}>Not Ekle<small>Sadece sana görünür</small></button>
          <hr />
          <button onClick={() => { const nickname = window.prompt('Sunucu takma adı', memberMenu.member.serverNickname || memberMenu.member.displayName || memberMenu.member.username); if (nickname !== null) updateServer(server.id, { members: server.members.map(item => item.id === memberMenu.member.id ? { ...item, serverNickname: nickname.trim() } : item) }, 'Üye takma adı güncellendi'); closeMemberMenu() }}>Takma Ad Değiştir</button>
          <button onClick={() => { sendFriendRequest(memberMenu.member.username); closeMemberMenu() }}>Arkadaş Ekle</button>
          <button onClick={copyServerInvite}>Sunucuya Davet Et</button>
          <button onClick={() => { const ignored = new Set(server.ignoredMemberIds || []); ignored.has(memberMenu.member.id) ? ignored.delete(memberMenu.member.id) : ignored.add(memberMenu.member.id); updateServer(server.id, { ignoredMemberIds: [...ignored] }, 'Üye yok sayma ayarı güncellendi'); closeMemberMenu() }}>{server.ignoredMemberIds?.includes(memberMenu.member.id) ? 'Yoksaymayı Bırak' : 'Yok Say'}</button>
          <button className={styles.memberDanger} onClick={() => { blockUser(memberMenu.member.id); closeMemberMenu() }}>Engelle</button>
          {canManageRoles && memberMenu.member.id !== server.ownerId && <div className={styles.memberMenuSection}>
            <button onClick={() => setMemberRoleMenu(open => !open)}>Roller <b>›</b></button>
            {memberRoleMenu && <div className={styles.memberSubmenu} role="menu">{(server.roles || []).filter(item => item.name !== '@everyone').map(role => {
              const assigned = (contextMember.roleIds || []).includes(role.id)
              return <button key={role.id} onClick={() => setMemberRole(server.id, contextMember.id, role.id, !assigned)}><i style={{ background: role.color }} />{role.name}<span>{assigned ? '✓' : ''}</span></button>
            })}{!(server.roles || []).some(item => item.name !== '@everyone') && <small>Bu sunucuda atanabilir rol yok.</small>}</div>}
          </div>}
          <hr />
          <button onClick={() => { openProfileModal({ userId: memberMenu.member.id, serverId: server.id }); closeMemberMenu() }}>Mod Görünümünde Aç</button>
          {canTimeout && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <div className={styles.memberMenuSection}>
            <button className={styles.memberDanger} onClick={() => setTimeoutMenu(open => !open)}>Zaman Aşımı Uygula <b>›</b></button>
            {timeoutMenu && <div className={styles.memberSubmenu} role="menu">{[['10m', 10 * 60 * 1000], ['1s', 60 * 60 * 1000], ['1g', 24 * 60 * 60 * 1000], ['7g', 7 * 24 * 60 * 60 * 1000]].map(([label, duration]) => <button key={label} onClick={() => { timeoutServerMember(server.id, memberMenu.member.id, duration); closeMemberMenu() }}>{label} boyunca</button>)}</div>}
          </div>}
          {canKick && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <button className={styles.memberDanger} onClick={() => { if (window.confirm(`${memberMenu.member.username} sunucudan atılsın mı?`)) kickServerMember(server.id, memberMenu.member.id); closeMemberMenu() }}>Sunucudan At</button>}
          {canBan && memberMenu.member.id !== me?.id && memberMenu.member.id !== server.ownerId && <button className={styles.memberDanger} onClick={() => { if (window.confirm(`${memberMenu.member.username} sunucudan engellensin mi?`)) banServerMember(server.id, memberMenu.member.id); closeMemberMenu() }}>Sunucudan Engelle</button>}
        </div>
      </div>}

      {messageMenu && <div className={styles.menuBackdrop} onClick={() => setMessageMenu(null)}>
        <div className={styles.messageMenu} style={{ left: messageMenu.x, top: messageMenu.y }} onClick={event => event.stopPropagation()} role="menu">
          <div className={styles.quickReactions}>
            {['❤️', '😂', '👍', '🎉'].map(emoji => <button key={emoji} onClick={() => reactToMessage(messageMenu.message, emoji)} aria-label={`${emoji} tepkisi ekle`}>{emoji}</button>)}
          </div>
          <button className={styles.menuItem} onClick={() => setReactionPicker(value => !value)}>☻ <span>Tepki Ekle</span><b>›</b></button>
          {reactionPicker && <div className={styles.emojiPicker}>{['❤️', '😂', '👍', '👎', '🎉', '🔥', '😮', '😢'].map(emoji => <button key={emoji} onClick={() => reactToMessage(messageMenu.message, emoji)}>{emoji}</button>)}</div>}
          {messageMenu.message.author.id === me?.id && <button className={styles.menuItem} onClick={() => beginEdit(messageMenu.message)}>✎ <span>Mesajı Düzenle</span></button>}
          <button className={styles.menuItem} onClick={() => beginReply(messageMenu.message)}>↶ <span>Yanıtla</span></button>
          <button className={styles.menuItem} onClick={() => setForwardPicker(value => !value)}>↗ <span>İlet</span><b>›</b></button>
          {forwardPicker && <div className={styles.forwardPicker}>{servers.flatMap(item => item.channels.filter(channel => channel.type === 'text').map(target => ({ ...target, serverName: item.name }))).map(target => <button key={target.id} onClick={() => { forwardMessage(messageMenu.message, target.id, messageMenu.message.author.displayName || messageMenu.message.author.username); setMessageMenu(null) }}># {target.serverName} · {target.name}</button>)}</div>}
          <button className={styles.menuItem} onClick={() => { navigator.clipboard?.writeText(messageMenu.message.content || '').catch(() => {}); setMessageMenu(null) }}>▣ <span>Metni Kopyala</span></button>
          <button className={styles.menuItem} onClick={() => { toggleMessagePin(channelId, messageMenu.message.id); setMessageMenu(null) }}>{messageMenu.message.pinned ? '⌁' : '⚑'} <span>{messageMenu.message.pinned ? 'Sabitlemeyi Kaldır' : 'Mesajı Sabitle'}</span></button>
          <button className={`${styles.menuItem} ${styles.deleteItem}`} onClick={() => { deleteMessage(channelId, messageMenu.message.id); setMessageMenu(null) }}>▤ <span>Mesajı Sil</span></button>
        </div>
      </div>}
    </div>
  )
}

function formatTime(date) {
  return new Date(date).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
}

function MessageContent({ content, className, onInviteClick }) {
  const matcher = /(?:https?:\/\/)?(?:www\.)?cord\.gg\/([a-z0-9-]{3,24})/gi
  const pieces = []
  const codes = []
  let cursor = 0
  let match
  while ((match = matcher.exec(content))) {
    if (match.index > cursor) pieces.push(content.slice(cursor, match.index))
    const code = match[1].toLowerCase()
    codes.push(code)
    pieces.push(<a key={`${match.index}-${code}`} href={`https://cord.gg/${code}`} onClick={event => { event.preventDefault(); onInviteClick(code) }}>cord.gg/{code}</a>)
    cursor = match.index + match[0].length
  }
  if (cursor < content.length) pieces.push(content.slice(cursor))
  return <>
    <p className={className}>{pieces.length ? pieces : content}</p>
    {[...new Set(codes)].map(code => <ServerInviteEmbed key={code} code={code} />)}
  </>
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function getMemberRole(member, server) {
  if (!member || member.id === server.ownerId) return null
  const roleIds = member.roleIds || []
  return [...(server.roles || [])].reverse().find(role => roleIds.includes(role.id) && role.name !== '@everyone') || null
}
