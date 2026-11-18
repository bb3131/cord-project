import { randomUUID } from 'node:crypto'

// Duckie 3D sohbet dünyaları. Her ses kanalı + harita bir arenadır; aynı ses
// kanalındaki kişiler farklı haritalarda takılabilir. Sunucu oyuncu listesini,
// yerdeki eşyaları ve görev ilerlemesini tutar; hareket verileri yalnızca
// aynı arenadaki oyunculara iletilir.

export const WORLD_MAPS = {
  cinema: {
    name: 'Sinema Salonu',
    spawn: [0, 0, 15],
    items: [
      ['popcorn', [11, 0.95, 15]], ['popcorn', [12, 0.95, 15]], ['popcorn', [13, 0.95, 15]],
      ['soda', [11, 0.95, 13.8]], ['soda', [12.2, 0.95, 13.8]], ['soda', [13.3, 0.95, 13.8]],
      ['cushion', [-12, 0, 12]], ['cushion', [-11, 0, 13.5]], ['ball', [-6, 0, 16]], ['candy', [10.5, 0.95, 16]],
    ],
    quests: [
      { id: 'cinema-sit', title: 'Bir koltuğa otur', goal: 1, reward: 20, act: 'sit' },
      { id: 'cinema-popcorn', title: '3 patlamış mısır kovası topla', goal: 3, reward: 30, pickup: 'popcorn' },
      { id: 'cinema-watch', title: 'Salonda 3 dakika yayın izle', goal: 3, reward: 45, act: 'watch' },
    ],
  },
  camp: {
    name: 'Kamp Adası',
    spawn: [0, 0, 8],
    items: [
      ['log', [3, 0, 3]], ['log', [-3.5, 0, 2.5]], ['marshmallow', [1.5, 0, -2.5]], ['marshmallow', [-1.5, 0, -2.8]],
      ['ball', [8, 0, 8]], ['lantern', [-9, 0, -6]], ['guitar', [2.6, 0, 1.2]], ['shell', [17, 0, 9]], ['shell', [-15, 0, 12]],
    ],
    quests: [
      { id: 'camp-fire', title: 'Kamp ateşinin başına otur', goal: 1, reward: 20, act: 'campfire' },
      { id: 'camp-throw', title: '5 eşya fırlat', goal: 5, reward: 30, throw: true },
      { id: 'camp-shells', title: '2 deniz kabuğu topla', goal: 2, reward: 35, pickup: 'shell' },
    ],
  },
  boat: {
    name: 'Tekne Turu',
    spawn: [0, 1.2, 5],
    items: [
      ['lifebuoy', [2.4, 1.2, -4]], ['rope', [-2.2, 1.2, 2]], ['crate', [1.8, 1.2, 6.5]], ['crate', [-1.8, 1.2, 6.5]],
      ['ball', [0, 1.2, 0]], ['soda', [-2, 2.05, -6]],
    ],
    quests: [
      { id: 'boat-ride', title: 'Teknede 3 dakika tur at', goal: 3, reward: 40, act: 'ride' },
      { id: 'boat-wave', title: 'Kıyıya 3 kez el salla', goal: 3, reward: 20, emote: 'wave' },
      { id: 'boat-buoy', title: 'Can simidini al', goal: 1, reward: 15, pickup: 'lifebuoy' },
    ],
  },
  fishing: {
    name: 'Balık Tutma',
    spawn: [0, 0.6, 12],
    items: [
      ['rod', [-1.5, 0.6, 2]], ['rod', [1.5, 0.6, 2]], ['bucket', [0, 0.6, 4]], ['bait', [2.5, 0.6, 5]],
      ['ball', [-6, 0, 14]], ['crate', [5, 0.6, 8]],
    ],
    quests: [
      { id: 'fish-catch', title: '3 balık yakala', goal: 3, reward: 50, act: 'fish' },
      { id: 'fish-rod', title: 'Bir olta al', goal: 1, reward: 10, pickup: 'rod' },
      { id: 'fish-release', title: 'Bir balığı suya geri at', goal: 1, reward: 20, act: 'release' },
    ],
  },
}

export const COINS_PER_MINUTE = 2
const ACT_COOLDOWN_MS = { sit: 15_000, campfire: 15_000, watch: 55_000, ride: 55_000, fish: 6_000, release: 3_000 }
const EMOTES = new Set(['smoke-drag', 'smoke-flick', 'wave', 'dance', 'smoke', 'clap', 'laugh', 'point', 'sit', 'facepalm', 'cheer', 'shrug', 'thumbs', 'flex'])
const ITEM_KINDS = new Set(['popcorn', 'soda', 'cushion', 'ball', 'candy', 'log', 'marshmallow', 'lantern', 'guitar', 'shell', 'lifebuoy', 'rope', 'crate', 'rod', 'bucket', 'bait', 'fish'])
const finite = (value, limit = 500) => Number.isFinite(Number(value)) && Math.abs(Number(value)) <= limit
const vec = value => Array.isArray(value) && value.length === 3 && value.every(item => finite(item)) ? value.map(item => Math.round(Number(item) * 1000) / 1000) : null

