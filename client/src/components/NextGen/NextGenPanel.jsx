import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal, platformCall } from '../Platform/PlatformParts'
import { jumpToMessage } from '../Platform/ChannelHeaderPanels'
import shared from '../Platform/PlatformParts.module.css'
import styles from './NextGen.module.css'

// Duckie Next Generation paneli: kanal başlığındaki "Yeni Nesil" düğmesi açar.
// Sunucu tarafı: server/src/nextGen.js (+ alt başlıklar için platformFeatures.js)
export const NEXT_GEN_TABS = [
  ['map', 'Harita'], ['playback', 'Oynatma'], ['branches', 'Dallar'], ['knowledge', 'Bilgi'],
  ['decisions', 'Kararlar'], ['capsules', 'Kapsül'], ['relay', 'Aktarım'], ['handoff', 'Devir'],
]
const when = value => new Date(value).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const preview = message => String(message?.content || (message?.attachments?.length ? 'Ek dosya' : '…')).slice(0, 90)
const nameOf = message => message?.author?.displayName || message?.author?.username || 'Bilinmeyen'

function useLoad(loader, deps) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const reload = () => loader().then(value => { setError(''); setData(value) }).catch(reason => setError(reason.message))
  useEffect(() => { reload() }, deps)
  return [data, reload, error, setError]
}

