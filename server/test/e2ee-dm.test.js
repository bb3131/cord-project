import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { io } from 'socket.io-client'
import { createTestDevice } from './helpers/deviceProof.mjs'
import { decodeChatSnapshot } from '../src/secureChatStore.js'

// Uçtan uca şifreli DM: anahtar dizini, zarf doğrulaması, düz metin saklanmaması, bildirim sızıntısı
// ve şifreli eklerin FFmpeg'i atlaması. İstemci zarfları gerçek istemci çekirdeğiyle üretilir.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const core = await import(pathToFileURL(path.join(serverRoot, '..', 'client', 'src', 'utils', 'e2ee', 'core.js')).href)
const SECRET = 'gizli-icerik-7f3a91'
const PASSWORD = 'Duckie-gizli-123'

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

async function startServer(t) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-e2ee-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const now = Date.now()
  const account = (id, email) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: id, displayName: id, email, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(PASSWORD, salt, 64).toString('hex'), createdAt: now, status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({
    users: [account('alice', 'alice@example.com'), account('bob', 'bob@example.com'), account('carol', 'carol@example.com'), { id: 'bot1', username: 'botu', displayName: 'Botu', isBot: true, createdAt: now }],
    sessions: [], challenges: [], friendRequests: [], blockedUsers: [],
    friendships: [{ leftId: 'alice', rightId: 'bob', createdAt: now }, { leftId: 'alice', rightId: 'carol', createdAt: now }],
  }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  // Geçersiz FFmpeg yolu: bir yükleme FFmpeg'e ulaşırsa 500 ile başarısız olur
  // Test kendi anahtarını kullanır: sunucu (loadEnv var olanı ezmez) ve bu süreç depoyu aynı anahtarla açar
  process.env.MESSAGE_MEDIA_ENCRYPTION_KEY ||= randomBytes(32).toString('hex')
  const env = { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test', FFMPEG_PATH: path.join(dataDir, 'ffmpeg-yok.exe') }
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  return { origin, dataDir }
}

async function signIn(origin, email) {
  const device = createTestDevice()
  const response = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, deviceKey: device.publicJwk }) })
  assert.equal(response.status, 200)
  const { token, user } = await response.json()
  const call = async (method, route, body, extraHeaders = {}) => {
    const raw = Buffer.isBuffer(body)
    const response = await fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) })
    return { status: response.status, body: await response.json().catch(() => ({})) }
  }
  return { user, token, device, call }
}

async function createKeys(session, userId, version = 1, password = PASSWORD) {
  const keys = await core.generateIdentityKeys()
  const recovery = core.generateRecoveryBytes()
  const self = { userId, version, signPrivate: keys.signPrivate }
  const body = {
    password, version, publicBundle: keys.publicBundle,
    passwordWrap: await core.createPasswordWrap(keys, password, userId, version),
    recoveryWrap: await core.createRecoveryWrap(keys, recovery, userId, version),
    recoverySealed: await core.sealEnvelope(self, [{ userId, version, dh: keys.publicBundle.dh }], recovery),
  }
  const result = await session.call('PUT', '/users/@me/e2ee', body)
  return { ...keys, userId, version, body, result }
}

const seal = (sender, recipients, text) => core.sealEnvelope(
  { userId: sender.userId, version: sender.version, signPrivate: sender.signPrivate },
  recipients.map(item => ({ userId: item.userId, version: item.version, dh: item.publicBundle.dh })),
  core.utf8(JSON.stringify({ t: text })),
)

