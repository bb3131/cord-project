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

// Discord ile eşitlenen bot API eklemeleri: bot durumu ve profili, rota kovalı hız sınırı ve hata biçimi,
// üye listeleme/isteme, roller ve hiyerarşi, izin istisnaları, Bileşen V2, allowedMentions, tek mesaj,
// tepki listesi, alt komutlar, botla DM, AutoMod, davetler, denetim kaydı sebebi, yasaklar, sahne, forum,
// özel alt başlık, şablon, widget, test hakları, webhook mesaj düzenleme.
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
    next: (event, predicate = () => true, timeout = 4000) => new Promise((resolve, reject) => {
      const found = events.find(([name, payload]) => name === event && predicate(payload))
      if (found) { events.splice(events.indexOf(found), 1); return resolve(found[1]) }
      const timer = setTimeout(() => reject(new Error(`${event} olayı gelmedi`)), timeout)
      const handler = (name, payload) => { if (name === event && predicate(payload)) { clearTimeout(timer); socket.offAny(handler); resolve(payload) } }
      socket.onAny(handler)
    }),
  }
}

test('Discord ile eşitlenen bot API eklemeleri uçtan uca çalışır', async t => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'duckie-botext-'))
  const accountFile = path.join(dataDir, 'accounts.json')
  const password = 'Duckie-gizli-123'
  const account = (id, name) => {
    const salt = randomBytes(16).toString('hex')
    return { id, username: name, displayName: name, email: `${name}@example.com`, emailVerified: true, passwordSalt: salt, passwordHash: scryptSync(password, salt, 64).toString('hex'), createdAt: Date.now(), status: 'online' }
  }
  writeFileSync(accountFile, JSON.stringify({ users: [account('owner', 'sahip'), account('guest', 'misafir'), account('third', 'ucuncu')], sessions: [], challenges: [], friendRequests: [], friendships: [], blockedUsers: [] }))
  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['src/index.js'], { cwd: serverRoot, env: { ...process.env, PORT: String(port), DUCKIE_DATA_DIR: dataDir, AUTH_DATA_FILE: accountFile, NODE_ENV: 'test' }, stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr += chunk })
  t.after(() => child.kill())
  for (let attempt = 0; attempt < 80; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) break } catch {}
    await wait(150)
  }
  const json = async response => ({ status: response.status, headers: response.headers, body: response.status === 204 ? null : await response.json().catch(() => null) })
  const signIn = async name => {
    const device = createTestDevice()
    const { token } = await (await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${name}@example.com`, password, deviceKey: device.publicJwk }) })).json()
    const call = (method, route, body, extra = {}) => fetch(origin + route, { method, headers: { ...device.headers(method, route, token), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined })
    const socket = io(origin, { auth: device.socketAuth(token), transports: ['websocket'], reconnection: false })
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject) })
    socket.emit('dm:register')
    t.after(() => socket.close())
    return { call, socket, events: collector(socket) }
  }
  const owner = await signIn('sahip')
  const guest = await signIn('misafir')
  const third = await signIn('ucuncu')

  const server = (await (await owner.call('POST', '/api/servers', { name: 'Ekler' })).json()).server
  const channel = server.channels.find(item => item.type === 'text')
  await owner.call('PATCH', `/api/servers/${server.id}`, { customInviteCode: 'eklerkod', allowBotInvites: true })
  assert.equal((await guest.call('POST', '/api/invites/eklerkod/join')).status, 200)
  assert.equal((await third.call('POST', '/api/invites/eklerkod/join')).status, 200)

  const { bot, token } = await (await owner.call('POST', '/api/developer/bots', { name: 'Ekbot' })).json()
  const botCall = (method, route, body, extra = {}) => fetch(origin + route, { method, headers: { Authorization: `Bot ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined })
  const V1 = '/api/bot/v1'
  const S = `${V1}/servers/${server.id}`
  const C = `${S}/channels/${channel.id}`

  // --- Kurulum: davet bağlantısındaki izinler botun kendi rolüne yazılır
  assert.equal((await owner.call('POST', `/api/developer/bots/${bot.id}/install`, { serverId: server.id, permissions: ['manageRoles', 'manageChannels', 'banMembers', 'kickMembers', 'manageMessages', 'manageServer', 'createInvites', 'viewAuditLog', 'manageWebhooks', 'manageThreads', 'moderateMembers'] })).status, 200)
  const roles = (await json(await botCall('GET', `${S}/roles`))).body.roles
  const botRole = roles.find(role => role.managed)
  assert.equal(botRole.tags.botId, bot.id)
  assert.ok(botRole.permissions.includes('manageRoles'))

  const botSocket = io(origin, { auth: { botToken: token }, transports: ['websocket'], reconnection: false })
  t.after(() => botSocket.close())
  await new Promise(resolve => botSocket.once('connect', resolve))
  const botEvents = collector(botSocket)
  botSocket.emit('dm:register')
  const ready = await botEvents.next('ready')
  assert.equal(ready.version, 2)
  assert.ok(ready.intents.includes('directMessages'))

  // --- Bot durumu ve etkinliği: üyelere presence:updated ile gider
  owner.socket.emit('messages:subscribe-servers', [server.id])
  await wait(200)
  const ack = await new Promise(resolve => botSocket.emit('presence:update', { status: 'dnd', activities: [{ type: 'watching', name: 'sunucuyu' }] }, resolve))
  assert.equal(ack.ok, true)
  const presence = await owner.events.next('presence:updated', item => item.id === bot.id && item.activity?.type === 'watching')
  assert.equal(presence.status, 'dnd')
  assert.equal(presence.activity.name, 'sunucuyu')
  assert.equal((await json(await botCall('PATCH', `${V1}/me/presence`, { status: 'online', activities: [{ type: 'listening', name: 'müzik' }] }))).body.presence.activities[0].type, 'listening')

  // --- Bot profili
  const profile = await json(await botCall('PATCH', `${V1}/me`, { displayName: 'Ek Bot', description: 'Yardımcı' }))
  assert.equal(profile.body.bot.name, 'Ek Bot')
  assert.equal((await json(await botCall('GET', `${V1}/applications/@me`))).body.application.name, 'Ek Bot')

  // --- Hız sınırı başlıkları ve hata biçimi
  const listed = await json(await botCall('GET', `${S}/members?limit=2`))
  assert.ok(listed.headers.get('x-ratelimit-limit'))
  assert.ok(listed.headers.get('x-ratelimit-bucket'))
  assert.equal(listed.body.members.length, 2)
  assert.equal(listed.body.hasMore, true)
  const missing = await json(await botCall('GET', `${C}/messages/yok-boyle-bir-mesaj-123456`))
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'UNKNOWN_MESSAGE')
  assert.equal(missing.body.errorCode, 10008)
  const invalid = await json(await botCall('PUT', `${V1}/commands`, [{ name: 'Büyük Harf', description: 'x' }]))
  assert.equal(invalid.body.errorCode, 50035, JSON.stringify(invalid.body) + invalid.status)
  assert.ok(invalid.body.errors)

  // --- Üye arama, tek üye ve üye isteme (Gateway)
  assert.equal((await json(await botCall('GET', `${S}/members/search?query=mis`))).body.members[0].user.id, 'guest')
  assert.equal((await json(await botCall('GET', `${S}/members/guest`))).body.member.user.username, 'misafir')
  botSocket.emit('members:request', { serverId: server.id, query: 'u', nonce: 'n1', presences: true })
  const chunk = await botEvents.next('members:chunk', item => item.nonce === 'n1')
  assert.deepEqual(chunk.members.map(member => member.user.id), ['third'])
  assert.ok(chunk.presences)

  // --- Roller: oluştur, düzenle, üyeye ver, hiyerarşi, sil
  const created = await json(await botCall('POST', `${S}/roles`, { name: 'Moderatör', color: 0x00ff00, hoist: true, mentionable: true, permissions: ['manageMessages'] }, { 'X-Audit-Log-Reason': encodeURIComponent('Yeni ekip') }))
  assert.equal(created.status, 201)
  assert.equal(created.body.role.hoist, true)
  assert.equal(created.body.role.color, '#00ff00')
  assert.equal((await botCall('PUT', `${S}/members/guest/roles/${created.body.role.id}`)).status, 204)
  assert.equal((await json(await botCall('PATCH', `${S}/roles/${created.body.role.id}`, { name: 'Mod' }))).body.role.name, 'Mod')
  // Botun kendi rolünden yüksek bir rol düzenlenemez: sahibin yükselttiği rolü dene
  const ownerRoles = (await (await owner.call('GET', `/api/servers/${server.id}`)).json()).server.roles
  const top = [{ id: 'ustrol', name: 'Üst', permissions: [] }, ...ownerRoles]
  assert.equal((await owner.call('PATCH', `/api/servers/${server.id}`, { roles: top })).status, 200)
  assert.equal((await json(await botCall('PATCH', `${S}/roles/ustrol`, { name: 'x' }))).body.code, 'ROLE_HIERARCHY')

  // --- Denetim kaydı: sebep başlığı, tür süzgeci
  const audit = await json(await botCall('GET', `${S}/audit-log?actionType=role_create`))
  assert.equal(audit.body.entries[0].reason, 'Yeni ekip')
  assert.equal(audit.body.entries[0].actorIsBot, true)

  // --- İzin istisnası: kanalda @everyone yazamaz
  const everyoneId = ownerRoles.find(role => role.name === '@everyone').id
  assert.equal((await botCall('PUT', `${C}/permissions/${everyoneId}`, { type: 'role', deny: ['sendMessages'] })).status, 204)
  assert.equal((await third.call('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: 'yazabilir miyim' })).status, 403)
  assert.equal((await botCall('DELETE', `${C}/permissions/${everyoneId}`)).status, 204)

  // --- Bileşen V2, allowedMentions, sessiz mesaj, tek mesaj
  const v2 = await json(await botCall('POST', `${C}/messages`, { flags: ['componentsV2'], components: [{ type: 'container', accentColor: 0xff8800, components: [{ type: 'text_display', content: '## Başlık' }, { type: 'separator' }, { type: 'section', components: [{ type: 'text_display', content: 'Açıklama' }], accessory: { type: 'button', style: 'primary', label: 'Aç', customId: 'ac' } }, { type: 'row', components: [{ type: 'mentionable_select', customId: 'kim' }] }] }] }))
  assert.equal(v2.status, 201)
  assert.equal(v2.body.message.components[0].type, 'container')
  assert.equal((await json(await botCall('POST', `${C}/messages`, { flags: ['componentsV2'], content: 'olmaz', components: [{ type: 'text_display', content: 'x' }] }))).status, 400)
  const quiet = await json(await botCall('POST', `${C}/messages`, { content: '<@guest> merhaba', mentionIds: ['guest'], allowedMentions: { parse: [] } }))
  assert.deepEqual(quiet.body.message.mentionIds, [])
  assert.equal((await json(await botCall('GET', `${C}/messages/${quiet.body.message.id}`))).body.message.content, '<@guest> merhaba')
  // V2 içindeki mentionable menüsü: üye veya rol seçilebilir
  const picked = await json(await guest.call('POST', '/api/interactions', { type: 'component', serverId: server.id, channelId: channel.id, messageId: v2.body.message.id, customId: 'kim', values: [created.body.role.id] }))
  assert.equal(picked.status, 202)
  const pick = await botEvents.next('interaction:create', item => item.id === picked.body.id)
  assert.ok(pick.data.resolved.roles[created.body.role.id])
  assert.equal(pick.context, 'server')
  assert.ok(Array.isArray(pick.appPermissions))
  assert.equal(pick.locale, 'tr')

  // --- Tepki listesi ve tüm tepkileri temizleme
  await guest.call('PUT', `/api/servers/${server.id}/channels/${channel.id}/messages/${quiet.body.message.id}/reactions/${encodeURIComponent('👍')}/@me`)
  const reactors = await json(await botCall('GET', `${C}/messages/${quiet.body.message.id}/reactions/${encodeURIComponent('👍')}`))
  assert.deepEqual(reactors.body.users.map(user => user.id), ['guest'])
  assert.equal((await botCall('DELETE', `${C}/messages/${quiet.body.message.id}/reactions`)).status, 204)

  // --- Alt komut grubu ve alt komut
  assert.equal((await json(await botCall('PUT', `${V1}/commands`, [{ name: 'ayar', description: 'Ayarlar', nameLocalizations: { 'en-US': 'settings' }, options: [{ type: 'subcommand_group', name: 'kanal', description: 'Kanal', options: [{ type: 'subcommand', name: 'ekle', description: 'Ekle', options: [{ type: 'channel', name: 'hedef', description: 'Kanal', required: true, channelTypes: ['text'] }] }] }] }]))).status, 200)
  const sub = await json(await guest.call('POST', '/api/interactions', { type: 'command', serverId: server.id, channelId: channel.id, commandName: 'ayar', subcommandGroup: 'kanal', subcommand: 'ekle', options: [{ name: 'hedef', value: channel.id }] }))
  assert.equal(sub.status, 202)
  const subEvent = await botEvents.next('interaction:create', item => item.id === sub.body.id)
  assert.equal(subEvent.data.subcommandGroup, 'kanal')
  assert.equal(subEvent.data.subcommand, 'ekle')
  assert.equal(subEvent.data.options[0].options[0].options[0].value, channel.id)
  assert.equal((await botCall('POST', `${V1}/interactions/${subEvent.id}/${subEvent.token}/callback`, { type: 'reply', data: { content: 'Tamam', flags: ['ephemeral'] } })).status, 200)

  // --- Komut izinleri: sunucu yöneticisi komutu @everyone için kapatır, sahibi yine görür
  const ayarId = (await json(await botCall('GET', `${V1}/commands`))).body.commands.find(command => command.name === 'ayar').id
  assert.equal((await owner.call('PATCH', `/api/servers/${server.id}`, { commandPermissions: { [ayarId]: [{ type: 'role', id: everyoneId, permission: false }] } })).status, 200)
  assert.ok(!(await json(await guest.call('GET', `/api/servers/${server.id}/channels/${channel.id}/commands`))).body.commands.some(command => command.name === 'ayar'))
  assert.ok((await json(await owner.call('GET', `/api/servers/${server.id}/channels/${channel.id}/commands`))).body.commands.some(command => command.name === 'ayar'))
  assert.equal((await json(await botCall('GET', `${S}/commands/permissions`))).body.permissions[0].id, ayarId)
  await owner.call('PATCH', `/api/servers/${server.id}`, { commandPermissions: {} })

  // --- Botla DM: bot gönderir, kullanıcı yanıtlar, bot directMessages olayı alır
  assert.equal((await json(await botCall('POST', `${V1}/users/@me/channels`, { recipientId: 'guest' }))).body.channel.id, 'guest')
  const dm = await json(await botCall('POST', `${V1}/dms/guest/messages`, { content: 'Merhaba DM', embeds: [{ title: 'Bilgi' }] }))
  assert.equal(dm.status, 201)
  await guest.events.next('message:new', item => item.kind === 'dm' && item.message.id === dm.body.message.id)
  assert.equal((await guest.call('POST', `/users/@me/dms/${bot.id}`, { content: 'Selam bot' })).status, 201)
  const incoming = await botEvents.next('message:new', item => item.kind === 'dm' && item.message.author?.id === 'guest')
  assert.equal(incoming.message.content, 'Selam bot')

  // --- AutoMod: anahtar sözcük engeli, uyarı kanalı, bota olay
  const rule = await json(await botCall('POST', `${S}/automod/rules`, { name: 'Küfür', triggerType: 'keyword', triggerMetadata: { keywordFilter: ['yasakli*'] }, actions: [{ type: 'block_message', metadata: { customMessage: 'Bu sözcük yasak.' } }, { type: 'send_alert_message', metadata: { channelId: channel.id } }] }))
  assert.equal(rule.status, 201)
  const blocked = await json(await third.call('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: 'bu yasaklisöz burada' }))
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.code, 'AUTOMOD_BLOCKED')
  assert.equal((await botEvents.next('automod:action', item => item.ruleId === rule.body.rule.id)).userId, 'third')
  assert.equal((await third.call('POST', `/api/servers/${server.id}/channels/${channel.id}/messages`, { content: 'temiz mesaj' })).status, 201)
  await botEvents.next('automod:rule:create', item => item.rule.id === rule.body.rule.id)

  // --- Davetler: kanal için oluştur, listele, olay, sil
  const invite = await json(await botCall('POST', `${C}/invites`, { maxAge: 3600, maxUses: 5, unique: true }))
  assert.equal(invite.status, 201)
  assert.equal(invite.body.invite.maxUses, 5)
  await botEvents.next('invite:create', item => item.invite.code === invite.body.invite.code)
  assert.ok((await json(await botCall('GET', `${S}/invites`))).body.invites.some(item => item.code === invite.body.invite.code))
  assert.equal((await json(await botCall('GET', `${V1}/invites/${invite.body.invite.code}?withCounts=true`))).body.invite.approximateMemberCount, 4)
  assert.equal((await botCall('DELETE', `${S}/invites/${invite.body.invite.code}`)).status, 204)

  // --- Yasak: sebep ve mesaj silme; toplu yasak
  assert.equal((await botCall('PUT', `${S}/bans/third`, { reason: 'Kural ihlali', deleteMessageSeconds: 3600 })).status, 204)
  assert.equal((await json(await botCall('GET', `${S}/bans/third`))).body.ban.reason, 'Kural ihlali')
  const bulk = await json(await botCall('POST', `${S}/bulk-ban`, { userIds: ['yok1', 'yok2'] }))
  assert.deepEqual(bulk.body.bannedUsers.sort(), ['yok1', 'yok2'])

  // --- Sahne oturumu (ses kanalında)
  const voice = server.channels.find(item => item.type === 'voice')
  const stage = await json(await botCall('POST', `${S}/stage-instances`, { channelId: voice.id, topic: 'Sohbet saati' }))
  assert.equal(stage.status, 201)
  await botEvents.next('stage-instance:create', item => item.stageInstance.channelId === voice.id)

  // --- Forum gönderisi ve özel alt başlık
  const forum = await json(await owner.call('POST', `/api/servers/${server.id}/channels`, { name: 'forum', type: 'forum' }))
  const forumId = forum.body.channel.id
  assert.equal((await json(await botCall('PUT', `${S}/channels/${forumId}/tags`, { tags: [{ id: 'soru', name: 'Soru' }] }))).body.availableTags[0].id, 'soru')
  const post = await json(await botCall('POST', `${S}/channels/${forumId}/posts`, { name: 'İlk gönderi', appliedTags: ['soru'], message: { content: 'Merhaba forum' } }))
  assert.equal(post.status, 201)
  assert.deepEqual(post.body.post.appliedTags, ['soru'])
  const priv = await json(await owner.call('POST', `/api/servers/${server.id}/channels/${channel.id}/threads`, { name: 'Gizli', type: 'private' }))
  assert.equal(priv.status, 201)
  assert.equal(priv.body.thread.private, true)
  assert.equal((await guest.call('GET', `/api/servers/${server.id}/channels/${priv.body.thread.id}/messages`)).status, 403)
  assert.equal((await owner.call('PUT', `/api/servers/${server.id}/threads/${priv.body.thread.id}/members/guest`)).status, 204)
  assert.equal((await guest.call('GET', `/api/servers/${server.id}/channels/${priv.body.thread.id}/messages`)).status, 200)

  // --- Şablon: oluştur, kullanıcı şablondan sunucu kurar
  const template = await json(await botCall('POST', `${S}/templates`, { name: 'Ekler şablonu' }))
  assert.equal(template.status, 201)
  const fromTemplate = await json(await guest.call('POST', `/api/templates/${template.body.template.code}`, { name: 'Kopya' }))
  assert.equal(fromTemplate.status, 201)
  assert.ok(fromTemplate.body.server.roles.some(role => role.name === 'Mod'))
  assert.ok(fromTemplate.body.server.channels.some(item => item.type === 'forum'))

  // --- Widget
  assert.equal((await fetch(`${origin}/api/servers/${server.id}/widget.json`)).status, 404)
  assert.equal((await botCall('PATCH', `${S}/widget`, { enabled: true })).status, 200)
  const widget = await json(await fetch(`${origin}/api/servers/${server.id}/widget.json`))
  assert.equal(widget.body.name, 'Ekler')

  // --- Test hakkı
  await owner.call('PATCH', `/api/developer/bots/${bot.id}/settings`, { skus: [{ id: 'premium', name: 'Premium', type: 'subscription', price: 100, periodDays: 30 }] })
  assert.equal((await json(await botCall('GET', `${V1}/skus`))).body.skus[0].id, 'premium')
  const entitlement = await json(await botCall('POST', `${V1}/entitlements`, { skuId: 'premium', ownerId: 'guest', ownerType: 'user' }))
  assert.equal(entitlement.status, 201)
  assert.equal(entitlement.body.entitlement.test, true)
  assert.equal((await botCall('DELETE', `${V1}/entitlements/${entitlement.body.entitlement.id}`)).status, 204)

  // --- Webhook mesajı düzenle ve sil
  const hook = await json(await botCall('POST', `${S}/webhooks`, { name: 'Kanca', channelId: channel.id }))
  const sent = await json(await fetch(`${origin}/api/webhooks/${hook.body.webhook.id}/${hook.body.webhook.token}?wait=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'ilk' }) }))
  const edited = await json(await fetch(`${origin}/api/webhooks/${hook.body.webhook.id}/${hook.body.webhook.token}/messages/${sent.body.message.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'düzenlendi' }) }))
  assert.equal(edited.body.message.content, 'düzenlendi')
  assert.equal((await fetch(`${origin}/api/webhooks/${hook.body.webhook.id}/${hook.body.webhook.token}/messages/${sent.body.message.id}`, { method: 'DELETE' })).status, 204)

  assert.doesNotMatch(stderr, /TypeError|ReferenceError/)
})
