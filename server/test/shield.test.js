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

// DoS / DDoS kalkanı: istek seli, giriş denemesi seli, yasak, eşzamanlı soket ve olay seli,
// bozuk istekler, büyük gövde ve yöneticinin yasak kaldırması.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('kalkan selleri durdurur, saldırganı yasaklar, normal kullanıcıyı etkilemez', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-shield-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const salt = randomBytes(16).toString('hex')
  writeFileSync(accountFile, JSON.stringify({ users: [{ id: 'admin', username: 'yonetici', displayName: 'Yönetici', email: 'yonetici@example.com', emailVerified: true, isAdmin: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  // Saldırganlar farklı IP'lerden geliyormuş gibi X-Forwarded-For ile ayrılır (proxy arkası senaryosu)
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test', SHIELD_ENFORCE_IN_TEST: '1', TRUST_PROXY: '1', SHIELD_ALLOWLIST: '10.9.9.9', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`, { headers: { 'X-Forwarded-For': '10.0.0.1' } })).ok) break } catch {} await wait(150) }
  const from = ip => (route, options = {}) => fetch(origin + route, { ...options, headers: { 'X-Forwarded-For': ip, ...(options.headers || {}) } })

  // 1) Giriş denemesi seli: 10 denemeden sonra 429, Retry-After başlığıyla
  const attacker = from('203.0.113.10')
  const attempts = []
  for (let index = 0; index < 14; index++) attempts.push((await attacker('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'yonetici@example.com', password: 'yanlis', deviceKey: createTestDevice().publicJwk }) })).status)
  assert.ok(attempts.slice(0, 10).every(status => status !== 429), `ilk 10 deneme sınıra takılmamalı: ${attempts}`)
  const limited = await attacker('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
  assert.equal((await limited.json()).code, 'RATE_LIMITED')

  // Başka bir IP'deki normal kullanıcı etkilenmez
  assert.equal((await from('198.51.100.7')('/api/health')).status, 200)

  // 2) İstek seli: genel kova boşalır, ceza puanı birikir ve IP yasaklanır
  const flooder = from('203.0.113.20')
  const results = await Promise.all(Array.from({ length: 450 }, () => flooder('/api/health').then(response => response.status).catch(() => 0)))
  assert.ok(results.filter(status => status === 429).length > 100, 'sel isteklerinin çoğu reddedilmeli')
  await wait(1200)
  const stillBanned = await flooder('/api/health')
  assert.equal(stillBanned.status, 429, 'yasak, kova dolsa bile sürmeli')
  assert.ok(Number(stillBanned.headers.get('retry-after')) >= 30)

  // 3) Bozuk istekler
  assert.equal((await from('198.51.100.8')(`/api/health?x=${'a'.repeat(5000)}`)).status, 414)
  assert.equal((await from('198.51.100.8')('/api/health', { method: 'PROPFIND' })).status, 405)
  const huge = await from('198.51.100.8')('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x'.repeat(2_000_000) }) })
  assert.equal(huge.status, 413, 'büyük JSON gövdesi reddedilmeli')

  // 4) Muaf adres (izin listesi) sınıra takılmaz
  const trusted = await Promise.all(Array.from({ length: 400 }, () => from('10.9.9.9')('/api/health').then(response => response.status)))
  assert.ok(trusted.every(status => status === 200))

  // 5) Soket: aynı IP'den en çok 30 eşzamanlı bağlantı, hızlı bağlanma sınırı
  const opened = []
  let refused = 0
  for (let index = 0; index < 40; index++) {
    const socket = io(origin, { transports: ['websocket'], reconnection: false, extraHeaders: { 'X-Forwarded-For': '203.0.113.30' }, auth: {} })
    opened.push(socket)
    await new Promise(resolve => { socket.once('connect', resolve); socket.once('connect_error', error => { if (/bağlan/i.test(error.message)) refused += 1; resolve() }) })
  }
  t.after(() => opened.forEach(socket => socket.close()))
  assert.ok(refused >= 10, `fazla bağlantılar reddedilmeli (reddedilen: ${refused})`)
  opened.forEach(socket => socket.close())

  // 6) Yönetici kalkan durumunu görür ve yasağı kaldırır
  const device = createTestDevice()
  const login = await (await from('198.51.100.9')('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'yonetici@example.com', password, deviceKey: device.publicJwk }) })).json()
  const admin = (method, route, body) => from('198.51.100.9')(route, { method, headers: { ...device.headers(method, route, login.token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const stats = await (await admin('GET', '/api/admin/shield')).json()
  assert.ok(stats.bans.some(item => item.ip === '203.0.113.20'))
  assert.ok(stats.counters.blocked > 100)
  assert.equal((await (await admin('POST', '/api/admin/shield/unban', { ip: '203.0.113.20' })).json()).ok, true)
  assert.equal((await flooder('/api/health')).status, 200, 'yasak kaldırılınca erişim geri gelmeli')
  assert.equal((await admin('POST', '/api/admin/shield/ban', { ip: '203.0.113.99', minutes: 5 })).status, 200)
  assert.equal((await from('203.0.113.99')('/api/health')).status, 429)
})
