import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Testler gerçek veri klasörüne dokunmaz.
process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-servers-'))
process.env.DUCKIE_INVITES_FILE = path.join(process.env.DUCKIE_DATA_DIR, 'invites.json')
const servers = await import('../src/invites.js')

const user = id => ({ id, username: `u${id}`, displayName: `Kullanıcı ${id}` })
const call = async (handler, { authUser, params = {}, body = {}, query = {} }) => {
  let status = 200, payload
  const res = {
    status(code) { status = code; return res },
    set() { return res },
    json(value) { payload = value; return res },
  }
  await handler({ authUser, params, body, query, activeUserIds: new Set(), profileForUser: () => null }, res)
  return { status, payload }
}

test('sunucu backend\'de oluşturulur, yetkisiz üye ayar değiştiremez, davetle katılım çalışır', async () => {
  const owner = user('1'), guest = user('2')
  const created = await call(servers.createServerRecord, { authUser: owner, body: { name: 'Test Sunucusu' } })
  assert.equal(created.status, 201)
  const serverId = created.payload.server.id
  assert.equal(created.payload.server.channels.length, 2)

  const invite = await call(servers.registerInvite, { authUser: owner, body: { code: 'test-davet', server: { id: serverId } } })
  assert.equal(invite.status, 200)
  const joined = await call(servers.joinInvite, { authUser: guest, params: { code: 'test-davet' } })
  assert.equal(joined.status, 200)
  assert.ok(servers.getCanonicalServer(serverId).members.some(member => member.id === '2'))

  const denied = await call(servers.updateServerRecord, { authUser: guest, params: { serverId }, body: { updates: { name: 'Ele geçirildi' } } })
  assert.equal(denied.status, 403)
  // Üyeler davet oluşturabilir ama sahiplik ve üye listesi istemciden değiştirilemez.
  await call(servers.registerInvite, { authUser: guest, body: { code: 'sahte', server: { id: serverId, ownerId: '2', members: [guest, user('3')] } } })
  assert.equal(servers.getCanonicalServer(serverId).ownerId, '1')
  assert.equal(servers.getCanonicalServer(serverId).members.some(member => member.id === '3'), false)

  const renamed = await call(servers.updateServerRecord, { authUser: owner, params: { serverId }, body: { updates: { name: 'Yeni Ad', ownerId: '2' } } })
  assert.equal(renamed.status, 200)
  assert.equal(servers.getCanonicalServer(serverId).name, 'Yeni Ad')
  assert.equal(servers.getCanonicalServer(serverId).ownerId, '1')
})

test('kanal oluşturma, yasaklama ve keşfet akışı', async () => {
  const owner = user('10'), member = user('11')
  const { payload } = await call(servers.createServerRecord, { authUser: owner, body: { name: 'Topluluk' } })
  const serverId = payload.server.id
  const channel = await call(servers.createServerChannel, { authUser: owner, params: { serverId }, body: { name: 'sohbet', type: 'text' } })
  assert.equal(channel.status, 201)
  const hidden = await call(servers.getServerRecord, { authUser: member, params: { serverId } })
  assert.equal(hidden.status, 404)

  const discover = await call((req, res) => servers.setServerDiscoverable(req, res, true), { authUser: owner, params: { serverId }, body: {} })
  assert.equal(discover.status, 200)
  const join = await call(servers.joinDiscoverableServer, { authUser: member, params: { serverId } })
  assert.equal(join.status, 200)

  const ban = await call(servers.updateServerMember, { authUser: owner, params: { serverId, userId: '11' }, body: { operation: 'ban' } })
  assert.equal(ban.status, 200)
  const rejoin = await call(servers.joinDiscoverableServer, { authUser: member, params: { serverId } })
  assert.equal(rejoin.status, 403)
  const unban = await call(servers.removeServerBan, { authUser: owner, params: { serverId, userId: '11' } })
  assert.equal(unban.status, 200)
  assert.equal((await call(servers.joinDiscoverableServer, { authUser: member, params: { serverId } })).status, 200)
})

test('gizli depolama kaydı davet bağlantısı gibi açılamaz', async () => {
  const { payload } = await call(servers.createServerRecord, { authUser: user('20'), body: { name: 'Gizli' } })
  const preview = await call(servers.getInvite, { authUser: user('21'), params: { code: `srv-${payload.server.id}` } })
  assert.equal(preview.status, 404)
})

test('konuşma iznini hiç tanımlamamış eski sunucuda bağlanabilen üye konuşabilir', async () => {
  const { getServerChannelPermissions } = await import('../src/invites.js')
  const channel = { id: 'vc', type: 'voice' }
  const legacy = { ownerId: 'owner', roles: [{ id: 'e', name: '@everyone', permissions: ['viewChannels', 'connect'] }], members: [{ id: 'owner', roleIds: ['e'] }, { id: 'u', roleIds: ['e'] }] }
  assert.ok(getServerChannelPermissions(legacy, channel, 'u').has('speak'))
  const noRoles = { ownerId: 'owner', roles: [], members: [{ id: 'u', roleIds: [] }] }
  assert.ok(getServerChannelPermissions(noRoles, channel, 'u').has('speak'))
  const denied = { ownerId: 'owner', roles: [{ id: 'e', name: '@everyone', permissions: ['viewChannels', 'connect'] }, { id: 'm', name: 'Mod', permissions: ['speak'] }], members: [{ id: 'u', roleIds: ['e'] }] }
  assert.equal(getServerChannelPermissions(denied, channel, 'u').has('speak'), false, 'konuşma izni tanımlıysa ve üyede yoksa verilmez')
})
