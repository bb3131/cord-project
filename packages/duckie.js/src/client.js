import { EventEmitter } from 'node:events'
import { io } from 'socket.io-client'
import { REST } from './rest.js'
import { Collection } from './collection.js'
import { AllIntents, Events, GATEWAY_EVENTS } from './constants.js'
import { ClientUser, DMChannel, Message, Server, User } from './structures.js'
import { createInteraction } from './interactions.js'
import { InteractionCollector, MessageCollector, awaitCollector } from './collectors.js'
import { toJSON } from './builders.js'

// duckie.js istemcisi.
//   const client = new Client({ intents: [Intents.Servers, Intents.Messages, Intents.MessageContent] })
//   client.on('messageCreate', message => { if (message.content === '!ping') message.reply('Pong!') })
//   client.login(process.env.DUCKIE_BOT_TOKEN)
// Bağlantı kopunca kendiliğinden yeniden bağlanır ve { sessionId, seq } ile kaçan olayları geri alır (resume).
export class Client extends EventEmitter {
  constructor(options = {}) {
    super()
    this.options = { intents: AllIntents, baseURL: 'https://duckie.com.tr', shard: null, presence: null, cacheMessages: 200, ...options }
    // Sharding yöneticisiyle başlatıldıysa shard bilgisi ortam değişkenlerinden gelir
    if (!this.options.shard && process.env.DUCKIE_SHARD_ID !== undefined) this.options.shard = [Number(process.env.DUCKIE_SHARD_ID), Number(process.env.DUCKIE_SHARD_COUNT)]
    this.rest = new REST({ baseURL: this.options.baseURL, ...(options.rest || {}) })
    this.rest.on('rateLimited', info => this.emit(Events.RateLimited, info))
    this.servers = new Collection()
    this.channels = new Collection()
    this.users = Object.assign(new Collection(), {
      add: data => {
        if (!data?.id) return null
        const id = String(data.id)
        const existing = this.users.get(id)
        if (existing) return existing.patch(data)
        const user = new User(this, data)
        this.users.set(id, user)
        return user
      },
      fetch: async (id, { force = false } = {}) => {
        if (!force && this.users.has(String(id))) return this.users.get(String(id))
        return this.users.add({ ...(await this.rest.get(`/users/${id}`)).user })
      },
    })
    this.dmChannels = new Collection()
    this.messageCache = new Collection()
    this.user = null
    this.application = null
    this.sessionId = null
    this.seq = 0
    this.readyAt = null
    this.socket = null
  }
  // discord.js ile uyum: client.guilds
  get guilds() { return this.servers }
  get uptime() { return this.readyAt ? Date.now() - this.readyAt.getTime() : null }
  get ws() { return { ping: this.ping ?? -1, status: this.socket?.connected ? 0 : 5 } }
  isReady() { return Boolean(this.readyAt) }
  debug(message) { this.emit(Events.Debug, message) }

  async login(token = process.env.DUCKIE_BOT_TOKEN) {
    if (!token) throw new Error('Bot tokeni gerekli: client.login(token) veya DUCKIE_BOT_TOKEN ortam değişkeni.')
    this.token = String(token).replace(/^Bot\s+/i, '')
    this.rest.setToken(this.token)
    const me = await this.rest.get('/me')
    this.user = new ClientUser(this, { id: me.bot.id, username: me.bot.username, displayName: me.bot.name, avatar: me.bot.avatar, isBot: true })
    this.users.set(this.user.id, this.user)
    this.application = await this.fetchApplication().catch(() => null)
    await this.connect()
    return this.token
  }

  connect() {
    return new Promise((resolve, reject) => {
      const auth = () => ({ botToken: this.token, intents: this.options.intents, ...(this.options.shard ? { shard: this.options.shard } : {}), ...(this.sessionId ? { sessionId: this.sessionId, seq: this.seq } : {}) })
      const socket = io(this.options.baseURL, { auth: auth(), transports: ['websocket'], reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 15_000 })
      this.socket = socket
      // Her yeniden bağlanmada son oturum ve sıra numarası gönderilir (resume)
      socket.io.on('reconnect_attempt', () => { socket.auth = auth() })
      let settled = false
      socket.on('connect', () => { this.debug('Gateway bağlandı'); socket.emit('dm:register') })
      socket.on('connect_error', error => { this.debug(`Gateway hatası: ${error.message}`); if (!settled) { settled = true; reject(error) } })
      socket.on('disconnect', reason => this.emit(Events.Disconnect, reason))
      socket.io.engine?.on?.('pong', () => {})
      socket.on('ready', async payload => {
        this.sessionId = payload.sessionId
        this.seq = payload.seq || 0
        this.shard = payload.shard
        this.intents = payload.intents
        try { await this.fetchServers(payload.serverIds) } catch (error) { this.emit(Events.Error, error) }
        if (this.options.presence) this.user.setPresence(this.options.presence).catch(error => this.emit(Events.Error, error))
        const first = !this.readyAt
        this.readyAt = new Date()
        if (!settled) { settled = true; resolve() }
        if (first) this.emit(Events.Ready, this)
      })
      socket.on('resumed', payload => { this.debug(`Oturum sürdürüldü, ${payload.replayed} olay yeniden alındı`); this.emit(Events.Resumed, payload) })
      socket.on('invalid_session', () => {
        // Kaçan olaylar artık tutulmuyor: yeni oturumla bağlan ve önbelleği tazele
        this.sessionId = null
        this.seq = 0
        socket.disconnect()
        socket.auth = auth()
        socket.connect()
      })
      socket.onAny((event, payload, meta) => {
        if (meta?.seq) this.seq = Math.max(this.seq, meta.seq)
        try { this.dispatch(event, payload) } catch (error) { this.emit(Events.Error, error) }
      })
    })
  }

