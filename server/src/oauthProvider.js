import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { getFederatedFriends, getFederatedProfile } from './auth.js'
import { getFederatedDirectMessageConversation, getFederatedDmParticipants, sendFederatedDirectMessage } from './directMessages.js'
import { getFederatedServers } from './invites.js'
import { replaceFileAtomically } from './filePersistence.js'
import { apiEndpoint, platformApis } from './platformApis.js'
import { dataFile } from './dataStorage.js'

const storePath = process.env.DUCKIE_OAUTH_STORE_FILE || dataFile('oauth-provider.json')
const allowedScopes = new Set(['read:profile', 'read:servers', 'read:friends', 'read:dms', 'read:messages', 'send:messages'])
const scopeLabels = {
  'read:profile': 'Duckie profilini görüntüleme',
  'read:servers': 'Duckie sunucularını görüntüleme',
  'read:friends': 'Duckie arkadaşlarını görüntüleme',
  'read:dms': 'Duckie DM sohbet katılımcılarını görüntüleme',
  'read:messages': 'Duckie DM mesaj geçmişini görüntüleme',
  'send:messages': 'Duckie arkadaşlarına DM gönderme',
}
const scopeDescriptions = {
  'read:dms': 'Sohbet ettiğin Duckie kullanıcılarını listeler; mesaj içeriklerini içermez.',
  'read:messages': 'Arkadaşlarınla yaptığın Duckie DM’lerinin mesaj geçmişini okur.',
  'send:messages': 'Duckie arkadaşlarına senin adına metin mesajı gönderir.',
}
const pendingRequests = new Map()
let writeQueue = Promise.resolve()

function config() {
  const redirectUris = String(process.env.DUCKIE_OAUTH_REDIRECT_URIS || '')
    .split(',')
    .map(uri => uri.trim())
    .filter(Boolean)
  return {
    clientId: String(process.env.DUCKIE_OAUTH_CLIENT_ID || 'duckie-client').trim(),
    clientName: String(process.env.DUCKIE_OAUTH_CLIENT_NAME || 'Duckie uygulaması').trim(),
    redirectUris,
    ready: Boolean(platformApis.duckie.origin && platformApis.duckie.key && redirectUris.length),
  }
}

const hash = value => createHash('sha256').update(String(value || '')).digest('hex')
const randomToken = () => randomBytes(32).toString('base64url')

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''))
  const b = Buffer.from(String(right || ''))
  return a.length === b.length && timingSafeEqual(a, b)
}

function oauthError(res, status, error, description) {
  res.set('Cache-Control', 'no-store').status(status).json({ error, error_description: description })
}

function validRedirectUri(value, registered) {
  if (!registered.includes(value)) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname)) && !url.hash
  } catch { return false }
}

function consentPageUrl(requestId) {
  const origin = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',')[0].trim()
  const url = new URL('/oauth/consent', origin)
  url.searchParams.set('request', requestId)
  return url.toString()
}

async function readStore() {
  try {
    const store = JSON.parse(await readFile(storePath, 'utf8'))
    return { codes: [], accessTokens: [], refreshTokens: [], ...store }
  } catch (error) {
    if (error.code === 'ENOENT') return { codes: [], accessTokens: [], refreshTokens: [] }
    throw error
  }
}

function updateStore(update) {
  const operation = writeQueue.then(async () => {
    const store = await readStore()
    const result = update(store)
    await replaceFileAtomically(storePath, JSON.stringify(store, null, 2), 'utf8')
    return result
  })
  writeQueue = operation.catch(() => {})
  return operation
}

function cleanup(store, now = Date.now()) {
  store.codes = store.codes.filter(item => item.expiresAt > now)
  store.accessTokens = store.accessTokens.filter(item => item.expiresAt > now)
  store.refreshTokens = store.refreshTokens.filter(item => item.expiresAt > now)
}

function parseClientCredentials(req) {
  const registered = config()
  if (!registered.ready || !safeEqual(req.body?.client_id, registered.clientId) || !safeEqual(req.get('x-api-key'), platformApis.duckie.key)) return null
  return registered
}

