import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import useStore from '../../store/useStore'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import { getSoundPreferences } from '../../utils/uiSounds'
import styles from './ServerBar.module.css'
import { unreadMentionCount, unreadDirectMessageCount } from '../../utils/mentions'
import { isHomeShellRoute } from '../../utils/isHomeShellRoute'
import UserPanel from '../Sidebar/UserPanel'

const folderKey = id => `folder:${id}`
const serverKey = id => `server:${id}`

function reorder(list, from, to) {
  const next = [...list]
  const sourceIndex = next.indexOf(from)
  const targetIndex = next.indexOf(to)
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return next
  next.splice(targetIndex, 0, ...next.splice(sourceIndex, 1))
  return next
}

function detachServer(layout, serverId) {
  const items = layout.items.filter(item => item !== serverKey(serverId))
  const folders = []
  for (const folder of layout.folders) {
    const serverIds = folder.serverIds.filter(id => id !== serverId)
    if (serverIds.length < 2) {
      const index = items.indexOf(folderKey(folder.id))
      items.splice(index, index < 0 ? 0 : 1, ...(serverIds.length ? [serverKey(serverIds[0])] : []))
    } else folders.push({ ...folder, serverIds })
  }
  return { ...layout, items, folders }
}

export default function ServerBar() {
  const navigate = useNavigate()
  const location = useLocation()
  const { serverId } = useParams()
  const servers = useStore(state => state.servers)
  const openModal = useStore(state => state.openModal)
  const openServerContextMenu = useStore(state => state.openServerContextMenu)
  const closeServerContextMenu = useStore(state => state.closeServerContextMenu)
  const messages = useStore(state => state.messages)
  const directMessages = useStore(state => state.directMessages)
  const mentionReads = useStore(state => state.mentionReads)
  const me = useStore(state => state.me)
  const friends = useStore(state => state.friends)
  const isHomePath = isHomeShellRoute(location.pathname)
  const [layout, setLayout] = useState({ accountId: '', items: [], folders: [] })
  const [openFolders, setOpenFolders] = useState({})
  const [folderMenu, setFolderMenu] = useState(null)
  const [draggingItem, setDraggingItem] = useState('')
  const [dropTarget, setDropTarget] = useState('')
  const loadedAccountId = useRef('')
  const suppressDockClick = useRef(false)
  const folderButtons = useRef(new Map())
  const dmUnread = Object.entries(directMessages).reduce((total, [id, conversation]) => total + unreadDirectMessageCount(conversation.messages, me?.id, mentionReads[`dm:${id}`]), 0)

  // Düzen hesapta saklanır (tüm cihazlarda aynı). Hesapta henüz yoksa bu cihazdaki eski düzen
  // bir kez hesaba taşınır.
  const savedRemote = useRef('')
  useEffect(() => {
    if (!me?.id) return
    let saved = me.serverLayout
    let migrate = false
    if (!saved) {
      try { saved = JSON.parse(localStorage.getItem(`cord-server-layout:${me.id}`) || 'null') } catch { saved = null }
      migrate = Boolean(saved)
    }
    saved ||= { items: [], folders: [] }
    const snapshot = JSON.stringify({ items: saved.items || [], folders: saved.folders || [] })
    if (loadedAccountId.current === me.id && snapshot === savedRemote.current) return
    loadedAccountId.current = me.id
    savedRemote.current = migrate ? '' : snapshot
    setLayout({ accountId: me.id, items: Array.isArray(saved.items) ? saved.items : [], folders: Array.isArray(saved.folders) ? saved.folders.filter(folder => folder?.id && Array.isArray(folder.serverIds)) : [] })
  }, [me?.id, me?.serverLayout?.updatedAt])

  useEffect(() => {
    if (!me?.id || loadedAccountId.current !== me.id || layout.accountId !== me.id) return
    const snapshot = JSON.stringify({ items: layout.items, folders: layout.folders })
    try { localStorage.setItem(`cord-server-layout:${me.id}`, snapshot) } catch {}
    if (snapshot === savedRemote.current) return
    const token = getAuthToken()
    if (!token || token === 'local-token') return
    const timer = setTimeout(() => {
      savedRemote.current = snapshot
      fetch(apiUrl('/users/@me'), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ serverLayout: JSON.parse(snapshot) }) }).catch(() => { savedRemote.current = '' })
    }, 600)
    return () => clearTimeout(timer)
  }, [layout, me?.id])

  const knownServerIds = useMemo(() => new Set(servers.map(server => String(server.id))), [servers])
  const folders = layout.accountId === me?.id ? layout.folders.map(folder => ({ ...folder, serverIds: folder.serverIds.map(String).filter(id => knownServerIds.has(id)) })).filter(folder => folder.serverIds.length > 1) : []
  const groupedIds = new Set(folders.flatMap(folder => folder.serverIds))
  const items = useMemo(() => {
    const knownFolders = new Set(folders.map(folder => folderKey(folder.id)))
    const valid = layout.accountId === me?.id ? layout.items.filter(item => item.startsWith('folder:') ? knownFolders.has(item) : item.startsWith('server:') && knownServerIds.has(item.slice(7)) && !groupedIds.has(item.slice(7))) : []
    const result = [...new Set(valid)]
    for (const folder of folders) if (!result.includes(folderKey(folder.id))) result.push(folderKey(folder.id))
    for (const server of servers) if (!groupedIds.has(String(server.id)) && !result.includes(serverKey(server.id))) result.push(serverKey(server.id))
    return result
  }, [folders, groupedIds, knownServerIds, layout.accountId, layout.items, me?.id, servers])

  const changeLayout = update => setLayout(current => current.accountId === me?.id ? { ...update(current), accountId: me.id } : current)
  const playDuckieSound = () => {
    if (!getSoundPreferences().home) return
    const quack = new Audio('/assets/vak.mp3')
    quack.play().catch(() => {})
  }
  const startDrag = (event, value) => {
    setDraggingItem(value)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.dropEffect = 'move'
    event.dataTransfer.setData('text/plain', value)
    try { event.dataTransfer.setData('application/x-duckie-dock-item', value) } catch {}
  }
  const dragValue = event => event.dataTransfer.getData('application/x-duckie-dock-item') || event.dataTransfer.getData('text/plain') || ''
  const allowDrop = (event, target = '') => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDropTarget(target)
  }
  const moveIntoFolder = (sourceId, targetFolderId) => changeLayout(current => {
    const target = current.folders.find(folder => folder.id === targetFolderId)
    if (!target || target.serverIds.includes(sourceId)) return current
    const detached = detachServer(current, sourceId)
    return { ...detached, folders: detached.folders.map(folder => folder.id === targetFolderId ? { ...folder, serverIds: [...folder.serverIds, sourceId] } : folder) }
  })
  const handleFolderDrop = (event, folderId) => {
    event.preventDefault()
    event.stopPropagation()
    suppressDockClick.current = true
    window.setTimeout(() => { suppressDockClick.current = false }, 250)
    const source = dragValue(event)
    setDropTarget('')
    if (source.startsWith('folder:')) {
      changeLayout(current => ({ ...current, items: reorder(current.items, source, folderKey(folderId)) }))
    } else if (source.startsWith('server:')) moveIntoFolder(source.slice(7), folderId)
  }
  const handleServerDrop = (event, targetId) => {
    event.preventDefault()
    event.stopPropagation()
    suppressDockClick.current = true
    window.setTimeout(() => { suppressDockClick.current = false }, 250)
    const source = dragValue(event)
    setDropTarget('')
    if (source.startsWith('folder:')) {
      changeLayout(current => ({ ...current, items: reorder(current.items, source, serverKey(targetId)) }))
      return
    }
    if (!source.startsWith('server:')) return
    const sourceId = source.slice(7)
    if (sourceId === String(targetId)) return
    changeLayout(current => {
      const sourceFolder = current.folders.find(folder => folder.serverIds.includes(sourceId))
      const targetFolder = current.folders.find(folder => folder.serverIds.includes(String(targetId)))
      if (sourceFolder && sourceFolder.id === targetFolder?.id) {
        return { ...current, folders: current.folders.map(folder => folder.id === sourceFolder.id ? { ...folder, serverIds: reorder(folder.serverIds, sourceId, String(targetId)) } : folder) }
      }
      if (targetFolder) {
        const detached = detachServer(current, sourceId)
        return { ...detached, folders: detached.folders.map(folder => folder.id === targetFolder.id ? { ...folder, serverIds: [...folder.serverIds, sourceId] } : folder) }
      }
      const detached = detachServer(detachServer(current, sourceId), String(targetId))
      const id = `folder-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      return { ...detached, items: [...detached.items, folderKey(id)], folders: [...detached.folders, { id, name: 'Sunucular', serverIds: [String(targetId), sourceId] }] }
    })
  }
  const handleRailDrop = event => {
    event.preventDefault()
    const source = dragValue(event)
    setDropTarget('')
    if (source.startsWith('server:')) changeLayout(current => {
      const detached = detachServer(current, source.slice(7))
      return { ...detached, items: [...detached.items, source] }
    })
  }

  const moveDockTile = event => {
    if (event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - .5) * 2))
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - .5) * 2))
    event.currentTarget.style.setProperty('--pointer-x', `${x * 2}px`)
    event.currentTarget.style.setProperty('--pointer-y', `${y * 2}px`)
  }
  const resetDockTile = event => {
    event.currentTarget.style.setProperty('--pointer-x', '0px')
    event.currentTarget.style.setProperty('--pointer-y', '0px')
  }

  const renderServer = id => {
    const server = servers.find(item => String(item.id) === String(id))
    if (!server) return null
    const unread = (server.channels || []).reduce((total, channel) => total + unreadMentionCount(messages[channel.id], me?.id, mentionReads[`channel:${channel.id}`]), 0)
    return <button key={server.id} draggable className={`${styles.server} ${serverId === server.id ? styles.active : ''} ${draggingItem === serverKey(server.id) ? styles.dragging : ''} ${dropTarget === serverKey(server.id) ? styles.dropTarget : ''} ${server.icon ? styles.hasIcon : ''}`} style={{ background: server.icon ? 'transparent' : server.color || 'var(--accent-strong)' }} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => { if (suppressDockClick.current) return; closeServerContextMenu(); setOpenFolders({}); navigate(`/servers/${server.id}`) }} onDragStart={event => startDrag(event, serverKey(server.id))} onDragEnd={() => { setDraggingItem(''); setDropTarget('') }} onDragOver={event => allowDrop(event, serverKey(server.id))} onDragLeave={() => setDropTarget('')} onDrop={event => handleServerDrop(event, String(server.id))} onContextMenu={event => { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); const keyboard = !event.clientX && !event.clientY; openServerContextMenu(server.id, keyboard ? { x: rect.left + rect.width / 2, y: rect.top } : { x: event.clientX, y: event.clientY }) }} title={`${server.name} · sunucuları sürükleyerek sırala veya iki sunucuyu birleştirip klasör oluştur · sağ tık: sunucu menüsü`} aria-label={`${server.name} sunucusu${unread ? `, ${unread} yeni bahsetme` : ''}`}>{server.icon ? <img src={server.icon} alt="" /> : <span>{server.letter || (server.name || 'S').trim().slice(0, 1).toLocaleUpperCase('tr-TR')}</span>}{unread > 0 && <small className={styles.badge}>{unread > 99 ? '99+' : unread}</small>}</button>
  }

  return <aside className={`${styles.bar} ${styles.homeDock}`} onDragOver={event => allowDrop(event, 'rail')} onDragLeave={() => setDropTarget('')} onDrop={handleRailDrop}>
    <button className={`${styles.home} ${!serverId ? styles.active : ''}`} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={playDuckieSound} title="Duckie sesi" aria-label="Duckie sesi"><img src="/assets/duckie-logo.png" alt="" />{dmUnread > 0 && <small className={styles.badge}>{dmUnread > 99 ? '99+' : dmUnread}</small>}</button>
    <button type="button" className={`${styles.railNav} ${location.pathname === '/' || location.pathname === '/friends' ? styles.railNavActive : ''}`} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => navigate('/friends')} title="Ana sayfa" aria-label="Ana sayfa"><HomeIcon /></button>
    <button type="button" className={`${styles.railNav} ${location.pathname.startsWith('/friends/manage') ? styles.railNavActive : ''}`} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => navigate('/friends/manage')} title="Arkadaşlar" aria-label="Arkadaşlar"><UsersIcon /></button>
    <button type="button" className={`${styles.railNav} ${location.pathname.startsWith('/dm/') ? styles.railNavActive : ''}`} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => { const friend = friends.find(item => item.id !== me?.id); navigate(friend ? `/dm/${encodeURIComponent(friend.id)}` : '/friends/manage') }} title="Mesajlar" aria-label="Mesajlar"><ChatIcon /></button>
    <div className={styles.divider} />
    <div className={styles.dockAccount}><UserPanel rail /></div>
    <div className={`${styles.serverItems} ${styles.dockServers}`}>
    {items.map(item => {
      if (item.startsWith('server:')) return renderServer(item.slice(7))
      const id = item.slice(7)
      const folder = folders.find(value => value.id === id)
      if (!folder) return null
      const open = Boolean(openFolders[id])
      const expandedWidth = 48 + folder.serverIds.length * 55 + 16
      return <div className={styles.folderGroup} key={item} style={open ? { width: `${expandedWidth}px`, flex: `0 0 ${expandedWidth}px` } : undefined}>
        <button ref={element => { if (element) folderButtons.current.set(id, element); else folderButtons.current.delete(id) }} type="button" draggable className={`${styles.folder} ${open ? styles.folderOpen : ''} ${draggingItem === folderKey(id) ? styles.dragging : ''} ${dropTarget === folderKey(id) ? styles.dropTarget : ''}`} style={{ '--folder-tint': folder.color || 'var(--panel-raised)' }} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => { if (suppressDockClick.current) return; setOpenFolders(current => ({ ...current, [id]: !current[id] })) }} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setFolderMenu({ id, x: event.clientX, y: event.clientY }) }} onDragStart={event => startDrag(event, folderKey(id))} onDragEnd={() => { setDraggingItem(''); setDropTarget('') }} onDragOver={event => allowDrop(event, folderKey(id))} onDragLeave={() => setDropTarget('')} onDrop={event => handleFolderDrop(event, id)} title={`${folder.name || 'Klasör'} · sağ tık: klasör ayarları`} aria-expanded={open}>
          {folder.preview === true ? <span className={styles.folderPreview}>{folder.serverIds.slice(0, 4).map(serverId => {
            const server = servers.find(value => String(value.id) === serverId)
            return <span key={serverId} style={{ background: server?.color || 'var(--accent-strong)' }}>{server?.icon ? <img src={server.icon} alt="" /> : (server?.letter || server?.name?.[0] || 'S').slice(0, 1)}</span>
          })}</span> : <svg className={styles.folderGlyph} viewBox="0 0 24 24" fill="none" stroke={folder.color || 'var(--accent-bright)'} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.75 6.75A2.25 2.25 0 0 1 6 4.5h4l2 2h6A2.25 2.25 0 0 1 20.25 8.75v8.5A2.25 2.25 0 0 1 18 19.5H6a2.25 2.25 0 0 1-2.25-2.25z" /><path d="M4 9h16" /></svg>}
        </button>
        <button type="button" className={styles.folderSettings} onClick={event => { const rect = folderButtons.current.get(id)?.getBoundingClientRect(); setFolderMenu({ id, x: rect?.left ?? event.clientX, y: Math.max(8, (rect?.top ?? event.clientY) - 190) }) }} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); setFolderMenu({ id, x: event.clientX, y: event.clientY }) }} aria-label={`${folder.name || 'Klasör'} ayarları`} title="Klasör ayarları">···</button>
        <div className={`${styles.folderContents} ${open ? styles.folderContentsOpen : ''}`} role="group" aria-label={`${folder.name || 'Klasör'} sunucuları`} aria-hidden={!open}>
          <div className={styles.folderInner}>{folder.serverIds.map(renderServer)}</div>
        </div>
      </div>
    })}
    <button className={styles.add} onClick={() => openModal('add-server')} title="Sunucu ekle">+</button>
    </div>
    <button type="button" className={styles.themeToggle} onPointerMove={moveDockTile} onPointerLeave={resetDockTile} onClick={() => navigate('/settings')} title="Ana ayarlar" aria-label="Ana ayarlar"><SettingsIcon /></button>
    {folderMenu && (() => {
      const folder = folders.find(value => value.id === folderMenu.id)
      if (!folder) return null
      const updateFolder = updates => changeLayout(current => ({ ...current, folders: current.folders.map(item => item.id === folder.id ? { ...item, ...updates } : item) }))
      return createPortal(<div className={styles.folderMenuBackdrop} onMouseDown={() => setFolderMenu(null)}><section className={styles.folderMenu} style={{ left: Math.min(folderMenu.x, window.innerWidth - 230), top: Math.min(folderMenu.y, window.innerHeight - 190) }} onMouseDown={event => event.stopPropagation()}>
        <strong>{folder.name || 'Sunucu klasörü'}</strong>
        <label className={styles.folderMenuLabel}>Klasör adı<input maxLength={32} value={folder.name || ''} onChange={event => updateFolder({ name: event.target.value })} /></label>
        <label className={styles.folderMenuLabel}>Klasör rengi<input type="color" value={/^#[\da-f]{6}$/i.test(folder.color || '') ? folder.color : '#8ce3dc'} onChange={event => updateFolder({ color: event.target.value })} /></label>
        <label className={styles.folderPreviewToggle}><input type="checkbox" checked={folder.preview === true} onChange={event => updateFolder({ preview: event.target.checked })} /> Sunucu simgelerini önizle</label>
        <button type="button" onClick={() => setFolderMenu(null)}>Tamam</button>
      </section></div>, document.body)
    })()}
  </aside>
}

function UsersIcon() { return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3-5.5 6.5-5.5s6 2 6.5 5.5M16 5a3.5 3.5 0 0 1 0 6.5M18 15c2 .7 3 2.2 3.5 5"/></svg> }
function ChatIcon() { return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg> }
function HomeIcon() { return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/></svg> }

function SettingsIcon() { return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z"/><path d="m19.4 13.5 1.1.9-1.5 2.6-1.4-.5a7.7 7.7 0 0 1-1.7 1l-.2 1.5h-3l-.3-1.5a7.7 7.7 0 0 1-1.8-1l-1.4.5-1.5-2.6 1.1-.9a7.5 7.5 0 0 1 0-2l-1.1-.9 1.5-2.6 1.4.5a7.7 7.7 0 0 1 1.8-1l.3-1.5h3l.2 1.5a7.7 7.7 0 0 1 1.7 1l1.4-.5 1.5 2.6-1.1.9a7.5 7.5 0 0 1 0 2Z"/></svg> }
