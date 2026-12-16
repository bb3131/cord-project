import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import Avatar from './Avatar/Avatar'
import styles from './AppTabs.module.css'

// Tarayıcı sekmesi gibi: her sekme kendi adresini hatırlar, sekmeye dönünce kaldığı yerden açılır.
// Ses ve arama sekmeden bağımsızdır; sekme değiştirmek sesten çıkarmaz.
const STORAGE_KEY = 'duckie-app-tabs'
const newId = () => Math.random().toString(36).slice(2, 10)
const HOME = '/'

function loadTabs(path) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (Array.isArray(saved?.tabs) && saved.tabs.length && saved.tabs.every(tab => tab?.id && typeof tab.path === 'string')) {
      const activeId = saved.tabs.some(tab => tab.id === saved.activeId) ? saved.activeId : saved.tabs[0].id
      // Açılışta adres çubuğundaki sayfa etkin sekmeye yazılır
      return { tabs: saved.tabs.map(tab => tab.id === activeId ? { ...tab, path } : tab).slice(0, 12), activeId }
    }
  } catch {}
  const id = newId()
  return { tabs: [{ id, path }], activeId: id }
}

export function describeTab(path, { servers, directMessages, friends }) {
  const server = path.match(/^\/servers\/([^/]+)(?:\/channels\/([^/?#]+))?/)
  if (server) {
    const item = servers.find(entry => String(entry.id) === decodeURIComponent(server[1]))
    const channel = item?.channels?.find(entry => String(entry.id) === decodeURIComponent(server[2] || ''))
    return { kind: 'server', title: channel ? `#${channel.name}` : item?.name || 'Sunucu', subtitle: channel ? item?.name : '', server: item, serverId: item?.id }
  }
  const dm = path.match(/^\/dm\/([^/?#]+)/)
  if (dm) {
    const id = decodeURIComponent(dm[1])
    const user = friends.find(friend => String(friend.id) === id) || directMessages[id]?.user
    return { kind: 'dm', title: user?.displayName || user?.username || 'Sohbet', user, dmId: id }
  }
  const named = { '/friends/manage': 'Arkadaşlar', '/shop': 'Efekt Mağazası', '/discover': 'Keşfet', '/quests': 'Görevler', '/nitro': 'Duckie+', '/settings': 'Ayarlar' }
  const key = Object.keys(named).find(prefix => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`))
  return { kind: 'home', title: key ? named[key] : 'Ana sayfa' }
}

const tabIcon = (info) => {
  if (info.kind === 'dm' && info.user) return <Avatar user={info.user} size={18} />
  if (info.kind === 'server' && info.server) return info.server.icon
    ? <img src={info.server.icon} alt="" />
    : <span className={styles.letter} style={{ background: info.server.color || 'var(--accent)' }}>{(info.server.name || '?').slice(0, 1).toUpperCase()}</span>
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" /></svg>
}

export default function AppTabs() {
  const location = useLocation()
  const navigate = useNavigate()
  const path = `${location.pathname}${location.search}`
  const [state, setState] = useState(() => loadTabs(path))
  const servers = useStore(store => store.servers)
  const directMessages = useStore(store => store.directMessages)
  const friends = useStore(store => store.friends)
  const inVoiceChannel = useStore(store => store.inVoiceChannel)
  const dmCallPeerId = useStore(store => store.dmCall?.peer?.id)
  const lookups = useMemo(() => ({ servers, directMessages, friends }), [servers, directMessages, friends])

  // Gezinti etkin sekmenin adresini günceller
  useEffect(() => {
    setState(current => current.tabs.find(tab => tab.id === current.activeId)?.path === path ? current : { ...current, tabs: current.tabs.map(tab => tab.id === current.activeId ? { ...tab, path } : tab) })
  }, [path])
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch {} }, [state])

  const activate = tab => { setState(current => ({ ...current, activeId: tab.id })); if (tab.path !== path) navigate(tab.path) }
  const open = (target = HOME) => {
    const tab = { id: newId(), path: target }
    setState(current => current.tabs.length >= 12 ? current : { tabs: [...current.tabs, tab], activeId: tab.id })
    navigate(target)
  }
  const close = id => {
    setState(current => {
      if (current.tabs.length === 1) return current
      const index = current.tabs.findIndex(tab => tab.id === id)
      const tabs = current.tabs.filter(tab => tab.id !== id)
      if (current.activeId !== id) return { ...current, tabs }
      const next = tabs[Math.min(index, tabs.length - 1)]
      queueMicrotask(() => navigate(next.path))
      return { tabs, activeId: next.id }
    })
  }

  // Ctrl+T yeni sekme, Ctrl+W kapat, Ctrl+Tab / Ctrl+Shift+Tab sekmeler arası geçiş
  useEffect(() => {
    const onKey = event => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === 't') { event.preventDefault(); open() }
      else if (key === 'w') { event.preventDefault(); close(state.activeId) }
      else if (key === 'tab') {
        event.preventDefault()
        const index = state.tabs.findIndex(tab => tab.id === state.activeId)
        activate(state.tabs[(index + (event.shiftKey ? -1 : 1) + state.tabs.length) % state.tabs.length])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // Başka bir bileşen "yeni sekmede aç" isteyebilir
  useEffect(() => {
    const onOpen = event => open(String(event.detail || HOME))
    window.addEventListener('duckie:open-tab', onOpen)
    return () => window.removeEventListener('duckie:open-tab', onOpen)
  })

  // Sunucu sesi ve DM araması ayrı oturumlar; ikisi aynı anda sürebilir
  const voiceServerId = inVoiceChannel && inVoiceChannel.serverId !== 'dm' ? String(inVoiceChannel.serverId) : ''
  const voiceDmId = dmCallPeerId ? String(dmCallPeerId) : ''
  return <nav className={styles.strip} aria-label="Sekmeler">
    <div className={styles.tabs} role="tablist">
      {state.tabs.map(tab => {
        const info = describeTab(tab.path, lookups)
        const active = tab.id === state.activeId
        const inVoice = (info.kind === 'server' && voiceServerId && String(info.serverId) === voiceServerId) || (info.kind === 'dm' && voiceDmId && voiceDmId === String(info.dmId))
        return <div key={tab.id} role="tab" aria-selected={active} tabIndex={0} className={`${styles.tab} ${active ? styles.active : ''}`} title={info.subtitle ? `${info.title} · ${info.subtitle}` : info.title}
          onClick={() => activate(tab)} onAuxClick={event => { if (event.button === 1) { event.preventDefault(); close(tab.id) } }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(tab) } }}>
          <span className={styles.icon}>{tabIcon(info)}</span>
          <span className={styles.label}><b>{info.title}</b>{info.subtitle && <small>{info.subtitle}</small>}</span>
          {inVoice && <svg className={styles.voice} viewBox="0 0 24 24" aria-label="Seste"><path d="M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" /></svg>}
          {state.tabs.length > 1 && <button type="button" className={styles.close} aria-label={`${info.title} sekmesini kapat`} onClick={event => { event.stopPropagation(); close(tab.id) }}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6M9 3 3 9" /></svg>
          </button>}
        </div>
      })}
    </div>
    <button type="button" className={styles.add} onClick={() => open()} aria-label="Yeni sekme (Ctrl+T)" title="Yeni sekme (Ctrl+T)" disabled={state.tabs.length >= 12}>
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M2 6h8" /></svg>
    </button>
  </nav>
}