  destroy() { this.socket?.disconnect(); this.socket = null; this.readyAt = null; this.removeAllListeners() }

  async fetchServers(ids) {
    const result = await this.rest.get('/servers')
    for (const data of result.servers || []) if (!ids || ids.includes(String(data.id))) this.addServer(data)
  }
  addServer(data) {
    const id = String(data.id)
    const existing = this.servers.get(id)
    if (existing) return existing.patch(data)
    const server = new Server(this, data)
    this.servers.set(id, server)
    return server
  }
  dmChannel(userId) {
    if (!userId) return null
    const id = String(userId)
    if (!this.dmChannels.has(id)) this.dmChannels.set(id, new DMChannel(this, id))
    return this.dmChannels.get(id)
  }
  messageFrom(data, channel) {
    if (!data) return null
    const existing = this.messageCache.get(String(data.id))
    const message = existing ? existing.patch(data) : new Message(this, data, channel)
    if (!existing && !data.ephemeral) {
      this.messageCache.set(message.id, message)
      if (this.messageCache.size > this.options.cacheMessages) this.messageCache.delete(this.messageCache.firstKey?.() ?? this.messageCache.keys().next().value)
    }
    return message
  }
  channelFor(payload) {
    if (payload?.kind === 'dm') return this.dmChannel(payload.userId)
    const server = this.servers.get(String(payload?.serverId))
    return server?.channels.get(String(payload?.channelId)) || null
  }

  // Gateway olayını önbelleğe uygular ve duckie.js olayı olarak yayınlar
  dispatch(event, payload) {
    const name = GATEWAY_EVENTS[event]
    if (!name) return
    const server = payload?.serverId ? this.servers.get(String(payload.serverId)) : null
    switch (event) {
      case 'message:new': return this.emit(name, this.messageFrom(payload.message, this.channelFor(payload)))
      case 'message:update': return this.emit(name, this.messageCache.get(String(payload.message.id)) ? { ...this.messageCache.get(String(payload.message.id)) } : null, this.messageFrom(payload.message, this.channelFor(payload)))
      case 'message:delete': { const message = this.messageCache.get(String(payload.messageId)); this.messageCache.delete(String(payload.messageId)); return this.emit(name, message || { id: payload.messageId, channel: this.channelFor(payload), partial: true }) }
      case 'message:delete-bulk': return this.emit(name, new Collection((payload.messageIds || []).map(id => [id, this.messageCache.get(id) || { id, partial: true }])), this.channelFor(payload))
      case 'interaction:create': return this.emit(name, createInteraction(this, payload))
      case 'server:create': this.fetchServers().catch(() => {}); return this.emit(name, server || payload)
      case 'server:update': return this.emit(name, server ? server.patch({ name: payload.name, description: payload.description, icon: payload.icon }) : payload)
      case 'channel:create': case 'channel:update': case 'thread:create': case 'thread:update': {
        const data = payload.channel || payload.thread
        return this.emit(name, server && data ? server.addChannel(event.startsWith('thread') ? { ...data, type: 'thread' } : data) : payload)
      }
      case 'channel:delete': case 'thread:delete': {
        const id = String((payload.channel || payload.thread)?.id)
        const channel = server?.channels.get(id)
        server?.channels.delete(id)
        this.channels.delete(id)
        return this.emit(name, channel || payload)
      }
      case 'role:create': case 'role:update': return this.emit(name, server ? server.addRole(payload.role) : payload.role)
      case 'role:delete': { const role = server?.roles.get(String(payload.role.id)); server?.roles.delete(String(payload.role.id)); return this.emit(name, role || payload.role) }
      case 'member:add': case 'member:update': return this.emit(name, server ? server.addMember({ ...payload.member, user: { id: payload.member.id, username: payload.member.username, displayName: payload.member.displayName, isBot: payload.member.isBot } }) : payload.member)
      case 'member:remove': { const member = server?.memberCache.get(String(payload.member.id)); server?.memberCache.delete(String(payload.member.id)); return this.emit(name, member || payload.member, { banned: payload.banned }) }
      case 'members:chunk': for (const member of payload.members || []) server?.addMember(member); return this.emit(name, payload)
      case 'presence:updated': { const user = this.users.add(payload); return this.emit(name, { user, status: payload.status, activity: payload.activity, server }) }
      default: return this.emit(name, { ...payload, server })
    }
  }