export class WorldRooms {
  constructor({ now = Date.now } = {}) {
    this.now = now
    this.worlds = new Map()
    this.playerWorld = new Map()
  }

  static key(serverId, channelId, map) { return `world:${serverId}:${channelId}:${map}` }

  world(key, map) {
    let world = this.worlds.get(key)
    if (!world) {
      world = { key, map, players: new Map(), items: new Map(), questProgress: new Map() }
      for (const [kind, p] of WORLD_MAPS[map].items) {
        const id = randomUUID()
        world.items.set(id, { id, kind, p: [...p], spawn: [...p], holder: null, movedAt: 0 })
      }
      this.worlds.set(key, world)
    }
    return world
  }

  publicItem(item) { return { id: item.id, kind: item.kind, p: item.p, holder: item.holder } }

  join({ serverId, channelId, map, user, outfit, socketId }) {
    if (!WORLD_MAPS[map]) throw Object.assign(new Error('Harita bulunamadı.'), { status: 404 })
    const userId = String(user.id)
    const left = this.leave(userId)
    const key = WorldRooms.key(serverId, channelId, map)
    const world = this.world(key, map)
    const spawn = WORLD_MAPS[map].spawn
    const player = {
      id: userId, socketId,
      name: user.displayName || user.username || 'Duckie',
      avatar: typeof user.avatar === 'string' && user.avatar.length < 8192 ? user.avatar : null,
      avatarColor: user.avatarColor || '#5865f2',
      outfit,
      p: [spawn[0] + (Math.random() * 3 - 1.5), spawn[1], spawn[2] + (Math.random() * 2 - 1)], r: Math.PI, a: 'idle', emote: null,
      lastSeen: this.now(), lastMoveAt: this.now(), acts: {},
    }
    world.players.set(userId, player)
    this.playerWorld.set(userId, key)
    return { key, world, player, left }
  }

  leave(userId) {
    const id = String(userId)
    const key = this.playerWorld.get(id)
    if (!key) return null
    this.playerWorld.delete(id)
    const world = this.worlds.get(key)
    if (!world) return null
    world.players.delete(id)
    const dropped = []
    for (const item of world.items.values()) {
      if (item.holder === id) { item.holder = null; item.movedAt = this.now(); dropped.push(this.publicItem(item)) }
    }
    if (!world.players.size) this.worlds.delete(key)
    return { key, dropped }
  }

  playerOf(userId) {
    const key = this.playerWorld.get(String(userId))
    const world = key && this.worlds.get(key)
    return world ? { world, player: world.players.get(String(userId)) } : null
  }

  publicPlayer(player) {
    return { id: player.id, name: player.name, avatar: player.avatar, avatarColor: player.avatarColor, outfit: player.outfit, p: player.p, r: player.r, a: player.a, held: player.held || null }
  }

  snapshot(world, userId) {
    return {
      key: world.key, map: world.map, mapName: WORLD_MAPS[world.map].name,
      players: [...world.players.values()].map(player => this.publicPlayer(player)),
      items: [...world.items.values()].map(item => this.publicItem(item)),
      quests: this.questState(world, userId),
    }
  }

  move(userId, body) {
    const found = this.playerOf(userId)
    if (!found?.player) return null
    const p = vec(body?.p)
    if (!p) return null
    const { player } = found
    player.p = p
    player.r = finite(body.r, 100) ? Number(body.r) : player.r
    player.a = ['idle', 'walk', 'run', 'jump', 'fall', 'sit', 'charge', 'swim', 'fish'].includes(body.a) ? body.a : 'idle'
    player.held = ITEM_KINDS.has(body.h) ? body.h : null
    player.lastSeen = this.now()
    player.lastMoveAt = this.now()
    return { world: found.world, data: { id: player.id, p: player.p, r: player.r, a: player.a, h: player.held } }
  }

  emote(userId, emote) {
    const found = this.playerOf(userId)
    if (!found?.player || !EMOTES.has(emote)) return null
    found.player.lastSeen = this.now()
    const progress = this.progress(found.world, userId, quest => quest.emote === emote)
    return { world: found.world, data: { id: found.player.id, emote }, progress }
  }

  pickup(userId, itemId) {
    const found = this.playerOf(userId)
    const item = found?.world.items.get(String(itemId))
    if (!item || item.holder) return null
    const [px, py, pz] = found.player.p
    const distance = Math.hypot(item.p[0] - px, item.p[1] - py, item.p[2] - pz)
    if (distance > 4.5) return null
    item.holder = found.player.id
    item.movedAt = this.now()
    const progress = this.progress(found.world, userId, quest => quest.pickup === item.kind)
    return { world: found.world, item: this.publicItem(item), progress }
  }

