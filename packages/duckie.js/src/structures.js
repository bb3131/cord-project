import { Collection } from './collection.js'
import { AttachmentBuilder, toJSON } from './builders.js'

// Gönderim seçeneklerini Duckie mesaj gövdesine çevirir.
// string | { content, embeds, components, flags, ephemeral, tts, allowedMentions, reply, poll, stickers, files, mentionIds }
export function messagePayload(options) {
  if (typeof options === 'string') return { body: { content: options }, files: [] }
  const body = {}
  if (options.content !== undefined) body.content = options.content
  if (options.embeds) body.embeds = options.embeds.map(toJSON)
  if (options.components) body.components = options.components.map(toJSON)
  const flags = new Set([].concat(options.flags || []))
  if (options.ephemeral) flags.add('ephemeral')
  if (flags.size) body.flags = [...flags]
  if (options.tts) body.tts = true
  if (options.allowedMentions) body.allowedMentions = options.allowedMentions
  if (options.mentionIds) body.mentionIds = options.mentionIds
  if (options.poll) body.poll = toJSON(options.poll)
  if (options.stickers) body.stickerIds = options.stickers.map(item => item?.id ?? item)
  if (options.reply?.messageReference) body.replyTo = { messageId: options.reply.messageReference?.id ?? options.reply.messageReference }
  if (options.messageReference) body.messageReference = options.messageReference
  if (options.voiceMessage) body.voiceMessage = options.voiceMessage
  const files = (options.files || []).map(file => (file instanceof AttachmentBuilder ? file : new AttachmentBuilder(file.attachment ?? file.data ?? file, { name: file.name, contentType: file.contentType })))
  return { body, files }
}

export class Base {
  constructor(client) { Object.defineProperty(this, 'client', { value: client, enumerable: false, writable: true }) }
  get rest() { return this.client.rest }
}

// ---------------------------------------------------------------- Kullanıcı
export class User extends Base {
  constructor(client, data) { super(client); this.patch(data) }
  patch(data = {}) {
    this.id = String(data.id ?? this.id)
    if (data.username !== undefined) this.username = data.username
    if (data.displayName !== undefined) this.displayName = data.displayName || data.username
    if (data.avatar !== undefined) this.avatar = data.avatar
    this.bot = Boolean(data.isBot ?? data.bot ?? this.bot)
    return this
  }
  get tag() { return `@${this.username}` }
  toString() { return `<@${this.id}>` }
  async createDM() { await this.rest.post('/users/@me/channels', { recipientId: this.id }); return this.client.dmChannel(this.id) }
  async send(options) { return (await this.createDM()).send(options) }
  fetch() { return this.client.users.fetch(this.id, { force: true }) }
}
export class ClientUser extends User {
  // Durum: setPresence({ status: 'online', activities: [{ type: 'playing', name: 'Duckie' }] })
  setPresence(presence) {
    return new Promise((resolve, reject) => {
      if (!this.client.socket?.connected) return this.rest.patch('/me/presence', presence).then(result => resolve(result.presence), reject)
      this.client.socket.emit('presence:update', presence, ack => (ack?.ok ? resolve(ack.presence) : reject(new Error(ack?.message || 'Durum güncellenemedi.'))))
    })
  }
  setActivity(name, options = {}) { return this.setPresence({ status: options.status || 'online', activities: name ? [{ name, type: options.type || 'playing', state: options.state, url: options.url }] : [] }) }
  setStatus(status) { return this.setPresence({ status, activities: this.client.presence?.activities || [] }) }
  async edit(data) { const result = await this.rest.patch('/me', data); return this.patch({ username: result.bot.username, displayName: result.bot.name, avatar: result.bot.avatar }) }
  setUsername(username) { return this.edit({ username }) }
  setDisplayName(displayName) { return this.edit({ displayName }) }
  async setAvatar(buffer, contentType = 'image/png') { await this.rest.put('/me/media/avatar', undefined, { raw: buffer, contentType }); return this }
  async setBanner(buffer, contentType = 'image/png') { await this.rest.put('/me/media/banner', undefined, { raw: buffer, contentType }); return this }
}