  // Gateway üzerinden üye iste: { query, limit, userIds, presences }. Tüm parçalar gelince çözülür.
  requestMembers(serverId, options = {}) {
    const nonce = Math.random().toString(36).slice(2)
    return new Promise((resolve, reject) => {
      const collected = new Collection()
      const timer = setTimeout(() => { this.off(Events.MembersChunk, onChunk); reject(new Error('Üye isteği zaman aşımına uğradı.')) }, options.time || 15_000)
      const onChunk = chunk => {
        if (chunk.nonce !== nonce) return
        if (chunk.error) { clearTimeout(timer); this.off(Events.MembersChunk, onChunk); return reject(new Error(chunk.error)) }
        const server = this.servers.get(String(serverId))
        for (const member of chunk.members) collected.set(member.user.id, server?.memberCache.get(member.user.id) || member)
        if (chunk.chunkIndex === chunk.chunkCount - 1) { clearTimeout(timer); this.off(Events.MembersChunk, onChunk); resolve(collected) }
      }
      this.on(Events.MembersChunk, onChunk)
      this.socket.emit('members:request', { serverId, nonce, ...options })
    })
  }

  // ---- Uygulama: komutlar, emojiler, ürünler, haklar
  async fetchApplication() {
    const result = await this.rest.get('/applications/@me')
    const client = this
    return {
      ...result.application,
      edit: data => client.rest.patch('/applications/@me', data),
      commands: {
        // Global komutları toplu yaz (her açılışta güvenle tekrarlanabilir)
        set: async (commands, serverId) => (await client.rest.put(serverId ? `/servers/${serverId}/commands` : '/commands', commands.map(toJSON))).commands,
        create: async (command, serverId) => (await client.rest.post(serverId ? `/servers/${serverId}/commands` : '/commands', toJSON(command))).command,
        delete: (id, serverId) => client.rest.delete(serverId ? `/servers/${serverId}/commands/${id}` : `/commands/${id}`),
        fetch: async serverId => (await client.rest.get(serverId ? `/servers/${serverId}/commands` : '/commands')).commands,
      },
      emojis: {
        fetch: async () => (await client.rest.get('/applications/@me/emojis')).emojis,
        create: async ({ name, attachment, contentType = 'image/png' }) => (await client.rest.post('/applications/@me/emojis', { name, image: Buffer.isBuffer(attachment) ? `data:${contentType};base64,${attachment.toString('base64')}` : attachment })).emoji,
        edit: async (id, name) => (await client.rest.patch(`/applications/@me/emojis/${id}`, { name })).emoji,
        delete: id => client.rest.delete(`/applications/@me/emojis/${id}`),
      },
      roleConnectionMetadata: {
        fetch: async () => (await client.rest.get('/applications/@me/role-connections/metadata')).metadata,
        set: async list => (await client.rest.put('/applications/@me/role-connections/metadata', list)).metadata,
      },
      skus: { fetch: async () => (await client.rest.get('/skus')).skus },
      entitlements: {
        fetch: async ({ user, activeOnly } = {}) => (await client.rest.get('/entitlements', { query: { userId: user?.id ?? user, activeOnly } })).entitlements,
        consume: id => client.rest.post(`/entitlements/${id}/consume`),
        createTest: ({ sku, user }) => client.rest.post('/entitlements', { skuId: sku?.id ?? sku, ownerId: user?.id ?? user, ownerType: 'user' }).then(result => result.entitlement),
        deleteTest: id => client.rest.delete(`/entitlements/${id}`),
      },
    }
  }

  // ---- Toplayıcılar
  createMessageCollector(channel, options) { return new MessageCollector(this, channel, options) }
  awaitMessages(channel, options = {}) { return awaitCollector(new MessageCollector(this, channel, options), options) }
  createInteractionCollector(options) { return new InteractionCollector(this, options) }
  awaitInteraction(options = {}) {
    const collector = new InteractionCollector(this, { ...options, max: 1 })
    return new Promise((resolve, reject) => collector.once('end', (collected, reason) => (collected.size ? resolve(collected.first()) : reject(Object.assign(new Error(`Etkileşim gelmedi: ${reason}`), { reason })))))
  }
  async fetchInvite(code, { withCounts = false } = {}) { return (await this.rest.get(`/invites/${code}`, { query: { withCounts } })).invite }
  async fetchTemplate(code) { return (await this.rest.get(`/templates/${code}`)).template }
}
