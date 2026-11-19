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

// Yeni masaüstü sürümü (latest.json) yayımlanınca bağlı istemcilere anında "desktop:update-available" gider.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('masaüstü güncelleme bildirimi: latest.json değişince istemcilere anında gider', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-update-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const manifest = path.join(dataDir, 'latest.json')
  writeFileSync(manifest, '{"version":"1.0.0"}')
  const password = 'Duckie-gizli-123'
  const salt = randomBytes(16).toString('hex')
  writeFileSync(accountFile, JSON.stringify({ users: [{ id: 'u1', username: 'uye', displayName: 'uye', email: 'uye@example.com', emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, DUCKIE_UPDATE_MANIFEST: manifest, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  const device = createTestDevice()
  const login = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'uye@example.com', password, deviceKey: device.publicJwk }) })
  assert.equal(login.status, 200)
  const { token } = await login.json()
  const socket = io(origin, { auth: device.socketAuth(token), transports: ['websocket'], reconnection: false })
  t.after(() => socket.close())
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
  const notified = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('bildirim gelmedi')), 15000)
    socket.once('desktop:update-available', () => { clearTimeout(timer); resolve() })
  })
  // mtime'ın kesin değişmesi için kısa bekleme
  await new Promise(resolve => setTimeout(resolve, 1100))
  writeFileSync(manifest, '{"version":"1.0.1"}')
  await notified
})
