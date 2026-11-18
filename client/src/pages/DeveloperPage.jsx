import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiUrl } from '../utils/api'
import { getAuthToken } from '../utils/authSession'
import { appConfirm } from '../utils/appDialog'
import { ActivitySection, InteractionsSection, InviteBuilder, OAuthExtras, StoreSection } from './DeveloperExtras'
import styles from './DeveloperPage.module.css'

// Geliştirici Portalı: uygulama (bot) oluşturma, genel bilgiler, OAuth2 davet bağlantısı ve bot ayarları.
export const DEVELOPER_SITE = typeof window !== 'undefined' && /^https?:/.test(window.location.origin) && !window.location.origin.includes('tauri.localhost') ? window.location.origin : 'https://duckie.com.tr'
export const botInviteUrl = botId => `${DEVELOPER_SITE}/oauth2/authorize?client_id=${botId}&scope=bot`

export async function developerRequest(path, options = {}) {
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: { Authorization: `Bearer ${getAuthToken()}`, ...(typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
    cache: 'no-store',
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.message || 'İşlem tamamlanamadı.')
  return result
}

const exampleCode = `// npm install socket.io-client dotenv
// .env dosyası:  DUCKIE_BOT_TOKEN=bot-anahtarin
import 'dotenv/config'
import { io } from 'socket.io-client'

const TOKEN = process.env.DUCKIE_BOT_TOKEN
const API = '${DEVELOPER_SITE}'

// Bağlanınca bot çevrimiçi görünür
const socket = io(API, { auth: { botToken: TOKEN } })
socket.on('connect', () => socket.emit('dm:register'))

socket.on('message:new', async ({ kind, serverId, channelId, message }) => {
  if (kind !== 'channel' || message.author.isBot) return
  if (message.content === '!ping') {
    await fetch(\`\${API}/api/bot/v1/servers/\${serverId}/channels/\${channelId}/messages\`, {
      method: 'POST',
      headers: { Authorization: \`Bot \${TOKEN}\`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Pong!' }),
    })
  }
})`

const ENDPOINTS = [
  ['GET', '/api/bot/v1/me', 'Botun kendi bilgileri'],
  ['GET', '/api/bot/v1/servers', 'Botun eklendiği sunucular ve kanalları'],
  ['GET', '/api/bot/v1/servers/{sunucu}/channels/{kanal}/messages', 'Kanalın son 200 mesajı'],
  ['POST', '/api/bot/v1/servers/{sunucu}/channels/{kanal}/messages', 'Mesaj gönder: { "content": "metin" }'],
  ['DELETE', '/api/bot/v1/servers/{sunucu}/channels/{kanal}/messages/{mesaj}', 'Mesaj sil'],
]
const SECTIONS = [['general', 'Genel Bilgi'], ['oauth', 'OAuth2'], ['bot', 'Bot'], ['interactions', 'Etkileşimler'], ['store', 'Mağaza'], ['activity', 'Etkinlik'], ['api', 'API ve Örnek']]
const NAV_ICONS = {
  general: 'M4 5h16v14H4V5Zm2 2v10h12V7H6Zm2 2h5v2H8V9Zm0 4h8v2H8v-2Z',
  oauth: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm0 5a2.5 2.5 0 0 1 1 4.8V15h-2v-3.2A2.5 2.5 0 0 1 12 7Z',
  bot: 'M11 2h2v3h4a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h4V2ZM8.5 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM9 15v1.5h6V15H9Z',
  api: 'M8.6 7 3.6 12l5 5 1.4-1.4L6.4 12 10 8.4 8.6 7Zm6.8 0L14 8.4l3.6 3.6-3.6 3.6 1.4 1.4 5-5-5-5Z',
  interactions: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z',
  store: 'M4 7h16l-1.2 12.2A2 2 0 0 1 16.8 21H7.2a2 2 0 0 1-2-1.8L4 7Zm4 0a4 4 0 0 1 8 0h-2a2 2 0 0 0-4 0H8Z',
  activity: 'M8 5h8a6 6 0 0 1 0 12h-1.2l-2.8 2.8L9.2 17H8A6 6 0 0 1 8 5Zm-1 4v2H5v2h2v2h2v-2h2v-2H9V9H7Zm9 1a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z',
}
const NavIcon = ({ id }) => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d={NAV_ICONS[id]} /></svg>

function CopyButton({ text, label = 'Kopyala' }) {
  const [copied, setCopied] = useState(false)
  return <button type="button" className={styles.primary} onClick={() => navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {})}>{copied ? 'Kopyalandı' : label}</button>
}

