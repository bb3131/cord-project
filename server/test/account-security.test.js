import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, createHmac, generateKeyPairSync, randomBytes, scryptSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTestDevice } from './helpers/deviceProof.mjs'

// Gelişmiş hesap koruması: kurtarma kodları, passkey, şüpheli giriş, tüm cihazlardan çıkış,
// şifre değişince diğer oturumların kapanması.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORIGIN = 'http://localhost:5173'
const sha256 = data => createHash('sha256').update(data).digest()

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

function base32Decode(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0, buffer = 0
  const bytes = []
  for (const character of value) { buffer = (buffer << 5) | alphabet.indexOf(character); bits += 5; if (bits >= 8) { bytes.push((buffer >>> (bits - 8)) & 255); bits -= 8 } }
  return Buffer.from(bytes)
}
function totp(secret) {
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const hmac = createHmac('sha1', base32Decode(secret)).update(message).digest()
  const offset = hmac[hmac.length - 1] & 15
  return String((((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]) % 1_000_000).padStart(6, '0')
}

// Testte "doğrulayıcı": CBOR kodlayıcı + P-256 anahtar
function cbor(value) {
  const head = (major, length) => length < 24 ? Buffer.from([(major << 5) | length]) : length < 256 ? Buffer.from([(major << 5) | 24, length]) : Buffer.from([(major << 5) | 25, length >> 8, length & 255])
  if (Number.isInteger(value)) return value >= 0 ? head(0, value) : head(1, -1 - value)
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value])
  if (typeof value === 'string') { const bytes = Buffer.from(value); return Buffer.concat([head(3, bytes.length), bytes]) }
  if (value instanceof Map) return Buffer.concat([head(5, value.size), ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)])])
  throw new Error('cbor')
}
function createAuthenticator(rpId) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const credentialId = randomBytes(32)
  let counter = 0
  const flags = (extra = 0) => Buffer.from([0x01 | 0x04 | extra])
  const count = () => { const buffer = Buffer.alloc(4); buffer.writeUInt32BE(++counter); return buffer }
  return {
    id: credentialId.toString('base64url'),
    create(challenge) {
      const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]))
      const idLength = Buffer.alloc(2); idLength.writeUInt16BE(credentialId.length)
      const authData = Buffer.concat([sha256(rpId), flags(0x40), count(), Buffer.alloc(16), idLength, credentialId, cose])
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin: ORIGIN }))
      return { id: credentialId.toString('base64url'), rawId: credentialId.toString('base64url'), type: 'public-key', response: { clientDataJSON: clientDataJSON.toString('base64url'), attestationObject: cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]])).toString('base64url') } }
    },
    get(challenge, origin = ORIGIN) {
      const authenticatorData = Buffer.concat([sha256(rpId), flags(), count()])
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin }))
      const signature = sign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), { key: privateKey, dsaEncoding: 'der' })
      return { id: credentialId.toString('base64url'), rawId: credentialId.toString('base64url'), type: 'public-key', response: { clientDataJSON: clientDataJSON.toString('base64url'), authenticatorData: authenticatorData.toString('base64url'), signature: signature.toString('base64url') } }
    },
  }
}

