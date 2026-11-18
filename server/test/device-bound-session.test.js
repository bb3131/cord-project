import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Çalınan oturum anahtarı (token) tek başına hiçbir işe yaramamalı.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const digest = value => createHash('sha256').update(value).digest('hex')

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('oturum cihaza bağlıdır: çalınan token başka cihazda, imzasız, tekrar veya eski oturumla kullanılamaz', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-device-session-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const salt = randomBytes(16).toString('hex')
  const password = 'Duckie-gizli-123'
  const legacyToken = randomBytes(32).toString('base64url')
  const now = Date.now()
  writeFileSync(accountFile, JSON.stringify({
    users: [{ id: 'victim', username: 'kurban', displayName: 'Kurban', email: 'kurban@example.com', emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: now, status: 'online', loginAttempts: 0 }],
    sessions: [{ tokenHash: digest(legacyToken), userId: 'victim', expiresAt: now + 3_600_000 }],
    challenges: [], friendRequests: [], friendships: [], blockedUsers: [],
  }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }

  const owner = createTestDevice()
  const attacker = createTestDevice()
  const post = (route, body) => fetch(origin + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  // 0) Sunucu güncellendikten sonra eski (cihaza bağlı olmayan) oturum ilk istekte reddedilir
  const legacyFirst = await fetch(`${origin}/users/@me`, { headers: createTestDevice().headers('GET', '/users/@me', legacyToken) })
  assert.equal(legacyFirst.status, 401)
  assert.equal((await legacyFirst.json()).code, 'SESSION_UPGRADE_REQUIRED')

  // Cihaz anahtarı olmadan oturum açılamaz
  assert.equal((await post('/auth/login', { email: 'kurban@example.com', password })).status, 400)

  // Sahibi kendi cihazından giriş yapar
  const login = await post('/auth/login', { email: 'kurban@example.com', password, deviceKey: owner.publicJwk })
  assert.equal(login.status, 200)
  const { token } = await login.json()
  assert.ok(token)

  // Sahibinin imzalı isteği çalışır
  assert.equal((await fetch(`${origin}/users/@me`, { headers: owner.headers('GET', '/users/@me', token) })).status, 200)

  // 1) Yalnızca çalınan token: reddedilir
  const bare = await fetch(`${origin}/users/@me`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(bare.status, 401)
  assert.equal((await bare.json()).code, 'DEVICE_PROOF_REQUIRED')

  // 2) Saldırgan kendi anahtarıyla imzalar: reddedilir
  const forged = await fetch(`${origin}/users/@me`, { headers: attacker.headers('GET', '/users/@me', token) })
  assert.equal(forged.status, 401)
  assert.equal((await forged.json()).code, 'DEVICE_PROOF_INVALID')

  // 3) Ele geçirilen imzalı istek tekrar gönderilir: reddedilir
  const captured = owner.headers('GET', '/users/@me', token)
  assert.equal((await fetch(`${origin}/users/@me`, { headers: captured })).status, 200)
  const replay = await fetch(`${origin}/users/@me`, { headers: captured })
  assert.equal(replay.status, 401)
  assert.equal((await replay.json()).code, 'DEVICE_PROOF_REPLAY')

  // 4) Bir uç nokta için atılmış imza başka uç noktada kullanılamaz
  const otherPath = await fetch(`${origin}/users/@me/servers`, { headers: owner.headers('GET', '/users/@me', token) })
  assert.equal(otherPath.status, 401)

  // 5) Gerçek zamanlı bağlantı: çalınan token ile bağlanılamaz, sahibi bağlanır
  const connect = auth => new Promise(resolve => {
    const socket = io(origin, { auth, transports: ['websocket'], reconnection: false, timeout: 4000 })
    socket.on('connect', () => { socket.close(); resolve('connected') })
    socket.on('connect_error', () => { socket.close(); resolve('rejected') })
  })
  assert.equal(await connect({ token }), 'rejected')
  assert.equal(await connect(attacker.socketAuth(token)), 'rejected')
  assert.equal(await connect(owner.socketAuth(token)), 'connected')

  // 6) Cihaza bağlı olmayan eski oturum: kullanılamaz ve kayıttan silinmiştir
  const legacy = await fetch(`${origin}/users/@me`, { headers: owner.headers('GET', '/users/@me', legacyToken) })
  assert.equal(legacy.status, 401)
  assert.ok(['SESSION_UPGRADE_REQUIRED', 'SESSION_INVALID'].includes((await legacy.json()).code))
  await new Promise(resolve => setTimeout(resolve, 300))
  const stored = JSON.parse(readFileSync(accountFile, 'utf8'))
  assert.equal(stored.sessions.some(session => session.tokenHash === digest(legacyToken)), false)
  assert.ok(stored.sessions.every(session => session.deviceKey), 'kayıtlı her oturum bir cihaza bağlı olmalı')
})
