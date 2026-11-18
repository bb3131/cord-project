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

// Doğrulanmamış kayıt: aynı e-postayla yeniden kayıt, kodu yeniden isteme ve girişte doğrulamaya yönlendirme
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('yarıda kalan kayıt yeniden başlatılabilir', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-pending-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const salt = randomBytes(16).toString('hex')
  const pending = { id: 'p', username: 'yarim', displayName: 'Yarım', email: 'yarim@example.com', emailVerified: false, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), verificationCodeHash: 'x', verificationCodeExpiresAt: Date.now() + 600000, verificationSentAt: Date.now(), createdAt: Date.now() }
  writeFileSync(accountFile, JSON.stringify({ users: [pending, { ...pending, id: 'v', username: 'tam', email: 'tam@example.com', emailVerified: true }], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(150) }
  const post = async (route, body) => { const response = await fetch(origin + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json().catch(() => null) } }

  // Aynı e-postayla yeniden kayıt artık "zaten kayıtlı" demez; yalnızca kısa bekleme süresi uygulanır
  const again = await post('/auth/register', { email: 'yarim@example.com', username: 'yarim2', displayName: 'Yarım', password })
  assert.equal(again.status, 429, JSON.stringify(again.body))
  // Kodu yeniden isteme: bekleme süresi ve hesabın varlığını ele vermeyen yanıt
  assert.equal((await post('/auth/resend-code', { email: 'yarim@example.com' })).status, 429)
  const unknown = await post('/auth/resend-code', { email: 'yok@example.com' })
  assert.equal(unknown.status, 200)
  // Doğru parolayla giriş doğrulama adımına yönlendirir
  const login = await post('/auth/login', { email: 'yarim@example.com', password, deviceKey: createTestDevice().publicJwk })
  assert.equal(login.status, 403)
  assert.equal(login.body.emailNotVerified, true)
  assert.equal(login.body.email, 'yarim@example.com')
  // Yanlış parolada doğrulama bilgisi verilmez
  assert.equal((await post('/auth/login', { email: 'yarim@example.com', password: 'yanlis-parola', deviceKey: createTestDevice().publicJwk })).status, 401)
  // Doğrulanmış bir hesabın e-postası ve kullanıcı adı yine alınamaz
  assert.equal((await post('/auth/register', { email: 'tam@example.com', username: 'yeni', displayName: 'Yeni', password })).status, 409)
  assert.equal((await post('/auth/register', { email: 'yeni@example.com', username: 'tam', displayName: 'Yeni', password })).status, 409)
})