function Toggle({ checked, onChange, title, description, disabled }) {
  return <label className={styles.toggle}>
    <span><strong>{title}</strong><small>{description}</small></span>
    <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
  </label>
}

// Simge / afiş yükleme alanı
function MediaField({ kind, bot, busy, onUpload, onRemove }) {
  const input = useRef(null)
  const value = kind === 'avatar' ? bot.avatar : bot.banner
  return <div className={styles.media}>
    <button type="button" className={kind === 'avatar' ? styles.iconDrop : styles.bannerDrop} style={kind === 'avatar' && !value ? { background: bot.avatarColor } : undefined} disabled={busy} onClick={() => input.current?.click()} aria-label={kind === 'avatar' ? 'Simge yükle' : 'Afiş yükle'}>
      {value ? <img src={value} alt="" /> : kind === 'avatar' ? <b>{bot.name.slice(0, 1).toUpperCase()}</b> : <span>Yüklemek için tıkla</span>}
    </button>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onUpload(kind, file) }} />
    <small>{kind === 'avatar' ? 'En boy oranı 1:1' : 'En boy oranı 17:6'} · PNG, GIF, JPG, WEBP · En çok 8 MB</small>
    {value && <button type="button" className={styles.link} disabled={busy} onClick={() => onRemove(kind)}>Kaldır</button>}
  </div>
}