// ---------------------------------------------------------------- Rol
export class Role extends Base {
  constructor(client, server, data) { super(client); this.server = server; this.patch(data) }
  patch(data = {}) {
    Object.assign(this, { id: String(data.id ?? this.id), name: data.name ?? this.name, color: data.color ?? this.color, position: data.position ?? this.position, permissions: data.permissions ?? this.permissions ?? [] })
    this.hoist = Boolean(data.hoist ?? data.separateMembers ?? this.hoist)
    this.mentionable = Boolean(data.mentionable ?? this.mentionable)
    this.managed = Boolean(data.managed ?? this.managed)
    this.tags = data.tags ?? this.tags ?? null
    this.icon = data.icon ?? this.icon ?? null
    this.unicodeEmoji = data.unicodeEmoji ?? this.unicodeEmoji ?? null
    return this
  }
  toString() { return this.name === '@everyone' ? '@everyone' : `<@&${this.id}>` }
  async edit(data, reason) { const result = await this.rest.patch(`/servers/${this.server.id}/roles/${this.id}`, data, { reason }); return this.patch(result.role) }
  setName(name, reason) { return this.edit({ name }, reason) }
  setColor(color, reason) { return this.edit({ color }, reason) }
  setPermissions(permissions, reason) { return this.edit({ permissions }, reason) }
  setPosition(position, reason) { return this.rest.patch(`/servers/${this.server.id}/roles`, [{ id: this.id, position }], { reason }) }
  async delete(reason) { await this.rest.delete(`/servers/${this.server.id}/roles/${this.id}`, { reason }); this.server.roles.delete(this.id) }
}

// ---------------------------------------------------------------- Üye
export class Member extends Base {
  constructor(client, server, data) { super(client); this.server = server; this.patch(data) }
  patch(data = {}) {
    const userData = data.user || { id: data.id, username: data.username, displayName: data.displayName, avatar: data.avatar, isBot: data.isBot }
    this.user = this.client.users.add(userData)
    this.id = this.user.id
    if (data.nickname !== undefined || data.serverNickname !== undefined) this.nickname = data.nickname ?? data.serverNickname ?? null
    if (data.roleIds) this.roleIds = data.roleIds.map(String)
    this.roleIds ||= []
    if (data.joinedAt !== undefined) this.joinedAt = data.joinedAt ? new Date(data.joinedAt) : null
    if (data.timeoutUntil !== undefined) this.communicationDisabledUntil = data.timeoutUntil ? new Date(data.timeoutUntil) : null
    if (data.permissions) this.permissionList = data.permissions
    return this
  }
  get displayName() { return this.nickname || this.user.displayName || this.user.username }
  get roles() {
    const member = this
    const ids = () => member.roleIds
    return {
      cache: new Collection(ids().map(id => [id, member.server.roles.get(id)]).filter(([, role]) => role)),
      add: async (role, reason) => { await member.rest.put(`/servers/${member.server.id}/members/${member.id}/roles/${role?.id ?? role}`, undefined, { reason }); member.roleIds = [...new Set([...member.roleIds, String(role?.id ?? role)])]; return member },
      remove: async (role, reason) => { await member.rest.delete(`/servers/${member.server.id}/members/${member.id}/roles/${role?.id ?? role}`, { reason }); member.roleIds = member.roleIds.filter(id => id !== String(role?.id ?? role)); return member },
      has: role => ids().includes(String(role?.id ?? role)),
    }
  }
  get permissions() { return new Set(this.permissionList || []) }
  isCommunicationDisabled() { return Boolean(this.communicationDisabledUntil && this.communicationDisabledUntil > new Date()) }
  toString() { return `<@${this.id}>` }
  kick(reason) { return this.rest.delete(`/servers/${this.server.id}/members/${this.id}`, { reason }) }
  ban(options = {}) { return this.server.bans.create(this.id, options) }
  // Süre milisaniye; null zaman aşımını kaldırır
  timeout(durationMs, reason) { return this.rest.patch(`/servers/${this.server.id}/members/${this.id}`, { operation: 'timeout', durationMs: durationMs || 0, reason }, { reason }) }
  async setNickname(nickname, reason) {
    if (this.id === this.client.user?.id) return this.rest.patch(`/servers/${this.server.id}/members/@me`, { nickname }, { reason })
    return this.rest.patch(`/servers/${this.server.id}`, { members: [{ id: this.id, serverNickname: nickname }] }, { reason })
  }
  send(options) { return this.user.send(options) }
  fetch() { return this.server.members.fetch(this.id, { force: true }) }
}

