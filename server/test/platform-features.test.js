import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createPublicKey, randomBytes, scryptSync, verify } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Gateway (ready, intent, resume, shard), alt başlık, anket, zamanlanmış etkinlik, emoji,
// HTTP etkileşim adresi (Ed25519), kullanıcı OAuth2, mağaza, gizlilik ayarları.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}
const once = (socket, event, timeout = 4000) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(`${event} gelmedi`)), timeout); socket.once(event, (...args) => { clearTimeout(timer); resolve(args) }) })

test('platform özellikleri uçtan uca çalışır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-features-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => { const salt = randomBytes(16).toString('hex'); return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' } }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir'), account('stranger', 'yabanci')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(150) }
  const signIn = async name => {
    const device = createTestDevice()
    const { token } = await (await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })).json()
    return (method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  }
  const json = async response => ({ status: response.status, body: await response.json().catch(() => null) })
  const owner = await signIn('sahip'), guest = await signIn('misafir'), stranger = await signIn('yabanci')

  const server = (await (await owner('POST', '/api/servers', { name: 'Özellik' })).json()).server
  const channel = server.channels.find(item => item.type === 'text')
  const voice = server.channels.find(item => item.type === 'voice')
  await owner('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'ozellikkod', allowBotInvites: true })
  await guest('POST', '/api/invites/ozellikkod/join')
  const { bot, token } = await (await owner('POST', '/api/developer/bots', { name: 'Platform' })).json()
  await owner('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })
  const botCall = (method, route, body) => fetch(origin + route, { method, headers: { Authorization: `Bot ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })

  // ---- Gateway: ready, intent (yalnızca servers), sıra no, resume
  let socket = io(origin, { auth: { botToken: token, intents: ['servers'] }, transports: ['websocket'], reconnection: false })
  await once(socket, 'connect')
  socket.emit('dm:register')
  const [ready] = await once(socket, 'ready')
  assert.deepEqual(ready.serverIds, [server.id])
  assert.deepEqual(ready.intents, ['servers'])
  const received = []
  socket.onAny((event, payload, meta) => received.push([event, meta?.seq]))
  await owner('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: 'intent dışı' })
  await owner('POST', `/api/servers/${server.id}/channels`, { name: 'yeni-kanal', type: 'text' })
  await wait(300)
  assert.ok(!received.some(([event]) => event === 'message:new'), 'messages intent istenmediği için mesaj gelmemeli')
  const created = received.find(([event]) => event === 'channel:create')
  assert.ok(created && created[1] > 0)
  const lastSeq = Math.max(...received.map(([, seq]) => seq || 0))
  socket.close()
  await wait(150)
  await owner('POST', `/api/servers/${server.id}/channels`, { name: 'kopukken', type: 'text' })
  await wait(150)
  socket = io(origin, { auth: { botToken: token, intents: ['servers'], sessionId: ready.sessionId, seq: lastSeq }, transports: ['websocket'], reconnection: false })
  const replayed = []
  socket.onAny((event, payload, meta) => replayed.push([event, payload, meta?.seq]))
  await once(socket, 'connect')
  socket.emit('dm:register')
  await wait(300)
  assert.ok(replayed.some(([event, payload]) => event === 'channel:create' && payload.channel.name === 'kopukken'), 'kaçan olay resume ile gelmeli')
  assert.ok(replayed.some(([event]) => event === 'resumed'))
  socket.close()
  // Bölümleme: tek sunucu yalnızca kendi bölümüne düşer
  const shards = await Promise.all([0, 1].map(async id => { const s = io(origin, { auth: { botToken: token, shard: [id, 2] }, transports: ['websocket'], reconnection: false }); await once(s, 'connect'); s.emit('dm:register'); const [r] = await once(s, 'ready'); s.close(); return r.serverIds.length }))
  assert.equal(shards[0] + shards[1], 1)
  socket = io(origin, { auth: { botToken: token }, transports: ['websocket'], reconnection: false })
  t.after(() => socket.close())
  await once(socket, 'connect')
  socket.emit('dm:register')
  await once(socket, 'ready')

  // ---- Alt başlık
  const starter = (await json(await guest('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: 'konu' }))).body.message
  const thread = (await json(await guest('POST', `/api/servers/${server.id}/channels/${channel.id}/threads`, { name: 'Tartışma', messageId: starter.id }))).body.thread
  assert.equal(thread.parentId, channel.id)
  assert.equal((await guest('POST', `/api/servers/${server.id}/channels/${thread.id}/messages`, { content: 'alt başlıkta' })).status, 201)
  assert.equal((await stranger('POST', `/api/servers/${server.id}/channels/${channel.id}/threads`, { name: 'x' })).status, 403)
  assert.equal((await guest('PATCH', `/api/servers/${server.id}/threads/${thread.id}`, { archived: true })).status, 200)
  assert.equal((await guest('POST', `/api/servers/${server.id}/channels/${thread.id}/messages`, { content: 'arşivde' })).status, 403)
  assert.equal((await json(await botCall('GET', `/api/bot/v1/servers/${server.id}/channels/${channel.id}/threads?archived=true`))).body.threads.length, 1)

  // ---- Anket
  const pollMessage = (await json(await guest('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { poll: { question: 'Pizza mı?', answers: ['Evet', 'Hayır'], durationHours: 1 } }))).body.message
  assert.equal(pollMessage.poll.answers.length, 2)
  assert.equal((await owner('PUT', `/api/servers/${server.id}/channels/${channel.id}/messages/${pollMessage.id}/poll`, { answerIds: [1, 2] })).status, 400)
  const voted = (await json(await owner('PUT', `/api/servers/${server.id}/channels/${channel.id}/messages/${pollMessage.id}/poll`, { answerIds: [1] }))).body.poll
  assert.deepEqual(voted.answers[0].voterIds, ['owner'])
  assert.equal((await stranger('POST', `/api/servers/${server.id}/channels/${channel.id}/messages/${pollMessage.id}/poll/end`)).status, 403)
  assert.equal((await guest('POST', `/api/servers/${server.id}/channels/${channel.id}/messages/${pollMessage.id}/poll/end`)).status, 200)
  assert.equal((await owner('PUT', `/api/servers/${server.id}/channels/${channel.id}/messages/${pollMessage.id}/poll`, { answerIds: [2] })).status, 400)

  // ---- Zamanlanmış etkinlik
  assert.equal((await guest('POST', `/api/servers/${server.id}/scheduled-events`, { name: 'Oyun gecesi', startAt: new Date(Date.now() + 3600_000).toISOString(), channelId: voice.id })).status, 403)
  const event = (await json(await owner('POST', `/api/servers/${server.id}/scheduled-events`, { name: 'Oyun gecesi', startAt: new Date(Date.now() + 3600_000).toISOString(), channelId: voice.id }))).body.event
  assert.equal((await json(await guest('PUT', `/api/servers/${server.id}/scheduled-events/${event.id}/interested`))).body.event.interestedCount, 1)
  assert.equal((await json(await botCall('GET', `/api/bot/v1/servers/${server.id}/scheduled-events`))).body.events[0].name, 'Oyun gecesi')

  // ---- Emoji (bot izinsiz reddedilir)
  const png = `data:image/png;base64,${Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64')}`
  assert.equal((await botCall('POST', `/api/bot/v1/servers/${server.id}/emojis`, { name: 'ordek', image: png })).status, 403)
  assert.equal((await owner('POST', `/api/servers/${server.id}/emojis`, { name: 'ordek', image: png })).status, 201)

  // ---- HTTP etkileşim adresi: imzalı ping doğrulaması ve komut yanıtı
  const settings = (await json(await owner('GET', `/api/developer/bots/${bot.id}/settings`))).body.settings
  const publicKey = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(settings.publicKey, 'hex')]), format: 'der', type: 'spki' })
  let verified = 0
  const hook = createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const ok = verify(null, Buffer.from(req.headers['x-signature-timestamp'] + body), publicKey, Buffer.from(req.headers['x-signature-ed25519'], 'hex'))
      if (!ok) { res.writeHead(401); return res.end() }
      verified += 1
      const payload = JSON.parse(body)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(payload.type === 'ping' ? { type: 'pong' } : { type: 'reply', data: { content: 'HTTP ile yanıt' } }))
    })
  })
  await new Promise(resolve => hook.listen(0, '127.0.0.1', resolve))
  t.after(() => hook.close())
  // Gerçek kurulumda https gerekir; test için yerel adres doğrudan kayda yazılır
  const hookUrl = `http://127.0.0.1:${hook.address().port}/interactions`
  assert.equal((await owner('PATCH', `/api/developer/bots/${bot.id}/settings`, { interactionsUrl: 'https://192.168.1.5/x' })).status, 400)
  assert.equal((await owner('PATCH', `/api/developer/bots/${bot.id}/settings`, { interactionsUrl: hookUrl })).status, 200)
  assert.equal(verified, 1, 'imzalı ping doğrulanmalı')
  await botCall('PUT', '/api/bot/v1/commands', [{ name: 'http', description: 'HTTP ile yanıt' }])
  socket.close()
  await wait(200)
  const viaHttp = await guest('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'http' })
  assert.equal(viaHttp.status, 202, 'bot çevrimdışı olsa da HTTP adresi yanıt verir')
  assert.equal(verified, 2)
  const latest = (await json(await guest('GET', `/api/servers/${server.id}/channels/${channel.id}/messages?limit=1`))).body.messages[0]
  assert.equal(latest.content, 'HTTP ile yanıt')
  await owner('PATCH', `/api/developer/bots/${bot.id}/settings`, { interactionsUrl: '' })
  socket = io(origin, { auth: { botToken: token }, transports: ['websocket'], reconnection: false })
  await once(socket, 'connect')
  socket.emit('dm:register')
  await once(socket, 'ready')

  // ---- Kullanıcı OAuth2: kod, token, @me, guilds, yenileme, iptal
  await owner('PATCH', `/api/developer/bots/${bot.id}/settings`, { redirectUris: ['https://uygulama.example/callback'] })
  const { clientSecret } = (await json(await owner('POST', `/api/developer/bots/${bot.id}/client-secret`))).body
  assert.equal((await guest('GET', `/api/oauth2/authorize?client_id=${bot.id}&scope=identify%20guilds&redirect_uri=https://kotu.example/cb`)).status, 400)
  assert.equal((await json(await guest('GET', `/api/oauth2/authorize?client_id=${bot.id}&scope=identify%20guilds&redirect_uri=${encodeURIComponent('https://uygulama.example/callback')}`))).body.scopes.length, 2)
  const approved = (await json(await guest('POST', '/api/oauth2/authorize', { clientId: bot.id, scope: 'identify guilds', redirectUri: 'https://uygulama.example/callback', state: 'xyz' }))).body.redirect
  const code = new URL(approved).searchParams.get('code')
  assert.equal(new URL(approved).searchParams.get('state'), 'xyz')
  const tokenForm = extra => fetch(`${origin}/api/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: bot.id, client_secret: clientSecret, ...extra }) })
  assert.equal((await tokenForm({ grant_type: 'authorization_code', code, redirect_uri: 'https://baska.example' })).status, 400)
  const approved2 = (await json(await guest('POST', '/api/oauth2/authorize', { clientId: bot.id, scope: 'identify guilds', redirectUri: 'https://uygulama.example/callback' }))).body.redirect
  const tokens = await (await tokenForm({ grant_type: 'authorization_code', code: new URL(approved2).searchParams.get('code'), redirect_uri: 'https://uygulama.example/callback' })).json()
  assert.ok(tokens.access_token.startsWith('dua_'))
  const me = await (await fetch(`${origin}/api/oauth2/@me`, { headers: { Authorization: `Bearer ${tokens.access_token}` } })).json()
  assert.equal(me.username, 'misafir')
  assert.equal(me.email, undefined)
  assert.equal((await (await fetch(`${origin}/api/oauth2/@me/guilds`, { headers: { Authorization: `Bearer ${tokens.access_token}` } })).json()).guilds[0].id, server.id)
  assert.equal((await fetch(`${origin}/api/oauth2/@me/connections`, { headers: { Authorization: `Bearer ${tokens.access_token}` } })).status, 403)
  const refreshed = await (await tokenForm({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).json()
  assert.ok(refreshed.access_token && refreshed.access_token !== tokens.access_token)
  assert.equal((await fetch(`${origin}/api/oauth2/@me`, { headers: { Authorization: `Bearer ${tokens.access_token}` } })).status, 401)
  assert.equal((await json(await guest('GET', '/users/@me/authorized-apps'))).body.apps[0].id, bot.id)
  assert.equal((await guest('DELETE', `/users/@me/authorized-apps/${bot.id}`)).status, 204)
  assert.equal((await fetch(`${origin}/api/oauth2/@me`, { headers: { Authorization: `Bearer ${refreshed.access_token}` } })).status, 401)

  // ---- Mağaza: satın alma DuckCoin düşer, bota olay gider, tüketilebilir ürün kullanılır
  await owner('PATCH', `/api/developer/bots/${bot.id}/settings`, { skus: [{ id: 'premium', name: 'Premium', type: 'subscription', price: 30, periodDays: 30 }, { id: 'jeton', name: 'Jeton', type: 'consumable', price: 5 }] })
  assert.equal((await owner('POST', `/api/applications/${bot.id}/skus/premium/purchase`)).status, 400)
  const entitlementEvent = once(socket, 'entitlement:create')
  const bought = await json(await guest('POST', `/api/applications/${bot.id}/skus/premium/purchase`))
  assert.equal(bought.status, 201)
  assert.equal((await entitlementEvent)[0].skuId, 'premium')
  assert.equal((await guest('POST', `/api/applications/${bot.id}/skus/premium/purchase`)).status, 409)
  assert.equal((await guest('POST', `/api/applications/${bot.id}/skus/premium/purchase`)).status, 409)
  const coin = (await json(await guest('POST', `/api/applications/${bot.id}/skus/jeton/purchase`))).body.entitlement
  await wait(1100)
  assert.equal((await botCall('POST', `/api/bot/v1/entitlements/${coin.id}/consume`)).status, 200)
  assert.equal((await botCall('POST', `/api/bot/v1/entitlements/${coin.id}/consume`)).status, 409)
  await wait(1100)
  const owned = await json(await botCall('GET', '/api/bot/v1/entitlements?userId=guest'))
  assert.equal(owned.status, 200, JSON.stringify(owned.body))
  assert.ok(owned.body.entitlements.some(item => item.skuId === 'premium' && item.active))
  const third = await json(await guest('POST', `/api/applications/${bot.id}/skus/jeton/purchase`))
  assert.equal(third.status, 201)

  // ---- Gizlilik: yalnızca arkadaşlar mesaj isteği gönderebilir, kimse arkadaşlık isteği gönderemez
  assert.equal((await guest('PATCH', '/users/@me/privacy', { dmPolicy: 'friends', friendRequestPolicy: 'none' })).status, 200)
  assert.equal((await stranger('POST', '/users/@me/dms/guest/request', { content: 'selam' })).status, 403)
  assert.equal((await json(await stranger('POST', '/users/@me/friend-requests', { username: 'misafir' }))).body.code, 'FRIEND_REQUESTS_CLOSED')
  const privacy = (await json(await guest('GET', '/users/@me/privacy'))).body
  assert.equal(privacy.sessions.length, 1)
  assert.equal((await guest('GET', '/users/@me/data-export')).status, 200)
})
