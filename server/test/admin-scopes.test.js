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

// Yönetici bölüm yetkileri: kapsamlı yönetici yalnızca kendi bölümlerine girer, yetki yükseltemez, eski yöneticiler tam yetkili kalır.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('yönetici bölüm yetkileri', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-scopes-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name, extra = {}) => { const salt = randomBytes(16).toString('hex'); return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', ...extra } }
  // kok: seed edilmiş, kapsamı kayıtlı olmayan eski yönetici; eski: eski kısıtlı (kozmetik) hesap
  writeFileSync(accountFile, JSON.stringify({ users: [account('k', 'kok', { isAdmin: true, adminSeeded: true }), account('e', 'eski', { isCosmeticAdmin: true }), account('u', 'uye')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test', ADMIN_USERNAME: '', ADMIN_PASSWORD: '' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(150) }
  const session = async (route, body) => {
    const device = createTestDevice()
    const login = await (await fetch(origin + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, deviceKey: device.publicJwk }) })).json()
    assert.ok(login.token, JSON.stringify(login))
    const call = (method, url, payload) => fetch(origin + url, { method, headers: { ...device.headers(method, url, login.token), ...(payload ? { 'Content-Type': 'application/json' } : {}) }, body: payload ? JSON.stringify(payload) : undefined })
    const json = async (method, url, payload) => { const response = await call(method, url, payload); return { status: response.status, body: await response.json().catch(() => null) } }
    return { call, json, user: login.user }
  }
  const status = async (who, method, url, payload) => (await who.call(method, url, payload)).status
  const getRoutes = ['/api/admin/overview', '/api/admin/operations', '/api/admin/shield', '/api/admin/servers', '/api/admin/announcements', '/api/admin/changelogs', '/api/admin/suggestions', '/api/admin/bot-settings', '/api/admin/staff', '/api/admin/warn-categories', '/api/admin/support/tickets', '/api/admin/email-campaigns']

  // Eski kök yönetici her şeye erişir ve '*' kapsamıyla görünür
  const root = await session('/api/admin/login', { username: 'kok', password })
  assert.deepEqual(root.user.adminScopes, ['*'])
  assert.equal(root.user.adminRole, 'full')
  const rootMe = await root.json('GET', '/api/admin/me')
  assert.deepEqual(rootMe.body.scopes, ['*'])
  assert.ok(rootMe.body.catalog.some(scope => scope.id === 'rozetler' && scope.description))
  for (const route of getRoutes) assert.equal(await status(root, 'GET', route), 200, route)

  // Eski kozmetik hesabı yalnızca kozmetik kapsamına sahip
  const legacy = await session('/api/admin/login', { username: 'eski', password })
  assert.deepEqual(legacy.user.adminScopes, ['kozmetik'])
  assert.equal(await status(legacy, 'GET', '/api/admin/staff'), 403)
  const list = (await root.json('GET', '/api/admin/staff')).body.staff
  assert.deepEqual(list.find(item => item.id === 'k').adminScopes, ['*'])
  assert.equal(list.find(item => item.id === 'k').editable, false)
  assert.deepEqual(list.find(item => item.id === 'e').adminScopes, ['kozmetik'])

  // Normal üye yönetim alanına giremez
  const member = await session('/auth/login', { email: 'uye@example.com', password })
  assert.equal(await status(member, 'GET', '/api/admin/me'), 403)
  assert.equal(await status(member, 'GET', '/api/admin/support/tickets'), 403)

  // Doğrulama
  assert.equal(await status(root, 'POST', '/api/admin/staff', { username: 'bos', password: 'cok-gizli-parola' }), 400)
  assert.equal(await status(root, 'POST', '/api/admin/staff', { username: 'bos', password: 'cok-gizli-parola', adminScopes: ['yok'] }), 400)

  // Kapsamlı yönetici yalnızca kendi bölümlerine erişir
  assert.equal(await status(root, 'POST', '/api/admin/staff', { username: 'mod', password: 'cok-gizli-parola', adminScopes: ['rozetler', 'yoneticiler', 'destek'] }), 201)
  const mod = await session('/api/admin/login', { username: 'mod', password: 'cok-gizli-parola' })
  assert.deepEqual((await mod.json('GET', '/api/admin/me')).body.scopes, ['rozetler', 'yoneticiler', 'destek'])
  const allowed = new Set(['/api/admin/overview', '/api/admin/staff', '/api/admin/support/tickets'])
  for (const route of getRoutes) assert.equal(await status(mod, 'GET', route), allowed.has(route) ? 200 : 403, route)
  const denied = await mod.json('POST', '/api/admin/announcements', { title: 'Deneme', content: 'İçerik' })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.message, 'Bu bölüm için yetkin yok.')
  assert.equal(await status(mod, 'POST', '/api/admin/shield/ban', { ip: '10.0.0.9' }), 403)
  assert.equal(await status(mod, 'PATCH', '/api/admin/users/u', { disabled: true }), 403)

  // Yetki yükseltme engellenir
  assert.equal(await status(mod, 'POST', '/api/admin/staff', { username: 'kalkanci', password: 'cok-gizli-parola', adminScopes: ['kalkan'] }), 403)
  assert.equal(await status(mod, 'POST', '/api/admin/staff', { username: 'kalkanci', password: 'cok-gizli-parola', adminScopes: ['*'] }), 403)
  const helper = await mod.json('POST', '/api/admin/staff', { username: 'yardimci', password: 'cok-gizli-parola', adminScopes: ['destek'] })
  assert.equal(helper.status, 201)
  const helperId = helper.body.staff.id
  assert.equal(await status(mod, 'PATCH', `/api/admin/staff/${helperId}`, { adminScopes: ['destek', 'kalkan'] }), 403)
  assert.deepEqual((await mod.json('PATCH', `/api/admin/staff/${helperId}`, { adminScopes: ['rozetler'] })).body.staff.adminScopes, ['rozetler'])
  assert.equal(await status(mod, 'PATCH', '/api/admin/staff/k', { adminScopes: ['destek'] }), 403)
  assert.equal(await status(mod, 'DELETE', '/api/admin/staff/k'), 403)
  assert.equal(await status(mod, 'PATCH', `/api/admin/staff/${mod.user.id}`, { adminScopes: ['rozetler', 'yoneticiler', 'destek'] }), 403)
  assert.equal(await status(mod, 'DELETE', `/api/admin/staff/${helperId}`), 200)

  // Kök yönetici yetkiyi daraltınca etkisi hemen görülür; eski kozmetik hesabı yeni modele taşınabilir
  assert.equal(await status(root, 'PATCH', `/api/admin/staff/${mod.user.id}`, { adminScopes: ['destek'] }), 200)
  assert.equal(await status(mod, 'GET', '/api/admin/staff'), 403)
  assert.equal(await status(mod, 'GET', '/api/admin/support/tickets'), 200)
  assert.deepEqual((await root.json('PATCH', '/api/admin/staff/e', { adminScopes: ['kozmetik', 'duyurular'] })).body.staff.adminScopes, ['kozmetik', 'duyurular'])
  assert.equal(await status(legacy, 'GET', '/api/admin/announcements'), 200)
})
