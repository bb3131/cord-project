import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createTestDevice } from './helpers/deviceProof.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const apiKey = randomBytes(32).toString('hex')
const duckieSession = randomBytes(32).toString('base64url')
const duckieDevice = createTestDevice()
const userId = `oauth-test-${randomUUID()}`
const friendId = `oauth-friend-${randomUUID()}`
const callbackUri = 'https://partner.example.com/oauth/duckie/callback'
const scopes = ['read:profile', 'read:servers', 'read:friends', 'read:dms']

async function availablePort() {
  const server = net.createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  return port
}

async function waitForServer(child, origin, getStderr) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Duckie test server exited before listening.')
    try {
      const response = await fetch(`${origin}/api/health`)
      if (response.ok) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`Duckie test server did not start in time. ${getStderr()}`)
}

test('Duckie OAuth discovery, PKCE, scopes, revocation, and read-only federation endpoints', async t => {
  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), 'duckie-oauth-test-'))
  const accountFile = path.join(tempDirectory, 'accounts.json')
  const invitationFile = path.join(tempDirectory, 'invites.json')
  const dmFile = path.join(tempDirectory, 'direct-messages.json')
  const oauthFile = path.join(tempDirectory, 'oauth.json')
  const port = await availablePort()
  const origin = `http://127.0.0.1:${port}`
  const now = Date.now()
  const sessionHash = createHash('sha256').update(duckieSession).digest('hex')
  const serverId = `oauth-server-${randomUUID()}`
  const conversationKey = [userId, friendId].sort().join(':')

  await writeFile(accountFile, JSON.stringify({
    users: [
      { id: userId, username: 'oauth-user', displayName: 'OAuth User', avatarColor: '#123456', status: 'online', createdAt: now },
      // Arkadaşın şifreli mesaj anahtarı var: OAuth uygulaması bu sohbete düz metin yazamaz
      { id: friendId, username: 'oauth-friend', displayName: 'OAuth Friend', avatarColor: '#654321', status: 'online', createdAt: now, e2ee: { version: 1 } },
    ],
    sessions: [{ tokenHash: sessionHash, userId, expiresAt: now + 60 * 60 * 1000, deviceKey: duckieDevice.publicJwk }],
    friendships: [{ leftId: userId, rightId: friendId }],
    challenges: [], friendRequests: [], blockedUsers: [],
  }))
  await writeFile(invitationFile, JSON.stringify({
    [`invite-${serverId}`]: {
      code: `invite-${serverId}`,
      serverId,
      updatedAt: now,
      server: { id: serverId, name: 'OAuth Test Server', ownerId: userId, members: [{ id: userId }] },
    },
  }))
  await writeFile(dmFile, JSON.stringify({
    [conversationKey]: {
      users: [userId, friendId],
      messages: [{ id: 'private-message', author: { id: userId }, content: 'DM message content must never be exported' }],
    },
  }))

  const child = spawn(process.execPath, ['--use-env-proxy', 'src/index.js'], {
    cwd: serverRoot,
    env: {
      ...process.env,
      PORT: String(port),
      APP_ORIGIN: origin,
      CLIENT_ORIGIN: 'http://localhost:5173',
      // Geçici veri dizini: Windows'ta varsayılan C:\ProgramData\Duckie\data (gerçek yerel veri) okunmasın
      DUCKIE_DATA_DIR: tempDirectory,
      AUTH_DATA_FILE: accountFile,
      DUCKIE_INVITES_FILE: invitationFile,
      DUCKIE_DM_FILE: dmFile,
      DUCKIE_OAUTH_STORE_FILE: oauthFile,
      DUCKIE_API: apiKey,
      DUCKIE_OAUTH_REDIRECT_URIS: callbackUri,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr += chunk })

  try {
    await waitForServer(child, origin, () => stderr)
    const keyHeaders = { 'X-API-Key': apiKey }

    const missingKey = await fetch(`${origin}/.well-known/oauth-authorization-server`)
    assert.equal(missingKey.status, 401)

    const discoveryResponse = await fetch(`${origin}/.well-known/oauth-authorization-server`, { headers: keyHeaders })
    assert.equal(discoveryResponse.status, 200)
    const discovery = await discoveryResponse.json()
    assert.equal(discovery.issuer, origin)
    assert.equal(discovery.client_id, 'duckie-client')
    assert.equal(discovery.profile_endpoint, `${origin}/v1/me`)
    assert.equal(discovery.direct_messages_endpoint, `${origin}/v1/dms`)
    assert.deepEqual(discovery.redirect_uris_supported, [callbackUri])
    assert.deepEqual(discovery.code_challenge_methods_supported, ['S256'])
    assert.deepEqual(new Set(discovery.scopes_supported), new Set([...scopes, 'read:messages', 'send:messages']))

    const deniedCallback = await fetch(`${origin}/oauth/authorize?response_type=code&client_id=duckie-client&redirect_uri=${encodeURIComponent('https://evil.example/callback')}&scope=read%3Aprofile`, { redirect: 'manual' })
    assert.equal(deniedCallback.status, 400)

    async function createAuthorization(requestedScopes) {
      const verifier = randomBytes(32).toString('base64url')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const state = randomBytes(24).toString('base64url')
      const authorize = new URL('/oauth/authorize', origin)
      authorize.search = new URLSearchParams({
        response_type: 'code', client_id: 'duckie-client', redirect_uri: callbackUri,
        scope: requestedScopes.join(' '), state, code_challenge: challenge,
        code_challenge_method: 'S256',
      }).toString()
      const response = await fetch(authorize, { redirect: 'manual' })
      assert.equal(response.status, 302)
      const consentUrl = new URL(response.headers.get('location'))
      const requestId = consentUrl.searchParams.get('request')
      assert.ok(requestId)
      const consentRequest = await fetch(`${origin}/oauth/authorize/request/${requestId}`)
      assert.equal(consentRequest.status, 200)
      const consentInfo = await consentRequest.json()
      assert.deepEqual(consentInfo.scopes.map(scope => scope.id), requestedScopes)
      return { requestId, verifier, state }
    }

    async function consentAndExchange(requestedScopes) {
      const authorization = await createAuthorization(requestedScopes)
      const consentResponse = await fetch(`${origin}/oauth/authorize/consent`, {
        method: 'POST',
        headers: { ...duckieDevice.headers('POST', '/oauth/authorize/consent', duckieSession), 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: authorization.requestId, decision: 'allow', scopes: requestedScopes }),
      })
      assert.equal(consentResponse.status, 200)
      const consentResult = await consentResponse.json()
      const callback = new URL(consentResult.redirectUrl)
      assert.equal(callback.searchParams.get('state'), authorization.state)
      const code = callback.searchParams.get('code')
      assert.ok(code)
      const tokenResponse = await fetch(`${origin}/oauth/token`, {
        method: 'POST',
        headers: { ...keyHeaders, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: 'duckie-client', grant_type: 'authorization_code', code, redirect_uri: callbackUri, code_verifier: authorization.verifier }),
      })
      assert.equal(tokenResponse.status, 200)
      return { ...await tokenResponse.json(), code }
    }

    const denied = await createAuthorization(['read:profile'])
    const deniedResponse = await fetch(`${origin}/oauth/authorize/consent`, {
      method: 'POST',
      headers: { ...duckieDevice.headers('POST', '/oauth/authorize/consent', duckieSession), 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: denied.requestId, decision: 'deny', scopes: [] }),
    })
    assert.equal(deniedResponse.status, 200)
    const deniedCallbackUrl = new URL((await deniedResponse.json()).redirectUrl)
    assert.equal(deniedCallbackUrl.searchParams.get('error'), 'access_denied')
    assert.equal(deniedCallbackUrl.searchParams.get('state'), denied.state)

    const fullToken = await consentAndExchange(scopes)
    const replay = await fetch(`${origin}/oauth/token`, {
      method: 'POST',
      headers: { ...keyHeaders, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'duckie-client', grant_type: 'authorization_code', code: fullToken.code, redirect_uri: callbackUri, code_verifier: 'x'.repeat(43) }),
    })
    assert.equal(replay.status, 400)

    const userHeaders = { ...keyHeaders, Authorization: `Bearer ${fullToken.access_token}` }
    const profile = await fetch(`${origin}/userinfo`, { headers: userHeaders })
    assert.equal(profile.status, 200)
    const publicProfile = await profile.json()
    assert.equal(publicProfile.id, userId)
    assert.equal(publicProfile.username, 'oauth-user')
    assert.equal(publicProfile.displayName, 'OAuth User')
    assert.equal(publicProfile.avatar, null)
    assert.equal(publicProfile.avatarColor, '#123456')
    assert.equal(publicProfile.status, 'offline')
    assert.equal(publicProfile.customStatus, '')

    const servers = await fetch(`${origin}/v1/servers`, { headers: userHeaders })
    assert.equal(servers.status, 200)
    const serverList = await servers.json()
    assert.equal(serverList.servers[0].id, serverId)
    assert.equal(serverList.servers[0].name, 'OAuth Test Server')

    const friends = await fetch(`${origin}/v1/friends`, { headers: userHeaders })
    assert.equal(friends.status, 200)
    const friendList = await friends.json()
    assert.equal(friendList.friends[0].id, friendId)
    assert.equal(friendList.friends[0].displayName, 'OAuth Friend')

    const dms = await fetch(`${origin}/v1/dms`, { headers: userHeaders })
    assert.equal(dms.status, 200)
    const dmList = await dms.json()
    assert.equal(dmList.dms[0].id, friendId)
    assert.equal(dmList.dms[0].displayName, 'OAuth Friend')
    assert.equal('messages' in dmList.dms[0], false)
    assert.equal(JSON.stringify(dmList).includes('DM message content must never be exported'), false)
    const messageHistoryRoute = await fetch(`${origin}/v1/dms/${friendId}`, { headers: userHeaders })
    assert.equal(messageHistoryRoute.status, 404)

    const missingApiKey = await fetch(`${origin}/v1/dms`, { headers: { Authorization: `Bearer ${fullToken.access_token}` } })
    assert.equal(missingApiKey.status, 401)
    const missingBearer = await fetch(`${origin}/v1/dms`, { headers: keyHeaders })
    assert.equal(missingBearer.status, 401)

    const profileOnly = await consentAndExchange(['read:profile'])
    for (const path of ['/v1/servers', '/v1/friends', '/v1/dms']) {
      const insufficientScope = await fetch(`${origin}${path}`, { headers: { ...keyHeaders, Authorization: `Bearer ${profileOnly.access_token}` } })
      assert.equal(insufficientScope.status, 403, `${path} must reject an access token without its own scope`)
    }

    // Uçtan uca şifreli sohbet (bir tarafın anahtarı var): OAuth düz metin gönderimi reddedilir
    const sender = await consentAndExchange(['send:messages'])
    const plaintextToE2ee = await fetch(`${origin}/v1/dms/${friendId}/messages`, { method: 'POST', headers: { ...keyHeaders, Authorization: `Bearer ${sender.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'oauth plaintext' }) })
    assert.equal(plaintextToE2ee.status, 409)
    assert.equal((await plaintextToE2ee.json()).error, 'e2ee_required')

    const revokeResponse = await fetch(`${origin}/oauth/revoke`, {
      method: 'POST',
      headers: { ...keyHeaders, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'duckie-client', token: fullToken.access_token }),
    })
    assert.equal(revokeResponse.status, 200)
    const revokedAccess = await fetch(`${origin}/userinfo`, { headers: userHeaders })
    assert.equal(revokedAccess.status, 401)
    const revokedRefresh = await fetch(`${origin}/oauth/token`, {
      method: 'POST',
      headers: { ...keyHeaders, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: 'duckie-client', grant_type: 'refresh_token', refresh_token: fullToken.refresh_token }),
    })
    assert.equal(revokedRefresh.status, 400)
  } finally {
    child.kill()
    await once(child, 'exit').catch(() => {})
    await rm(tempDirectory, { recursive: true, force: true })
    if (child.exitCode && child.exitCode !== 0) assert.fail(stderr || `Duckie test server exited with ${child.exitCode}`)
  }
})