test('E2EE DM: anahtar dizini, zarf doğrulaması, düz metin saklanmaz, bildirim sızdırmaz, opak ek FFmpeg\'i atlar', async t => {
  const { origin, dataDir } = await startServer(t)
  const alice = await signIn(origin, 'alice@example.com')
  const bob = await signIn(origin, 'bob@example.com')
  const carol = await signIn(origin, 'carol@example.com')

  // ---- Açık anahtar uçları ve kimlik doğrulama
  assert.equal((await fetch(`${origin}/users/alice/e2ee-keys`)).status, 401)
  const noKeys = await bob.call('GET', '/users/alice/e2ee-keys')
  assert.equal(noKeys.status, 404)
  assert.equal(noKeys.body.code, 'E2EE_NO_KEYS')
  assert.equal((await bob.call('GET', '/users/bot1/e2ee-keys')).body.code, 'E2EE_BOT')
  assert.deepEqual((await alice.call('GET', '/users/@me/e2ee')).body, { keys: null })

  const draft = await core.generateIdentityKeys()
  const draftWrap = await core.createPasswordWrap(draft, PASSWORD, 'alice', 1)
  const wrongPassword = await alice.call('PUT', '/users/@me/e2ee', { password: 'yanlis-sifre', version: 1, publicBundle: draft.publicBundle, passwordWrap: draftWrap })
  assert.equal(wrongPassword.status, 403)
  // Gizli bileşen içeren JWK (sunucuya gizli anahtar gönderilmesi) reddedilir
  const privateJwk = await crypto.subtle.exportKey('jwk', draft.signPrivate)
  assert.equal((await alice.call('PUT', '/users/@me/e2ee', { password: PASSWORD, version: 1, publicBundle: { ...draft.publicBundle, sign: privateJwk }, passwordWrap: draftWrap })).status, 400)
  assert.equal((await alice.call('PUT', '/users/@me/e2ee', { password: PASSWORD, version: 1, publicBundle: draft.publicBundle, passwordWrap: { ...draftWrap, iterations: 1000 } })).status, 400)

  const aliceKeys = await createKeys(alice, 'alice')
  assert.equal(aliceKeys.result.status, 200)
  const bobKeys = await createKeys(bob, 'bob')
  assert.equal(bobKeys.result.status, 200)
  const own = await alice.call('GET', '/users/@me/e2ee')
  assert.equal(own.body.keys.version, 1)
  assert.equal(own.body.keys.passwordWrap.iterations, 600_000)
  const published = await bob.call('GET', '/users/alice/e2ee-keys')
  assert.equal(published.status, 200)
  assert.deepEqual(published.body.sign, aliceKeys.publicBundle.sign)
  assert.equal(published.body.version, 1)
  assert.ok(!('passwordWrap' in published.body) && !('recoveryWrap' in published.body), 'sarılmış anahtarlar başkalarına verilmez')
  // Sürüm atlamak yasak; aynı anahtarı başka sürümle yazmak yasak
  assert.equal((await createKeys(carol, 'carol', 2)).result.status, 409)

  // ---- Bildirim: bob'un soketi
  const socket = io(origin, { auth: bob.device.socketAuth(bob.token), transports: ['websocket'], reconnection: false })
  t.after(() => socket.close())
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
  socket.emit('dm:register')
  await new Promise(resolve => setTimeout(resolve, 300))
  const delivered = new Promise(resolve => socket.once('message:new', resolve))

  // ---- Her iki tarafın anahtarı varken düz metin reddedilir
  const plain = await alice.call('POST', '/users/@me/dms/bob', { content: SECRET })
  assert.equal(plain.status, 409)
  assert.equal(plain.body.code, 'E2EE_REQUIRED')

  // ---- Zarf doğrulaması (güven sınırı)
  const envelope = await seal(aliceKeys, [aliceKeys, bobKeys], SECRET)
  const bad = async (patch, status) => {
    const response = await alice.call('POST', '/users/@me/dms/bob', { e2ee: { ...envelope, ...patch } })
    assert.equal(response.status, status, JSON.stringify(patch).slice(0, 80))
  }
  await bad({ v: 2 }, 400)
  await bad({ sig: undefined }, 400)
  await bad({ sender: 'bob' }, 403)
  await bad({ skv: 7 }, 409)
  await bad({ keys: envelope.keys.slice(0, 1) }, 400)
  await bad({ keys: [...envelope.keys, { ...envelope.keys[0], to: 'carol' }] }, 400)
  await bad({ keys: envelope.keys.map(item => ({ ...item, kv: 2 })) }, 409)
  await bad({ keys: envelope.keys.map(item => ({ ...item, epk: { ...item.epk, d: item.epk.x } })) }, 400)
  await bad({ ct: 'A'.repeat(200 * 1024) }, 413)
  await bad({ iv: '!!!' }, 400)
  assert.equal((await alice.call('POST', '/users/@me/dms/bob', { e2ee: envelope, content: SECRET })).status, 400)
  // Bota şifreli mesaj gönderilemez
  assert.equal((await alice.call('POST', '/users/@me/dms/bot1', { e2ee: envelope })).status, 403)

  const sent = await alice.call('POST', '/users/@me/dms/bob', { e2ee: envelope, replyTo: { id: 'eski-mesaj', content: SECRET, author: { id: 'bob', username: 'bob' } }, mentionIds: ['bob'] })
  assert.equal(sent.status, 201)
  assert.equal(sent.body.message.content, '')
  assert.deepEqual(sent.body.message.replyTo, { id: 'eski-mesaj' })
  assert.deepEqual(sent.body.message.mentionIds, [])

  // ---- Bildirim içerik sızdırmaz
  const event = await delivered
  assert.equal(event.kind, 'dm')
  assert.equal(event.message.content, '')
  assert.ok(!JSON.stringify(event).includes(SECRET), 'soket olayında düz metin yok')
  // Alıcı zarfı açar ve doğrular
  const opened = await core.openEnvelope({ userId: 'bob', version: 1, dhPrivate: bobKeys.dhPrivate }, event.message.e2ee, aliceKeys.publicBundle.sign)
  assert.equal(JSON.parse(core.fromUtf8(opened)).t, SECRET)

  // ---- Düzenleme yeniden şifreleme ister
  const messageId = sent.body.message.id
  assert.equal((await alice.call('PATCH', `/users/@me/dms/bob/messages/${messageId}`, { content: `${SECRET}-duz` })).status, 400)
  const edited = await alice.call('PATCH', `/users/@me/dms/bob/messages/${messageId}`, { e2ee: await seal(aliceKeys, [aliceKeys, bobKeys], `${SECRET}-yeni`) })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.message.edited, true)

  // ---- Anahtarı olmayan karşı taraf (carol): alice'in anahtarı olduğu için düz metin reddedilir;
  // zarf yalnızca alice'e (bekleyen alıcı) şifrelenebilir, bob'a şifrelenmiş zarf sohbetle eşleşmez
  assert.equal((await alice.call('POST', '/users/@me/dms/carol', { content: 'şifresiz eski usul' })).body.code, 'E2EE_REQUIRED')
  assert.equal((await alice.call('POST', '/users/@me/dms/carol', { e2ee: envelope })).body.code, 'E2EE_RECIPIENTS')

  // ---- Opak ek: FFmpeg'e hiç gitmez, 15 MB sınırı korunur
  const big = Buffer.alloc(15 * 1024 * 1024 + 1024, 7)
  const control = await alice.call('POST', '/users/@me/dms/bob/attachments', big, { 'Content-Type': 'video/mp4', 'X-File-Name': 'buyuk.mp4' })
  assert.equal(control.status, 500, 'kontrol: düz büyük video FFmpeg yoluna girer (geçersiz FFmpeg yolu)')
  const opaqueTooBig = await alice.call('POST', '/users/@me/dms/bob/attachments', big, { 'Content-Type': 'application/x-duckie-e2ee', 'X-File-Name': 'tatil.mp4' })
  assert.equal(opaqueTooBig.status, 413)
  const sealedFile = await core.encryptBlob(Buffer.alloc(15 * 1024 * 1024, 3))
  const opaque = await alice.call('POST', '/users/@me/dms/bob/attachments', Buffer.from(sealedFile.ciphertext), { 'Content-Type': 'application/x-duckie-e2ee', 'X-File-Name': 'tatil-fotografi.jpg' })
  assert.equal(opaque.status, 201, JSON.stringify(opaque.body))
  assert.equal(opaque.body.attachment.type, 'application/x-duckie-e2ee')
  assert.equal(opaque.body.attachment.name, 'sifreli-ek', 'gerçek dosya adı sunucuda saklanmaz')
  assert.equal((await alice.call('POST', '/users/@me/dms/bob', { content: 'x', attachments: [{ id: opaque.body.attachment.id }] })).status, 409)
  const carolOpaque = await alice.call('POST', '/users/@me/dms/carol/attachments', Buffer.from('abc'), { 'Content-Type': 'application/x-duckie-e2ee' })
  assert.equal(carolOpaque.status, 201)
  assert.equal((await alice.call('POST', '/users/@me/dms/carol', { content: 'x', attachments: [{ id: carolOpaque.body.attachment.id }] })).status, 409, 'şifreli sohbette düz mesaj (ve opak ek) reddedilir')
  assert.equal((await alice.call('POST', '/api/servers/x/channels/y/attachments', Buffer.from('abc'), { 'Content-Type': 'application/x-duckie-e2ee' })).status >= 400, true)
  const withFile = await alice.call('POST', '/users/@me/dms/bob', { e2ee: await seal(aliceKeys, [aliceKeys, bobKeys], 'ekli'), attachments: [{ id: opaque.body.attachment.id }] })
  assert.equal(withFile.status, 201)
  const download = await fetch(`${origin}/api/message-media/${opaque.body.attachment.id}`, { headers: bob.device.headers('GET', `/api/message-media/${opaque.body.attachment.id}`, bob.token) })
  assert.equal(download.status, 200)
  const downloaded = new Uint8Array(await download.arrayBuffer())
  assert.equal((await core.decryptBlob(downloaded, sealedFile.key, sealedFile.iv)).length, 15 * 1024 * 1024)

  // ---- Diskte düz metin yok
  await new Promise(resolve => setTimeout(resolve, 800))
  const stored = JSON.stringify(decodeChatSnapshot(readFileSync(path.join(dataDir, 'direct-messages.json'))).data)
  assert.ok(stored.includes('"e2ee"'), 'zarf saklandı')
  assert.ok(!stored.includes(SECRET), 'şifreli DM düz metni diskte yok')
  assert.ok(!stored.includes('tatil-fotografi'), 'şifreli ek adı diskte yok')
  assert.ok(!readFileSync(path.join(dataDir, 'message-media', 'index.json')).includes('tatil'))

  // ---- Şifre değişimi anahtarları yeniden sararak atomik yapılır
  assert.equal((await alice.call('POST', '/users/@me/password', { currentPassword: PASSWORD, newPassword: 'Yeni-sifre-456' })).body.code, 'E2EE_REWRAP_REQUIRED')
  assert.equal((await alice.call('POST', '/users/@me/password', { currentPassword: 'yanlis', newPassword: 'Yeni-sifre-456', keyVersion: 1, passwordWrap: aliceKeys.body.passwordWrap })).status, 403)
  const extractable = await core.openPasswordWrap(own.body.keys.passwordWrap, PASSWORD, 'alice', 1, { extractable: true })
  const newWrap = await core.createPasswordWrap(extractable, 'Yeni-sifre-456', 'alice', 1)
  assert.equal((await alice.call('POST', '/users/@me/password', { currentPassword: PASSWORD, newPassword: 'Yeni-sifre-456', keyVersion: 1, passwordWrap: newWrap })).status, 200)
  const relog = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'alice@example.com', password: 'Yeni-sifre-456', deviceKey: createTestDevice().publicJwk }) })
  assert.equal(relog.status, 200)
  const afterChange = await alice.call('GET', '/users/@me/e2ee')
  const reopened = await core.openPasswordWrap(afterChange.body.keys.passwordWrap, 'Yeni-sifre-456', 'alice', 1)
  assert.equal(JSON.parse(core.fromUtf8(await core.openEnvelope({ userId: 'alice', version: 1, dhPrivate: reopened.dhPrivate }, envelope, aliceKeys.publicBundle.sign))).t, SECRET)

  // ---- Anahtar sıfırlama: sürüm + 1, eski açık anahtar geçmişte kalır
  const reset = await createKeys(alice, 'alice', 2, 'Yeni-sifre-456')
  assert.equal(reset.result.status, 200)
  const afterReset = await bob.call('GET', '/users/alice/e2ee-keys')
  assert.equal(afterReset.body.version, 2)
  assert.deepEqual(afterReset.body.history.map(item => item.version), [1])
  // Eski sürüme şifrelenmiş zarf artık kabul edilmez
  assert.equal((await alice.call('POST', '/users/@me/dms/bob', { e2ee: envelope })).status, 409)
})

