import { createHash, randomBytes } from 'node:crypto'
import { getAccountRecord, getFriendIds, saveAccounts } from './auth.js'

// Hesap bağlantıları: Roblox, Twitch, Epic Games (Fortnite) ve Riot Games (VALORANT).
//  - Roblox: profil açıklamasına yazılan tek kullanımlık kodla doğrulanır (anahtar gerekmez).
//  - Twitch: TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET ayarlıysa Twitch girişiyle doğrulanır;
//    ayarlı değilse kullanıcı adı doğrulanmamış olarak kaydedilir.
//  - Epic ve Riot: herkese açık bir "partiye katıl" API'si olmadığından oyun içi ad kaydedilir;
//    "Katıl" isteği arkadaşa Duckie üzerinden iletilir.
const PROVIDERS = {
  roblox: { label: 'Roblox', pattern: /^[A-Za-z0-9_]{3,20}$/, hint: 'Roblox kullanıcı adı' },
  twitch: { label: 'Twitch', pattern: /^[A-Za-z0-9_]{3,25}$/, hint: 'Twitch kullanıcı adı' },
  epic: { label: 'Epic Games', pattern: /^[^\u0000-\u001f<>]{3,32}$/, hint: 'Epic görünen adı' },
  riot: { label: 'Riot Games', pattern: /^[^\u0000-\u001f<>#]{3,16}#[A-Za-z0-9]{3,5}$/, hint: 'Riot kimliği (Ad#ETİKET)' },
}
const JOINABLE = new Set(['roblox', 'epic', 'riot'])
const joinRequests = new Map()

const publicOrigin = () => String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')

function profileUrl(provider, connection) {
  if (provider === 'roblox' && connection.id) return `https://www.roblox.com/users/${encodeURIComponent(connection.id)}/profile`
  if (provider === 'twitch') return `https://www.twitch.tv/${encodeURIComponent(connection.name)}`
  return null
}

const ownView = user => Object.fromEntries(Object.entries(user.connections || {}).filter(([provider]) => PROVIDERS[provider]).map(([provider, connection]) => [provider, {
  name: connection.name, verified: Boolean(connection.verified), visible: connection.visible !== false, joinEnabled: Boolean(connection.joinEnabled), url: profileUrl(provider, connection),
}]))

export function getMyConnections(req, res) {
  res.json({
    connections: ownView(req.authUser),
    providers: Object.entries(PROVIDERS).map(([id, provider]) => ({ id, label: provider.label, joinable: JOINABLE.has(id), available: Boolean(clientFor(id)) })),
  })
}

// ---- Gerçek hesap bağlama (OAuth 2.0 + PKCE)
// Kullanıcı "Bağla"ya basınca sağlayıcının giriş sayfasına gider, giriş yapıp onay verir, Duckie'ye
// döner; hesap kimliği ve adı sağlayıcıdan doğrulanmış olarak alınır. Erişim anahtarı saklanmaz.
// Her sağlayıcı için geliştirici uygulaması oluşturulup .env'e istemci kimliği ve gizli anahtar yazılır;
// yönlendirme adresi: <PUBLIC_ORIGIN>/api/connections/<sağlayıcı>/callback
const OAUTH = {
  roblox: {
    env: ['ROBLOX_CLIENT_ID', 'ROBLOX_CLIENT_SECRET'],
    authorize: 'https://apis.roblox.com/oauth/v1/authorize', token: 'https://apis.roblox.com/oauth/v1/token', scope: 'openid profile',
    async account(accessToken) {
      const info = await getJson('https://apis.roblox.com/oauth/v1/userinfo', { Authorization: `Bearer ${accessToken}` })
      return { id: String(info.sub), name: String(info.preferred_username || info.name || info.nickname || '') }
    },
  },
  twitch: {
    env: ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET'], fallbackEnv: ['IGDB_CLIENT_ID', 'IGDB_CLIENT_SECRET'],
    authorize: 'https://id.twitch.tv/oauth2/authorize', token: 'https://id.twitch.tv/oauth2/token', scope: '',
    async account(accessToken, client) {
      const data = (await getJson('https://api.twitch.tv/helix/users', { 'Client-ID': client.id, Authorization: `Bearer ${accessToken}` })).data?.[0]
      return { id: String(data?.id || ''), name: String(data?.login || '') }
    },
    revoke: (client, token) => fetch('https://id.twitch.tv/oauth2/revoke', { method: 'POST', body: new URLSearchParams({ client_id: client.id, token }) }).catch(() => {}),
  },
  epic: {
    env: ['EPIC_CLIENT_ID', 'EPIC_CLIENT_SECRET'],
    authorize: 'https://www.epicgames.com/id/authorize', token: 'https://api.epicgames.dev/epic/oauth/v2/token', scope: 'basic_profile', basicAuth: true,
    async account(accessToken, _client, tokenResponse) {
      const accountId = String(tokenResponse.account_id || '')
      const list = await getJson(`https://api.epicgames.dev/epic/id/v2/accounts?accountId=${encodeURIComponent(accountId)}`, { Authorization: `Bearer ${accessToken}` })
      return { id: accountId, name: String((Array.isArray(list) ? list[0] : null)?.displayName || '') }
    },
  },
  riot: {
    env: ['RIOT_CLIENT_ID', 'RIOT_CLIENT_SECRET'],
    authorize: 'https://auth.riotgames.com/authorize', token: 'https://auth.riotgames.com/token', scope: 'openid', basicAuth: true,
    async account(accessToken) {
      const data = await getJson('https://europe.api.riotgames.com/riot/account/v1/accounts/me', { Authorization: `Bearer ${accessToken}` })
      return { id: String(data.puuid || ''), name: data.gameName ? `${data.gameName}#${data.tagLine}` : '' }
    },
  },
}

async function getJson(url, headers) {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`)
  return response.json()
}
function clientFor(provider) {
  const config = OAUTH[provider]
  if (!config) return null
  for (const names of [config.env, config.fallbackEnv].filter(Boolean)) {
    const id = process.env[names[0]]?.trim(), secret = process.env[names[1]]?.trim()
    if (id && secret) return { id, secret }
  }
  return null
}
const redirectFor = provider => `${publicOrigin()}/api/connections/${provider}/callback`
const oauthStates = new Map()

export function startConnection(req, res) {
  const provider = String(req.params.provider || '')
  const config = OAUTH[provider]
  if (!config) return res.status(404).json({ message: 'Bu bağlantı türü desteklenmiyor.' })
  const client = clientFor(provider)
  if (!client) return res.status(503).json({ message: `${PROVIDERS[provider].label} bağlantısı henüz etkin değil. Site yöneticisinin ${PROVIDERS[provider].label} geliştirici uygulamasını ayarlaması gerekiyor.`, code: 'CONNECTION_NOT_CONFIGURED' })
  for (const [key, value] of oauthStates) if (value.expiresAt < Date.now()) oauthStates.delete(key)
  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  oauthStates.set(state, { provider, userId: req.authUser.id, verifier, expiresAt: Date.now() + 10 * 60 * 1000 })
  const params = new URLSearchParams({ client_id: client.id, redirect_uri: redirectFor(provider), response_type: 'code', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
  if (config.scope) params.set('scope', config.scope)
  res.json({ url: `${config.authorize}?${params}` })
}

export async function finishConnection(req, res) {
  const provider = String(req.params.provider || '')
  const done = result => res.redirect(`/settings?section=connections&connection=${encodeURIComponent(provider)}&result=${result}`)
  const pending = oauthStates.get(String(req.query.state || ''))
  oauthStates.delete(String(req.query.state || ''))
  const config = OAUTH[provider], client = clientFor(provider)
  const user = pending && pending.provider === provider && pending.expiresAt > Date.now() ? getAccountRecord(pending.userId) : null
  if (!config || !client || !user || typeof req.query.code !== 'string') return done(req.query.error === 'access_denied' ? 'denied' : 'failed')
  try {
    const body = new URLSearchParams({ grant_type: 'authorization_code', code: req.query.code, redirect_uri: redirectFor(provider), code_verifier: pending.verifier })
    const headers = { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }
    if (config.basicAuth) headers.Authorization = `Basic ${Buffer.from(`${client.id}:${client.secret}`).toString('base64')}`
    else { body.set('client_id', client.id); body.set('client_secret', client.secret) }
    const tokenResponse = await fetch(config.token, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) })
    if (!tokenResponse.ok) throw new Error(`token ${tokenResponse.status}`)
    const token = await tokenResponse.json()
    const account = await config.account(token.access_token, client, token)
    config.revoke?.(client, token.access_token)
    if (!account.id || !account.name) throw new Error('hesap bilgisi alınamadı')
    const previous = user.connections?.[provider]
    user.connections = { ...(user.connections || {}), [provider]: { id: account.id, name: account.name.slice(0, 40), verified: true, visible: previous?.visible ?? true, joinEnabled: previous?.joinEnabled ?? JOINABLE.has(provider), connectedAt: Date.now() } }
    await saveAccounts()
    done('connected')
  } catch (error) {
    console.warn(`[connections] ${provider} bağlantısı başarısız:`, error?.message || error)
    done('failed')
  }
}

// Görünürlük ve katılım ayarları (hesap yalnızca giriş akışıyla bağlanır)
export async function updateConnection(req, res) {
  const provider = String(req.params.provider || '')
  if (!PROVIDERS[provider]) return res.status(404).json({ message: 'Bu bağlantı türü desteklenmiyor.' })
  const connection = req.authUser.connections?.[provider] ? { ...req.authUser.connections[provider] } : null
  if (!connection) return res.status(404).json({ message: 'Önce hesabı bağla.' })
  if (req.body?.visible !== undefined) connection.visible = Boolean(req.body.visible)
  if (req.body?.joinEnabled !== undefined) connection.joinEnabled = JOINABLE.has(provider) && Boolean(req.body.joinEnabled)
  req.authUser.connections = { ...(req.authUser.connections || {}), [provider]: connection }
  await saveAccounts()
  res.json({ connections: ownView(req.authUser) })
}

export async function deleteConnection(req, res) {
  const provider = String(req.params.provider || '')
  if (req.authUser.connections?.[provider]) {
    const { [provider]: _removed, ...rest } = req.authUser.connections
    req.authUser.connections = rest
    await saveAccounts()
  }
  res.json({ connections: ownView(req.authUser) })
}

// Başka bir kullanıcının profilinde görünen bağlantılar. Katılım yalnızca arkadaşlara açıktır.
export function getUserConnections(req, res) {
  const target = getAccountRecord(req.params.userId)
  if (!target) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
  const isSelf = target.id === req.authUser.id
  const isFriend = getFriendIds(req.authUser.id).includes(target.id)
  const connections = Object.entries(target.connections || {})
    .filter(([provider, connection]) => PROVIDERS[provider] && connection.visible !== false)
    .map(([provider, connection]) => ({ provider, label: PROVIDERS[provider].label, name: connection.name, verified: Boolean(connection.verified), url: profileUrl(provider, connection), canJoin: !isSelf && isFriend && JOINABLE.has(provider) && Boolean(connection.joinEnabled) }))
  res.json({ connections })
}

// "Duckie üzerinden katıl": yalnızca arkadaşlar ve yalnızca katılım açıksa
export async function joinUserGame(req, res) {
  const provider = String(req.params.provider || '')
  const target = getAccountRecord(req.params.userId)
  const connection = target?.connections?.[provider]
  if (!target || !connection || !JOINABLE.has(provider)) return res.status(404).json({ message: 'Bu kullanıcının bağlı hesabı yok.' })
  if (target.id === req.authUser.id || !getFriendIds(req.authUser.id).includes(target.id)) return res.status(403).json({ message: 'Yalnızca arkadaşlarının oyununa katılabilirsin.' })
  if (!connection.joinEnabled || connection.visible === false) return res.status(403).json({ message: 'Bu kullanıcı oyununa katılımı kapatmış.' })
  const key = `${req.authUser.id}:${target.id}:${provider}`
  if ((joinRequests.get(key) || 0) > Date.now() - 15_000) return res.status(429).json({ message: 'Az önce istek gönderdin. Biraz bekle.' })
  joinRequests.set(key, Date.now())
  if (joinRequests.size > 5000) for (const [item, stamp] of joinRequests) if (stamp < Date.now() - 60_000) joinRequests.delete(item)
  const requesterGameName = req.authUser.connections?.[provider]?.name || null
  req.notifyUser?.(target.id, 'game:join-request', { provider, label: PROVIDERS[provider].label, from: { id: req.authUser.id, displayName: req.authUser.displayName || req.authUser.username, gameName: requesterGameName } })

  if (provider === 'roblox') {
    // Roblox, oyuncunun bulunduğu sunucuyu yalnızca "herkes katılabilir" ayarı açıksa bildirir
    let placeId = null, gameId = null, inGame = false
    try {
      const response = await fetch('https://presence.roblox.com/v1/presence/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ userIds: [Number(connection.id)] }), signal: AbortSignal.timeout(8_000) })
      const presence = response.ok ? (await response.json()).userPresences?.[0] : null
      inGame = presence?.userPresenceType === 2
      if (presence?.placeId && presence?.gameId) { placeId = String(presence.placeId); gameId = String(presence.gameId) }
    } catch { /* profil sayfasına düş */ }
    const direct = placeId && /^\d+$/.test(placeId) && /^[0-9a-f-]{36}$/i.test(gameId)
    return res.json({
      provider, name: connection.name, direct: Boolean(direct), inGame,
      launchUrl: direct ? `roblox://experiences/start?placeId=${placeId}&gameInstanceId=${gameId}` : null,
      webUrl: profileUrl('roblox', connection),
      message: direct ? `${connection.name} adlı oyuncunun oyununa bağlanılıyor.` : 'Roblox profil sayfası açıldı; oradaki "Katıl" düğmesiyle oyuna gir. Arkadaşına katılma isteğin iletildi.',
    })
  }
  // Epic ve Riot partiye doğrudan katılma API'si sunmaz: istek arkadaşa iletilir, oyun içi ad kopyalanır
  res.json({
    provider, name: connection.name, direct: false, copy: connection.name,
    launchUrl: provider === 'epic' ? 'com.epicgames.launcher://apps/Fortnite?action=launch&silent=true' : null,
    message: `${PROVIDERS[provider].label} adı kopyalandı: ${connection.name}. Katılma isteğin arkadaşına iletildi; seni gruba davet edebilir.`,
  })
}
