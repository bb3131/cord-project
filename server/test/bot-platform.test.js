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

// Uygulama platformu: komutlar, etkileşimler (yanıt, geçici yanıt, düğme, modal, otomatik
// tamamlama), mesaj düzenleme/tepki/sabitleme olayları, webhook'lar, sunucu olayları ve yönetim izinleri.
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

function collector(socket) {
  const events = []
  socket.onAny((event, payload) => events.push([event, payload]))
  return {
    events,
    next: (event, predicate = () => true, timeout = 4000) => new Promise((resolve, reject) => {
      const found = events.find(([name, payload]) => name === event && predicate(payload))
      if (found) { events.splice(events.indexOf(found), 1); return resolve(found[1]) }
      const timer = setTimeout(() => reject(new Error(`${event} olayı gelmedi`)), timeout)
      const handler = (name, payload) => { if (name === event && predicate(payload)) { clearTimeout(timer); socket.offAny(handler); events.splice(events.findIndex(item => item[1] === payload), 1); resolve(payload) } }
      socket.onAny(handler)
    }),
  }
}

test('uygulama platformu uçtan uca çalışır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-platform-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await wait(150)
  }
  const signIn = async name => {
    const device = createTestDevice()
    const { token } = await (await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })).json()
    const call = (method, route, body) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const socket = io(origin, { auth: device.socketAuth(token), transports: ['websocket'], reconnection: false })
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
    socket.emit('dm:register')
    t.after(() => socket.close())
    return { call, socket, events: collector(socket) }
  }
  const owner = await signIn('sahip')
  const guest = await signIn('misafir')
  const json = async response => ({ status: response.status, body: await response.json().catch(() => null) })

  const server = (await (await owner.call('POST', '/api/servers', { name: 'Platform' })).json()).server
  const channel = server.channels.find(item => item.type === 'text')
  const base = `/api/servers/${server.id}/channels/${channel.id}`
  await owner.call('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'platformkod', allowBotInvites: true })
  assert.equal((await guest.call('POST', '/api/invites/platformkod/join')).status, 200)

  const { bot, token } = await (await owner.call('POST', '/api/developer/bots', { name: 'Yardimci' })).json()
  const botCall = (method, route, body) => fetch(origin + route, { method, headers: { Authorization: `Bot ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const botSocket = io(origin, { auth: { botToken: token }, transports: ['websocket'], reconnection: false })
  t.after(() => botSocket.close())
  await new Promise(resolve => botSocket.once('connect', resolve))
  botSocket.emit('dm:register')
  const botEvents = collector(botSocket)
  await wait(150)

  // Sunucu olayı: bot eklenince member:add
  assert.equal((await owner.call('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id })).status, 200)

  // --- Komut kaydı ve doğrulama
  const bad = await json(await botCall('PUT', '/api/bot/v1/commands', [{ name: 'Büyük Harf', description: 'x' }]))
  assert.equal(bad.status, 400)
  const registered = await json(await botCall('PUT', '/api/bot/v1/commands', [
    { name: 'selam', description: 'Selam verir', options: [{ type: 'user', name: 'kisi', description: 'Kime', required: true }, { type: 'string', name: 'renk', description: 'Renk', choices: [{ name: 'Kırmızı', value: 'kirmizi' }, { name: 'Mavi', value: 'mavi' }] }] },
    { name: 'oyun', description: 'Oyun ara', options: [{ type: 'string', name: 'ad', description: 'Oyun adı', required: true, autocomplete: true }] },
    { name: 'yonetici', description: 'Yalnızca yöneticiler', defaultMemberPermissions: ['manageServer'] },
    { type: 'user', name: 'Profili göster' },
    { type: 'message', name: 'Mesajı alıntıla' },
  ]))
  assert.equal(registered.status, 200)
  assert.equal(registered.body.commands.length, 5)

  // Kullanıcı tarafı: kullanılabilir komutlar (izne göre süzülür)
  const guestCommands = (await json(await guest.call('GET', `${base}/commands`))).body.commands
  assert.ok(guestCommands.some(command => command.name === 'selam'))
  assert.ok(!guestCommands.some(command => command.name === 'yonetici'))
  assert.ok((await json(await owner.call('GET', `${base}/commands`))).body.commands.some(command => command.name === 'yonetici'))

  // --- Slash komutu: seçenek doğrulama, bota olay, herkese açık yanıt
  assert.equal((await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'selam', options: [] })).status, 400)
  assert.equal((await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'selam', options: [{ name: 'kisi', value: 'owner' }, { name: 'renk', value: 'yesil' }] })).status, 400)
  const created = await json(await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'selam', options: [{ name: 'kisi', value: 'owner' }, { name: 'renk', value: 'mavi' }] }))
  assert.equal(created.status, 202)
  const slash = await botEvents.next('interaction:create', item => item.id === created.body.id)
  assert.equal(slash.data.name, 'selam')
  assert.equal(slash.data.resolved.users.owner.username, 'sahip')
  assert.equal(slash.member.user.id, 'guest')
  const reply = await json(await botCall('POST', `/api/bot/v1/interactions/${slash.id}/${slash.token}/callback`, { type: 'reply', data: {
    content: 'Merhaba!',
    embeds: [{ title: 'Selam', description: 'Açıklama', color: 0x5865f2, fields: [{ name: 'Kime', value: '<@owner>', inline: true }], footer: { text: 'alt' } }],
    components: [{ type: 'row', components: [{ type: 'button', style: 'primary', label: 'Tıkla', customId: 'tik' }, { type: 'button', style: 'link', label: 'Site', url: 'https://duckie.com.tr' }] }, { type: 'row', components: [{ type: 'select', customId: 'sec', options: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }] }] }],
  } }))
  assert.equal(reply.status, 200)
  assert.equal(reply.body.message.interaction.name, 'selam')
  assert.equal((await botCall('POST', `/api/bot/v1/interactions/${slash.id}/${slash.token}/callback`, { type: 'reply', data: { content: 'iki' } })).status, 400)
  const seen = await guest.events.next('message:new', item => item.message.id === reply.body.message.id)
  assert.equal(seen.message.embeds[0].color, '#5865f2')

  // Bileşen: düğmeye basılınca bot "update" ile mesajı değiştirir
  const clicked = await json(await guest.call('POST', '/api/interactions', { type: 'component', serverId: server.id, channelId: channel.id, messageId: reply.body.message.id, customId: 'tik' }))
  assert.equal(clicked.status, 202)
  const click = await botEvents.next('interaction:create', item => item.id === clicked.body.id)
  assert.equal(click.data.customId, 'tik')
  assert.equal((await botCall('POST', `/api/bot/v1/interactions/${click.id}/${click.token}/callback`, { type: 'update', data: { content: 'Tıklandı', components: [] } })).status, 204)
  const updated = await guest.events.next('message:update', item => item.message.id === reply.body.message.id)
  assert.equal(updated.message.content, 'Tıklandı')
  assert.equal(updated.message.components.length, 0)

  // Seçim menüsü: geçersiz değer reddedilir
  const second = await json(await botCall('POST', `/api/bot/v1/servers/${server.id}/channels/${channel.id}/messages`, { content: 'Seç', components: [{ type: 'row', components: [{ type: 'select', customId: 'sec', options: [{ label: 'A', value: 'a' }] }] }] }))
  assert.equal(second.status, 201)
  assert.equal((await guest.call('POST', '/api/interactions', { type: 'component', serverId: server.id, channelId: channel.id, messageId: second.body.message.id, customId: 'sec', values: ['z'] })).status, 400)

  // Geçici (ephemeral) yanıt yalnızca komutu kullanana gider ve saklanmaz
  const eph = await json(await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'selam', options: [{ name: 'kisi', value: 'guest' }] }))
  const ephEvent = await botEvents.next('interaction:create', item => item.id === eph.body.id)
  await botCall('POST', `/api/bot/v1/interactions/${ephEvent.id}/${ephEvent.token}/callback`, { type: 'defer', data: { ephemeral: true } })
  const loading = await guest.events.next('message:ephemeral')
  assert.equal(loading.message.loading, true)
  await botCall('PATCH', `/api/bot/v1/interactions/${ephEvent.id}/${ephEvent.token}/messages/@original`, { content: 'Sadece sen görüyorsun' })
  const finished = await guest.events.next('message:ephemeral', item => item.message.content === 'Sadece sen görüyorsun')
  assert.equal(finished.message.loading, false)
  await wait(200)
  assert.ok(!owner.events.events.some(([name, payload]) => name === 'message:ephemeral' || payload?.message?.content === 'Sadece sen görüyorsun'))
  const history = (await json(await guest.call('GET', `${base}/messages`))).body.messages
  assert.ok(!history.some(message => message.ephemeral))

  // Modal: bot form açar, kullanıcı doldurur, bot gönderimi alır
  const ctx = await json(await guest.call('POST', '/api/interactions', { type: 'command', commandType: 'user', serverId: server.id, channelId: channel.id, commandName: 'Profili göster', targetId: 'owner' }))
  const ctxEvent = await botEvents.next('interaction:create', item => item.id === ctx.body.id)
  assert.equal(ctxEvent.data.targetId, 'owner')
  await botCall('POST', `/api/bot/v1/interactions/${ctxEvent.id}/${ctxEvent.token}/callback`, { type: 'modal', data: { customId: 'form', title: 'Not bırak', components: [{ customId: 'not', label: 'Not', style: 'paragraph', required: true }] } })
  const modal = await guest.events.next('interaction:modal')
  assert.equal(modal.modal.title, 'Not bırak')
  assert.equal((await guest.call('POST', '/api/interactions', { type: 'modal_submit', serverId: server.id, channelId: channel.id, interactionId: modal.interactionId, fields: [] })).status, 400)
  const submitted = await json(await guest.call('POST', '/api/interactions', { type: 'modal_submit', serverId: server.id, channelId: channel.id, interactionId: modal.interactionId, fields: [{ customId: 'not', value: 'Harika' }] }))
  const submit = await botEvents.next('interaction:create', item => item.id === submitted.body.id)
  assert.deepEqual(submit.data.fields, [{ customId: 'not', value: 'Harika' }])

  // Otomatik tamamlama: bot öneri döner, kullanıcıya iletilir
  const ac = guest.call('POST', '/api/interactions', { type: 'autocomplete', serverId: server.id, channelId: channel.id, commandName: 'oyun', focused: 'ad', options: [{ name: 'ad', value: 'rob' }] })
  const acEvent = await botEvents.next('interaction:create', item => item.type === 'autocomplete')
  assert.equal(acEvent.data.options[0].focused, true)
  await botCall('POST', `/api/bot/v1/interactions/${acEvent.id}/${acEvent.token}/callback`, { type: 'autocomplete', data: { choices: [{ name: 'Roblox', value: 'roblox' }] } })
  assert.deepEqual((await json(await ac)).body.choices, [{ name: 'Roblox', value: 'roblox' }])

  // Yanıt verilmeyen etkileşim 3 saniyede başarısız sayılır
  const ignored = await json(await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'selam', options: [{ name: 'kisi', value: 'owner' }] }))
  const failed = await guest.events.next('interaction:failed', item => item.id === ignored.body.id, 5000)
  assert.equal(failed.message, 'Uygulama yanıt vermedi.')

  // --- Mesaj düzenleme, tepki, sabitleme ve yanıt: diğer üyelere olay olarak gider
  const own = (await json(await guest.call('POST', `${base}/messages`, { content: 'ilk hali' }))).body.message
  assert.equal((await owner.call('PATCH', `${base}/messages/${own.id}`, { content: 'başkası' })).status, 403)
  assert.equal((await guest.call('PATCH', `${base}/messages/${own.id}`, { content: 'son hali' })).status, 200)
  assert.equal((await owner.events.next('message:update', item => item.message.id === own.id)).message.content, 'son hali')
  assert.equal((await owner.call('PUT', `${base}/messages/${own.id}/reactions/${encodeURIComponent('👍')}/@me`)).status, 204)
  const reaction = await botEvents.next('message:reaction:add', item => item.messageId === own.id)
  assert.equal(reaction.userId, 'owner')
  assert.equal((await guest.call('PUT', `${base}/pins/${own.id}`)).status, 403)
  assert.equal((await owner.call('PUT', `${base}/pins/${own.id}`)).status, 204)
  assert.equal((await json(await guest.call('GET', `${base}/pins`))).body.messages[0].id, own.id)
  const answer = (await json(await owner.call('POST', `${base}/messages`, { content: 'yanıt', replyTo: { messageId: own.id } }))).body.message
  assert.equal(answer.replyTo.id, own.id)
  assert.equal(answer.replyTo.content, 'son hali')
  assert.equal((await guest.call('DELETE', `${base}/messages/${own.id}`)).status, 200)
  assert.equal((await botEvents.next('message:delete', item => item.messageId === own.id)).channelId, channel.id)
  const page = (await json(await guest.call('GET', `${base}/messages?limit=2`))).body.messages
  assert.equal(page.length, 2)
  const before = (await json(await guest.call('GET', `${base}/messages?before=${page[0].id}&limit=1`))).body.messages
  assert.equal(before.length, 1)

  // --- Webhook: yalnızca yetkili oluşturur; anahtarla mesaj gönderilir
  assert.equal((await guest.call('POST', `/api/servers/${server.id}/webhooks`, { name: 'Hile', channelId: channel.id })).status, 403)
  const hook = (await json(await owner.call('POST', `/api/servers/${server.id}/webhooks`, { name: 'Haberler', channelId: channel.id }))).body.webhook
  assert.ok(hook.token && hook.url.includes(hook.id))
  assert.equal((await fetch(`${origin}/api/webhooks/${hook.id}/yanlis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"content":"x"}' })).status, 404)
  const sent = await fetch(`${origin}/api/webhooks/${hook.id}/${hook.token}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'Yeni sürüm çıktı', username: 'GitHub', embeds: [{ title: 'v2' }] }) })
  assert.equal(sent.status, 200)
  const hookMessage = (await sent.json()).message
  assert.equal(hookMessage.author.displayName, 'GitHub')
  assert.equal(hookMessage.author.webhook, true)
  const listed = (await json(await owner.call('GET', `/api/servers/${server.id}/webhooks`))).body.webhooks
  assert.ok(!listed[0].token && !listed[0].tokenHash)

  // --- Yönetim: bot izni yoksa reddedilir, rol verilince yapabilir; sunucu olayları gelir
  assert.equal((await botCall('POST', `/api/bot/v1/servers/${server.id}/channels`, { name: 'bot-kanali', type: 'text' })).status, 403)
  assert.equal((await botCall('PATCH', `/api/bot/v1/servers/${server.id}/members/guest`, { operation: 'kick' })).status, 403)
  const current = (await json(await owner.call('GET', `/api/servers/${server.id}`))).body.server
  const roles = [{ id: 'mod-rol', name: 'Moderatör', color: '#ff0000', permissions: ['manageChannels', 'kickMembers', 'viewAuditLog'] }, ...current.roles]
  assert.equal((await owner.call('PATCH', `/api/servers/${server.id}`, { roles })).status, 200)
  assert.equal((await botEvents.next('role:create', item => item.role.id === 'mod-rol')).role.name, 'Moderatör')
  assert.equal((await owner.call('PATCH', `/api/servers/${server.id}/members/${bot.id}`, { operation: 'role', roleId: 'mod-rol', enabled: true })).status, 200)
  assert.ok((await botEvents.next('member:update', item => item.member.id === bot.id)).member.roleIds.includes('mod-rol'))
  assert.equal((await botCall('POST', `/api/bot/v1/servers/${server.id}/channels`, { name: 'bot-kanali', type: 'text' })).status, 201)
  assert.equal((await botEvents.next('channel:create', item => item.channel.name === 'bot-kanali')).serverId, server.id)
  assert.equal((await json(await botCall('GET', `/api/bot/v1/servers/${server.id}/audit-log`))).status, 200)
  assert.equal((await guest.call('GET', `/api/servers/${server.id}/audit-log`)).status, 403)
  assert.equal((await botCall('PATCH', `/api/bot/v1/servers/${server.id}/members/guest`, { operation: 'kick' })).status, 200)
  assert.equal((await botEvents.next('member:remove', item => item.member.id === 'guest')).banned, false)

  // --- Uygulama dizini yalnızca herkese açık botları listeler
  assert.ok(!(await json(await owner.call('GET', '/api/applications/directory'))).body.applications.some(item => item.id === bot.id))
  await owner.call('PATCH', `/api/developer/bots/${bot.id}`, { public: true })
  assert.ok((await json(await owner.call('GET', '/api/applications/directory'))).body.applications.some(item => item.id === bot.id))
})