// ---------------------------------------------------------------- Kanallar
export class Channel extends Base {
  constructor(client, server, data) { super(client); this.server = server; this.patch(data) }
  patch(data = {}) {
    for (const key of ['name', 'type', 'topic', 'position', 'nsfw', 'readOnly', 'slowMode', 'archived', 'locked', 'private', 'availableTags', 'appliedTags', 'autoArchiveDuration']) if (data[key] !== undefined) this[key] = data[key]
    this.id = String(data.id ?? this.id)
    if (data.parentId !== undefined || data.categoryId !== undefined) this.parentId = data.parentId || data.categoryId || null
    if (data.overwrites) this.permissionOverwriteList = data.overwrites
    return this
  }
  get serverId() { return this.server?.id || null }
  get base() { return `/servers/${this.server.id}/channels/${this.id}` }
  toString() { return `<#${this.id}>` }
  isTextBased() { return ['text', 'thread', 'announcements', 'dm'].includes(this.type) }
  isVoiceBased() { return ['voice', 'stage'].includes(this.type) }
  isThread() { return this.type === 'thread' }
  isDMBased() { return this.type === 'dm' }
  async uploadFiles(files) {
    const ids = []
    for (const file of files) ids.push((await this.rest.post(`${this.uploadBase}/attachments`, undefined, { raw: file.data, contentType: file.contentType, fileName: file.name })).attachment.id)
    return ids
  }
  get uploadBase() { return this.base }
  async send(options) {
    const { body, files } = messagePayload(options)
    if (files.length) body.attachments = (await this.uploadFiles(files)).map(id => ({ id }))
    const result = await this.rest.post(`${this.base}/messages`, body)
    return this.client.messageFrom(result.message, this)
  }
  sendTyping() { return this.rest.post(`${this.base}/typing`) }
  get messages() {
    const channel = this
    return {
      // fetch(id) tek mesaj; fetch({ limit, before, after, around }) liste
      fetch: async query => {
        if (typeof query === 'string') return channel.client.messageFrom((await channel.rest.get(`${channel.base}/messages/${query}`)).message, channel)
        const result = await channel.rest.get(`${channel.base}/messages`, { query: { limit: 50, ...(query || {}) } })
        return new Collection(result.messages.map(message => [message.id, channel.client.messageFrom(message, channel)]))
      },
      search: async (q, authorId) => (await channel.rest.get(`${channel.base}/messages/search`, { query: { q, authorId } })).messages.map(message => channel.client.messageFrom(message, channel)),
      fetchPinned: async () => (await channel.rest.get(`${channel.base}/pins`)).messages.map(message => channel.client.messageFrom(message, channel)),
    }
  }
  bulkDelete(messages) { return this.rest.post(`${this.base}/messages/bulk-delete`, { messageIds: (Array.isArray(messages) ? messages : [...messages.values()]).map(item => item?.id ?? item) }) }
  async edit(data, reason) { const result = await this.rest.patch(this.base, data, { reason }); return this.patch(result.channel) }
  setName(name, reason) { return this.edit({ name }, reason) }
  setTopic(topic, reason) { return this.edit({ topic }, reason) }
  delete(reason) { return this.isThread() ? this.rest.delete(`/servers/${this.server.id}/threads/${this.id}`, { reason }) : this.rest.delete(this.base, { reason }) }
  get permissionOverwrites() {
    const channel = this
    return {
      // edit(rolVeyaÜye, { allow: [...], deny: [...] }, { type: 'role'|'member', reason })
      edit: (target, { allow = [], deny = [] } = {}, { type, reason } = {}) => channel.rest.put(`${channel.base}/permissions/${target?.id ?? target}`, { type: type || (target instanceof Member || target instanceof User ? 'member' : 'role'), allow, deny }, { reason }),
      delete: (target, reason) => channel.rest.delete(`${channel.base}/permissions/${target?.id ?? target}`, { reason }),
      cache: channel.permissionOverwriteList || [],
    }
  }
  permissionsFor(member) { return member?.permissions || new Set() }
  async createInvite(options = {}) { return (await this.rest.post(`${this.base}/invites`, options, { reason: options.reason })).invite }
  async fetchInvites() { return (await this.rest.get(`${this.base}/invites`)).invites }
  async createWebhook({ name, avatar, reason } = {}) { return (await this.rest.post(`/servers/${this.server.id}/webhooks`, { name, avatar, channelId: this.id }, { reason })).webhook }
  // Duyuru kanalını başka bir sunucunun kanalına bağlar
  follow(targetChannel, reason) { return this.rest.post(`${this.base}/followers`, { webhookChannelId: targetChannel.id ?? targetChannel, targetServerId: targetChannel.server?.id ?? targetChannel.serverId }, { reason }) }
  get threads() {
    const channel = this
    return {
      // create({ name, type: 'public'|'private', autoArchiveDuration, invitable, startMessage })
      create: async ({ name, type = 'public', autoArchiveDuration, invitable, startMessage, reason } = {}) => {
        const result = await channel.rest.post(`${channel.base}/threads`, { name, type, autoArchiveDuration, invitable, messageId: startMessage?.id ?? startMessage }, { reason })
        return channel.server.addChannel({ ...result.thread, type: 'thread' })
      },
      fetchActive: async () => (await channel.rest.get(`${channel.base}/threads`)).threads.map(thread => channel.server.addChannel({ ...thread, type: 'thread' })),
      fetchArchived: async () => (await channel.rest.get(`${channel.base}/threads`, { query: { archived: true } })).threads.filter(thread => thread.archived).map(thread => channel.server.addChannel({ ...thread, type: 'thread' })),
    }
  }
  // Forum: gönderi aç
  async createPost({ name, message, appliedTags, autoArchiveDuration, reason }) {
    const { body } = messagePayload(message)
    const result = await this.rest.post(`${this.base}/posts`, { name, message: body, appliedTags, autoArchiveDuration }, { reason })
    return { thread: this.server.addChannel({ ...result.post, type: 'thread' }), message: this.client.messageFrom(result.message, this.server.channels.get(result.post.id)) }
  }
  setAvailableTags(tags, requireTag = false) { return this.rest.put(`${this.base}/tags`, { tags, requireTag }) }
  // Alt başlık üyeleri
  get members() {
    const thread = this
    return {
      add: user => thread.rest.put(`/servers/${thread.server.id}/threads/${thread.id}/members/${user?.id ?? user}`),
      remove: user => thread.rest.delete(`/servers/${thread.server.id}/threads/${thread.id}/members/${user?.id ?? user}`),
      fetch: async () => (await thread.rest.get(`/servers/${thread.server.id}/threads/${thread.id}/members`)).members,
    }
  }
  join() { return this.members.add('@me') }
  leave() { return this.members.remove('@me') }
  setArchived(archived = true, reason) { return this.rest.patch(`/servers/${this.server.id}/threads/${this.id}`, { archived }, { reason }) }
  setLocked(locked = true, reason) { return this.rest.patch(`/servers/${this.server.id}/threads/${this.id}`, { locked }, { reason }) }
  createMessageCollector(options) { return this.client.createMessageCollector(this, options) }
  awaitMessages(options) { return this.client.awaitMessages(this, options) }
  // Ses kanalı: soundboard sesi çal (bot kanalda olmalı)
  sendSoundboardSound(sound) { return this.rest.post(`${this.base}/soundboard`, { soundId: sound?.id ?? sound }) }
}

