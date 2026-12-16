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

// Duckie Next Generation: harita, dallar, bilgi kütüphanesi, karar odaları, zaman kapsülü,
// topluluklar arası aktarım, konuşma devri, akıllı kartlar, profil alanları.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

test('konuşma haritası yanıt, bahsetme ve sıra ilişkilerini kenar olarak çıkarır', async () => {
  // Modül auth.js'i de yükler: gerçek veri klasörüne dokunmasın diye geçici klasör
  process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-next-gen-unit-'))
  process.env.AUTH_DATA_FILE = path.join(process.env.DUCKIE_DATA_DIR, 'accounts.json')
  const { buildConversationMap } = await import('../src/nextGen.js')
  const message = (id, author, extra = {}) => ({ id, author: { id: author, displayName: author }, content: 'turnuva planı hakkında konuşalım', timestamp: new Date().toISOString(), ...extra })
  const map = buildConversationMap([message('1', 'a'), message('2', 'b', { replyTo: { authorId: 'a' } }), message('3', 'c', { mentionIds: ['a'] }), message('4', 'a')])
  assert.equal(map.nodes.length, 3)
  assert.equal(map.nodes[0].id, 'a')
  const ab = map.edges.find(edge => edge.source === 'a' && edge.target === 'b')
  assert.equal(ab.replies, 1)
  assert.ok(map.edges.find(edge => edge.source === 'a' && edge.target === 'c').mentions >= 1)
  assert.ok(map.topics.some(topic => topic.word === 'turnuva'))
  // Kişi başı ayrıntılar ve sayı kimliklerinin konu sayılmaması
  assert.equal(map.nodes.find(node => node.id === 'a').repliesReceived, 1)
  assert.equal(map.nodes.find(node => node.id === 'b').repliesSent, 1)
  assert.equal(map.hours.reduce((sum, count) => sum + count, 0), 4)
  const noisy = buildConversationMap([message('5', 'a', { content: 'selam <@1792056683034> 1792056683034 bak' }), message('6', 'a', { content: 'selam 1792056683034 https://duckie.com.tr/x' })])
  assert.ok(!noisy.topics.some(topic => /\d{5,}/.test(topic.word)))
})