function issueTokenPair(store, userId, clientId, scopes, familyId = randomToken()) {
  const accessToken = randomToken()
  const refreshToken = randomToken()
  const now = Date.now()
  cleanup(store, now)
  store.accessTokens.push({ tokenHash: hash(accessToken), familyId, userId, clientId, scopes, expiresAt: now + 60 * 60 * 1000 })
  store.refreshTokens.push({ tokenHash: hash(refreshToken), familyId, userId, clientId, scopes, expiresAt: now + 30 * 24 * 60 * 60 * 1000 })
  return { access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: 3600, scope: scopes.join(' ') }
}

export function beginDuckieAuthorization(req, res) {
  const registered = config()
  if (!registered.ready) return oauthError(res, 503, 'server_error', 'Duckie OAuth client is not configured.')
  if (req.query.response_type !== 'code') return oauthError(res, 400, 'unsupported_response_type', 'Only the authorization code flow is supported.')
  const clientId = String(req.query.client_id || '')
  const redirectUri = String(req.query.redirect_uri || '')
  const state = String(req.query.state || '')
  const challenge = String(req.query.code_challenge || '')
  const method = String(req.query.code_challenge_method || '')
  const scopes = [...new Set(String(req.query.scope || '').split(/\s+/).filter(Boolean))]
  if (!safeEqual(clientId, registered.clientId) || !validRedirectUri(redirectUri, registered.redirectUris)) return oauthError(res, 400, 'invalid_request', 'Client or redirect URI is not registered.')
  if (!state || state.length > 512 || method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return oauthError(res, 400, 'invalid_request', 'Valid state and PKCE S256 parameters are required.')
  if (!scopes.length || scopes.some(scope => !allowedScopes.has(scope))) return oauthError(res, 400, 'invalid_scope', 'One or more requested scopes are not supported.')
  const now = Date.now()
  for (const [id, pending] of pendingRequests) if (pending.expiresAt <= now) pendingRequests.delete(id)
  if (pendingRequests.size >= 2000) return oauthError(res, 429, 'temporarily_unavailable', 'Too many pending authorization requests.')
  const requestId = randomToken()
  pendingRequests.set(requestId, { clientId, redirectUri, state, challenge, scopes, expiresAt: now + 10 * 60 * 1000 })
  res.set('Cache-Control', 'no-store').redirect(302, consentPageUrl(requestId))
}

export function getDuckieAuthorizationRequest(req, res) {
  const pending = pendingRequests.get(String(req.params.requestId || ''))
  if (!pending || pending.expiresAt <= Date.now()) return oauthError(res, 404, 'invalid_request', 'Authorization request expired or was not found.')
  const registered = config()
  res.set('Cache-Control', 'no-store').json({ clientName: registered.clientName, scopes: pending.scopes.map(scope => ({ id: scope, label: scopeLabels[scope], description: scopeDescriptions[scope] || '', sensitive: Boolean(scopeDescriptions[scope]) })) })
}

export async function completeDuckieAuthorization(req, res) {
  const requestId = String(req.body?.requestId || '')
  const pending = pendingRequests.get(requestId)
  if (!pending || pending.expiresAt <= Date.now()) return oauthError(res, 404, 'invalid_request', 'Authorization request expired or was not found.')
  const selected = [...new Set((Array.isArray(req.body?.scopes) ? req.body.scopes : []).filter(scope => pending.scopes.includes(scope) && allowedScopes.has(scope)))]
  const approved = req.body?.decision === 'allow' && selected.length > 0
  pendingRequests.delete(requestId)
  const redirect = new URL(pending.redirectUri)
  redirect.searchParams.set('state', pending.state)
  if (!approved) {
    redirect.searchParams.set('error', 'access_denied')
    return res.set('Cache-Control', 'no-store').json({ redirectUrl: redirect.toString() })
  }
  const code = randomToken()
  try {
    await updateStore(store => {
      cleanup(store)
      store.codes.push({ codeHash: hash(code), userId: req.authUser.id, clientId: pending.clientId, redirectUri: pending.redirectUri, challenge: pending.challenge, scopes: selected, expiresAt: Date.now() + 2 * 60 * 1000 })
    })
    redirect.searchParams.set('code', code)
    res.set('Cache-Control', 'no-store').json({ redirectUrl: redirect.toString() })
  } catch {
    oauthError(res, 500, 'server_error', 'Authorization could not be completed.')
  }
}

export async function exchangeDuckieToken(req, res) {
  const registered = parseClientCredentials(req)
  if (!registered) return oauthError(res, 401, 'invalid_client', 'Client authentication failed.')
  const grantType = String(req.body?.grant_type || '')
  try {
    if (grantType === 'authorization_code') {
      const code = String(req.body?.code || '')
      const redirectUri = String(req.body?.redirect_uri || '')
      const verifier = String(req.body?.code_verifier || '')
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return oauthError(res, 400, 'invalid_grant', 'PKCE verifier is invalid.')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const tokens = await updateStore(store => {
        cleanup(store)
        const index = store.codes.findIndex(item => item.codeHash === hash(code) && item.clientId === registered.clientId && item.redirectUri === redirectUri && item.expiresAt > Date.now() && safeEqual(item.challenge, challenge))
        if (index < 0) return null
        const [authorization] = store.codes.splice(index, 1)
        return issueTokenPair(store, authorization.userId, authorization.clientId, authorization.scopes)
      })
      if (!tokens) return oauthError(res, 400, 'invalid_grant', 'Authorization code is invalid, expired, or already used.')
      return res.set('Cache-Control', 'no-store').json(tokens)
    }
    if (grantType === 'refresh_token') {
      const refreshToken = String(req.body?.refresh_token || '')
      const tokens = await updateStore(store => {
        cleanup(store)
        const index = store.refreshTokens.findIndex(item => item.tokenHash === hash(refreshToken) && item.clientId === registered.clientId && item.expiresAt > Date.now())
        if (index < 0) return null
        const [previous] = store.refreshTokens.splice(index, 1)
        if (!getFederatedProfile(previous.userId)) return null
        return issueTokenPair(store, previous.userId, previous.clientId, previous.scopes, previous.familyId)
      })
      if (!tokens) return oauthError(res, 400, 'invalid_grant', 'Refresh token is invalid, expired, or already used.')
      return res.set('Cache-Control', 'no-store').json(tokens)
    }
    return oauthError(res, 400, 'unsupported_grant_type', 'Only authorization_code and refresh_token grants are supported.')
  } catch {
    oauthError(res, 500, 'server_error', 'Token could not be issued.')
  }
}

export async function revokeDuckieToken(req, res) {
  if (!parseClientCredentials(req)) return oauthError(res, 401, 'invalid_client', 'Client authentication failed.')
  const tokenHash = hash(req.body?.token)
  try {
    await updateStore(store => {
      const familyId = [...store.accessTokens, ...store.refreshTokens].find(item => item.tokenHash === tokenHash)?.familyId
      store.accessTokens = store.accessTokens.filter(item => item.tokenHash !== tokenHash && (!familyId || item.familyId !== familyId))
      store.refreshTokens = store.refreshTokens.filter(item => item.tokenHash !== tokenHash && (!familyId || item.familyId !== familyId))
    })
    res.status(200).end()
  } catch { oauthError(res, 500, 'server_error', 'Token could not be revoked.') }
}

export function authenticateDuckieOAuth(scope) {
  return async (req, res, next) => {
    if (!platformApis.duckie.key || !safeEqual(req.get('x-api-key'), platformApis.duckie.key)) {
      return oauthError(res, 401, 'invalid_api_key', 'Duckie API key is missing or invalid.')
    }
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') || ''
    try {
      const store = await readStore()
      const record = store.accessTokens.find(item => item.tokenHash === hash(token) && item.expiresAt > Date.now())
      if (!record) {
        res.set('WWW-Authenticate', 'Bearer error="invalid_token"')
        return oauthError(res, 401, 'invalid_token', 'Access token is invalid or expired.')
      }
      if (!getFederatedProfile(record.userId)) return oauthError(res, 401, 'invalid_token', 'Duckie account is disabled or unavailable.')
      if (!record.scopes.includes(scope)) {
        res.set('WWW-Authenticate', `Bearer error="insufficient_scope", scope="${scope}"`)
        return oauthError(res, 403, 'insufficient_scope', `The ${scope} scope is required.`)
      }
      req.oauthUserId = record.userId
      next()
    } catch { oauthError(res, 500, 'server_error', 'Token could not be validated.') }
  }
}

export function getDuckieApiInfo(_req, res) {
  const registered = config()
  if (!registered.ready) return oauthError(res, 503, 'server_error', 'Duckie dış uygulama API ayarları tamamlanmamış.')
  if (!platformApis.duckie.key || !safeEqual(_req.get('x-api-key'), platformApis.duckie.key)) return oauthError(res, 401, 'invalid_api_key', 'Duckie API key is missing or invalid.')
  const base = platformApis.duckie.origin
  const messagesEndpoint = apiEndpoint(base, '/v1/dms/{user_id}/messages')
  res.set('Cache-Control', 'no-store').json({
    name: 'Duckie Federation API',
    version: '1',
    api_base: base,
    oauth: {
      client_id: registered.clientId,
      authorization_endpoint: apiEndpoint(base, '/oauth/authorize'),
      token_endpoint: apiEndpoint(base, '/oauth/token'),
      revocation_endpoint: apiEndpoint(base, '/oauth/revoke'),
      grant_types_supported: ['authorization_code', 'refresh_token'],
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: [...allowedScopes],
      direct_messages_endpoint: apiEndpoint(base, '/v1/dms'),
      direct_message_history_endpoint: messagesEndpoint,
      direct_message_send_endpoint: messagesEndpoint,
    },
    issuer: base,
    authorization_endpoint: apiEndpoint(base, '/oauth/authorize'),
    token_endpoint: apiEndpoint(base, '/oauth/token'),
    revocation_endpoint: apiEndpoint(base, '/oauth/revoke'),
    profile_endpoint: apiEndpoint(base, '/v1/me'),
    servers_endpoint: apiEndpoint(base, '/v1/servers'),
    friends_endpoint: apiEndpoint(base, '/v1/friends'),
    direct_messages_endpoint: apiEndpoint(base, '/v1/dms'),
    direct_message_history_endpoint: messagesEndpoint,
    direct_message_send_endpoint: messagesEndpoint,
    message_history_endpoint: messagesEndpoint,
    message_send_endpoint: messagesEndpoint,
    dm_messages_endpoint: messagesEndpoint,
    messages_endpoint: messagesEndpoint,
    client_id: registered.clientId,
    redirect_uris_supported: registered.redirectUris,
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...allowedScopes],
  })
}