export class DMChannel extends Channel {
  constructor(client, userId) { super(client, null, { id: userId, type: 'dm' }); this.recipientId = String(userId) }
  get recipient() { return this.client.users.get(this.recipientId) }
  get base() { return `/dms/${this.recipientId}` }
  get uploadBase() { return this.base }
  get messages() {
    const channel = this
    return {
      fetch: async query => {
        if (typeof query === 'string') return channel.client.messageFrom((await channel.rest.get(`${channel.base}/messages/${query}`)).message, channel)
        const result = await channel.rest.get(`${channel.base}/messages`, { query: { limit: 50, ...(query || {}) } })
        return new Collection(result.messages.map(message => [message.id, channel.client.messageFrom(message, channel)]))
      },
    }
  }
}

// ---------------------------------------------------------------- Mesaj
export class Message extends Base {
  constructor(client, data, channel) { super(client); this.channel = channel; this.patch(data) }
  patch(data = {}) {
    this.id = String(data.id ?? this.id)
    for (const key of ['content', 'embeds', 'components', 'attachments', 'reactions', 'pinned', 'flags', 'poll', 'stickers', 'forwarded', 'interaction', 'webhookId', 'edited', 'tts', 'replyTo', 'ephemeral', 'voiceMessage']) if (data[key] !== undefined) this[key] = data[key]
    this.content ??= ''
    this.embeds ??= []
    this.components ??= []
    this.attachments ??= []
    if (data.author) this.author = this.client.users.add(data.author)
    if (data.timestamp) this.createdAt = new Date(data.timestamp)
    if (data.editedAt) this.editedAt = new Date(data.editedAt)
    this.mentionIds = data.mentionIds ?? this.mentionIds ?? []
    this.mentionEveryone = Boolean(data.mentionEveryone ?? this.mentionEveryone)
    return this
  }
  get server() { return this.channel?.server || null }
  get member() { return this.server?.members.get(this.author?.id) || null }
  get mentions() { const message = this; return { users: new Collection(message.mentionIds.map(id => [id, message.client.users.get(id)]).filter(([, user]) => user)), everyone: message.mentionEveryone, has: user => message.mentionIds.includes(String(user?.id ?? user)) } }
  get url() { return this.server ? `https://duckie.com.tr/servers/${this.server.id}/${this.channel.id}/${this.id}` : null }
  get base() { return `${this.channel.base}/messages/${this.id}` }
  toString() { return this.content }
  async reply(options) {
    const payload = typeof options === 'string' ? { content: options } : options
    return this.channel.send({ ...payload, reply: { messageReference: this.id } })
  }
  async edit(options) {
    const { body } = messagePayload(options)
    const result = await this.rest.patch(this.base, body)
    return this.patch(result.message)
  }
  suppressEmbeds(suppress = true) { return this.rest.patch(this.base, { flags: suppress ? ['suppressEmbeds'] : [] }) }
  delete() { return this.rest.delete(this.base) }
  react(emoji) { return this.rest.put(`${this.base}/reactions/${encodeURIComponent(emoji)}/@me`) }
  get reactionsManager() {
    const message = this
    return {
      users: async (emoji, query) => (await message.rest.get(`${message.base}/reactions/${encodeURIComponent(emoji)}`, { query })).users,
      removeAll: () => message.rest.delete(`${message.base}/reactions`),
      removeEmoji: emoji => message.rest.delete(`${message.base}/reactions/${encodeURIComponent(emoji)}/@all`),
      removeUser: (emoji, user) => message.rest.delete(`${message.base}/reactions/${encodeURIComponent(emoji)}/${user?.id ?? user}`),
    }
  }
  pin() { return this.rest.put(`${this.channel.base}/pins/${this.id}`) }
  unpin() { return this.rest.delete(`${this.channel.base}/pins/${this.id}`) }
  crosspost() { return this.rest.post(`${this.base}/crosspost`) }
  startThread({ name, autoArchiveDuration, reason } = {}) { return this.channel.threads.create({ name, autoArchiveDuration, startMessage: this.id, reason }) }
  forward(channel) { return channel.send({ messageReference: { type: 'forward', serverId: this.server?.id, channelId: this.channel.id, messageId: this.id } }) }
  endPoll() { return this.rest.post(`${this.base}/poll/end`) }
  createMessageComponentCollector(options = {}) { return this.client.createInteractionCollector({ ...options, message: this }) }
  awaitMessageComponent(options = {}) { return this.client.awaitInteraction({ ...options, message: this }) }
  fetch() { return this.channel.messages.fetch(this.id) }
}