test('yeni nesil özellikler uçtan uca çalışır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-next-gen-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => { const salt = randomBytes(16).toString('hex'); return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online', loginAttempts: 0 } }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir'), account('stranger', 'yabanci')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) { try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {} await wait(150) }
  const signIn = async name => {
    const device = createTestDevice()
    const { token } = await (await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })).json()
    return async (method, route, body) => { const response = await fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: response.status, body: await response.json().catch(() => null) } }
  }
  const owner = await signIn('sahip'), guest = await signIn('misafir'), stranger = await signIn('yabanci')
  const server = (await owner('POST', '/api/servers', { name: 'Kaynak' })).body.server
  const channel = server.channels.find(item => item.type === 'text')
  await owner('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'nextgenkod' })
  await guest('POST', '/api/invites/nextgenkod/join')
  const base = `/api/servers/${server.id}`
  const send = (who, content, extra = {}) => who('POST', `${base}/channels/${channel.id}/messages`, { content, ...extra })
  const first = (await send(owner, 'Turnuva planı: cumartesi 20.00, herkes takımını hazırlasın.')).body.message
  await send(guest, 'Turnuva için ben varım', { replyTo: { messageId: first.id } })
  const messages = (await owner('GET', `${base}/channels/${channel.id}/messages`)).body.messages
  assert.equal(messages.length, 2)

  // Üye olmayan hiçbir şeye erişemez
  assert.equal((await stranger('GET', `${base}/knowledge`)).status, 403)
  assert.equal((await stranger('GET', `${base}/channels/${channel.id}/conversation-map`)).status, 403)

  // ---- Konuşma haritası
  const map = (await guest('GET', `${base}/channels/${channel.id}/conversation-map`)).body
  assert.equal(map.nodes.length, 2)
  assert.equal(map.edges[0].replies, 1)

  // ---- Sohbet dalı (alt başlık + branch bayrağı)
  const branch = await guest('POST', `${base}/channels/${channel.id}/threads`, { name: 'Takım seçimi', messageId: first.id, branch: true })
  assert.equal(branch.status, 201)
  assert.equal(branch.body.thread.branch, true)
  assert.ok((await guest('GET', `${base}/channels/${channel.id}/threads`)).body.threads.some(thread => thread.branch))

  // ---- Yaşayan bilgi kütüphanesi: mesajdan kayıt, düzenleme geçmişi
  const entry = (await guest('POST', `${base}/knowledge`, { title: 'Turnuva kuralları', body: 'Cumartesi 20.00', tags: ['Turnuva'], source: { channelId: channel.id, messageId: first.id } })).body.entry
  assert.equal(entry.sources.length, 1)
  const edited = (await owner('PUT', `${base}/knowledge/${entry.id}`, { title: 'Turnuva kuralları', body: 'Cumartesi 21.00 (ertelendi)', tags: ['turnuva'] })).body.entry
  assert.equal(edited.revisionCount, 1)
  assert.equal(edited.editor.id, 'owner')
  assert.equal((await guest('GET', `${base}/knowledge?q=ertelendi`)).body.entries.length, 1)
  assert.equal((await guest('GET', `${base}/knowledge/${entry.id}/history`)).body.revisions[0].body, 'Cumartesi 20.00')

  // ---- Karar odası: oy, yeter sayı, kapanışta kanala sonuç
  const decision = (await owner('POST', `${base}/decisions`, { channelId: channel.id, title: 'Turnuva günü', options: ['Cumartesi', 'Pazar'], quorum: 2, hours: 1 })).body.decision
  assert.equal((await guest('POST', `${base}/decisions/${decision.id}/vote`, { option: 1 })).body.decision.counts[1], 1)
  await owner('POST', `${base}/decisions/${decision.id}/vote`, { option: 1 })
  assert.equal((await guest('POST', `${base}/decisions/${decision.id}/close`)).status, 403, 'üye başkasının kararını kapatamaz')
  const closed = (await owner('POST', `${base}/decisions/${decision.id}/close`)).body.decision
  assert.equal(closed.outcome.result, 'decided')
  assert.equal(closed.outcome.label, 'Pazar')
  assert.equal((await guest('POST', `${base}/decisions/${decision.id}/vote`, { option: 0 })).status, 400)

  // ---- Zaman kapsülü: içerik açılana dek başkasından gizli
  assert.equal((await guest('POST', `${base}/capsules`, { channelId: channel.id, content: 'erken', openAt: new Date(Date.now() + 5000).toISOString() })).status, 400)
  const capsule = (await guest('POST', `${base}/capsules`, { channelId: channel.id, content: 'Bir yıl sonra görüşürüz', openAt: new Date(Date.now() + 3_600_000).toISOString() })).body.capsule
  assert.equal(capsule.content, 'Bir yıl sonra görüşürüz')
  assert.equal((await owner('GET', `${base}/capsules`)).body.capsules[0].content, null)

  // ---- Akıllı kartlar
  const card = (await owner('POST', `${base}/channels/${channel.id}/cards`, { type: 'checklist', title: 'Hazırlık', items: ['Sunucu', 'Ödül'] })).body.message
  const toggled = (await guest('POST', `${base}/channels/${channel.id}/messages/${card.id}/card`, { index: 1 })).body.message
  assert.equal(toggled.card.items[1].doneBy, 'guest')
  const rsvp = (await owner('POST', `${base}/channels/${channel.id}/cards`, { type: 'rsvp', title: 'Turnuva', when: 'Pazar' })).body.message
  assert.equal((await guest('POST', `${base}/channels/${channel.id}/messages/${rsvp.id}/card`, { answer: 'yes' })).body.message.card.responses.guest, 'yes')
  const progress = (await owner('POST', `${base}/channels/${channel.id}/cards`, { type: 'progress', title: 'Yayın', steps: [], items: ['Plan', 'Kayıt', 'Final'] })).body.message
  assert.equal((await guest('POST', `${base}/channels/${channel.id}/messages/${progress.id}/card`, {})).status, 403)
  assert.equal((await owner('POST', `${base}/channels/${channel.id}/messages/${progress.id}/card`, {})).body.message.card.current, 1)

  // ---- Konuşma devri: kişiye devret, kabul, tamamla
  const handoff = (await owner('POST', `${base}/handoffs`, { channelId: channel.id, toUserId: 'guest', summary: 'Ödül dağıtımını sen yönet', fromMessageId: first.id })).body.handoff
  assert.equal(handoff.status, 'pending')
  assert.equal((await owner('POST', `${base}/handoffs/${handoff.id}`, { action: 'accept' })).status, 403)
  assert.equal((await guest('POST', `${base}/handoffs/${handoff.id}`, { action: 'accept' })).body.handoff.status, 'accepted')
  assert.equal((await guest('POST', `${base}/handoffs/${handoff.id}`, { action: 'done' })).body.handoff.status, 'done')

  // ---- Topluluklar arası aktarım: hedef yöneticisi onaylar, mesaj hedef kanala düşer
  const target = (await guest('POST', '/api/servers', { name: 'Hedef' })).body.server
  const targetChannel = target.channels.find(item => item.type === 'text')
  await guest('PATCH', `/api/servers/${target.id}`, { customInviteCode: 'hedefkod' })
  await owner('POST', '/api/invites/hedefkod/join')
  const relay = (await owner('POST', `${base}/channels/${channel.id}/relays`, { targetServerId: target.id, targetChannelId: targetChannel.id, messageIds: [first.id], note: 'Sizin topluluğu da ilgilendirir' })).body.relay
  assert.equal(relay.status, 'pending')
  assert.equal((await owner('POST', `/api/servers/${target.id}/relays/${relay.id}/approve`)).status, 403, 'hedefte yönetici olmayan onaylayamaz')
  assert.equal((await guest('POST', `/api/servers/${target.id}/relays/${relay.id}/approve`)).body.relay.status, 'approved')
  const targetMessages = (await guest('GET', `/api/servers/${target.id}/channels/${targetChannel.id}/messages`)).body.messages
  assert.ok(targetMessages.some(message => message.relay?.id === relay.id && message.content.includes('Turnuva planı')))

  // ---- Profil alanı: temizlenir, başkası okuyabilir, güvensiz bağlantı atılır
  const space = (await guest('PUT', '/users/@me/space', { accent: '#ff8800', layout: 'grid', blocks: [{ type: 'links', title: 'Bağlantılar', items: [{ label: 'Site', url: 'https://ornek.example' }, { label: 'Kötü', url: 'javascript:alert(1)' }] }, { type: 'now', title: 'Şu an', body: 'Turnuvaya hazırlanıyorum' }] })).body.space
  assert.equal(space.blocks[0].items[1].url, '')
  assert.equal((await owner('GET', '/users/guest/space')).body.space.blocks[1].body, 'Turnuvaya hazırlanıyorum')
})
