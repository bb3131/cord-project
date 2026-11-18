import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.env.DUCKIE_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'duckie-world-'))
const { WorldRooms, WORLD_MAPS } = await import('../src/world3d.js')
const economy = await import('../src/economy.js')

const user = id => ({ id, username: `u${id}`, displayName: `Kullanıcı ${id}` })
const join = (rooms, id, map = 'cinema') => rooms.join({ serverId: 's1', channelId: 'vc', map, user: user(id), outfit: economy.publicOutfit(id), socketId: `sock-${id}` })

test('aynı ses kanalında farklı haritalar ayrı arenalardır', () => {
  const rooms = new WorldRooms()
  const a = join(rooms, 'a', 'cinema'), b = join(rooms, 'b', 'camp')
  assert.notEqual(a.key, b.key)
  assert.equal(rooms.snapshot(a.world, 'a').players.length, 1)
  const c = join(rooms, 'c', 'cinema')
  assert.equal(c.key, a.key)
  assert.equal(rooms.snapshot(a.world, 'a').players.length, 2)
  // Harita değiştirince eski arenadan çıkar
  join(rooms, 'c', 'boat')
  assert.equal(rooms.snapshot(a.world, 'a').players.length, 1)
})

test('eşya yakındaysa alınır, uzaktaysa alınamaz; fırlatma ve görev ilerlemesi', () => {
  const rooms = new WorldRooms()
  const { world } = join(rooms, 'a', 'cinema')
  const popcorn = [...world.items.values()].find(item => item.kind === 'popcorn')
  rooms.move('a', { p: [0, 0, -15], r: 0, a: 'walk' })
  assert.equal(rooms.pickup('a', popcorn.id), null, 'uzaktan alınamamalı')
  rooms.move('a', { p: [popcorn.p[0], popcorn.p[1], popcorn.p[2] + 1], r: 0, a: 'idle' })
  const picked = rooms.pickup('a', popcorn.id)
  assert.equal(picked.item.holder, 'a')
  assert.equal(picked.progress.quests.find(quest => quest.id === 'cinema-popcorn').progress, 1)
  const thrown = rooms.throwItem('a', popcorn.id, { p: [0, 1, 0], v: [100, 5, 0] })
  assert.ok(Math.hypot(...thrown.data.v) <= 40.001, 'fırlatma hızı sınırlanmalı')
  assert.equal(world.items.get(popcorn.id).holder, null)
})

test('balık tutmak için olta gerekir; tutulan balık oyuncunun eline gelir', () => {
  const rooms = new WorldRooms()
  const { world } = join(rooms, 'f', 'fishing')
  assert.equal(rooms.act('f', 'fish'), null, 'oltasız balık tutulamamalı')
  const rod = [...world.items.values()].find(item => item.kind === 'rod')
  rooms.move('f', { p: [rod.p[0], rod.p[1], rod.p[2] + 0.5], r: 0, a: 'idle' })
  rooms.pickup('f', rod.id)
  const result = rooms.act('f', 'fish')
  assert.equal(result.caught.kind, 'fish')
  assert.equal(result.caught.holder, 'f')
  assert.equal(rooms.act('f', 'fish'), null, 'bekleme süresi uygulanmalı')
  // Suya atılan balık yok olur
  rooms.throwItem('f', result.caught.id, { p: [0, 1, -12], v: [0, 2, -5] })
  assert.ok(rooms.rest('f', result.caught.id, { p: [0, -5, -14] }).removed)
})

test('görev tamamlanınca DuckCoin ödülü günde bir kez verilir; dolaptan alışveriş', () => {
  const before = economy.economySnapshot('q').coins
  const quest = WORLD_MAPS.cinema.quests[0]
  assert.equal(economy.claimQuest('q', quest.id, quest.reward).ok, true)
  assert.equal(economy.claimQuest('q', quest.id, quest.reward).ok, false)
  assert.equal(economy.economySnapshot('q').coins, before + quest.reward)
  economy.credit('q', 1000, 'minute')
  let status = 200, payload
  const res = { status(code) { status = code; return res }, json(value) { payload = value; return res } }
  economy.buyWardrobeItem({ authUser: { id: 'q' }, body: { itemId: 'hat-crown' } }, res)
  assert.equal(status, 200)
  assert.equal(payload.equipped.hat, 'hat-crown')
  status = 200
  economy.buyWardrobeItem({ authUser: { id: 'poor' }, body: { itemId: 'hat-crown' } }, res)
  assert.equal(status, 402)
  status = 200
  economy.equipWardrobeItem({ authUser: { id: 'poor' }, body: { itemId: 'hat-crown' } }, res)
  assert.equal(status, 403)
})

test('yönetici rozetli hesabın DuckCoin\'i sınırsız; yönetici gönderimi bakiyeye eklenir', () => {
  economy.setUnlimitedCoinsCheck(userId => userId === 'boss')
  const boss = economy.economySnapshot('boss')
  assert.equal(boss.unlimited, true)
  assert.ok(boss.owned.includes('hat-crown'), 'sınırsız hesap tüm dolabı görür')
  let status = 200, payload
  const res = { status(code) { status = code; return res }, json(value) { payload = value; return res } }
  economy.buyWardrobeItem({ authUser: { id: 'boss' }, body: { itemId: 'hat-crown' } }, res)
  assert.equal(status, 200)
  assert.equal(payload.coins, boss.coins, 'sınırsız hesapta bakiye düşmez')
  const before = economy.economySnapshot('fan').coins
  assert.equal(economy.adminGrantCoins('fan', 250).ok, true)
  assert.equal(economy.economySnapshot('fan').coins, before + 250)
  assert.equal(economy.adminGrantCoins('fan', 0).ok, false)
  assert.equal(economy.adminGrantCoins('fan', 5_000_000).ok, false)
  economy.setUnlimitedCoinsCheck(null)
})