// ---------------------------------------------------------------- Konuşma haritası
function ConversationMap({ base, channelId }) {
  const [map, , error] = useLoad(() => platformCall(`${base}/channels/${encodeURIComponent(channelId)}/conversation-map`), [channelId])
  if (error) return <p className={shared.errorBox}>{error}</p>
  if (!map) return <p className={shared.muted}>Harita çiziliyor…</p>
  if (!map.nodes.length) return <p className={shared.muted}>Bu kanalda henüz konuşma yok.</p>
  const width = 640, height = 360, radius = Math.min(width, height) / 2 - 50
  const max = Math.max(...map.nodes.map(node => node.messages))
  const position = new Map(map.nodes.map((node, index) => {
    const angle = (index / map.nodes.length) * Math.PI * 2 - Math.PI / 2
    const distance = map.nodes.length === 1 ? 0 : radius * (index === 0 && map.nodes.length > 4 ? 0 : 1)
    return [node.id, { x: width / 2 + Math.cos(angle) * distance, y: height / 2 + Math.sin(angle) * distance }]
  }))
  const maxWeight = Math.max(1, ...map.edges.map(edge => edge.weight))
  return <div>
    <p className={shared.muted}>Son {map.messageCount} mesajda kim kiminle konuşuyor. Çizgi kalınlığı yanıt, bahsetme ve sıra alışverişinin yoğunluğunu gösterir.</p>
    <svg className={styles.map} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Konuşma ilişki haritası">
      {map.edges.map(edge => { const from = position.get(edge.source), to = position.get(edge.target); return from && to ? <line key={`${edge.source}-${edge.target}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={1 + (edge.weight / maxWeight) * 7} className={edge.replies ? styles.edgeReply : styles.edge}><title>{`${edge.replies} yanıt · ${edge.mentions} bahsetme · ${edge.turns} sıra`}</title></line> : null })}
      {map.nodes.map(node => { const point = position.get(node.id); const size = 12 + (node.messages / max) * 22; return <g key={node.id} transform={`translate(${point.x} ${point.y})`}>
        <circle r={size} className={styles.node}><title>{`${node.name}: ${node.messages} mesaj`}</title></circle>
        <text y={size + 14} textAnchor="middle" className={styles.nodeLabel}>{node.name.slice(0, 16)}</text>
      </g> })}
    </svg>
    {map.topics.length > 0 && <div className={styles.chips} aria-label="Öne çıkan konular">{map.topics.map(topic => <span key={topic.word}>{topic.word} <small>{topic.count}</small></span>)}</div>}
  </div>
}

// ---------------------------------------------------------------- Mesaj oynatma
function Playback({ base, channelId }) {
  const [data, , error] = useLoad(() => platformCall(`${base}/channels/${encodeURIComponent(channelId)}/messages?limit=200`), [channelId])
  const messages = useMemo(() => (data?.messages || []).slice().sort((left, right) => new Date(left.timestamp) - new Date(right.timestamp)), [data])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const listRef = useRef(null)
  useEffect(() => { setIndex(Math.min(1, messages.length)) }, [messages.length])
  useEffect(() => {
    if (!playing) return undefined
    if (index >= messages.length) { setPlaying(false); return undefined }
    const timer = setTimeout(() => setIndex(value => value + 1), 900 / speed)
    return () => clearTimeout(timer)
  }, [playing, index, speed, messages.length])
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [index])
  if (error) return <p className={shared.errorBox}>{error}</p>
  if (!data) return <p className={shared.muted}>Geçmiş yükleniyor…</p>
  if (!messages.length) return <p className={shared.muted}>Oynatılacak mesaj yok.</p>
  const current = messages[Math.max(0, index - 1)]
  return <div className={styles.playback}>
    <div className={styles.controls}>
      <button type="button" className={shared.primary} onClick={() => { if (index >= messages.length) setIndex(0); setPlaying(value => !value) }}>{playing ? 'Duraklat' : index >= messages.length ? 'Baştan oynat' : 'Oynat'}</button>
      <input type="range" min="0" max={messages.length} value={index} onChange={event => { setPlaying(false); setIndex(Number(event.target.value)) }} aria-label="Konuşma zaman çizelgesi" />
      <select value={speed} onChange={event => setSpeed(Number(event.target.value))} aria-label="Oynatma hızı">{[1, 2, 4, 8].map(value => <option key={value} value={value}>{value}x</option>)}</select>
    </div>
    <p className={shared.muted}>{index} / {messages.length} mesaj · {current ? when(current.timestamp) : ''}</p>
    <ol className={styles.replay} ref={listRef}>{messages.slice(Math.max(0, index - 40), index).map(message => <li key={message.id} className={styles.replayItem}><b>{nameOf(message)}</b><time>{when(message.timestamp)}</time><p>{preview(message)}</p></li>)}</ol>
  </div>
}

// ---------------------------------------------------------------- Sohbet dalları
function Branches({ base, channel, messages, initialMessage, onNavigate }) {
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/channels/${encodeURIComponent(channel.id)}/threads?archived=true`), [channel.id])
  const [name, setName] = useState(initialMessage ? preview(initialMessage).slice(0, 60) : '')
  const [messageId, setMessageId] = useState(initialMessage?.id || '')
  const create = async event => {
    event.preventDefault()
    try { const { thread } = await platformCall(`${base}/channels/${encodeURIComponent(channel.id)}/threads`, 'POST', { name, messageId: messageId || undefined, branch: true }); onNavigate(thread.id) } catch (reason) { setError(reason.message) }
  }
  const branches = (data?.threads || []).filter(thread => thread.branch)
  return <div className={styles.stack}>
    <p className={shared.muted}>Ana akışı bölmeden bir fikri ayrı bir dalda tartışın. Dal, başladığı mesaja bağlı kalır.</p>
    {error && <p className={shared.errorBox}>{error}</p>}
    <form className={shared.form} onSubmit={create}>
      <label>Dal adı<input value={name} maxLength={100} onChange={event => setName(event.target.value)} required /></label>
      <label>Başladığı mesaj<select value={messageId} onChange={event => setMessageId(event.target.value)}><option value="">Mesajsız dal</option>{messages.slice(-25).reverse().map(message => <option key={message.id} value={message.id}>{nameOf(message)}: {preview(message)}</option>)}</select></label>
      <button type="submit" className={shared.primary}>Dal aç</button>
    </form>
    <h3 className={styles.subtitle}>Bu kanalın dalları</h3>
    {!data ? <p className={shared.muted}>Yükleniyor…</p> : !branches.length ? <p className={shared.muted}>Henüz dal yok.</p> : <ul className={styles.items}>{branches.map(thread => <li key={thread.id}><button type="button" className={styles.itemButton} onClick={() => onNavigate(thread.id)}><b>{thread.name}</b><small>{thread.archived ? 'Arşivde' : 'Açık'} · {thread.memberCount} katılımcı{thread.createdAt ? ` · ${when(thread.createdAt)}` : ''}</small></button>{thread.starterMessageId && <button type="button" className={shared.ghost} onClick={() => jumpToMessage(thread.starterMessageId)}>Kaynağa git</button>}</li>)}</ul>}
    {data && <button type="button" className={shared.ghost} onClick={reload}>Yenile</button>}
  </div>
}

// ---------------------------------------------------------------- Yaşayan bilgi kütüphanesi
function Knowledge({ base, channel, initialMessage }) {
  const [query, setQuery] = useState('')
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/knowledge${query ? `?q=${encodeURIComponent(query)}` : ''}`), [query])
  const blank = { id: '', title: '', body: '', tags: '', source: null }
  const [form, setForm] = useState(initialMessage ? { ...blank, title: preview(initialMessage).slice(0, 60), body: initialMessage.content || '', source: { channelId: channel.id, messageId: initialMessage.id } } : null)
  const [history, setHistory] = useState(null)
  const save = async event => {
    event.preventDefault()
    try {
      await platformCall(`${base}/knowledge${form.id ? `/${form.id}` : ''}`, form.id ? 'PUT' : 'POST', { title: form.title, body: form.body, tags: form.tags.split(',').map(tag => tag.trim()).filter(Boolean), source: form.source || undefined })
      setForm(null); reload()
    } catch (reason) { setError(reason.message) }
  }
  const remove = async entry => { try { await platformCall(`${base}/knowledge/${entry.id}`, 'DELETE'); reload() } catch (reason) { setError(reason.message) } }
  const showHistory = async entry => { try { setHistory({ entry, revisions: (await platformCall(`${base}/knowledge/${entry.id}/history`)).revisions }) } catch (reason) { setError(reason.message) } }
  if (form) return <form className={shared.form} onSubmit={save}>
    <label>Başlık<input value={form.title} maxLength={120} onChange={event => setForm({ ...form, title: event.target.value })} required autoFocus /></label>
    <label>İçerik<textarea rows={7} value={form.body} maxLength={8000} onChange={event => setForm({ ...form, body: event.target.value })} required /></label>
    <label>Etiketler (virgülle)<input value={form.tags} onChange={event => setForm({ ...form, tags: event.target.value })} placeholder="kural, turnuva" /></label>
    {form.source && <p className={shared.muted}>Kaynak mesaj bağlanacak.</p>}
    <div className={shared.actions}><button type="button" className={shared.ghost} onClick={() => setForm(null)}>Vazgeç</button><button type="submit" className={shared.primary}>Kaydet</button></div>
  </form>
  if (history) return <div className={styles.stack}>
    <h3 className={styles.subtitle}>{history.entry.title} · geçmiş</h3>
    {!history.revisions.length ? <p className={shared.muted}>Önceki sürüm yok.</p> : <ul className={styles.items}>{history.revisions.map(revision => <li key={revision.updatedAt} className={styles.card}><b>{revision.title}</b><small>{revision.editor.displayName} · {when(revision.updatedAt)}</small><p>{revision.body}</p></li>)}</ul>}
    <button type="button" className={shared.ghost} onClick={() => setHistory(null)}>Geri</button>
  </div>
  return <div className={styles.stack}>
    <p className={shared.muted}>Sohbetlerden doğan bilgiler burada birikir; herkes düzenleyebilir, her sürüm saklanır.</p>
    {error && <p className={shared.errorBox}>{error}</p>}
    <div className={styles.controls}><input className={styles.search} value={query} onChange={event => setQuery(event.target.value)} placeholder="Kütüphanede ara" aria-label="Kütüphanede ara" /><button type="button" className={shared.primary} onClick={() => setForm(blank)}>Yeni kayıt</button></div>
    {!data ? <p className={shared.muted}>Yükleniyor…</p> : !data.entries.length ? <p className={shared.muted}>Kayıt yok.</p> : <ul className={styles.items}>{data.entries.map(entry => <li key={entry.id} className={styles.card}>
      <b>{entry.title}</b><small>{entry.editor.displayName} · {when(entry.updatedAt)}{entry.revisionCount ? ` · ${entry.revisionCount} düzenleme` : ''}</small>
      <p>{entry.body}</p>
      {entry.tags.length > 0 && <div className={styles.chips}>{entry.tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
      <div className={shared.actionsLeft}><button type="button" className={shared.ghost} onClick={() => setForm({ id: entry.id, title: entry.title, body: entry.body, tags: entry.tags.join(', '), source: null })}>Düzenle</button><button type="button" className={shared.ghost} onClick={() => showHistory(entry)}>Geçmiş</button><button type="button" className={shared.ghost} onClick={() => remove(entry)}>Sil</button></div>
    </li>)}</ul>}
    {data?.suggestions?.length > 0 && <>
      <h3 className={styles.subtitle}>Kütüphaneye eklenebilecek mesajlar</h3>
      <ul className={styles.items}>{data.suggestions.map(item => <li key={item.messageId} className={styles.card}><small>#{item.channelName} · {item.author}</small><p>{item.content}</p><div className={shared.actionsLeft}><button type="button" className={shared.ghost} onClick={() => setForm({ ...blank, title: item.content.slice(0, 60), body: item.content, source: { channelId: item.channelId, messageId: item.messageId } })}>Ekle</button></div></li>)}</ul>
    </>}
  </div>
}

// ---------------------------------------------------------------- Karar odaları
function Decisions({ base, channel, me }) {
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/decisions`), [base])
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ title: '', context: '', options: 'Evet\nHayır', hours: 24, quorum: 1 })
  const act = async (path, body) => { try { await platformCall(path, 'POST', body); reload() } catch (reason) { setError(reason.message) } }
  const create = async event => {
    event.preventDefault()
    try { await platformCall(`${base}/decisions`, 'POST', { ...form, channelId: channel.id, options: form.options.split('\n').map(item => item.trim()).filter(Boolean) }); setCreating(false); reload() } catch (reason) { setError(reason.message) }
  }
  if (creating) return <form className={shared.form} onSubmit={create}>
    <label>Karar<input value={form.title} maxLength={120} onChange={event => setForm({ ...form, title: event.target.value })} placeholder="Ör. Turnuva hangi gün olsun?" required autoFocus /></label>
    <label>Bağlam<textarea rows={3} value={form.context} maxLength={2000} onChange={event => setForm({ ...form, context: event.target.value })} placeholder="Neden karar veriyoruz, neler biliniyor?" /></label>
    <label>Seçenekler (her satıra bir tane)<textarea rows={4} value={form.options} onChange={event => setForm({ ...form, options: event.target.value })} required /></label>
    <div className={shared.inline}><label>Süre (saat)<input type="number" min="1" max="720" value={form.hours} onChange={event => setForm({ ...form, hours: event.target.value })} /></label><label>Yeter sayı (oy)<input type="number" min="1" value={form.quorum} onChange={event => setForm({ ...form, quorum: event.target.value })} /></label></div>
    <p className={shared.muted}>Karar #{channel.name} kanalına duyurulur; süre dolunca ya da kapatılınca sonuç kanala yazılır.</p>
    <div className={shared.actions}><button type="button" className={shared.ghost} onClick={() => setCreating(false)}>Vazgeç</button><button type="submit" className={shared.primary}>Karar odası aç</button></div>
  </form>
  return <div className={styles.stack}>
    {error && <p className={shared.errorBox}>{error}</p>}
    <button type="button" className={shared.primary} onClick={() => setCreating(true)}>Karar odası aç</button>
    {!data ? <p className={shared.muted}>Yükleniyor…</p> : !data.decisions.length ? <p className={shared.muted}>Henüz karar yok.</p> : <ul className={styles.items}>{data.decisions.map(decision => <li key={decision.id} className={styles.card}>
      <b>{decision.title}</b>
      <small>{decision.status === 'open' ? `Açık · son ${when(decision.deadline)}` : `Kapandı · ${decision.outcome?.label}`} · {decision.totalVotes}/{decision.quorum} oy · {decision.author.displayName}</small>
      {decision.context && <p>{decision.context}</p>}
      <div className={styles.options}>{decision.options.map((option, index) => <button key={option} type="button" disabled={decision.status !== 'open'} className={`${styles.option} ${decision.myVote === index ? styles.optionMine : ''} ${decision.outcome?.option === index ? styles.optionWin : ''}`} onClick={() => act(`${base}/decisions/${decision.id}/vote`, { option: index })}>
        <span style={{ width: `${decision.totalVotes ? (decision.counts[index] / decision.totalVotes) * 100 : 0}%` }} /><em>{option}</em><b>{decision.counts[index]}</b>
      </button>)}</div>
      {decision.status === 'open' && decision.author.id === me?.id && <div className={shared.actionsLeft}><button type="button" className={shared.ghost} onClick={() => act(`${base}/decisions/${decision.id}/close`)}>Şimdi sonuçlandır</button></div>}
    </li>)}</ul>}
  </div>
}

