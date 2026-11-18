// İki kullanıcıyla gerçek sunucu üzerinde ses katılım/sinyal akışı denemesi.
// Çalıştırma: node test/voice-live.integration.mjs
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-voice-live-'))
const port = 39000 + Math.floor(Math.random() * 500)
const origin = `http://127.0.0.1:${port}`
const digest = value => createHash('sha256').update(value).digest('hex')
const tokens = { a: randomBytes(24).toString('hex'), b: randomBytes(24).toString('hex') }
const now = Date.now()
const devices = { a: createTestDevice(), b: createTestDevice() }
const user = (id, name) => ({ id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: 'x', passwordHash: 'x', createdAt: new Date().toISOString(), status: 'online', avatarColor: '#5865f2' })
writeFileSync(path.join(dataDir, 'accounts.json'), JSON.stringify({
  users: [user('user-a', 'alfa'), user('user-b', 'beta')],
  sessions: [
    { tokenHash: digest(tokens.a), userId: 'user-a', createdAt: now, expiresAt: now + 86400000, deviceKey: devices.a.publicJwk },
    { tokenHash: digest(tokens.b), userId: 'user-b', createdAt: now, expiresAt: now + 86400000, deviceKey: devices.b.publicJwk },
  ],
  challenges: [], friendRequests: [], friendships: [{ leftId: 'user-a', rightId: 'user-b', createdAt: now }], blockedUsers: [],
}))
const server = {
  id: 'srv1', ownerId: 'user-a', name: 'Deneme', channels: [{ id: 'txt', name: 'genel', type: 'text' }, { id: 'vc', name: 'Ses', type: 'voice' }],
  roles: [{ id: 'srv1-everyone', name: '@everyone', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak'] }],
  members: [{ id: 'user-a', username: 'alfa', roleIds: ['srv1-everyone'] }, { id: 'user-b', username: 'beta', roleIds: ['srv1-everyone'] }],
  invites: [], categories: [],
}
writeFileSync(path.join(dataDir, 'invites.json'), JSON.stringify({ 'srv-srv1': { code: 'srv-srv1', serverId: 'srv1', server, updatedAt: now, storageOnly: true } }))
writeFileSync(path.join(dataDir, 'deleted-servers.json'), '[]')

const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] })
let logs = ''
child.stdout.on('data', chunk => { logs += chunk })
child.stderr.on('data', chunk => { logs += chunk })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const results = []
const check = (label, ok, detail = '') => { results.push({ label, ok }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`) }
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(250) }
  const api = (who, route, method = 'GET', body) => fetch(origin + route, { method, headers: { ...devices[who].headers(method, route, tokens[who]), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async response => ({ status: response.status, body: await response.json().catch(() => ({})) }))
  const events = { a: [], b: [] }
  const sockets = {}
  for (const who of ['a', 'b']) {
    const socket = io(origin, { auth: callback => callback(devices[who].socketAuth(tokens[who])), transports: ['websocket'] })
    socket.onAny((event, data) => events[who].push({ event, data }))
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject) })
    socket.emit('dm:register')
    socket.emit('messages:subscribe-servers', ['srv1'])
    sockets[who] = socket
  }
  await wait(400)
  const base = '/api/voice/servers/srv1/channels/vc'
  const joinA = await api('a', `${base}/join`, 'POST', {})
  check('A katılır', joinA.status === 200 && joinA.body.peers?.length === 0, `status ${joinA.status}`)
  await wait(300)
  const joinB = await api('b', `${base}/join`, 'POST', {})
  check('B katılır ve A\'yı görür', joinB.status === 200 && joinB.body.peers?.some(peer => peer.id === 'user-a'), JSON.stringify(joinB.body.peers?.map(peer => peer.id)))
  await wait(500)
  check('A, B\'nin katıldığını (voice-join) alır', events.a.some(item => item.event === 'voice-join' && item.data?.participant?.id === 'user-b'))
  const stateA = events.a.filter(item => item.event === 'voice:server-state').at(-1)?.data
  check('A\'nın kenar çubuğu iki kişiyi görür', stateA?.members?.length === 2, JSON.stringify(stateA?.members?.map(member => member.userId)))
  const stateB = events.b.filter(item => item.event === 'voice:server-state').at(-1)?.data
  check('B\'nin kenar çubuğu iki kişiyi görür', stateB?.members?.length === 2, JSON.stringify(stateB?.members?.map(member => member.userId)))
  const offer = { description: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n' } }
  const signal = await api('a', `${base}/signal`, 'POST', { targetId: 'user-b', ...offer })
  await wait(300)
  check('A→B sinyali iletilir', signal.status === 200 && events.b.some(item => item.event === 'voice-signal' && item.data?.fromId === 'user-a'), `status ${signal.status}`)
  const reply = await api('b', `${base}/signal`, 'POST', { targetId: 'user-a', ...offer })
  await wait(300)
  check('B→A sinyali iletilir', reply.status === 200 && events.a.some(item => item.event === 'voice-signal' && item.data?.fromId === 'user-b'), `status ${reply.status}`)
  // Çık-gir
  events.a.length = 0; events.b.length = 0
  await api('a', `${base}/leave`, 'POST')
  await wait(300)
  check('A çıkınca B voice-leave alır', events.b.some(item => item.event === 'voice-leave' && item.data?.userId === 'user-a'))
  const rejoin = await api('a', `${base}/join`, 'POST', {})
  await wait(300)
  check('A yeniden katılınca B\'yi görür', rejoin.body.peers?.some(peer => peer.id === 'user-b'))
  check('B, A\'nın yeniden katıldığını alır', events.b.some(item => item.event === 'voice-join' && item.data?.participant?.id === 'user-a'))
  const resignal = await api('b', `${base}/signal`, 'POST', { targetId: 'user-a', ...offer })
  await wait(300)
  check('Yeniden katılımdan sonra sinyal iletilir', resignal.status === 200 && events.a.some(item => item.event === 'voice-signal'))
  // Gecikmiş eski "ayrıl" isteği yeni oturumu silmemeli.
  await api('a', `${base}/leave`, 'POST', { sessionId: joinA.body.sessionId })
  await wait(200)
  const afterStaleLeave = await api('b', `${base}/members`)
  check('Gecikmiş eski ayrılma yeni oturumu silmez', afterStaleLeave.body.some?.(member => member.id === 'user-a'), JSON.stringify(afterStaleLeave.body.map?.(member => member.id)))
  await api('a', `${base}/leave`, 'POST', { sessionId: rejoin.body.sessionId })
  await wait(200)
  const afterLeave = await api('b', `${base}/members`)
  check('Güncel oturumla ayrılma çalışır', !afterLeave.body.some?.(member => member.id === 'user-a'))
  for (const socket of Object.values(sockets)) socket.disconnect()
} catch (error) {
  console.error('Deneme hatası:', error)
  results.push({ ok: false })
} finally {
  child.kill()
  const failed = results.filter(item => !item.ok).length
  if (failed) console.log('\n--- sunucu çıktısı ---\n' + logs.split('\n').slice(-25).join('\n'))
  console.log(`\n${results.length - failed}/${results.length} başarılı`)
  process.exitCode = failed ? 1 : 0
}