const connectSocket = async (t, origin, session) => {
  const socket = io(origin, { auth: session.device.socketAuth(session.token), transports: ['websocket'], reconnection: false })
  t.after(() => socket.close())
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
  socket.emit('dm:register')
  await new Promise(resolve => setTimeout(resolve, 300))
  return socket
}
const nextEvent = (socket, name, ms = 5000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${name} gelmedi`)), ms)
  socket.once(name, payload => { clearTimeout(timer); resolve(payload) })
})

test('E2EE DM: taraflardan birinin anahtarı varsa düz metin yok; bekleyen alıcı, keys-ready ve alıcı ekleme', async t => {
  const { origin, dataDir } = await startServer(t)
  const alice = await signIn(origin, 'alice@example.com')
  const bob = await signIn(origin, 'bob@example.com')
  const carol = await signIn(origin, 'carol@example.com')

  // İki tarafın da anahtarı yokken (eski hesaplar) düz metin çalışır
  assert.equal((await alice.call('POST', '/users/@me/dms/carol', { content: 'anahtarsız dönem' })).status, 201)

  const aliceKeys = await createKeys(alice, 'alice')
  assert.equal(aliceKeys.result.status, 200)
  // Yalnızca alice'in anahtarı var: iki yönde de düz metin reddedilir
  assert.equal((await alice.call('POST', '/users/@me/dms/carol', { content: SECRET })).body.code, 'E2EE_REQUIRED')
  const carolPlain = await carol.call('POST', '/users/@me/dms/alice', { content: SECRET })
  assert.equal(carolPlain.status, 409)
  assert.equal(carolPlain.body.code, 'E2EE_REQUIRED')
  // Anahtarı olmayan gönderen zarf da gönderemez (önce anahtar oluşturmalı / kilidi açmalı)
  const carolDraft = { ...await core.generateIdentityKeys(), userId: 'carol', version: 1 }
  assert.equal((await carol.call('POST', '/users/@me/dms/alice', { e2ee: await seal(carolDraft, [carolDraft, aliceKeys], SECRET) })).body.code, 'E2EE_NO_KEYS')

  // alice -> carol: zarf yalnızca alice'e; sunucu carol'u bekleyen alıcı olarak işaretler
  const pendingEnvelope = await seal(aliceKeys, [aliceKeys], SECRET)
  const sent = await alice.call('POST', '/users/@me/dms/carol', { e2ee: pendingEnvelope })
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.deepEqual(sent.body.message.pendingRecipients, ['carol'])
  assert.equal(sent.body.message.content, '')
  const messageId = sent.body.message.id
  const route = `/users/@me/dms/carol/messages/${messageId}/recipients`
  const self = { userId: 'alice', version: 1, signPrivate: aliceKeys.signPrivate, dhPrivate: aliceKeys.dhPrivate }
  const reseal = (envelope, recipients, sender = self) => core.addEnvelopeRecipients(sender, envelope, aliceKeys.publicBundle.sign, recipients.map(item => ({ userId: item.userId, version: item.version, dh: item.publicBundle.dh })))

  // carol henüz anahtar oluşturmadı: ona mühürleme reddedilir
  assert.equal((await alice.call('POST', route, { e2ee: await reseal(pendingEnvelope, [carolDraft]) })).body.code, 'E2EE_NO_KEYS')

  // carol anahtar oluşturur: DM ortağı alice'e e2ee:keys-ready gider, carol ile sohbeti olmayan bob'a gitmez
  const aliceSocket = await connectSocket(t, origin, alice)
  const bobSocket = await connectSocket(t, origin, bob)
  const carolSocket = await connectSocket(t, origin, carol)
  let bobNotified = false
  bobSocket.on('e2ee:keys-ready', () => { bobNotified = true })
  const ready = nextEvent(aliceSocket, 'e2ee:keys-ready')
  const carolKeys = await createKeys(carol, 'carol')
  assert.equal(carolKeys.result.status, 200)
  assert.deepEqual(await ready, { userId: 'carol' })
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(bobNotified, false)
  // Mevcut anahtarın yeniden sarılması (ilk kurulum değil) tekrar bildirim üretmez
  let repeated = false
  aliceSocket.on('e2ee:keys-ready', () => { repeated = true })
  const rewrap = await carol.call('PUT', '/users/@me/e2ee', { password: PASSWORD, version: 1, publicBundle: carolKeys.publicBundle, passwordWrap: carolKeys.body.passwordWrap })
  assert.equal(rewrap.status, 200)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(repeated, false)

  const bobKeys = await createKeys(bob, 'bob')
  const good = await reseal(pendingEnvelope, [carolKeys])
  // Yalnızca gönderen: sohbetin diğer katılımcısı (carol) alıcı ekleyemez
  assert.equal((await carol.call('POST', `/users/@me/dms/alice/messages/${messageId}/recipients`, { e2ee: good })).status, 403)
  // Bekleyen olmayan kullanıcı (bob) eklenemez
  assert.equal((await alice.call('POST', route, { e2ee: await reseal(pendingEnvelope, [carolKeys, bobKeys]) })).body.code, 'E2EE_RECIPIENTS')
  assert.equal((await alice.call('POST', route, { e2ee: await reseal(pendingEnvelope, [bobKeys]) })).body.code, 'E2EE_RECIPIENTS')
  // İçerik, mevcut girdiler ve imza değiştirilemez
  assert.equal((await alice.call('POST', route, { e2ee: { ...good, ct: core.toBase64Url(core.utf8('degistirilmis-icerik-xx')) } })).body.code, 'E2EE_RESEAL_CONTENT')
  assert.equal((await alice.call('POST', route, { e2ee: { ...good, keys: good.keys.slice(1) } })).body.code, 'E2EE_RESEAL_KEYS')
  assert.equal((await alice.call('POST', route, { e2ee: { ...good, keys: [{ ...good.keys[0], wk: good.keys[1].wk }, good.keys[1]] } })).body.code, 'E2EE_RESEAL_KEYS')
  const staleSig = await alice.call('POST', route, { e2ee: { ...good, sig: pendingEnvelope.sig } })
  assert.equal(staleSig.status, 400)
  assert.equal(staleSig.body.code, 'E2EE_BAD_SIGNATURE')
  const bobSigned = await core.addEnvelopeRecipients({ ...self, signPrivate: bobKeys.signPrivate }, pendingEnvelope, aliceKeys.publicBundle.sign, [{ userId: 'carol', version: 1, dh: carolKeys.publicBundle.dh }])
  assert.equal((await alice.call('POST', route, { e2ee: bobSigned })).body.code, 'E2EE_BAD_SIGNATURE')

  // Geçerli alıcı ekleme: bekleyen kaldırılır, carol'a message:update gider ve carol mesajı açar
  const update = nextEvent(carolSocket, 'message:update')
  const added = await alice.call('POST', route, { e2ee: good })
  assert.equal(added.status, 200, JSON.stringify(added.body))
  assert.equal(added.body.message.pendingRecipients, undefined)
  assert.equal(added.body.message.edited, undefined, 'alıcı eklemek düzenleme sayılmaz')
  const event = await update
  assert.equal(event.userId, 'alice')
  const opened = await core.openEnvelope({ userId: 'carol', version: 1, dhPrivate: carolKeys.dhPrivate }, event.message.e2ee, aliceKeys.publicBundle.sign)
  assert.equal(JSON.parse(core.fromUtf8(opened)).t, SECRET)
  assert.equal((await alice.call('POST', route, { e2ee: good })).body.code, 'E2EE_NOT_PENDING')

  // Diskte düz metin yok, zarf iki alıcılı
  await new Promise(resolve => setTimeout(resolve, 800))
  const stored = decodeChatSnapshot(readFileSync(path.join(dataDir, 'direct-messages.json'))).data
  assert.ok(!JSON.stringify(stored).includes(SECRET))
  const storedMessage = Object.values(stored).flatMap(item => item.messages).find(item => item.id === messageId)
  assert.deepEqual(storedMessage.e2ee.keys.map(item => item.to), ['alice', 'carol'])
})
