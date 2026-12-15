import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiUrl } from '../../utils/api'
import { getAuthToken } from '../../utils/authSession'
import styles from './PlatformParts.module.css'

// Anket, alt başlık, zamanlanmış etkinlik, uygulama mağazası ve gömülü etkinlik arayüzleri.
// Sunucu tarafı: server/src/platformFeatures.js ve channelMessages.js
export async function platformCall(path, method = 'GET', body) {
  const response = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${getAuthToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
  if (response.status === 204) return {}
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(<div className={styles.backdrop} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className={`${styles.modal} ${wide ? styles.wide : ''}`} role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Kapat">×</button></header>
      {children}
    </section>
  </div>, document.body)
}

// ---------------------------------------------------------------- Anket
export function MessagePoll({ message, serverId, channelId, meId }) {
  const poll = message.poll
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!poll) return null
  const total = poll.answers.reduce((sum, answer) => sum + answer.voterIds.length, 0)
  const ended = poll.closed || Date.parse(poll.expiresAt) <= Date.now()
  const mine = poll.answers.filter(answer => answer.voterIds.includes(meId)).map(answer => answer.id)
  const vote = async answerId => {
    if (ended || busy) return
    const next = poll.allowMultiselect ? (mine.includes(answerId) ? mine.filter(id => id !== answerId) : [...mine, answerId]) : (mine.includes(answerId) ? [] : [answerId])
    setBusy(true); setError('')
    try { await platformCall(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(message.id)}/poll`, 'PUT', { answerIds: next }) }
    catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }
  const remaining = Math.max(0, Date.parse(poll.expiresAt) - Date.now())
  const left = remaining > 3600_000 ? `${Math.round(remaining / 3600_000)} saat kaldı` : `${Math.max(1, Math.round(remaining / 60000))} dakika kaldı`
  return <div className={styles.poll}>
    <strong>{poll.question}</strong>
    <small>{poll.allowMultiselect ? 'Birden çok seçenek seçebilirsin' : 'Bir seçenek seç'}</small>
    <div className={styles.answers}>{poll.answers.map(answer => {
      const share = total ? Math.round(answer.voterIds.length / total * 100) : 0
      const picked = mine.includes(answer.id)
      return <button key={answer.id} type="button" className={`${styles.answer} ${picked ? styles.answerPicked : ''}`} disabled={ended || busy} onClick={() => vote(answer.id)} aria-pressed={picked}>
        <span className={styles.answerFill} style={{ width: `${ended || mine.length ? share : 0}%` }} />
        <span className={styles.answerText}>{answer.text}</span>
        {(ended || mine.length > 0) && <span className={styles.answerShare}>{share}% · {answer.voterIds.length}</span>}
      </button>
    })}</div>
    <small>{total} oy · {ended ? 'Anket sona erdi' : left}</small>
    {error && <small className={styles.error}>{error}</small>}
  </div>
}

export function PollComposer({ serverId, channelId, onClose, onError }) {
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState(['', ''])
  const [hours, setHours] = useState(24)
  const [multi, setMulti] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    try {
      await platformCall(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/messages`, 'POST', { poll: { question, answers: answers.filter(item => item.trim()), durationHours: hours, allowMultiselect: multi } })
      onClose()
    } catch (reason) { onError?.(reason.message) } finally { setBusy(false) }
  }
  return <Modal title="Anket oluştur" onClose={onClose}>
    <form className={styles.form} onSubmit={submit}>
      <label>Soru<input value={question} maxLength={300} onChange={event => setQuestion(event.target.value)} placeholder="Ne sormak istiyorsun?" required autoFocus /></label>
      <fieldset><legend>Seçenekler</legend>{answers.map((answer, index) => <div key={index} className={styles.answerRow}>
        <input value={answer} maxLength={55} onChange={event => setAnswers(list => list.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} placeholder={`Seçenek ${index + 1}`} required={index < 2} />
        {answers.length > 2 && <button type="button" onClick={() => setAnswers(list => list.filter((_, itemIndex) => itemIndex !== index))} aria-label="Seçeneği kaldır">×</button>}
      </div>)}
        {answers.length < 10 && <button type="button" className={styles.ghost} onClick={() => setAnswers(list => [...list, ''])}>Seçenek ekle</button>}</fieldset>
      <div className={styles.inline}>
        <label>Süre<select value={hours} onChange={event => setHours(Number(event.target.value))}>{[[1, '1 saat'], [4, '4 saat'], [8, '8 saat'], [24, '1 gün'], [72, '3 gün'], [168, '1 hafta']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className={styles.check}><input type="checkbox" checked={multi} onChange={event => setMulti(event.target.checked)} />Çoklu seçim</label>
      </div>
      <div className={styles.actions}><button type="button" className={styles.ghost} onClick={onClose}>İptal</button><button type="submit" className={styles.primary} disabled={busy || !question.trim() || answers.filter(item => item.trim()).length < 2}>Gönder</button></div>
    </form>
  </Modal>
}

// ---------------------------------------------------------------- Alt başlık
export function ThreadComposer({ serverId, channelId, message, onClose, onCreated, onError }) {
  const [name, setName] = useState(() => String(message?.content || '').slice(0, 60) || 'Yeni alt başlık')
  const [busy, setBusy] = useState(false)
  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    try { const result = await platformCall(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/threads`, 'POST', { name, messageId: message?.id }); onCreated?.(result.thread); onClose() }
    catch (reason) { onError?.(reason.message); onClose() } finally { setBusy(false) }
  }
  return <Modal title="Alt başlık oluştur" onClose={onClose}>
    <form className={styles.form} onSubmit={submit}>
      <label>Alt başlık adı<input value={name} maxLength={100} onChange={event => setName(event.target.value)} required autoFocus /></label>
      <div className={styles.actions}><button type="button" className={styles.ghost} onClick={onClose}>İptal</button><button type="submit" className={styles.primary} disabled={busy || !name.trim()}>Oluştur</button></div>
    </form>
  </Modal>
}

// ---------------------------------------------------------------- Zamanlanmış etkinlikler
export function EventsPanel({ server, canManage, onClose }) {
  const [events, setEvents] = useState(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', description: '', startAt: '', channelId: '', location: '' })
  const [error, setError] = useState('')
  const voiceChannels = (server.channels || []).filter(channel => channel.type === 'voice')
  const load = () => platformCall(`/api/servers/${encodeURIComponent(server.id)}/scheduled-events`).then(result => setEvents(result.events || [])).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [server.id])
  const toggleInterest = async event => {
    try { const result = await platformCall(`/api/servers/${encodeURIComponent(server.id)}/scheduled-events/${event.id}/interested`, event.interested ? 'DELETE' : 'PUT'); setEvents(list => list.map(item => item.id === event.id ? result.event : item)) }
    catch (reason) { setError(reason.message) }
  }
  const create = async submitEvent => {
    submitEvent.preventDefault()
    setError('')
    try {
      await platformCall(`/api/servers/${encodeURIComponent(server.id)}/scheduled-events`, 'POST', { ...form, startAt: form.startAt ? new Date(form.startAt).toISOString() : '', channelId: form.channelId || null })
      setCreating(false); setForm({ name: '', description: '', startAt: '', channelId: '', location: '' }); load()
    } catch (reason) { setError(reason.message) }
  }
  const remove = async event => { try { await platformCall(`/api/servers/${encodeURIComponent(server.id)}/scheduled-events/${event.id}`, 'DELETE'); load() } catch (reason) { setError(reason.message) } }
  return <Modal title="Etkinlikler" onClose={onClose}>
    {error && <p className={styles.errorBox} role="alert">{error}</p>}
    {!creating && <>
      {events === null ? <p className={styles.muted}>Yükleniyor…</p> : !events.length ? <p className={styles.muted}>Yaklaşan etkinlik yok.</p> : <ul className={styles.events}>{events.map(event => <li key={event.id}>
        <time>{new Date(event.startAt).toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</time>
        <strong>{event.name}</strong>
        {event.description && <p>{event.description}</p>}
        <small>{event.channelId ? `Ses: ${voiceChannels.find(channel => String(channel.id) === String(event.channelId))?.name || 'kanal'}` : event.location} · {event.interestedCount} kişi ilgileniyor</small>
        <div className={styles.actionsLeft}><button type="button" className={event.interested ? styles.primary : styles.ghost} onClick={() => toggleInterest(event)}>{event.interested ? 'İlgileniyorum' : 'İlgilen'}</button>{canManage && <button type="button" className={styles.ghost} onClick={() => remove(event)}>Sil</button>}</div>
      </li>)}</ul>}
      {canManage && <button type="button" className={styles.primary} onClick={() => setCreating(true)}>Etkinlik oluştur</button>}
    </>}
    {creating && <form className={styles.form} onSubmit={create}>
      <label>Ad<input value={form.name} maxLength={100} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} required autoFocus /></label>
      <label>Açıklama<textarea rows={3} value={form.description} maxLength={1000} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} /></label>
      <label>Başlangıç<input type="datetime-local" value={form.startAt} onChange={event => setForm(current => ({ ...current, startAt: event.target.value }))} required /></label>
      <label>Ses kanalı<select value={form.channelId} onChange={event => setForm(current => ({ ...current, channelId: event.target.value }))}><option value="">Ses kanalı yok (konum yaz)</option>{voiceChannels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}</select></label>
      {!form.channelId && <label>Konum<input value={form.location} maxLength={100} onChange={event => setForm(current => ({ ...current, location: event.target.value }))} placeholder="Örn. Discord dışı turnuva sitesi" required /></label>}
      <div className={styles.actions}><button type="button" className={styles.ghost} onClick={() => setCreating(false)}>Vazgeç</button><button type="submit" className={styles.primary}>Oluştur</button></div>
    </form>}
  </Modal>
}

// ---------------------------------------------------------------- Uygulama mağazası
export function AppStore({ appId, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = () => platformCall(`/api/applications/${encodeURIComponent(appId)}/store`).then(setData).catch(reason => setError(reason.message))
  useEffect(() => { load() }, [appId])
  const buy = async sku => {
    setError(''); setNotice('')
    try { const result = await platformCall(`/api/applications/${encodeURIComponent(appId)}/skus/${encodeURIComponent(sku.id)}/purchase`, 'POST'); setNotice(`${sku.name} satın alındı. Kalan DuckCoin: ${result.coins}`); load() }
    catch (reason) { setError(reason.message) }
  }
  const cancel = async entitlement => { try { await platformCall(`/users/@me/entitlements/${entitlement.id}`, 'DELETE'); load() } catch (reason) { setError(reason.message) } }
  const owned = useMemo(() => new Map((data?.entitlements || []).filter(item => item.active).map(item => [item.skuId, item])), [data])
  return <Modal title={data ? `${data.application.name} mağazası` : 'Mağaza'} onClose={onClose}>
    {error && <p className={styles.errorBox} role="alert">{error}</p>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {!data ? <p className={styles.muted}>Yükleniyor…</p> : !data.skus.length ? <p className={styles.muted}>Bu uygulamanın satışta ürünü yok.</p> : <ul className={styles.skus}>{data.skus.map(sku => {
      const item = owned.get(sku.id)
      return <li key={sku.id}>
        <div><strong>{sku.name}</strong><small>{sku.description}{sku.description ? ' · ' : ''}{sku.type === 'subscription' ? `${sku.periodDays} günlük abonelik` : sku.type === 'consumable' ? 'Tüketilebilir' : 'Kalıcı'}</small>{item?.endsAt && <small>{item.canceledAt ? 'İptal edildi, bitiş' : 'Yenilenme'}: {new Date(item.endsAt).toLocaleDateString('tr-TR')}</small>}</div>
        {item && sku.type === 'subscription' && !item.canceledAt ? <button type="button" className={styles.ghost} onClick={() => cancel(item)}>Aboneliği iptal et</button>
          : item && sku.type === 'durable' ? <span className={styles.ownedTag}>Sahipsin</span>
          : <button type="button" className={styles.primary} onClick={() => buy(sku)}>{sku.price} DuckCoin</button>}
      </li>
    })}</ul>}
  </Modal>
}

// ---------------------------------------------------------------- Gömülü etkinlik (ses kanalında)
export function ActivityLauncher({ serverId, channelId, onClose, onStarted }) {
  const [apps, setApps] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { platformCall(`/api/servers/${encodeURIComponent(serverId)}/voice/${encodeURIComponent(channelId)}/activities`).then(result => setApps(result.applications || [])).catch(reason => setError(reason.message)) }, [serverId, channelId])
  const start = async app => {
    try { const result = await platformCall(`/api/servers/${encodeURIComponent(serverId)}/voice/${encodeURIComponent(channelId)}/activities`, 'POST', { applicationId: app.id }); onStarted?.(result.activity); onClose() }
    catch (reason) { setError(reason.message) }
  }
  return <Modal title="Etkinlik başlat" onClose={onClose}>
    {error && <p className={styles.errorBox} role="alert">{error}</p>}
    {apps === null ? <p className={styles.muted}>Yükleniyor…</p> : !apps.length ? <p className={styles.muted}>Bu sunucuda etkinlik sunan bir uygulama yok. Etkinlik desteği olan bir botu sunucuna eklediğinde burada görünür.</p>
      : <ul className={styles.skus}>{apps.map(app => <li key={app.id}><div><strong>{app.name}</strong><small>{app.description}</small></div><button type="button" className={styles.primary} onClick={() => start(app)}>Başlat</button></li>)}</ul>}
  </Modal>
}

// Ses kanalındaki herkes aynı gömülü uygulamayı görür. Uygulama postMessage ile bağlam ve kimlik ister.
export function ActivityFrame({ activity, serverId, channelId, me, onStop }) {
  useEffect(() => {
    if (!activity) return undefined
    const origin = (() => { try { return new URL(activity.url).origin } catch { return '' } })()
    const onMessage = async event => {
      if (event.origin !== origin || !event.data || typeof event.data !== 'object') return
      const reply = data => event.source?.postMessage({ nonce: event.data.nonce, ...data }, origin)
      if (event.data.cmd === 'ready') reply({ cmd: 'context', instanceId: activity.instanceId, applicationId: activity.applicationId, serverId: String(serverId), channelId: String(channelId), user: { id: me?.id, username: me?.username, displayName: me?.displayName } })
      if (event.data.cmd === 'authorize') {
        try { reply({ cmd: 'authorize', code: (await platformCall('/api/activities/authorize', 'POST', { applicationId: activity.applicationId })).code }) }
        catch (error) { reply({ cmd: 'error', message: error.message }) }
      }
      // Duckie Embedded SDK komutları (duckie.js/embedded)
      try {
        if (event.data.cmd === 'getParticipants') reply({ cmd: 'getParticipants', participants: (await platformCall(`/api/servers/${encodeURIComponent(serverId)}/voice/${encodeURIComponent(channelId)}/activities/participants`)).participants })
        if (event.data.cmd === 'setActivity') reply({ cmd: 'setActivity', activity: (await platformCall('/api/activities/presence', 'POST', { applicationId: activity.applicationId, activity: event.data.activity ?? null })).activity })
        if (event.data.cmd === 'getChannel') reply({ cmd: 'getChannel', channel: { id: String(channelId), serverId: String(serverId) } })
        if (event.data.cmd === 'getUser') reply({ cmd: 'getUser', user: { id: me?.id, username: me?.username, displayName: me?.displayName, avatar: me?.avatar || null } })
        if (event.data.cmd === 'subscribe') { subscribed.add(String(event.data.event)); reply({ cmd: 'subscribe', event: event.data.event }) }
        if (event.data.cmd === 'openExternalLink') {
          // Yalnızca https bağlantıları, kullanıcı onayıyla yeni sekmede açılır
          const url = String(event.data.url || '')
          if (/^https:\/\//.test(url) && window.confirm(`Bu uygulama dış bir bağlantı açmak istiyor:\n${url}\nAçılsın mı?`)) window.open(url, '_blank', 'noopener,noreferrer')
          reply({ cmd: 'openExternalLink', opened: true })
        }
        if (event.data.cmd === 'close') onStop?.()
      } catch (error) { reply({ cmd: 'error', message: error.message }) }
    }
    const subscribed = new Set()
    const frame = () => document.querySelector(`iframe[data-activity-instance="${activity.instanceId}"]`)
    const onParticipants = async event => {
      if (!subscribed.has('participantsUpdate') || String(event.detail?.channelId) !== String(channelId)) return
      try { frame()?.contentWindow?.postMessage({ cmd: 'event', event: 'participantsUpdate', data: (await platformCall(`/api/servers/${encodeURIComponent(serverId)}/voice/${encodeURIComponent(channelId)}/activities/participants`)).participants }, origin) } catch {}
    }
    window.addEventListener('message', onMessage)
    window.addEventListener('duckie:activity-participants', onParticipants)
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('duckie:activity-participants', onParticipants) }
  }, [activity, serverId, channelId, me?.id])
  if (!activity) return null
  const src = `${activity.url}${activity.url.includes('?') ? '&' : '?'}instance_id=${encodeURIComponent(activity.instanceId)}&channel_id=${encodeURIComponent(channelId)}&server_id=${encodeURIComponent(serverId)}`
  return <div className={styles.activity}>
    <header><span>{activity.application?.name || 'Etkinlik'}</span><button type="button" className={styles.ghost} onClick={onStop}>Etkinliği bitir</button></header>
    <iframe data-activity-instance={activity.instanceId} title={activity.application?.name || 'Etkinlik'} src={src} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-pointer-lock" allow="autoplay; fullscreen; clipboard-write" />
  </div>
}
