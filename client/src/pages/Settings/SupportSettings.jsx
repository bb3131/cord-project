import { useCallback, useEffect, useState } from 'react'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import styles from './Settings.module.css'

const STATUS_LABELS = { open: 'Yanıt bekliyor', answered: 'Yanıtlandı', closed: 'Kapatıldı' }

async function supportRequest(path, method = 'GET', body) {
  const response = await fetch(apiUrl(path), {
    method,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'Destek isteği tamamlanamadı.')
  return result
}

// Destek: talep oluştur, taleplerini ve ekibin yanıtlarını gör.
export default function SupportSettings() {
  const [tickets, setTickets] = useState([])
  const [selected, setSelected] = useState(null)
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try { setTickets((await supportRequest('/api/support/tickets')).tickets || []) }
    catch (reason) { setError(reason.message) }
  }, [])
  useEffect(() => { void load() }, [load])

  const open = async id => {
    setError('')
    try { setSelected(await supportRequest(`/api/support/tickets/${id}`)) }
    catch (reason) { setError(reason.message) }
  }
  const submit = async event => {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      const created = await supportRequest('/api/support/tickets', 'POST', { subject, message })
      setSubject(''); setMessage('')
      setNotice('Talebin ekibe iletildi. Yanıt geldiğinde Duckie botu sana mesaj gönderecek.')
      await load()
      await open(created.id)
    } catch (reason) { setError(reason.message) }
    finally { setBusy(false) }
  }

  return <section className={`${styles.section} ${styles.supportSection}`}>
    <h2>Destek</h2>
    <p className={styles.hint}>Bir sorun mu yaşıyorsun? Duckie ekibine yaz. Yanıtsız kalan talepler 24 saat sonra, kapatılan talepler 1 saat sonra silinir.</p>
    <form className={styles.supportForm} onSubmit={submit}>
      <label>Konu<input value={subject} onChange={event => setSubject(event.target.value)} minLength={4} maxLength={100} placeholder="Kısaca sorunun ne?" required /></label>
      <label>Mesaj<textarea value={message} onChange={event => setMessage(event.target.value)} minLength={5} maxLength={4000} rows={4} placeholder="Ne oldu, ne zaman oldu? Ayrıntı ne kadar çoksa o kadar hızlı yardımcı olabiliriz." required /></label>
      <button type="submit" className={styles.connectionButton} disabled={busy}>{busy ? 'Gönderiliyor…' : 'Talep oluştur'}</button>
    </form>
    {notice && <p className={styles.connectionNotice} role="status">{notice}</p>}
    {error && <p className={styles.connectionError} role="alert">{error}</p>}
    <div className={styles.supportLayout}>
      <div className={styles.blockedList}>
        {tickets.length ? tickets.map(ticket => <button type="button" key={ticket.id} className={`${styles.blockedRow} ${styles.supportTicket} ${selected?.ticket?.id === ticket.id ? styles.supportTicketActive : ''}`} onClick={() => open(ticket.id)}>
          <span className={styles.blockedIdentity}><strong>{ticket.subject}</strong><small>{new Date(ticket.updatedAt).toLocaleString('tr-TR')} · {ticket.messageCount} mesaj</small></span>
          <span className={`${styles.supportStatus} ${styles[`supportStatus_${ticket.status}`] || ''}`}>{STATUS_LABELS[ticket.status] || ticket.status}</span>
        </button>) : <div className={styles.blockedEmpty}><span>?</span><strong>Henüz destek talebin yok</strong><p>Oluşturduğun talepler burada görünür.</p></div>}
      </div>
      {selected && <article className={styles.supportThread} aria-label={`${selected.ticket.subject} yazışması`}>
        <header><strong>{selected.ticket.subject}</strong><small>{STATUS_LABELS[selected.ticket.status] || selected.ticket.status}</small></header>
        {selected.messages.map(item => <div key={item.id} className={`${styles.supportMessage} ${item.authorType === 'admin' ? styles.supportMessageAdmin : ''}`}>
          <small>{item.authorType === 'admin' ? 'Duckie ekibi' : 'Sen'} · {new Date(item.createdAt).toLocaleString('tr-TR')}</small>
          <p>{item.body}</p>
        </div>)}
      </article>}
    </div>
  </section>
}