export function getDuckieProfile(req, res) {
  const profile = getFederatedProfile(req.oauthUserId)
  if (!profile) return res.status(404).json({ message: 'Duckie account not found.' })
  res.set('Cache-Control', 'no-store').json(profile)
}

export function getDuckieServers(req, res) {
  res.set('Cache-Control', 'no-store').json({ servers: getFederatedServers(req.oauthUserId) })
}

export function getDuckieFriends(req, res) {
  res.set('Cache-Control', 'no-store').json({ friends: getFederatedFriends(req.oauthUserId) })
}

export function getDuckieDms(req, res) {
  res.set('Cache-Control', 'no-store').json({ dms: getFederatedDmParticipants(req.oauthUserId) })
}

export function getDuckieDmMessages(req, res) {
  const peerId = String(req.params.userId || '')
  const conversation = getFederatedDirectMessageConversation(req.oauthUserId, peerId)
  if (!conversation) return oauthError(res, 404, 'not_found', 'Direct message conversation was not found or is not available.')
  res.set('Cache-Control', 'no-store').json({ user_id: peerId, messages: conversation.messages })
}

export async function sendDuckieDmMessage(req, res, io) {
  try {
    const peerId = String(req.params.userId || '')
    const message = await sendFederatedDirectMessage(req.oauthUserId, peerId, req.body?.content)
    io?.to(`user:${peerId}`).emit('message:new', { kind: 'dm', userId: req.oauthUserId, message })
    res.set('Cache-Control', 'no-store').status(201).json({ message })
  } catch (error) {
    oauthError(res, error.status || 500, error.code || (error.status === 403 ? 'access_denied' : error.status === 400 ? 'invalid_request' : 'server_error'), error.message || 'Message could not be sent.')
  }
}