// ---------------------------------------------------------------- Sunucu
export class Server extends Base {
  constructor(client, data) {
    super(client)
    this.channels = new Collection()
    this.roles = new Collection()
    this.memberCache = new Collection()
    const server = this
    // discord.js gibi: server.roles.create(), server.channels.create() koleksiyonun üzerindedir
    Object.defineProperties(this.roles, {
      create: { value: async (data = {}) => server.addRole((await server.rest.post(`${server.base}/roles`, data, { reason: data.reason })).role) },
      fetch: { value: async id => id ? server.addRole((await server.rest.get(`${server.base}/roles/${id}`)).role) : (await server.rest.get(`${server.base}/roles`)).roles.map(role => server.addRole(role)) },
      setPositions: { value: (positions, reason) => server.rest.patch(`${server.base}/roles`, positions, { reason }) },
      everyone: { get: () => server.roles.find(role => role.name === '@everyone') },
    })
    Object.defineProperties(this.channels, {
      create: { value: async (data = {}) => server.addChannel((await server.rest.post(`${server.base}/channels`, data, { reason: data.reason })).channel) },
      fetch: { value: async id => id ? server.channels.get(String(id)) : server.channels },
    })
    this.patch(data)
  }
  patch(data = {}) {
    this.id = String(data.id ?? this.id)
    for (const key of ['name', 'description', 'icon', 'banner', 'verified', 'preferredLocale', 'customInviteCode']) if (data[key] !== undefined) this[key] = data[key]
    if (data.ownerId !== undefined) this.ownerId = String(data.ownerId)
    for (const role of data.roles || []) this.addRole(role)
    for (const channel of data.channels || []) this.addChannel(channel)
    for (const member of data.members || []) this.addMember(member)
    return this
  }
  addRole(data) { const role = this.roles.get(String(data.id)); return role ? role.patch(data) : (this.roles.set(String(data.id), new Role(this.client, this, data)), this.roles.get(String(data.id))) }
  addChannel(data) {
    const id = String(data.id)
    const existing = this.channels.get(id)
    if (existing) return existing.patch(data)
    const channel = new Channel(this.client, this, data)
    this.channels.set(id, channel)
    this.client.channels.set(id, channel)
    return channel
  }
  addMember(data) { const id = String(data.user?.id ?? data.id); const member = this.memberCache.get(id); return member ? member.patch(data) : (this.memberCache.set(id, new Member(this.client, this, data)), this.memberCache.get(id)) }
  get base() { return `/servers/${this.id}` }
  get owner() { return this.memberCache.get(this.ownerId) || null }
  get me() { return this.memberCache.get(this.client.user?.id) || null }
  toString() { return this.name }
  async edit(data, reason) { const result = await this.rest.patch(this.base, data, { reason }); return this.patch(result.server) }
  leave() { return this.rest.patch(`${this.base}/members/${this.client.user.id}`, { operation: 'leave' }) }

