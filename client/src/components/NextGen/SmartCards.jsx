import { useState } from 'react'
import { Modal, platformCall } from '../Platform/PlatformParts'
import shared from '../Platform/PlatformParts.module.css'
import styles from './NextGen.module.css'

// Akıllı mesaj kartları: kontrol listesi, katılım (RSVP), ilerleme. Sunucu: nextGen.js (createCard, actOnCard)
const cardPath = (serverId, channelId) => `/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`
const RSVP = [['yes', 'Katılıyorum'], ['maybe', 'Belki'], ['no', 'Katılamam']]

export function SmartCard({ message, serverId, channelId, meId, members = [] }) {
  const [error, setError] = useState('')
  const card = message.card
  const act = body => platformCall(`${cardPath(serverId, channelId)}/messages/${encodeURIComponent(message.id)}/card`, 'POST', body).then(() => setError('')).catch(reason => setError(reason.message))
  const nameOf = id => { const member = members.find(item => item.id === id); return member?.serverNickname || member?.displayName || member?.username || 'biri' }
  return <div className={styles.smartCard}>
    <header><b>{card.title}</b><small>{{ checklist: 'Kontrol listesi', rsvp: 'Katılım', progress: 'İlerleme' }[card.type]}</small></header>
    {card.type === 'checklist' && <ul className={styles.checklist}>{card.items.map((item, index) => <li key={index}><label><input type="checkbox" checked={Boolean(item.doneBy)} onChange={() => act({ index })} /><span className={item.doneBy ? styles.done : ''}>{item.label}</span>{item.doneBy && <small>{nameOf(item.doneBy)}</small>}</label></li>)}
      <li className={styles.cardMeta}>{card.items.filter(item => item.doneBy).length} / {card.items.length} tamam</li></ul>}
    {card.type === 'rsvp' && <>
      {card.when && <p className={styles.cardMeta}>{card.when}</p>}
      <div className={styles.rsvp}>{RSVP.map(([value, label]) => { const count = Object.values(card.responses || {}).filter(answer => answer === value).length; return <button key={value} type="button" className={card.responses?.[meId] === value ? styles.rsvpActive : ''} onClick={() => act({ answer: value })}>{label} <b>{count}</b></button> })}</div>
    </>}
    {card.type === 'progress' && <>
      <ol className={styles.steps}>{card.steps.map((step, index) => <li key={index} className={index < card.current ? styles.stepDone : index === card.current ? styles.stepNow : ''}>{step}</li>)}</ol>
      {card.ownerId === meId && <div className={shared.actionsLeft}><button type="button" className={shared.ghost} disabled={card.current === 0} onClick={() => act({ direction: 'back' })}>Geri al</button><button type="button" className={shared.primary} disabled={card.current >= card.steps.length} onClick={() => act({ direction: 'next' })}>Sonraki adım</button></div>}
    </>}
    {error && <p className={shared.errorBox} role="alert">{error}</p>}
  </div>
}

export function SmartCardComposer({ serverId, channelId, onClose, onError }) {
  const [type, setType] = useState('checklist')
  const [title, setTitle] = useState('')
  const [items, setItems] = useState('')
  const [when, setWhen] = useState('')
  const submit = async event => {
    event.preventDefault()
    try { await platformCall(`${cardPath(serverId, channelId)}/cards`, 'POST', { type, title, when, items: items.split('\n').map(item => item.trim()).filter(Boolean) }); onClose() } catch (reason) { onError?.(reason.message) }
  }
  return <Modal title="Akıllı kart gönder" onClose={onClose}>
    <form className={shared.form} onSubmit={submit}>
      <label>Kart türü<select value={type} onChange={event => setType(event.target.value)}><option value="checklist">Kontrol listesi (herkes işaretler)</option><option value="rsvp">Katılım (katılıyorum / belki / katılamam)</option><option value="progress">İlerleme (adım adım)</option></select></label>
      <label>Başlık<input value={title} maxLength={120} onChange={event => setTitle(event.target.value)} required autoFocus /></label>
      {type === 'rsvp' ? <label>Ne zaman / nerede<input value={when} maxLength={80} onChange={event => setWhen(event.target.value)} placeholder="Ör. Cumartesi 20.00, ses kanalı" /></label>
        : <label>{type === 'progress' ? 'Adımlar' : 'Maddeler'} (her satıra bir tane)<textarea rows={5} value={items} onChange={event => setItems(event.target.value)} required /></label>}
      <div className={shared.actions}><button type="button" className={shared.ghost} onClick={onClose}>Vazgeç</button><button type="submit" className={shared.primary}>Gönder</button></div>
    </form>
  </Modal>
}
