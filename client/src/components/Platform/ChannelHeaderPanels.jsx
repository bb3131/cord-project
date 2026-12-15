import { useEffect, useState } from 'react'
import { Modal, platformCall } from './PlatformParts'
import { getChannelNotificationLevel, setChannelNotificationLevel } from '../../utils/channelNotifications'
import shared from './PlatformParts.module.css'
import styles from './ChannelHeaderPanels.module.css'

// Kanal başlığındaki sağ üst düğmelerin panelleri: arama, sabitlenenler, bildirim düzeyi.
// Sunucu tarafı: server/src/channelMessages.js (search, pins)
const channelPath = (serverId, channelId) => `/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`
const when = value => new Date(value).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Mesaj ekranda yüklüyse oraya kaydırıp kısa süre vurgular
export function jumpToMessage(messageId) {
  const row = document.querySelector(`[data-message-id="${CSS.escape(String(messageId))}"]`)
  if (!row) return false
  row.scrollIntoView({ block: 'center', behavior: 'smooth' })
  row.dataset.flash = 'true'
  setTimeout(() => { delete row.dataset.flash }, 1800)
  return true
}

function MessageList({ messages, empty, action }) {
  if (!messages) return <p className={shared.muted}>Yükleniyor…</p>
  if (!messages.length) return <p className={shared.muted}>{empty}</p>
  return <ul className={styles.results}>{messages.map(message => <li key={message.id}>
    <button type="button" className={styles.result} onClick={() => jumpToMessage(message.id)} title="Mesaja git">
      <b>{message.author?.displayName || message.author?.username || 'Bilinmeyen'}</b><time>{when(message.timestamp)}</time>
      <p>{message.content || (message.attachments?.length ? 'Ek dosya' : '…')}</p>
    </button>
    {action?.(message)}
  </li>)}</ul>
}

export function SearchPanel({ serverId, channelId, channelName, onClose }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const search = async event => {
    event.preventDefault()
    if (query.trim().length < 2) return setError('Arama en az 2 karakter olmalı.')
    setBusy(true); setError('')
    try { setResults(((await platformCall(`${channelPath(serverId, channelId)}/messages/search?q=${encodeURIComponent(query.trim())}`)).messages || []).reverse()) }
    catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }
  return <Modal title={`#${channelName} içinde ara`} onClose={onClose}>
    <form className={styles.searchRow} onSubmit={search}>
      <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Mesajlarda ara" aria-label="Mesajlarda ara" maxLength={100} />
      <button type="submit" className={shared.primary} disabled={busy}>{busy ? 'Aranıyor…' : 'Ara'}</button>
    </form>
    {error && <p className={shared.errorBox} role="alert">{error}</p>}
    <MessageList messages={results} empty="Sonuç yok. Başka bir kelime dene." />
  </Modal>
}

export function PinsPanel({ serverId, channelId, canManage, onClose }) {
  const [messages, setMessages] = useState(null)
  const [error, setError] = useState('')
  const load = () => platformCall(`${channelPath(serverId, channelId)}/pins`).then(result => setMessages((result.messages || []).slice().reverse())).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [serverId, channelId])
  const unpin = async message => {
    try { await platformCall(`${channelPath(serverId, channelId)}/pins/${encodeURIComponent(message.id)}`, 'DELETE'); load() } catch (reason) { setError(reason.message) }
  }
  return <Modal title="Sabitlenmiş mesajlar" onClose={onClose}>
    {error && <p className={shared.errorBox} role="alert">{error}</p>}
    <MessageList messages={messages} empty="Bu kanalda sabitlenmiş mesaj yok. Bir mesaja sağ tıklayıp sabitleyebilirsin." action={canManage ? message => <button type="button" className={shared.ghost} onClick={() => unpin(message)}>Kaldır</button> : null} />
  </Modal>
}

const LEVELS = [
  ['all', 'Tüm mesajlar', 'Her yeni mesajda ses ve bildirim.'],
  ['mentions', 'Yalnızca bahsedilmeler', 'Sadece senden bahsedildiğinde.'],
  ['none', 'Hiçbiri', 'Kanal sessize alınır, rozet de gösterilmez.'],
]

export function NotificationMenu({ channelId, onClose }) {
  const [level, setLevel] = useState(() => getChannelNotificationLevel(channelId))
  const choose = value => { setChannelNotificationLevel(channelId, value); setLevel(value) }
  return <Modal title="Kanal bildirimleri" onClose={onClose}>
    <div className={styles.levels} role="radiogroup" aria-label="Bildirim düzeyi">
      {LEVELS.map(([value, label, hint]) => <label key={value} className={level === value ? styles.levelActive : ''}>
        <input type="radio" name="channel-notification-level" checked={level === value} onChange={() => choose(value)} />
        <span><b>{label}</b><small>{hint}</small></span>
      </label>)}
    </div>
  </Modal>
}