test('hesap koruması: kurtarma kodları, passkey, şüpheli giriş, oturum iptalleri', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-account-security-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const user = (id, email) => { const salt = randomBytes(16).toString('hex'); return { id, username: id, displayName: id, email, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', loginAttempts: 0 } }
  writeFileSync(accountFile, JSON.stringify({ users: [user('alice', 'alice@example.com'), user('bob', 'bob@example.com')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const env = { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test', WEBAUTHN_RP_ID: 'localhost', WEBAUTHN_ORIGINS: ORIGIN, SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' }
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  const post = (route, body) => fetch(origin + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const call = (device, token, method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const login = async (device, email = 'alice@example.com') => (await post('/auth/login', { email, password, deviceKey: device.publicJwk })).json()

  // ---- Kurtarma kodları
  const laptop = createTestDevice()
  const { token } = await login(laptop)
  assert.ok(token)
  const setup = await (await call(laptop, token, 'POST', '/auth/mfa/setup', {})).json()
  const enabled = await (await call(laptop, token, 'POST', '/auth/mfa/enable', { code: totp(setup.secret) })).json()
  assert.equal(enabled.recoveryCodes.length, 10)
  assert.match(enabled.recoveryCodes[0], /^[A-Z2-7]{4}-[A-Z2-7]{4}$/)
  // Diskte düz metin kod yok, yalnızca özetler
  await new Promise(resolve => setTimeout(resolve, 300))
  const stored = readFileSync(accountFile, 'utf8')
  for (const code of enabled.recoveryCodes) assert.ok(!stored.includes(code))
  let security = await (await call(laptop, token, 'GET', '/users/@me/security')).json()
  assert.equal(security.recoveryCodesRemaining, 10)

  const phone = createTestDevice()
  const first = await login(phone)
  assert.equal(first.requiresTotp, true)
  const recovered = await post('/auth/complete-login', { challengeToken: first.challengeToken, recoveryCode: enabled.recoveryCodes[0].toLowerCase(), deviceKey: phone.publicJwk })
  assert.equal(recovered.status, 200)
  assert.equal((await recovered.json()).recoveryCodesRemaining, 9)
  const again = await login(phone)
  assert.equal((await post('/auth/complete-login', { challengeToken: again.challengeToken, recoveryCode: enabled.recoveryCodes[0], deviceKey: phone.publicJwk })).status, 401, 'kullanılmış kod ikinci kez çalışmaz')

  // Yeniden üretince eski kodlar geçersiz olur
  const regenerated = await (await call(laptop, token, 'POST', '/auth/mfa/recovery-codes', { code: totp(setup.secret) })).json()
  assert.equal(regenerated.recoveryCodes.length, 10)
  const third = await login(phone)
  assert.equal((await post('/auth/complete-login', { challengeToken: third.challengeToken, recoveryCode: enabled.recoveryCodes[1], deviceKey: phone.publicJwk })).status, 401)
  assert.equal((await post('/auth/complete-login', { challengeToken: third.challengeToken, recoveryCode: regenerated.recoveryCodes[1], deviceKey: phone.publicJwk })).status, 200)

  // ---- Passkey: kayıt ve giriş
  const authenticator = createAuthenticator('localhost')
  const regOptions = await (await call(laptop, token, 'POST', '/auth/passkeys/register/options', {})).json()
  assert.equal(regOptions.publicKey.rp.id, 'localhost')
  const registered = await call(laptop, token, 'POST', '/auth/passkeys/register', { name: 'Dizüstü', credential: authenticator.create(regOptions.publicKey.challenge) })
  assert.equal(registered.status, 201)
  const tablet = createTestDevice()
  const loginOptions = await (await post('/auth/passkeys/login/options', { deviceKey: tablet.publicJwk })).json()
  // Başka adresten (oltalama sitesi) gelen imza reddedilir
  const phishing = await post('/auth/passkeys/login', { challengeToken: loginOptions.challengeToken, deviceKey: tablet.publicJwk, credential: authenticator.get(loginOptions.publicKey.challenge, 'https://kotu-site.example') })
  assert.equal(phishing.status, 400)
  const options2 = await (await post('/auth/passkeys/login/options', { deviceKey: tablet.publicJwk })).json()
  const passkeyLogin = await post('/auth/passkeys/login', { challengeToken: options2.challengeToken, deviceKey: tablet.publicJwk, credential: authenticator.get(options2.publicKey.challenge) })
  assert.equal(passkeyLogin.status, 200)
  const passkeySession = await passkeyLogin.json()
  assert.equal(passkeySession.user.id, 'alice')
  assert.equal((await call(tablet, passkeySession.token, 'GET', '/users/@me')).status, 200)
  // Aynı istek tekrar kullanılamaz
  assert.equal((await post('/auth/passkeys/login', { challengeToken: options2.challengeToken, deviceKey: tablet.publicJwk, credential: authenticator.get(options2.publicKey.challenge) })).status, 401)

  // ---- Şifre değişince diğer oturumlar kapanır
  const changed = await call(laptop, token, 'POST', '/users/@me/password', { currentPassword: password, newPassword: 'Yeni-sifre-456' })
  assert.equal(changed.status, 200)
  assert.ok((await changed.json()).revokedSessions >= 2)
  assert.equal((await call(tablet, passkeySession.token, 'GET', '/users/@me')).status, 401, 'tablet oturumu kapandı')
  assert.equal((await call(laptop, token, 'GET', '/users/@me')).status, 200, 'şifreyi değiştiren cihaz açık kalır')

  // ---- Şüpheli giriş: çok sayıda hatalı deneme sonrası yeni cihaz
  const bobHome = createTestDevice()
  const bobToken = (await login(bobHome, 'bob@example.com')).token
  for (let index = 0; index < 5; index++) await post('/auth/login', { email: 'bob@example.com', password: 'yanlis-sifre', deviceKey: createTestDevice().publicJwk })
  const bobNew = createTestDevice()
  assert.ok((await login(bobNew, 'bob@example.com')).token)
  security = await (await call(bobHome, bobToken, 'GET', '/users/@me/security')).json()
  assert.equal(security.loginHistory[0].suspicious, true)
  assert.equal(security.loginHistory[0].newDevice, true)
  assert.equal(security.loginHistory[1].suspicious, false)

  // ---- Tüm cihazlardan tek tuşla çıkış (bu cihaz dahil)
  const all = await call(bobHome, bobToken, 'DELETE', '/users/@me/sessions/all')
  assert.equal(all.status, 200)
  assert.equal((await all.json()).revoked, 2)
  assert.equal((await call(bobHome, bobToken, 'GET', '/users/@me')).status, 401)
})

test('masaüstü kaynağı passkey için kendi rpId değerini alır, web ayarı korunur', async () => {
  const { relyingParty } = await import('../src/webauthn.js')
  const previous = { id: process.env.WEBAUTHN_RP_ID, origins: process.env.WEBAUTHN_ORIGINS }
  process.env.WEBAUTHN_RP_ID = 'duckie.example'
  process.env.WEBAUTHN_ORIGINS = 'https://duckie.example'
  try {
    assert.deepEqual(relyingParty({ headers: { origin: 'http://tauri.localhost' } }), { rpId: 'tauri.localhost', origins: ['http://tauri.localhost'] })
    assert.deepEqual(relyingParty({ headers: { origin: 'https://duckie.example' } }), { rpId: 'duckie.example', origins: ['https://duckie.example'] })
    assert.deepEqual(relyingParty({ headers: { origin: 'https://saldirgan.example' } }), { rpId: 'duckie.example', origins: ['https://duckie.example'] })
  } finally {
    if (previous.id === undefined) delete process.env.WEBAUTHN_RP_ID; else process.env.WEBAUTHN_RP_ID = previous.id
    if (previous.origins === undefined) delete process.env.WEBAUTHN_ORIGINS; else process.env.WEBAUTHN_ORIGINS = previous.origins
  }
})
