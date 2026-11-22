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

// Görüldü bilgisi, hesapta saklanan sunucu klasörleri, kısıtlı (kozmetik) yönetici ve çerçeve/efekt kataloğu.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('görüldü, klasör eşitleme ve kısıtlı yönetici', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-staff-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name, extra = {}) => { const salt = randomBytes(16).toString('hex'); return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', ...extra } }
  writeFileSync(accountFile, JSON.stringify({ users: [account('a', 'ayse', { isAdmin: true }), account('b', 'bora')], sessions: [], challenges: [], friendRequests: [], friendships: [{ leftId: 'a', rightId: 'b' }], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(150) }
  const session = async (route, body) => {
    const device = createTestDevice()
    const login = await (await fetch(origin + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, deviceKey: device.publicJwk }) })).json()
    assert.ok(login.token, JSON.stringify(login))
    const call = (method, url, payload) => fetch(origin + url, { method, headers: { ...device.headers(method, url, login.token), ...(payload ? { 'Content-Type': payload instanceof Buffer ? 'image/png' : 'application/json' } : {}) }, body: payload instanceof Buffer ? payload : payload ? JSON.stringify(payload) : undefined })
    return { call, user: login.user }
  }
  const json = async response => ({ status: response.status, body: await response.json().catch(() => null) })
  const ayse = await session('/auth/login', { email: 'ayse@example.com', password })
  const bora = await session('/auth/login', { email: 'bora@example.com', password })

  // Görüldü: Ayşe yazar, Bora okur; Ayşe okundu zamanını görür
  const sent = (await json(await ayse.call('POST', '/users/@me/dms/b', { content: 'merhaba' }))).body.message
  assert.equal((await json(await ayse.call('GET', '/users/@me/dms/b'))).body.peerReadAt, null)
  assert.equal((await json(await bora.call('POST', '/users/@me/dms/a/read'))).body.readAt, sent.timestamp)
  assert.equal((await json(await ayse.call('GET', '/users/@me/dms/b'))).body.peerReadAt, sent.timestamp)
  // Bora görüldüyü kapatınca Ayşe artık göremez
  await bora.call('PATCH', '/users/@me/privacy', { readReceipts: false })
  assert.equal((await json(await ayse.call('GET', '/users/@me/dms/b'))).body.peerReadAt, null)

  // Sunucu klasörleri hesapta saklanır ve başka cihazda aynı gelir
  const layout = { items: ['folder:f1', 'srv-1'], folders: [{ id: 'f1', name: 'Oyun', serverIds: ['srv-2', 'srv-3'] }] }
  assert.equal((await ayse.call('PATCH', '/users/@me', { serverLayout: layout })).status, 200)
  const otherDevice = await session('/auth/login', { email: 'ayse@example.com', password })
  const me = (await json(await otherDevice.call('GET', '/users/@me'))).body
  assert.deepEqual((me.user || me).serverLayout.folders[0].serverIds, ['srv-2', 'srv-3'])

  // Tam yönetici kısıtlı yönetici oluşturur; kısıtlı olan yalnızca kozmetik ekleyebilir
  const admin = await session('/api/admin/login', { username: 'ayse', password })
  assert.equal((await bora.call('POST', '/api/admin/staff', { username: 'tasarimci', password: 'cok-gizli-parola', adminScopes: ['kozmetik'] })).status, 403)
  assert.equal((await admin.call('POST', '/api/admin/staff', { username: 'tasarimci', password: 'cok-gizli-parola', adminScopes: ['kozmetik'] })).status, 201)
  const staff = await session('/api/admin/login', { username: 'tasarimci', password: 'cok-gizli-parola' })
  assert.equal(staff.user.adminRole, 'limited')
  for (const route of ['/api/admin/overview', '/api/admin/staff', '/api/admin/shield', '/api/admin/servers']) assert.equal((await staff.call('GET', route)).status, 403, route)
  assert.equal((await staff.call('POST', '/api/auth/login', {})).status !== 200, true)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  const uploaded = (await json(await staff.call('POST', '/api/admin/cosmetics/media', png))).body
  assert.ok(uploaded.mediaUrl, JSON.stringify(uploaded))
  const created = await json(await staff.call('POST', '/api/admin/cosmetics', { kind: 'decoration', name: 'Altın Çember', mediaUrl: uploaded.mediaUrl, mediaType: uploaded.mediaType }))
  assert.equal(created.status, 201)
  assert.ok((await (await fetch(`${origin}/api/cosmetics`)).json()).cosmetics.some(item => item.id === created.body.cosmetic.id))
  // Anahtarsız istek (yeni sekme, başka site, curl) dosyayı alamaz; anahtarla şifreli gelir
  assert.equal((await fetch(origin + uploaded.mediaUrl)).status, 404)
  const key = randomBytes(32)
  const protectedResponse = await fetch(origin + uploaded.mediaUrl, { headers: { 'X-Duckie-Key': key.toString('hex') } })
  assert.equal(protectedResponse.headers.get('content-type'), 'application/octet-stream')
  const scrambled = Buffer.from(await protectedResponse.arrayBuffer())
  assert.notDeepEqual(scrambled, png)
  assert.deepEqual(Buffer.from(scrambled.map((byte, index) => byte ^ key[index & 31])), png)
  // Kozmetik ve yerleşik isim plakası düzenlenir / kaldırılır
  assert.equal((await json(await staff.call('PATCH', `/api/admin/cosmetics/${created.body.cosmetic.id}`, { name: 'Gümüş Çember' }))).body.cosmetics.find(item => item.id === created.body.cosmetic.id).name, 'Gümüş Çember')
  assert.equal((await json(await staff.call('PATCH', '/api/admin/nameplates/aurora-plate', { name: 'Kutup Işığı' }))).body.nameplates.find(item => item.id === 'aurora-plate').name, 'Kutup Işığı')
  assert.equal((await json(await staff.call('DELETE', '/api/admin/nameplates/neon-plate'))).body.nameplates.some(item => item.id === 'neon-plate'), false)
  assert.equal((await bora.call('DELETE', '/api/admin/nameplates/gold-plate')).status, 403)
  // Normal kullanıcı kozmetik ekleyemez
  assert.equal((await bora.call('POST', '/api/admin/cosmetics', { kind: 'effect', name: 'x', mediaUrl: uploaded.mediaUrl, mediaType: 'image/png' })).status, 403)
})
