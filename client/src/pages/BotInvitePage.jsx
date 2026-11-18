import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import useStore from '../store/useStore'
import { developerRequest } from './DeveloperPage'
import styles from './DeveloperPage.module.css'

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

export default function BotInvitePage() {
  const [params] = useSearchParams()
  const botId = params.get('client_id') || ''
  const scopes = String(params.get('scope') || '').split(/[\s+]+/).filter(Boolean)
  // Davet bağlantısındaki izinler (permissions=manageMessages,kickMembers): botun kendi rolüne verilir
  const requestedPermissions = String(params.get('permissions') || '').split(/[\s,+]+/).filter(Boolean)
  const servers = useStore(state => state.servers)
  const refreshJoinedServers = useStore(state => state.refreshJoinedServers)
  const [bot, setBot] = useState(null)
  const [serverId, setServerId] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { void refreshJoinedServers?.() }, [refreshJoinedServers])
  useEffect(() => {
    if (!botId || !scopes.includes('bot')) { setError('Davet bağlantısı geçersiz.'); return }
    developerRequest(`/api/developer/bots/${encodeURIComponent(botId)}/public`).then(result => setBot(result.bot)).catch(reason => setError(reason.message))
  }, [botId, params])
  const allowed = servers.filter(server => server.allowBotInvites)
  useEffect(() => { if (!allowed.some(server => String(server.id) === serverId)) setServerId(String(allowed[0]?.id || '')) }, [allowed.map(server => server.id).join(','), serverId])

  const install = async () => {
    setBusy(true); setError('')
    try {
      const result = await developerRequest(`/api/developer/bots/${encodeURIComponent(botId)}/install`, { method: 'POST', body: JSON.stringify({ serverId, permissions: requestedPermissions }) })
      setDone(result.alreadyInstalled ? 'Bot bu sunucuda zaten var.' : 'Bot sunucuya eklendi.')
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  if (scopes.length && !scopes.includes('bot')) return <UserConsent params={params} />
  return <main className={styles.invite}>
    <section className={styles.inviteCard}>
      {bot && <div className={styles.inviteHead}>
        <i style={{ background: bot.avatarColor }}>{bot.avatar ? <img src={bot.avatar} alt="" /> : bot.name.slice(0, 1).toUpperCase()}</i>
        <div><h1>{bot.name}</h1><small>Bu botu bir sunucuna eklemek üzeresin</small></div>
      </div>}
      {bot?.description && <p className={styles.muted}>{bot.description}</p>}
      {bot && requestedPermissions.length > 0 && !done && <><p className={styles.muted}>Bot şu izinlerle kendi rolünü alacak (yalnızca sende olan izinler verilir):</p><ul className={styles.rules}>{requestedPermissions.map(permission => <li key={permission}><code>{permission}</code></li>)}</ul></>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {done && <p className={styles.notice} role="status">{done}</p>}
      {bot && !done && <>
        <label>Sunucuya ekle
          <select value={serverId} onChange={event => setServerId(event.target.value)}>
            {!allowed.length && <option value="">Uygun sunucu yok</option>}
            {servers.map(server => <option key={server.id} value={server.id} disabled={!server.allowBotInvites}>{server.name}{server.allowBotInvites ? '' : ' (bot daveti kapalı)'}</option>)}
          </select>
        </label>
        <p className={styles.muted}>Yalnızca bot daveti açık olan ve yönetme yetkin bulunan sunuculara ekleyebilirsin. Bot daveti, Sunucu Ayarları &gt; Güvenlik Kurulumu bölümünden açılır.</p>
      </>}
      <div className={styles.inviteActions}>
        <Link to="/" className={styles.ghost}>{done ? 'Duckie\'ye dön' : 'Vazgeç'}</Link>
        {bot && !done && <button type="button" className={styles.primary} disabled={busy || !serverId} onClick={install}>Yetkilendir</button>}
      </div>
    </section>
  </main>
}
