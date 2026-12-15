import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useStore from '../store/useStore'
import styles from './QuickSwitcher.module.css'

// Hızlı geçiş: masaüstü başlık çubuğundaki arama kutusu ve Ctrl+K ile açılır.
// Sunucuları, metin kanallarını ve arkadaşları/DM'leri tek listede arar.
const fold = value => String(value || '').toLocaleLowerCase('tr-TR')

export default function QuickSwitcher() {
  const navigate = useNavigate()
  const servers = useStore(s => s.servers)
  const friends = useStore(s => s.friends)
  const directMessages = useStore(s => s.directMessages)
  const openDirectMessage = useStore(s => s.openDirectMessage)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)

  useEffect(() => {
    const show = () => { setOpen(true); setQuery(''); setActive(0) }
    const onKey = event => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') { event.preventDefault(); show() }
    }
    window.addEventListener('duckie:quick-switcher', show)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('duckie:quick-switcher', show); window.removeEventListener('keydown', onKey) }
  }, [])
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])

  const items = useMemo(() => {
    const people = new Map()
    for (const friend of friends || []) if (friend?.id) people.set(friend.id, friend)
    for (const [id, conversation] of Object.entries(directMessages || {})) if (conversation?.user && !people.has(id)) people.set(id, conversation.user)
    const list = [
      ...[...people.values()].map(user => ({ key: `u:${user.id}`, kind: 'Kişi', label: user.displayName || user.username, hint: user.username, go: () => { openDirectMessage(user); navigate(`/dm/${encodeURIComponent(user.id)}`) } })),
      ...(servers || []).map(server => ({ key: `s:${server.id}`, kind: 'Sunucu', label: server.name, hint: '', go: () => navigate(`/servers/${encodeURIComponent(server.id)}`) })),
      ...(servers || []).flatMap(server => (server.channels || []).filter(channel => ['text', 'announcements', 'thread'].includes(channel.type)).map(channel => ({ key: `c:${server.id}:${channel.id}`, kind: 'Kanal', label: `# ${channel.name}`, hint: server.name, go: () => navigate(`/servers/${encodeURIComponent(server.id)}/channels/${encodeURIComponent(channel.id)}`) }))),
    ]
    const needle = fold(query.trim())
    return (needle ? list.filter(item => fold(item.label).includes(needle) || fold(item.hint).includes(needle)) : list).slice(0, 40)
  }, [friends, directMessages, servers, query, navigate, openDirectMessage])

  if (!open) return null
  const close = () => setOpen(false)
  const choose = item => { if (!item) return; close(); item.go() }
  const onKeyDown = event => {
    if (event.key === 'Escape') close()
    else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(items.length - 1, index + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(0, index - 1)) }
    else if (event.key === 'Enter') choose(items[active])
  }

  return <div className={styles.backdrop} onMouseDown={close}>
    <div className={styles.dialog} role="dialog" aria-label="Hızlı arama" onMouseDown={event => event.stopPropagation()}>
      <input ref={inputRef} value={query} onChange={event => { setQuery(event.target.value); setActive(0) }} onKeyDown={onKeyDown} placeholder="Kişi, sunucu veya kanal ara" aria-label="Kişi, sunucu veya kanal ara" />
      <ul className={styles.list} role="listbox">
        {items.map((item, index) => <li key={item.key} role="option" aria-selected={index === active}>
          <button type="button" className={index === active ? styles.active : ''} onMouseEnter={() => setActive(index)} onClick={() => choose(item)}>
            <span>{item.label}</span>{item.hint && <small>{item.hint}</small>}<em>{item.kind}</em>
          </button>
        </li>)}
        {!items.length && <li className={styles.empty}>Sonuç yok.</li>}
      </ul>
    </div>
  </div>
}
