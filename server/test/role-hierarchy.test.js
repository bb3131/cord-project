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

// Rol hiyerarşisi: rol yönetme izni olan ama yönetici olmayan üye kendi rolünü yukarı taşıyamaz,
// üstüne rol ekleyemez, eşit/üst rütbeli üyenin rollerini değiştiremez.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('rol hiyerarşisi: moderatör kendi rolünü yükseltemez, üst rütbeye dokunamaz', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-roles-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('mod', 'moderator'), account('mod2', 'moderator2'), account('user', 'uye')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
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
  const mod = await signIn('moderator')
  const mod2 = await signIn('moderator2')
  const user = await signIn('uye')
  const status = async request => (await request).status

  let server = (await (await owner('POST', '/api/servers', { name: 'Rol Test' })).json()).server
  const base = `/api/servers/${server.id}`
  const refresh = async () => { server = (await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id) }
  assert.equal(await status(owner('PATCH', base, { customInviteCode: 'roltestkod' })), 200)
  for (const member of [mod, mod2, user]) assert.equal(await status(member('POST', '/api/invites/roltestkod/join')), 200)

  await refresh()
  const everyone = server.roles.find(role => role.name === '@everyone')
  const admin = { id: 'r-admin', name: 'Yönetici', permissions: ['administrator'] }
  const modRole = { id: 'r-mod', name: 'Moderatör', permissions: ['manageRoles'] }
  const low = { id: 'r-low', name: 'Üye+', permissions: [] }
  assert.equal(await status(owner('PATCH', base, { roles: [admin, modRole, low, everyone] })), 200)
  for (const id of ['mod', 'mod2']) assert.equal(await status(owner('PATCH', `${base}/members/${id}`, { operation: 'role', roleId: 'r-mod', enabled: true })), 200)
  await refresh()
  const current = () => [...server.roles].sort((a, b) => a.position - b.position)

  // Kendi rolünü en üste taşıyamaz, üstüne yeni rol ekleyemez, üst rolü silemez veya düzenleyemez
  const [adminNow, modNow, lowNow, everyoneNow] = current()
  assert.equal(await status(mod('PATCH', base, { roles: [modNow, adminNow, lowNow, everyoneNow] })), 403)
  assert.equal(await status(mod('PATCH', base, { roles: [{ id: 'r-hile', name: 'Hile', permissions: [] }, adminNow, modNow, lowNow, everyoneNow] })), 403)
  assert.equal(await status(mod('PATCH', base, { roles: [modNow, lowNow, everyoneNow] })), 403)
  assert.equal(await status(mod('PATCH', base, { roles: [{ ...adminNow, name: 'Değişti' }, modNow, lowNow, everyoneNow] })), 200)
  await refresh()
  assert.equal(current()[0].name, 'Yönetici')
  assert.equal(current()[0].position, 0)

  // Kendinin altına rol ekleyebilir
  assert.equal(await status(mod('PATCH', base, { roles: [...current().slice(0, 2), { id: 'r-new', name: 'Yeni', permissions: [] }, ...current().slice(2)] })), 200)
  await refresh()
  assert.deepEqual(current().map(role => role.id), ['r-admin', 'r-mod', 'r-new', 'r-low', everyone.id])

  // Rol verme: eşit rolü veremez; düşük rolü düşük üyeye verebilir; eşit rütbeli üyeye dokunamaz
  assert.equal(await status(mod('PATCH', `${base}/members/user`, { operation: 'role', roleId: 'r-mod', enabled: true })), 403)
  assert.equal(await status(mod('PATCH', `${base}/members/user`, { operation: 'role', roleId: 'r-low', enabled: true })), 200)
  assert.equal(await status(mod('PATCH', `${base}/members/mod2`, { operation: 'role', roleId: 'r-low', enabled: true })), 403)
  assert.equal(await status(mod2('PATCH', `${base}/members/mod`, { operation: 'role', roleId: 'r-new', enabled: true })), 403)
})