export default function DeveloperPage() {
  const [bots, setBots] = useState([])
  const [limit, setLimit] = useState(10)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [section, setSection] = useState('general')
  const [newName, setNewName] = useState('')
  const [tokens, setTokens] = useState({})
  const [draft, setDraft] = useState({ name: '', description: '', tags: '' })
  const [busy, setBusy] = useState(false)

  const selected = bots.find(bot => bot.id === selectedId) || null
  const run = async (action, success) => {
    setBusy(true); setError(''); setNotice('')
    try { await action(); if (success) setNotice(success) } catch (reason) { setError(reason.message || 'İşlem tamamlanamadı.') } finally { setBusy(false) }
  }
  const replace = bot => setBots(current => current.map(item => item.id === bot.id ? bot : item))
  const load = useCallback(async () => {
    try {
      const result = await developerRequest('/api/developer/bots')
      setBots(result.bots || []); setLimit(result.limit || 10)
      setSelectedId(current => current && result.bots?.some(bot => bot.id === current) ? current : result.bots?.[0]?.id || '')
    } catch (reason) { setError(reason.message) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (selected) setDraft({ name: selected.name, description: selected.description, tags: (selected.tags || []).join(', ') }) }, [selected?.id, selected?.name, selected?.description, (selected?.tags || []).join(',')])

  const create = event => {
    event.preventDefault()
    run(async () => {
      const result = await developerRequest('/api/developer/bots', { method: 'POST', body: JSON.stringify({ name: newName }) })
      setTokens(current => ({ ...current, [result.bot.id]: result.token }))
      setBots(current => [...current, result.bot]); setSelectedId(result.bot.id); setNewName(''); setSection('bot')
    }, 'Uygulama oluşturuldu. Bot anahtarını şimdi kopyala; bir daha gösterilmez.')
  }
  const patch = (body, success) => run(async () => replace((await developerRequest(`/api/developer/bots/${selected.id}`, { method: 'PATCH', body: JSON.stringify(body) })).bot), success)
  const save = () => patch({ name: draft.name, description: draft.description, tags: draft.tags.split(',').map(tag => tag.trim()).filter(Boolean) }, 'Değişiklikler kaydedildi.')
  const upload = (kind, file) => run(async () => {
    if (file.size > 8 * 1024 * 1024) throw new Error('Görsel en çok 8 MB olabilir.')
    const uploaded = await developerRequest(`/api/developer/bots/${selected.id}/media/${kind}`, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } })
    replace((await developerRequest(`/api/developer/bots/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ [kind]: uploaded.url, avatarMediaType: uploaded.mediaType }) })).bot)
  }, kind === 'avatar' ? 'Simge güncellendi.' : 'Afiş güncellendi.')
  const resetToken = async () => {
    if (!await appConfirm('Eski anahtar hemen geçersiz olur ve çalışan botun bağlantısı kesilir.', { title: 'Anahtar sıfırlansın mı?', confirmLabel: 'Sıfırla', danger: true })) return
    run(async () => {
      const result = await developerRequest(`/api/developer/bots/${selected.id}/token`, { method: 'POST' })
      setTokens(current => ({ ...current, [selected.id]: result.token }))
    }, 'Yeni anahtar üretildi. Şimdi kopyala; bir daha gösterilmez.')
  }
  const remove = async () => {
    if (!await appConfirm(`${selected.name} silinecek ve eklendiği tüm sunuculardan çıkarılacak. Bu işlem geri alınamaz.`, { title: 'Uygulama silinsin mi?', confirmLabel: 'Sil', danger: true })) return
    run(async () => { await developerRequest(`/api/developer/bots/${selected.id}`, { method: 'DELETE' }); await load() }, 'Uygulama silindi.')
  }

  return <main className={styles.page}>
    <aside className={styles.side}>
      <div className={styles.brandRow}>
        <img src="/assets/duckie-logo.png" alt="" />
        <span><b>Duckie</b><small>Geliştirici Portalı</small></span>
      </div>
      <div className={styles.sideLinks}><Link to="/" className={styles.back}>Uygulamaya dön</Link><Link to="/developers" className={styles.back}>Dokümantasyon</Link></div>
      <label className={styles.picker}>Uygulama
        <select value={selectedId} onChange={event => { setSelectedId(event.target.value); setNotice(''); setError('') }} disabled={!bots.length}>
          {!bots.length && <option value="">Uygulama yok</option>}
          {bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </select>
      </label>
      <nav className={styles.nav} aria-label="Uygulama bölümleri">
        {SECTIONS.map(([id, label]) => <button type="button" key={id} className={section === id ? styles.navActive : ''} data-icon aria-current={section === id ? 'page' : undefined} onClick={() => { setSection(id); setNotice(''); setError('') }}><NavIcon id={id} />{label}</button>)}
      </nav>
      <form onSubmit={create} className={styles.create}>
        <input value={newName} onChange={event => setNewName(event.target.value)} placeholder="Yeni uygulama adı" maxLength={32} aria-label="Yeni uygulama adı" />
        <button type="submit" className={styles.primary} disabled={busy || newName.trim().length < 2 || bots.length >= limit}>Oluştur</button>
        <small>{bots.length} / {limit} uygulama</small>
      </form>
    </aside>

    <div className={styles.content}>
      <div className={styles.glow} aria-hidden="true" />
      {selected && <header className={styles.hero}>
        <div className={styles.heroBanner} style={selected.banner ? { backgroundImage: `url(${selected.banner})` } : undefined} />
        <div className={styles.heroBody}>
          <span className={styles.heroAvatar} style={{ background: selected.avatarColor }}>{selected.avatar ? <img src={selected.avatar} alt="" /> : selected.name.slice(0, 1).toUpperCase()}</span>
          <div className={styles.heroText}><h2>{selected.name} <em>BOT</em></h2><p>@{selected.username}</p></div>
          <div className={styles.heroStats}>
            <span><b>{selected.serverCount}</b>sunucu</span>
            <span><b>{selected.public ? 'Açık' : 'Özel'}</b>görünürlük</span>
            <span><b>{(selected.tags || []).length}</b>etiket</span>
          </div>
        </div>
      </header>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {loading && <p className={styles.muted}>Yükleniyor…</p>}
      {!loading && !selected && section !== 'api' && <section><h1>Başlarken</h1><p className={styles.lead}>Soldan ilk uygulamanı oluştur. Ardından bot anahtarını alıp botunu çalıştırabilir ve OAuth2 bağlantısıyla sunucuna davet edebilirsin.</p></section>}

      {selected && section === 'general' && <section>
        <h1>Genel Bilgi</h1>
        <p className={styles.lead}>Uygulamanın adı, açıklaması ve simgesi. Bu bilgiler botunun profilinde görünür.</p>
        <div className={styles.split}>
          <div><h3>Uygulama Simgesi</h3><MediaField kind="avatar" bot={selected} busy={busy} onUpload={upload} onRemove={kind => patch({ [kind]: null }, 'Simge kaldırıldı.')} /></div>
          <div className={styles.fields}>
            <label>Ad<input value={draft.name} maxLength={32} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></label>
            <label>Açıklama (en çok 400 karakter)<small>Botunun profilindeki Hakkımda bölümünde görünür.</small><textarea value={draft.description} maxLength={400} rows={5} onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} /></label>
            <label>Etiketler (en çok 5)<small>Virgülle ayır. Örnek: moderasyon, müzik</small><input value={draft.tags} maxLength={120} onChange={event => setDraft(current => ({ ...current, tags: event.target.value }))} /></label>
            <button type="button" className={styles.primary} disabled={busy} onClick={save}>Değişiklikleri kaydet</button>
            <div className={styles.fact}><h3>Uygulama kimliği</h3><code>{selected.id}</code><CopyButton text={selected.id} /></div>
            <div className={styles.fact}><h3>Kurulum sayısı</h3><p className={styles.muted}>Botun ekli olduğu sunucu sayısı.</p><strong>{selected.serverCount} sunucu</strong></div>
            <div className={`${styles.fact} ${styles.dangerZone}`}><h3>Uygulamayı sil</h3><p className={styles.muted}>Bot kalıcı olarak silinir ve tüm sunuculardan çıkarılır.</p><button type="button" className={styles.dangerButton} disabled={busy} onClick={remove}>Uygulamayı sil</button></div>
          </div>
        </div>
      </section>}

      {selected && section === 'interactions' && <InteractionsSection app={selected} />}
      {selected && section === 'store' && <StoreSection app={selected} />}
      {selected && section === 'activity' && <ActivitySection app={selected} />}
      {selected && section === 'oauth' && <section>
        <h1>OAuth2</h1>
        <p className={styles.lead}>Botunu sunuculara davet etmek için bu bağlantıyı kullan.</p>
        <div className={styles.card}>
          <h2>İstemci bilgileri</h2>
          <div className={styles.fact}><h3>İstemci kimliği</h3><code>{selected.id}</code><CopyButton text={selected.id} /></div>
        </div>
        <div className={styles.card}>
          <h2>OAuth2 URL oluşturucu</h2>
          <p className={styles.muted}>Kapsam: <code>bot</code>. Bağlantıyı açan kişi, yönettiği bir sunucuyu seçip botu ekler.</p>
          <div className={styles.url}><code>{botInviteUrl(selected.id)}</code><CopyButton text={botInviteUrl(selected.id)} /></div>
          <ul className={styles.rules}>
            <li>Bot yalnızca Sunucu Ayarları &gt; Entegrasyonlar bölümünde <b>Bot davetine izin ver</b> seçeneği açık olan sunuculara eklenebilir.</li>
            <li>Botu ekleyen kişinin o sunucuyu yönetme yetkisi olmalıdır.</li>
            <li>{selected.public ? 'Bu bot herkese açık: bağlantıyı herkes kullanabilir.' : 'Bu bot özel: bağlantıyı yalnızca sen kullanabilirsin. Herkese açmak için Bot bölümüne git.'}</li>
          </ul>
        </div>
        <InviteBuilder app={selected} baseUrl={DEVELOPER_SITE} />
        <OAuthExtras app={selected} />
      </section>}

      {selected && section === 'bot' && <section>
        <h1>Bot</h1>
        <p className={styles.lead}>Botunun görünümü, anahtarı ve kimlerin ekleyebileceği.</p>
        <div className={styles.split}>
          <div><h3>Simge</h3><MediaField kind="avatar" bot={selected} busy={busy} onUpload={upload} onRemove={kind => patch({ [kind]: null }, 'Simge kaldırıldı.')} /></div>
          <div className={styles.fields}>
            <div><h3>Afiş</h3><MediaField kind="banner" bot={selected} busy={busy} onUpload={upload} onRemove={kind => patch({ [kind]: null }, 'Afiş kaldırıldı.')} /></div>
            <label>Kullanıcı adı<div className={styles.username}><input value={draft.name} maxLength={32} onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /><span>@{selected.username}</span></div></label>
            <button type="button" className={styles.primary} disabled={busy || draft.name === selected.name} onClick={() => patch({ name: draft.name }, 'Kullanıcı adı güncellendi.')}>Kaydet</button>
            <div className={styles.fact}>
              <h3>Token</h3>
              <p className={styles.muted}>Güvenlik için anahtar yalnızca oluşturulduğunda bir kez gösterilir. Kaybettiysen yenisini üret. Anahtarı kimseyle paylaşma; botunun <code>.env</code> dosyasında sakla.</p>
              {tokens[selected.id] && <div className={styles.url}><code>{tokens[selected.id]}</code><CopyButton text={tokens[selected.id]} /></div>}
              <button type="button" className={styles.primary} disabled={busy} onClick={resetToken}>Tokeni sıfırla</button>
            </div>
            <h2>Yetkilendirme akışı</h2>
            <Toggle title="Herkese açık bot" description="Açıkken botu herkes kendi sunucusuna ekleyebilir. Kapalıyken yalnızca sen ekleyebilirsin." checked={selected.public} disabled={busy} onChange={value => patch({ public: value }, value ? 'Bot herkese açıldı.' : 'Bot özel yapıldı.')} />
          </div>
        </div>
      </section>}

      {section === 'api' && <section>
        <h1>API ve Örnek</h1>
        <p className={styles.lead}>Botun, anahtarıyla bağlandığı anda çevrimiçi görünür; bağlantı kesilince çevrimdışı olur.</p>
        <p className={styles.muted}>Tüm ayrıntılar, olaylar ve hata kodları: <Link to="/developers">duckie.com.tr/developers</Link></p>
        <div className={styles.card}>
          <h2>Bot API'si</h2>
          <p className={styles.muted}>Her istekte <code>Authorization: Bot ANAHTAR</code> başlığını gönder. Sınır: saniyede 5 istek. Canlı olaylar için Socket.IO ile bağlan; yeni mesajlar <code>message:new</code> olayıyla gelir.</p>
          <div className={styles.endpoints}>{ENDPOINTS.map(([method, path, text]) => <div key={method + path}><b data-method={method}>{method}</b><code>{path}</code><span>{text}</span></div>)}</div>
        </div>
        <div className={styles.card}>
          <div className={styles.codeHead}><h2>Örnek bot (Node.js)</h2><CopyButton text={exampleCode} /></div>
          <pre className={styles.code}><code>{exampleCode}</code></pre>
        </div>
      </section>}
    </div>
  </main>
}
