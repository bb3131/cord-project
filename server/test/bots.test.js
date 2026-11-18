import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Geliştirici portalı: bot oluşturma, sunucuya ekleme, bot API'si ve canlı olaylar.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('bot oluşturulur, sunucuya eklenir, mesaj alır ve gönderir; geçersiz anahtar reddedilir', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-bots-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }

  const signIn = async name => {
    const device = createTestDevice()
    const login = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })
    assert.equal(login.status, 200)
    const { token } = await login.json()
    return (method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  }
  const owner = await signIn('sahip')
  const guest = await signIn('misafir')

  const created = await owner('POST', '/api/servers', { name: 'Bot Test' })
  assert.equal(created.status, 201)
  const server = (await created.json()).server
  const channel = server.channels.find(item => item.type === 'text')

  const made = await owner('POST', '/api/developer/bots', { name: 'Pingci' })
  assert.equal(made.status, 201)
  const { bot, token } = await made.json()
  assert.ok(token.startsWith(`${bot.id}.`))
  const botCall = (method, route, body, key = token) => fetch(origin + route, { method, headers: { Authorization: `Bot ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })

  // Geçersiz anahtar ve kullanıcı oturumu bot API'sinde çalışmaz; bot anahtarı kullanıcı API'sinde çalışmaz
  assert.equal((await botCall('GET', '/api/bot/v1/me', null, `${bot.id}.yanlis`)).status, 401)
  assert.equal((await fetch(`${origin}/users/@me`, { headers: { Authorization: `Bearer ${token}` } })).status, 401)
  assert.equal((await (await botCall('GET', '/api/bot/v1/me')).json()).bot.id, bot.id)
  // Bot parolayla giriş yapamaz
  assert.notEqual((await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: '', password: '', deviceKey: createTestDevice().publicJwk }) })).status, 200)

  // Eklenmeden önce kanala yazamaz
  assert.equal((await botCall('POST', `/api/bot/v1/servers/${server.id}/channels/${channel.id}/messages`, { content: 'x' })).status, 403)
  // Özel botu başkası ekleyemez; yetkisiz üye de ekleyemez
  assert.equal((await guest('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })).status, 403)
  // Sunucuda bot daveti kapalıyken sahibi bile ekleyemez
  const refused = await owner('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })
  assert.equal(refused.status, 403)
  assert.equal((await refused.json()).code, 'BOT_INVITES_DISABLED')
  // Yetkisiz üye ayarı açamaz; sahibi açar
  assert.equal((await guest('PATCH', `/api/servers/${server.id}`, { allowBotInvites: true })).status, 403)
  const opened = await owner('PATCH', `/api/servers/${server.id}`, { allowBotInvites: true })
  assert.equal(opened.status, 200)
  assert.equal((await opened.json()).server.allowBotInvites, true)
  assert.equal((await guest('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })).status, 403)
  assert.equal((await owner('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })).status, 200)

  // Canlı olay: kullanıcı yazar, bot duyar ve yanıtlar
  const socket = io(origin, { auth: { botToken: token }, transports: ['websocket'], reconnection: false })
  t.after(() => socket.close())
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
  socket.emit('dm:register')
  await new Promise(resolve => setTimeout(resolve, 200))
  // Bot çalışırken çevrimiçi ve BOT etiketli görünür
  const listed = (await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id).members.find(member => member.id === bot.id)
  assert.equal(listed.status, 'online')
  assert.equal(listed.isBot, true)
  const heard = new Promise(resolve => socket.on('message:new', resolve))
  assert.equal((await owner('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: '!ping' })).status, 201)
  const event = await Promise.race([heard, new Promise((_, reject) => setTimeout(() => reject(new Error('bot olayı gelmedi')), 4000))])
  assert.equal(event.message.content, '!ping')
  assert.equal((await botCall('POST', `/api/bot/v1/servers/${server.id}/channels/${channel.id}/messages`, { content: 'Pong!' })).status, 201)
  const messages = (await (await owner('GET', `/api/servers/${server.id}/channels/${channel.id}/messages`)).json()).messages
  const reply = messages.find(message => message.content === 'Pong!')
  assert.equal(reply.author.id, bot.id)
  assert.equal(reply.author.isBot, true)
  assert.equal((await (await botCall('GET', '/api/bot/v1/servers')).json()).servers.length, 1)

  // Genel bilgi: açıklama, etiket ve simge
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const uploadRoute = `/api/developer/bots/${bot.id}/media/avatar`
  assert.equal((await guest('PATCH', `/api/developer/bots/${bot.id}`, { name: 'Ele geçirildi' })).status, 404)
  const edited = await (await owner('PATCH', `/api/developer/bots/${bot.id}`, { description: 'Ping atar', tags: ['eğlence', 'ping', 'a', 'b', 'c', 'fazla'], avatar: 'https://kotu.example/x.png' })).json()
  assert.equal(edited.bot.description, 'Ping atar')
  assert.equal(edited.bot.tags.length, 5)
  assert.equal(edited.bot.avatar, null)
  assert.equal(edited.bot.serverCount, 1)

  // Bot kapanınca çevrimdışı görünür
  socket.close()
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal((await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id).members.find(member => member.id === bot.id).status, 'offline')

  // Başkası botu yönetemez
  assert.equal((await guest('POST', `/api/developer/bots/${bot.id}/token`)).status, 404)
  // Anahtar yenilenince eskisi geçersiz olur
  const renewed = (await (await owner('POST', `/api/developer/bots/${bot.id}/token`)).json()).token
  assert.equal((await botCall('GET', '/api/bot/v1/me')).status, 401)
  assert.equal((await botCall('GET', '/api/bot/v1/me', null, renewed)).status, 200)

  // Silinen bot sunucudan çıkar ve anahtarı çalışmaz
  assert.equal((await owner('DELETE', `/api/developer/bots/${bot.id}`)).status, 200)
  assert.equal((await botCall('GET', '/api/bot/v1/me', null, renewed)).status, 401)
  const after = (await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id)
  assert.ok(!after.members.some(member => member.id === bot.id))
})
