import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Bot daveti rol izni (inviteBots) ve sunucu silme onayı (ad veya authenticator kodu).
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'
const password = 'Duckie-gizli-123'

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

function totp(secret, timestamp = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0, buffer = 0
  const bytes = []
  for (const character of secret) { buffer = ((buffer << 5) | alphabet.indexOf(character)) & 0xffff; bits += 5; if (bits >= 8) { bytes.push((buffer >>> (bits - 8)) & 255); bits -= 8 } }
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30000)))
  const hmac = createHmac('sha1', Buffer.from(bytes)).update(message).digest()
  const offset = hmac[hmac.length - 1] & 15
  return String((((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]) % 1_000_000).padStart(6, '0')
}
// Saat penceresinin (önceki/şimdiki/sonraki) hiçbirine denk gelmeyen kod
const wrongCode = () => { const valid = new Set([-30000, 0, 30000].map(shift => totp(TOTP_SECRET, Date.now() + shift))); let code = 0; while (valid.has(String(code).padStart(6, '0'))) code++; return String(code).padStart(6, '0') }

const account = (id, name, extra = {}) => {
  const salt = randomBytes(16).toString('hex')
  return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', ...extra }
}

async function startServer(t, users) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-botinvite-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  writeFileSync(accountFile, JSON.stringify({ users, sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return async name => {
    const device = createTestDevice()
    const login = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })
    assert.equal(login.status, 200)
    let result = await login.json()
    if (result.requiresTotp) {
      const done = await fetch(`${origin}/auth/complete-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeToken: result.challengeToken, code: totp(TOTP_SECRET), deviceKey: device.publicJwk }) })
      assert.equal(done.status, 200)
      result = await done.json()
    }
    return (method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, result.token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  }
}

const status = async request => (await request).status

test('bot daveti: sahip, yönetici ve inviteBots rolü ekler; sıradan üye ekleyemez; @everyone izni alamaz', async t => {
  const signIn = await startServer(t, [account('owner', 'sahip'), account('admin', 'yonetici'), account('inviter', 'davetci'), account('plain', 'uye')])
  const owner = await signIn('sahip')
  const admin = await signIn('yonetici')
  const inviter = await signIn('davetci')
  const plain = await signIn('uye')

  const server = (await (await owner('POST', '/api/servers', { name: 'Bot Davet' })).json()).server
  const base = `/api/servers/${server.id}`
  assert.equal(await status(owner('PATCH', base, { customInviteCode: 'botdavetkod' })), 200)
  for (const member of [admin, inviter, plain]) assert.equal(await status(member('POST', '/api/invites/botdavetkod/join')), 200)
  const everyone = (await (await owner('GET', '/users/@me/servers')).json()).servers.find(item => item.id === server.id).roles.find(role => role.name === '@everyone')

  // @everyone rolüne inviteBots verilemez (sahip bile veremez)
  const rejected = await owner('PATCH', base, { roles: [{ ...everyone, permissions: [...everyone.permissions, 'inviteBots'] }] })
  assert.equal(rejected.status, 400)
  assert.match((await rejected.json()).message, /@everyone/)

  const roles = [{ id: 'r-admin', name: 'Yönetici', permissions: ['administrator'] }, { id: 'r-bot', name: 'Bot Ekleyici', permissions: ['inviteBots'] }, { id: 'r-mgr', name: 'Yönetim', permissions: ['manageServer'] }, everyone]
  assert.equal(await status(owner('PATCH', base, { roles })), 200)
  assert.equal(await status(owner('PATCH', `${base}/members/admin`, { operation: 'role', roleId: 'r-admin', enabled: true })), 200)
  assert.equal(await status(owner('PATCH', `${base}/members/inviter`, { operation: 'role', roleId: 'r-bot', enabled: true })), 200)
  assert.equal(await status(owner('PATCH', `${base}/members/plain`, { operation: 'role', roleId: 'r-mgr', enabled: true })), 200)
  // Eski istemcilerin gönderdiği allowBotInvites alanı hata vermez ama hiçbir yetki açmaz
  assert.equal(await status(owner('PATCH', base, { allowBotInvites: true })), 200)

  const makeBot = async name => {
    const made = await owner('POST', '/api/developer/bots', { name })
    assert.equal(made.status, 201)
    const { bot } = await made.json()
    assert.equal(await status(owner('PATCH', `/api/developer/bots/${bot.id}`, { public: true })), 200)
    return bot
  }
  const install = (caller, bot) => caller('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })
  const ownerBot = await makeBot('SahipBot'), adminBot = await makeBot('YoneticiBot'), inviterBot = await makeBot('DavetciBot'), plainBot = await makeBot('UyeBot')
  assert.equal(await status(install(owner, ownerBot)), 200)
  assert.equal(await status(install(admin, adminBot)), 200)
  assert.equal(await status(install(inviter, inviterBot)), 200)
  // Yalnızca manageServer yetkisi olan üye inviteBots olmadan bot ekleyemez
  const refused = await install(plain, plainBot)
  assert.equal(refused.status, 403)
  assert.equal((await refused.json()).code, 'MISSING_INVITE_BOTS')
})

test('sunucu silme: 2FA kapalıysa ad birebir, açıksa authenticator kodu gerekir; hatalı kodlar sınırlanır', async t => {
  const signIn = await startServer(t, [account('owner', 'sahip'), account('mfa', 'ikiadim', { totpSecret: TOTP_SECRET })])
  const owner = await signIn('sahip')
  const mfa = await signIn('ikiadim')

  const server = (await (await owner('POST', '/api/servers', { name: 'Bot Davet' })).json()).server
  const base = `/api/servers/${server.id}`
  assert.equal(await status(owner('DELETE', base)), 400)
  assert.equal(await status(owner('DELETE', base, { name: 'bot davet' })), 400)
  assert.equal(await status(owner('DELETE', base, { name: 'Bot Davet' })), 200)
  assert.ok(!(await (await owner('GET', '/users/@me/servers')).json()).servers.some(item => item.id === server.id))

  const mfaServer = (await (await mfa('POST', '/api/servers', { name: 'Gizli Sunucu' })).json()).server
  const mfaBase = `/api/servers/${mfaServer.id}`
  // 2FA açıkken ad yetmez
  assert.equal(await status(mfa('DELETE', mfaBase, { name: 'Gizli Sunucu' })), 400)
  assert.equal(await status(mfa('DELETE', mfaBase, { code: wrongCode() })), 403)
  assert.equal(await status(mfa('DELETE', mfaBase, { code: totp(TOTP_SECRET) })), 200)

  // Hız sınırı: 15 dakikada 5 kod denemesi (yukarıdaki 2 dahil); sonra doğru kod da reddedilir
  const limited = (await (await mfa('POST', '/api/servers', { name: 'Sınır' })).json()).server
  for (let attempt = 0; attempt < 3; attempt++) assert.equal(await status(mfa('DELETE', `/api/servers/${limited.id}`, { code: wrongCode() })), 403)
  assert.equal(await status(mfa('DELETE', `/api/servers/${limited.id}`, { code: totp(TOTP_SECRET) })), 429)
})