// ---------------------------------------------------------------- Zaman kapsülü
function Capsules({ base, channel }) {
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/capsules`), [base])
  const [content, setContent] = useState('')
  const [openAt, setOpenAt] = useState('')
  const create = async event => {
    event.preventDefault()
    try { await platformCall(`${base}/capsules`, 'POST', { channelId: channel.id, content, openAt: new Date(openAt).toISOString() }); setContent(''); setOpenAt(''); reload() } catch (reason) { setError(reason.message) }
  }
  return <div className={styles.stack}>
    <p className={shared.muted}>Bir mesajı mühürle; seçtiğin zamanda #{channel.name} kanalında açılır. O zamana kadar içeriği yalnızca sen görürsün.</p>
    {error && <p className={shared.errorBox}>{error}</p>}
    <form className={shared.form} onSubmit={create}>
      <label>Mesaj<textarea rows={3} value={content} maxLength={2000} onChange={event => setContent(event.target.value)} required /></label>
      <label>Açılış zamanı<input type="datetime-local" value={openAt} onChange={event => setOpenAt(event.target.value)} required /></label>
      <button type="submit" className={shared.primary}>Kapsülü mühürle</button>
    </form>
    {data?.capsules?.length > 0 && <ul className={styles.items}>{data.capsules.map(capsule => <li key={capsule.id} className={styles.card}>
      <b>{capsule.opened ? 'Açıldı' : `Mühürlü · ${when(capsule.openAt)} tarihinde açılacak`}</b><small>{capsule.author.displayName} · {when(capsule.createdAt)}</small>
      <p>{capsule.content ?? 'İçerik açılış zamanına kadar gizli.'}</p>
    </li>)}</ul>}
  </div>
}

// ---------------------------------------------------------------- Konuşma aktarımı
function Relay({ base, server, channel, servers, messages, initialMessage }) {
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/relays`), [base])
  const targets = servers.filter(item => String(item.id) !== String(server.id))
  const [form, setForm] = useState({ targetServerId: targets[0]?.id || '', targetChannelId: '', note: '', messageIds: initialMessage ? [initialMessage.id] : [] })
  const targetChannels = (targets.find(item => String(item.id) === String(form.targetServerId))?.channels || []).filter(item => item.type === 'text')
  const toggle = id => setForm(current => ({ ...current, messageIds: current.messageIds.includes(id) ? current.messageIds.filter(item => item !== id) : [...current.messageIds, id].slice(-25) }))
  const send = async event => {
    event.preventDefault()
    try { await platformCall(`${base}/channels/${encodeURIComponent(channel.id)}/relays`, 'POST', { ...form, targetChannelId: form.targetChannelId || targetChannels[0]?.id }); setForm(current => ({ ...current, note: '', messageIds: [] })); setError(''); reload() } catch (reason) { setError(reason.message) }
  }
  const review = async (relay, action) => { try { await platformCall(`${base}/relays/${relay.id}/${action}`, 'POST'); reload() } catch (reason) { setError(reason.message) } }
  return <div className={styles.stack}>
    <p className={shared.muted}>Seçtiğin mesajları üyesi olduğun başka bir topluluğa öner. Hedef topluluğun yöneticileri onaylarsa tartışma kaynağıyla birlikte oraya aktarılır.</p>
    {error && <p className={shared.errorBox}>{error}</p>}
    {targets.length ? <form className={shared.form} onSubmit={send}>
      <div className={shared.inline}>
        <label>Hedef topluluk<select value={form.targetServerId} onChange={event => setForm({ ...form, targetServerId: event.target.value, targetChannelId: '' })}>{targets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Kanal<select value={form.targetChannelId || targetChannels[0]?.id || ''} onChange={event => setForm({ ...form, targetChannelId: event.target.value })}>{targetChannels.map(item => <option key={item.id} value={item.id}>#{item.name}</option>)}</select></label>
      </div>
      <fieldset><legend>Aktarılacak mesajlar ({form.messageIds.length})</legend><div className={styles.pickList}>{messages.slice(-30).reverse().map(message => <label key={message.id} className={shared.check}><input type="checkbox" checked={form.messageIds.includes(message.id)} onChange={() => toggle(message.id)} />{nameOf(message)}: {preview(message)}</label>)}</div></fieldset>
      <label>Not<input value={form.note} maxLength={500} onChange={event => setForm({ ...form, note: event.target.value })} placeholder="Neden aktarıyorsun?" /></label>
      <button type="submit" className={shared.primary} disabled={!form.messageIds.length}>Onaya gönder</button>
    </form> : <p className={shared.muted}>Aktarım için başka bir topluluğa da üye olmalısın.</p>}
    <h3 className={styles.subtitle}>{data?.canReview ? 'Bu topluluğa gelen aktarımlar' : 'Bu topluluğa gönderdiğin aktarımlar'}</h3>
    {!data ? <p className={shared.muted}>Yükleniyor…</p> : !data.relays.length ? <p className={shared.muted}>Aktarım yok.</p> : <ul className={styles.items}>{data.relays.map(relay => <li key={relay.id} className={styles.card}>
      <b>{relay.from.serverName} / #{relay.from.channelName} → #{relay.to.channelName}</b>
      <small>{relay.requester.displayName} · {when(relay.createdAt)} · {{ pending: 'Onay bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi' }[relay.status]}</small>
      {relay.note && <p>{relay.note}</p>}
      <blockquote className={styles.quote}>{relay.excerpt.map(item => <p key={item.id}><b>{item.author}:</b> {item.content}</p>)}</blockquote>
      {data.canReview && relay.status === 'pending' && <div className={shared.actionsLeft}><button type="button" className={shared.primary} onClick={() => review(relay, 'approve')}>Onayla ve yayınla</button><button type="button" className={shared.ghost} onClick={() => review(relay, 'reject')}>Reddet</button></div>}
    </li>)}</ul>}
  </div>
}

// ---------------------------------------------------------------- Konuşma devri
function Handoff({ base, server, channel, me, messages, initialMessage }) {
  const [data, reload, error, setError] = useLoad(() => platformCall(`${base}/handoffs`), [base])
  const [form, setForm] = useState({ target: '', summary: '', fromMessageId: initialMessage?.id || '' })
  const members = (server.members || []).filter(member => member.id !== me?.id && !member.isBot)
  const roles = (server.roles || []).filter(role => role.name !== '@everyone')
  const create = async event => {
    event.preventDefault()
    const [kind, id] = form.target.split(':')
    try { await platformCall(`${base}/handoffs`, 'POST', { channelId: channel.id, summary: form.summary, fromMessageId: form.fromMessageId || undefined, ...(kind === 'role' ? { toRoleId: id } : { toUserId: id }) }); setForm({ target: '', summary: '', fromMessageId: '' }); reload() } catch (reason) { setError(reason.message) }
  }
  const act = async (handoff, action) => { try { await platformCall(`${base}/handoffs/${handoff.id}`, 'POST', { action }); reload() } catch (reason) { setError(reason.message) } }
  const myRoleIds = new Set((server.members || []).find(member => member.id === me?.id)?.roleIds || [])
  const isRecipient = handoff => handoff.to?.id === me?.id || (handoff.toRoleId && myRoleIds.has(handoff.toRoleId))
  return <div className={styles.stack}>
    <p className={shared.muted}>Bir konuşmayı kişiye ya da ekibe (role) özetiyle devret. Devralan kabul edince kanal bilgilendirilir.</p>
    {error && <p className={shared.errorBox}>{error}</p>}
    <form className={shared.form} onSubmit={create}>
      <label>Devralan<select value={form.target} onChange={event => setForm({ ...form, target: event.target.value })} required><option value="">Kişi veya ekip seç</option><optgroup label="Kişiler">{members.map(member => <option key={member.id} value={`user:${member.id}`}>{member.serverNickname || member.displayName || member.username}</option>)}</optgroup>{roles.length > 0 && <optgroup label="Ekipler">{roles.map(role => <option key={role.id} value={`role:${role.id}`}>@{role.name}</option>)}</optgroup>}</select></label>
      <label>Özet<textarea rows={3} value={form.summary} maxLength={1500} onChange={event => setForm({ ...form, summary: event.target.value })} placeholder="Nerede kaldık, ne bekleniyor?" required /></label>
      <label>Başladığı mesaj<select value={form.fromMessageId} onChange={event => setForm({ ...form, fromMessageId: event.target.value })}><option value="">Seçme</option>{messages.slice(-25).reverse().map(message => <option key={message.id} value={message.id}>{nameOf(message)}: {preview(message)}</option>)}</select></label>
      <button type="submit" className={shared.primary}>Devret</button>
    </form>
    {data?.handoffs?.length > 0 && <ul className={styles.items}>{data.handoffs.map(handoff => <li key={handoff.id} className={styles.card}>
      <b>{handoff.from.displayName} → {handoff.to ? handoff.to.displayName : `@${handoff.toRoleName}`}</b>
      <small>#{handoff.channelName} · {when(handoff.createdAt)} · {{ pending: 'Bekliyor', accepted: `${handoff.acceptedBy?.displayName || ''} devraldı`, done: 'Tamamlandı' }[handoff.status]}</small>
      <p>{handoff.summary}</p>
      <div className={shared.actionsLeft}>
        {handoff.fromMessageId && <button type="button" className={shared.ghost} onClick={() => jumpToMessage(handoff.fromMessageId)}>Mesaja git</button>}
        {handoff.status === 'pending' && isRecipient(handoff) && <button type="button" className={shared.primary} onClick={() => act(handoff, 'accept')}>Devral</button>}
        {handoff.status === 'accepted' && (handoff.acceptedBy?.id === me?.id || handoff.from.id === me?.id) && <button type="button" className={shared.ghost} onClick={() => act(handoff, 'done')}>Tamamlandı</button>}
      </div>
    </li>)}</ul>}
  </div>
}

export default function NextGenPanel({ server, channel, me, servers, messages, initial, onNavigate, onClose }) {
  const [tab, setTab] = useState(initial?.tab || 'map')
  const base = `/api/servers/${encodeURIComponent(server.id)}`
  const props = { base, server, channel, me, servers, messages, initialMessage: initial?.message || null }
  return <Modal title={`Yeni Nesil · #${channel.name}`} onClose={onClose} wide>
    <nav className={styles.tabs} role="tablist" aria-label="Yeni nesil özellikler">{NEXT_GEN_TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? styles.tabActive : ''} onClick={() => setTab(id)}>{label}</button>)}</nav>
    <div className={styles.tabBody}>
    {tab === 'map' && <ConversationMap {...props} channelId={channel.id} />}
    {tab === 'playback' && <Playback {...props} channelId={channel.id} />}
    {tab === 'branches' && <Branches {...props} onNavigate={threadId => { onClose(); onNavigate(threadId) }} />}
    {tab === 'knowledge' && <Knowledge {...props} />}
    {tab === 'decisions' && <Decisions {...props} />}
    {tab === 'capsules' && <Capsules {...props} />}
    {tab === 'relay' && <Relay {...props} />}
    {tab === 'handoff' && <Handoff {...props} />}
    </div>
  </Modal>
}
