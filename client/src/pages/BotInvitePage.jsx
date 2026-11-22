import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import useStore from '../store/useStore'
import { developerRequest } from './DeveloperPage'
import { INVITE_PERMISSIONS } from './DeveloperExtras'
import styles from './BotInvitePage.module.css'

// OAuth2 bot daveti: /oauth2/authorize?client_id=<bot kimliği>&scope=bot
// Kullanıcı kapsamları (identify, email, guilds, connections) için onay ekranı
function UserConsent({ params }) {
  const [info, setInfo] = useState(null)
  // webhook.incoming: uygulamanın mesaj göndereceği sunucu ve kanal
  const servers = useStore(state => state.servers)
  const [hookServerId, setHookServerId] = useState('')
  const [hookChannelId, setHookChannelId] = useState('')
  const hookServer = servers.find(server => String(server.id) === hookServerId)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const query = `client_id=${encodeURIComponent(params.get('client_id') || '')}&scope=${encodeURIComponent(params.get('scope') || '')}&redirect_uri=${encodeURIComponent(params.get('redirect_uri') || '')}`
  useEffect(() => { developerRequest(`/api/oauth2/authorize?${query}`).then(setInfo).catch(reason => setError(reason.message)) }, [query])
  const decide = async allow => {
    const redirect = params.get('redirect_uri') || ''
    if (!allow) { if (/^https?:\/\//.test(redirect)) { const target = new URL(redirect); target.searchParams.set('error', 'access_denied'); if (params.get('state')) target.searchParams.set('state', params.get('state')); window.location.assign(target.toString()) } else window.history.back(); return }
    setBusy(true); setError('')
    try { window.location.assign((await developerRequest('/api/oauth2/authorize', { method: 'POST', body: JSON.stringify({ clientId: params.get('client_id'), scope: params.get('scope'), redirectUri: redirect, state: params.get('state') || undefined, codeChallenge: params.get('code_challenge') || undefined, ...(info?.needsWebhookChannel ? { webhook: { serverId: hookServerId, channelId: hookChannelId } } : {}) }) })).redirect) }
    catch (reason) { setError(reason.message); setBusy(false) }
  }
  return <main className={styles.invite}><section className={styles.inviteCard}>
    {info && <div className={styles.inviteHead}><i style={{ background: info.application.avatarColor }}>{info.application.avatar ? <img src={info.application.avatar} alt="" /> : info.application.name.slice(0, 1).toUpperCase()}</i><div><h1>{info.application.name}</h1><small>Duckie hesabına erişmek istiyor</small></div></div>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {info && <><p className={styles.muted}>İzin verirsen bu uygulama şunları yapabilir:</p>
      {info.needsWebhookChannel && <>
        <label>Webhook sunucusu<select value={hookServerId} onChange={event => { setHookServerId(event.target.value); setHookChannelId('') }}><option value="">Sunucu seç</option>{servers.map(server => <option key={server.id} value={server.id}>{server.name}</option>)}</select></label>
        <label>Webhook kanalı<select value={hookChannelId} disabled={!hookServer} onChange={event => setHookChannelId(event.target.value)}><option value="">Kanal seç</option>{(hookServer?.channels || []).filter(channel => channel.type === 'text').map(channel => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}</select></label>
      </>}
      <ul className={styles.rules}>{info.scopes.map(item => <li key={item.scope}>{item.description}</li>)}</ul>
      <p className={styles.muted}>Parolana, mesajlarına ve hesabının yönetimine erişemez. İzni istediğin zaman Ayarlar &gt; Gizlilik ve Güvenlik'ten geri alabilirsin.</p></>}
    <div className={styles.inviteActions}><button type="button" className={styles.ghost} onClick={() => decide(false)}>Vazgeç</button>{info && <button type="button" className={styles.primary} disabled={busy} onClick={() => decide(true)}>İzin ver</button>}</div>
  </section></main>
}

// Bot ekleme kuralı (sunucuda da aynısı uygulanır): sahip, yönetici veya "Bot daveti" (inviteBots) izinli rol
export function canInviteBots(server, userId) {
  if (!server || !userId) return false
  if (String(server.ownerId) === String(userId)) return true
  const member = (server.members || []).find(item => String(item.id) === String(userId))
  const roleIds = new Set((member?.roleIds || []).map(String))
  const permissions = (server.roles || []).filter(role => roleIds.has(String(role.id))).flatMap(role => role.permissions || [])
  return permissions.includes('administrator') || permissions.includes('inviteBots')
}

const PERMISSION_LABELS = Object.fromEntries(INVITE_PERMISSIONS)

function ServerIcon({ server }) {
  return <span className={styles.serverIcon} style={{ background: server.icon ? 'transparent' : server.color || 'var(--accent-strong)' }} aria-hidden="true">
    {server.icon ? <img src={server.icon} alt="" /> : (server.letter || (server.name || 'S').trim().slice(0, 1)).toLocaleUpperCase('tr-TR')}
  </span>
}

const CheckIcon = ({ size = 12 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
const InfoIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
const AlertIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></svg>
const VerifiedIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 2 2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z" /><path d="m8 12.2 2.7 2.7L16.2 9.4" fill="none" stroke="#0b0f14" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
const ChevronIcon = () => <svg className={styles.chevron} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>

function ServerPicker({ servers, value, onChange }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const selected = servers.find(server => String(server.id) === value)
  useEffect(() => {
    if (!open) return
    const onDown = event => { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    const onKey = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return <div className={styles.picker} ref={rootRef}>
    <button type="button" id="bot-server-picker" className={styles.pickerButton} aria-haspopup="listbox" aria-expanded={open} disabled={!servers.length} onClick={() => setOpen(current => !current)}>
      {selected ? <ServerIcon server={selected} /> : <span className={`${styles.serverIcon} ${styles.emptyIcon}`} aria-hidden="true">?</span>}
      <span>{selected ? selected.name : servers.length ? 'Sunucu seç' : 'Bot ekleyebileceğin sunucu yok'}</span>
      {servers.length > 0 && <ChevronIcon />}
    </button>
    {open && <ul className={styles.menu} role="listbox" aria-labelledby="bot-server-picker">
      {servers.map(server => <li key={server.id}>
        <button type="button" role="option" aria-selected={String(server.id) === value} className={styles.option} onClick={() => { onChange(String(server.id)); setOpen(false) }}>
          <ServerIcon server={server} /><span>{server.name}</span>{String(server.id) === value && <CheckIcon size={16} />}
        </button>
      </li>)}
    </ul>}
  </div>
}

export default function BotInvitePage() {
  const [params] = useSearchParams()
  const botId = params.get('client_id') || ''
  const scopes = String(params.get('scope') || '').split(/[\s+]+/).filter(Boolean)
  // Davet bağlantısındaki izinler (permissions=manageMessages,kickMembers): botun kendi rolüne verilir
  const requestedPermissions = String(params.get('permissions') || '').split(/[\s,+]+/).filter(Boolean)
  const servers = useStore(state => state.servers)
  const meId = useStore(state => state.me?.id)
  const refreshJoinedServers = useStore(state => state.refreshJoinedServers)
  const [bot, setBot] = useState(null)
  const [serverId, setServerId] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { void refreshJoinedServers?.() }, [refreshJoinedServers])
  useEffect(() => {
    if (!botId || !scopes.includes('bot')) { setError('Davet bağlantısı geçersiz.'); return }
    developerRequest(`/api/developer/bots/${encodeURIComponent(botId)}/public`).then(result => setBot(result.bot)).catch(reason => setError(reason.message))
  }, [botId, params])
  // Yalnızca bot ekleme yetkisi olan sunucular listelenir
  const allowed = servers.filter(server => canInviteBots(server, meId))
  useEffect(() => { if (!allowed.some(server => String(server.id) === serverId)) setServerId(String(allowed[0]?.id || '')) }, [allowed.map(server => server.id).join(','), serverId])

  const install = async () => {
    setBusy(true); setError('')
    try {
      const result = await developerRequest(`/api/developer/bots/${encodeURIComponent(botId)}/install`, { method: 'POST', body: JSON.stringify({ serverId, permissions: requestedPermissions }) })
      setDone({ server: allowed.find(server => String(server.id) === serverId), already: Boolean(result.alreadyInstalled) })
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  if (scopes.length && !scopes.includes('bot')) return <UserConsent params={params} />
  const disabledReason = !bot ? '' : !allowed.length ? 'Bot ekleyebileceğin bir sunucu yok.' : !serverId ? 'Devam etmek için bir sunucu seç.' : ''
  return <main className={styles.invite}>
    <section className={styles.inviteCard} aria-busy={!bot && !error}>
      {bot ? <div className={styles.inviteHead}>
        <i style={{ background: bot.avatarColor }}>{bot.avatar ? <img src={bot.avatar} alt="" /> : bot.name.slice(0, 1).toUpperCase()}</i>
        <div>
          <h1>{bot.name}<span className={styles.botTag}>BOT</span>{bot.verified && <span className={styles.verified} title="Doğrulanmış bot" aria-label="Doğrulanmış bot"><VerifiedIcon /></span>}</h1>
          <small>{bot.username ? `@${bot.username} · ` : ''}{done ? 'Sunucuna eklendi' : 'Sunucuna eklenmek istiyor'}</small>
        </div>
      </div> : !error && <div className={styles.skeleton} role="status" aria-label="Bot bilgileri yükleniyor" />}

      {done ? <div className={styles.success} role="status">
        <span className={styles.successIcon}><CheckIcon size={28} /></span>
        <h2>{done.already ? 'Bot bu sunucuda zaten var' : 'Bot sunucuya eklendi'}</h2>
        {done.server && <p>{bot?.name} artık <strong>{done.server.name}</strong> sunucusunda.</p>}
      </div> : <>
        {bot?.description && <p className={styles.description}>{bot.description}</p>}
        {bot && <div>
          <p className={styles.sectionLabel}>Sunucuya ekle</p>
          <ServerPicker servers={allowed} value={serverId} onChange={setServerId} />
          <p className={styles.help}><InfoIcon /><span>Bot ekleyebilmek için sunucu sahibi, yönetici ya da <strong>Bot daveti</strong> izni olan bir rolün sahibi olmalısın. Bu izin Sunucu Ayarları &gt; Roller bölümünden verilir.</span></p>
        </div>}
        {bot && requestedPermissions.length > 0 && <div>
          <p className={styles.sectionLabel}>Bot şu izinleri istiyor</p>
          <ul className={styles.permissions}>{requestedPermissions.map(permission => <li key={permission}><span className={styles.check}><CheckIcon /></span>{PERMISSION_LABELS[permission] || permission}</li>)}</ul>
          <p className={styles.help}><InfoIcon /><span>Bu izinler bota ait bir role yazılır; yalnızca sende de olan izinler verilir.</span></p>
        </div>}
      </>}

      {error && <p className={styles.error} role="alert"><AlertIcon /><span>{error}</span></p>}

      <div className={styles.inviteActions}>
        {done ? <>
          <Link to="/" className={styles.ghost}>Duckie'ye dön</Link>
          {done.server && <Link to={`/servers/${done.server.id}`} className={styles.primary}>Sunucuya git</Link>}
        </> : <>
          <Link to="/" className={styles.ghost}>Vazgeç</Link>
          {bot && <button type="button" className={styles.primary} disabled={busy || !serverId} aria-describedby={disabledReason ? 'bot-invite-reason' : undefined} onClick={install}>{busy ? 'Ekleniyor…' : 'Yetkilendir'}</button>}
          {disabledReason && <p id="bot-invite-reason" className={styles.reason}>{disabledReason}</p>}
        </>}
      </div>
    </section>
  </main>
}
