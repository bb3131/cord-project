import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Sunucu izinleri gerçekten sunucu tarafında uygulanır: yetkisiz üye ayar, kanal, rol,
// atma/engelleme yapamaz; zaman aşımı ve @everyone izni mesajlarda geçerlidir.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('sunucu izinleri: yetkisiz üye yönetemez; zaman aşımı, @everyone ve rol izinleri uygulanır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-perms-'))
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
  const status = async request => (await request).status

  let server = (await (await owner('POST', '/api/servers', { name: 'İzin Test' })).json()).server
  const channel = server.channels.find(item => item.type === 'text')
  const messages = `/api/servers/${server.id}/channels/${channel.id}/messages`
  const refresh = async () => { server = (await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id) }

  // Üye olmayan kişi hiçbir şeye erişemez
  assert.equal(await status(guest('GET', messages)), 403)
  assert.equal(await status(guest('POST', messages, { content: 'içeri sızdım' })), 403)

  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'izintestkod' })), 200)
  assert.equal(await status(guest('POST', '/api/invites/izintestkod/join')), 200)
  assert.equal(await status(guest('POST', messages, { content: 'merhaba' })), 201)

  // Yetkisiz üye: ayar, kanal, rol, atma, engelleme, zaman aşımı yapamaz
  assert.equal(await status(guest('PATCH', `/api/servers/${server.id}`, { name: 'Ele geçirildi' })), 403)
  assert.equal(await status(guest('POST', `/api/servers/${server.id}/channels`, { name: 'yeni', type: 'text' })), 403)
  assert.equal(await status(guest('PATCH', `/api/servers/${server.id}`, { roles: [{ id: 'x', name: 'Hile', permissions: ['administrator'] }] })), 403)
  assert.equal(await status(guest('DELETE', `/api/servers/${server.id}`)), 403)
  for (const operation of ['kick', 'ban', 'timeout']) assert.equal(await status(guest('PATCH', `/api/servers/${server.id}/members/owner`, { operation, durationMs: 60000 })), 400)
  await refresh()
  assert.equal(server.name, 'İzin Test')

  // @everyone izni olmayan üyenin mesajı herkese bildirim göndermez
  const plain = (await (await guest('POST', messages, { content: '@everyone bakın' })).json()).message
  assert.ok(!plain.mentionEveryone)
  assert.deepEqual(plain.mentionIds, [])
  const loud = (await (await owner('POST', messages, { content: '@everyone duyuru' })).json()).message
  assert.equal(loud.mentionEveryone, true)
  assert.deepEqual(loud.mentionIds, ['guest'])

  // Başkasının mesajını silmek için mesaj yönetme yetkisi gerekir
  assert.equal(await status(guest('DELETE', `${messages}/${loud.id}`)), 403)

  // Zaman aşımı: süre dolana kadar yazamaz; kaldırılınca yazar
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}/members/guest`, { operation: 'timeout', durationMs: 60000 })), 200)
  assert.equal(await status(guest('POST', messages, { content: 'susturuldum mu' })), 403)
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}/members/guest`, { operation: 'timeout', durationMs: 0 })), 200)
  assert.equal(await status(guest('POST', messages, { content: 'geri geldim' })), 201)

  // Mesaj gönderme izni rolden kaldırılınca yazamaz
  await refresh()
  const everyone = server.roles.find(role => role.name === '@everyone')
  const without = permission => server.roles.map(role => role.id === everyone.id ? { ...role, permissions: role.permissions.filter(item => item !== permission) } : role)
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}`, { roles: without('sendMessages') })), 200)
  assert.equal(await status(guest('POST', messages, { content: 'yazabiliyor muyum' })), 403)
  // Kanalları görme izni kaldırılınca okuyamaz
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}`, { roles: without('viewChannels') })), 200)
  assert.equal(await status(guest('GET', messages)), 403)
  // Davet oluşturma izni kaldırılınca davet oluşturamaz
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}`, { roles: without('createInvites') })), 200)
  assert.equal(await status(guest('PATCH', `/api/servers/${server.id}`, { invites: [{ code: 'hileli-davet' }] })), 403)

  // Engellenen üye sunucudan çıkar ve davetle geri giremez
  assert.equal(await status(owner('PATCH', `/api/servers/${server.id}/members/guest`, { operation: 'ban' })), 200)
  assert.equal(await status(guest('GET', messages)), 403)
  assert.equal(await status(guest('POST', '/api/invites/izintestkod/join')), 403)
})