  throwItem(userId, itemId, body) {
    const found = this.playerOf(userId)
    const item = found?.world.items.get(String(itemId))
    const p = vec(body?.p), v = vec(body?.v)
    if (!item || item.holder !== found.player.id || !p || !v) return null
    const speed = Math.hypot(...v)
    const scale = speed > 40 ? 40 / speed : 1
    item.holder = null
    item.p = p
    item.movedAt = this.now()
    const progress = this.progress(found.world, userId, quest => quest.throw)
    return { world: found.world, data: { id: item.id, kind: item.kind, p, v: v.map(component => component * scale), by: found.player.id }, progress }
  }

  rest(userId, itemId, body) {
    const found = this.playerOf(userId)
    const item = found?.world.items.get(String(itemId))
    const p = vec(body?.p)
    if (!item || item.holder || !p) return null
    const lost = p[1] < -3 || Math.hypot(p[0], p[2]) > 120
    // Suya düşen geçici eşya (ör. geri bırakılan balık) yok olur.
    if (lost && !item.spawn) { found.world.items.delete(item.id); return { world: found.world, removed: item.id } }
    // Suya düşen veya haritadan çıkan eşya başlangıç yerine döner.
    item.p = lost ? [...item.spawn] : p
    item.movedAt = this.now()
    return { world: found.world, item: this.publicItem(item) }
  }

  // Balık tutma: tutulan balık oyuncunun eline yeni bir eşya olarak gelir.
  spawnHeld(world, userId, kind) {
    const id = randomUUID()
    const player = world.players.get(String(userId))
    const item = { id, kind, p: [...player.p], spawn: null, holder: String(userId), movedAt: this.now(), temporary: true }
    world.items.set(id, item)
    return this.publicItem(item)
  }

  act(userId, kind) {
    const found = this.playerOf(userId)
    if (!found?.player || !ACT_COOLDOWN_MS[kind]) return null
    const now = this.now()
    if (now - (found.player.acts[kind] || 0) < ACT_COOLDOWN_MS[kind]) return null
    // Balık yalnızca balık haritasında ve elde olta varken tutulur (başarısız deneme beklemeyi başlatmaz).
    if (kind === 'fish') {
      const holdsRod = [...found.world.items.values()].some(item => item.holder === found.player.id && item.kind === 'rod')
      if (found.world.map !== 'fishing' || !holdsRod) return null
    }
    found.player.acts[kind] = now
    found.player.lastSeen = now
    const caught = kind === 'fish' ? this.spawnHeld(found.world, userId, 'fish') : null
    const progress = this.progress(found.world, userId, quest => quest.act === kind)
    return { world: found.world, progress, caught }
  }

  questState(world, userId) {
    const progress = world.questProgress.get(String(userId)) || {}
    return WORLD_MAPS[world.map].quests.map(quest => ({ id: quest.id, title: quest.title, goal: quest.goal, reward: quest.reward, progress: Math.min(quest.goal, progress[quest.id] || 0) }))
  }

  progress(world, userId, matches) {
    const id = String(userId)
    const progress = world.questProgress.get(id) || {}
    const completed = []
    for (const quest of WORLD_MAPS[world.map].quests) {
      if (!matches(quest)) continue
      const before = progress[quest.id] || 0
      if (before >= quest.goal) continue
      progress[quest.id] = before + 1
      if (progress[quest.id] >= quest.goal) completed.push(quest)
    }
    world.questProgress.set(id, progress)
    return { quests: this.questState(world, userId), completed }
  }

  // Düzenli bakım: düşen eşyaları geri koy, geçici balıkları temizle, kopan oyuncuları çıkar.
  sweep() {
    const now = this.now()
    const events = []
    for (const world of [...this.worlds.values()]) {
      for (const player of [...world.players.values()]) {
        if (now - player.lastSeen > 45_000) events.push({ type: 'left', world, userId: player.id, result: this.leave(player.id) })
      }
      for (const item of [...world.items.values()]) {
        if (item.holder) continue
        if (item.temporary && now - item.movedAt > 120_000) { world.items.delete(item.id); events.push({ type: 'removed', world, itemId: item.id }); continue }
        if (item.spawn && now - item.movedAt > 90_000 && (item.p[1] < -1 || Math.hypot(item.p[0] - item.spawn[0], item.p[2] - item.spawn[2]) > 60)) {
          item.p = [...item.spawn]; item.movedAt = now
          events.push({ type: 'item', world, item: this.publicItem(item) })
        }
      }
    }
    return events
  }

  activePlayers() {
    const now = this.now()
    return [...this.worlds.values()].flatMap(world => [...world.players.values()].filter(player => now - player.lastSeen < 30_000).map(player => ({ world, player })))
  }
}