  get members() {
    const server = this
    const cache = server.memberCache
    return Object.assign(cache, {
      cache,
      // fetch() tümü (sayfalı), fetch(id) tek üye, fetch({ query, limit }) arama
      fetch: async (query, { force = false } = {}) => {
        if (typeof query === 'string') {
          if (!force && cache.has(query)) return cache.get(query)
          return server.addMember((await server.rest.get(`${server.base}/members/${query}`)).member)
        }
        if (query?.query) return new Collection((await server.rest.get(`${server.base}/members/search`, { query: { query: query.query, limit: query.limit } })).members.map(member => [member.user.id, server.addMember(member)]))
        let after, page
        do {
          page = await server.rest.get(`${server.base}/members`, { query: { limit: 1000, after, presences: query?.withPresences } })
          for (const member of page.members) server.addMember(member)
          after = page.members.at(-1)?.user.id
        } while (page.hasMore)
        return cache
      },
      search: async ({ query, limit = 25 }) => new Collection((await server.rest.get(`${server.base}/members/search`, { query: { query, limit } })).members.map(member => [member.user.id, server.addMember(member)])),
      // Gateway üzerinden toplu üye isteme (members intent'i gerekir)
      request: options => server.client.requestMembers(server.id, options),
      add: (user, { accessToken, nickname, roles } = {}) => server.rest.put(`${server.base}/members/${user?.id ?? user}`, { accessToken, nickname, roles }),
      kick: (user, reason) => server.rest.delete(`${server.base}/members/${user?.id ?? user}`, { reason }),
      ban: (user, options) => server.bans.create(user, options),
      prune: async ({ days = 7, dry = false, includeRoles, reason } = {}) => dry ? (await server.rest.get(`${server.base}/prune`, { query: { days, includeRoles: includeRoles?.join(',') } })).pruned : (await server.rest.post(`${server.base}/prune`, { days, includeRoles }, { reason })).pruned,
    })
  }
  get bans() {
    const server = this
    return {
      create: (user, { reason, deleteMessageSeconds = 0 } = {}) => server.rest.put(`${server.base}/bans/${user?.id ?? user}`, { reason, deleteMessageSeconds }, { reason }),
      remove: (user, reason) => server.rest.delete(`${server.base}/bans/${user?.id ?? user}`, { reason }),
      fetch: async user => user ? (await server.rest.get(`${server.base}/bans/${user?.id ?? user}`)).ban : (await server.rest.get(`${server.base}/bans`)).bans,
      bulkCreate: (users, { reason, deleteMessageSeconds = 0 } = {}) => server.rest.post(`${server.base}/bulk-ban`, { userIds: users.map(user => user?.id ?? user), deleteMessageSeconds, reason }, { reason }),
    }
  }
  get autoModerationRules() {
    const server = this
    return {
      fetch: async id => id ? (await server.rest.get(`${server.base}/automod/rules/${id}`)).rule : (await server.rest.get(`${server.base}/automod/rules`)).rules,
      create: async (data, reason) => (await server.rest.post(`${server.base}/automod/rules`, toJSON(data), { reason })).rule,
      edit: async (id, data, reason) => (await server.rest.patch(`${server.base}/automod/rules/${id}`, toJSON(data), { reason })).rule,
      delete: (id, reason) => server.rest.delete(`${server.base}/automod/rules/${id}`, { reason }),
    }
  }
  get invites() {
    const server = this
    return {
      fetch: async () => (await server.rest.get(`${server.base}/invites`)).invites,
      create: async (channel, options = {}) => (await server.rest.post(`${server.base}/channels/${channel?.id ?? channel}/invites`, options, { reason: options.reason })).invite,
      delete: (code, reason) => server.rest.delete(`${server.base}/invites/${code}`, { reason }),
    }
  }
  get stageInstances() {
    const server = this
    return {
      fetch: async channel => channel ? (await server.rest.get(`${server.base}/stage-instances/${channel?.id ?? channel}`)).stageInstance : (await server.rest.get(`${server.base}/stage-instances`)).stageInstances,
      create: async (channel, { topic, privacyLevel, scheduledEventId, reason } = {}) => (await server.rest.post(`${server.base}/stage-instances`, { channelId: channel?.id ?? channel, topic, privacyLevel, scheduledEventId }, { reason })).stageInstance,
      edit: async (channel, data, reason) => (await server.rest.patch(`${server.base}/stage-instances/${channel?.id ?? channel}`, data, { reason })).stageInstance,
      delete: (channel, reason) => server.rest.delete(`${server.base}/stage-instances/${channel?.id ?? channel}`, { reason }),
    }
  }
  get templates() {
    const server = this
    return {
      fetch: async () => (await server.rest.get(`${server.base}/templates`)).templates,
      create: async (name, description) => (await server.rest.post(`${server.base}/templates`, { name, description })).template,
      sync: async code => (await server.rest.put(`${server.base}/templates/${code}`)).template,
      edit: async (code, data) => (await server.rest.patch(`${server.base}/templates/${code}`, data)).template,
      delete: code => server.rest.delete(`${server.base}/templates/${code}`),
    }
  }
  get soundboardSounds() {
    const server = this
    return {
      fetch: async () => (await server.rest.get(`${server.base}/soundboard-sounds`)).sounds,
      create: async ({ name, sound, contentType = 'audio/mpeg', emoji, volume, reason }) => (await server.rest.post(`${server.base}/soundboard-sounds`, { name, emoji, volume, sound: Buffer.isBuffer(sound) ? `data:${contentType};base64,${sound.toString('base64')}` : sound }, { reason })).sound,
      edit: async (id, data, reason) => (await server.rest.patch(`${server.base}/soundboard-sounds/${id}`, data, { reason })).sound,
      delete: (id, reason) => server.rest.delete(`${server.base}/soundboard-sounds/${id}`, { reason }),
    }
  }
  get commands() {
    const server = this
    return {
      set: async commands => (await server.rest.put(`${server.base}/commands`, commands.map(toJSON))).commands,
      create: async command => (await server.rest.post(`${server.base}/commands`, toJSON(command))).command,
      delete: id => server.rest.delete(`${server.base}/commands/${id}`),
      fetch: async () => (await server.rest.get(`${server.base}/commands`)).commands,
    }
  }
  get scheduledEvents() {
    const server = this
    return {
      fetch: async () => (await server.rest.get(`${server.base}/scheduled-events`)).events,
      create: async data => (await server.rest.post(`${server.base}/scheduled-events`, data)).event,
      edit: async (id, data) => (await server.rest.patch(`${server.base}/scheduled-events/${id}`, data)).event,
      delete: id => server.rest.delete(`${server.base}/scheduled-events/${id}`),
    }
  }
  get emojis() { return this.expressions('emojis') }
  get stickers() { return this.expressions('stickers') }
  expressions(kind) {
    const server = this
    return {
      fetch: async () => (await server.rest.get(`${server.base}/${kind}`))[kind],
      create: async data => server.rest.post(`${server.base}/${kind}`, data),
      edit: async (id, data) => server.rest.patch(`${server.base}/${kind}/${id}`, data),
      delete: id => server.rest.delete(`${server.base}/${kind}/${id}`),
    }
  }
  fetchAuditLogs({ type, user, target, before, after, limit } = {}) { return this.rest.get(`${this.base}/audit-log`, { query: { actionType: type, userId: user?.id ?? user, targetId: target?.id ?? target, before, after, limit } }) }
  fetchIntegrations() { return this.rest.get(`${this.base}/integrations`).then(result => result.integrations) }
  deleteIntegration(id, reason) { return this.rest.delete(`${this.base}/integrations/${id}`, { reason }) }
  fetchWebhooks() { return this.rest.get(`${this.base}/webhooks`).then(result => result.webhooks) }
  fetchVoiceStates() { return this.rest.get(`${this.base}/voice-states`).then(result => result.voiceStates) }
  fetchWelcomeScreen() { return this.rest.get(`${this.base}/welcome-screen`).then(result => result.welcomeScreen) }
  editWelcomeScreen(data) { return this.rest.patch(`${this.base}/welcome-screen`, data).then(result => result.welcomeScreen) }
  fetchOnboarding() { return this.rest.get(`${this.base}/onboarding`).then(result => result.onboarding) }
  editOnboarding(data) { return this.rest.put(`${this.base}/onboarding`, data).then(result => result.onboarding) }
  fetchWidgetSettings() { return this.rest.get(`${this.base}/widget`) }
  setWidgetSettings(data) { return this.rest.patch(`${this.base}/widget`, data) }
  fetchVanityData() { return this.rest.get(`${this.base}/vanity-url`) }
  setVanityCode(code, reason) { return this.rest.patch(`${this.base}/vanity-url`, { code }, { reason }) }
}
