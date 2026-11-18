import { Collection } from './collection.js'
import { messagePayload } from './structures.js'
import { toJSON } from './builders.js'

// Komut seçenekleri: getString('ad'), getUser('kisi'), getSubcommand() …
export class CommandInteractionOptionResolver {
  constructor(interaction, data) {
    this.interaction = interaction
    this.data = data || {}
    this.subcommandGroup = this.data.subcommandGroup || null
    this.subcommand = this.data.subcommand || null
    // Alt komut düzeyindeki değerlere in
    let options = this.data.options || []
    while (options.length === 1 && options[0].type?.startsWith('subcommand')) options = options[0].options || []
    this.hoisted = options
    this.resolved = this.data.resolved || {}
  }
  get(name, required = false) {
    const option = this.hoisted.find(item => item.name === name)
    if (!option && required) throw new TypeError(`"${name}" seçeneği zorunlu ama verilmemiş.`)
    return option || null
  }
  value(name, required) { return this.get(name, required)?.value ?? null }
  getSubcommand(required = true) { if (!this.subcommand && required) throw new TypeError('Alt komut yok.'); return this.subcommand }
  getSubcommandGroup(required = false) { if (!this.subcommandGroup && required) throw new TypeError('Alt komut grubu yok.'); return this.subcommandGroup }
  getString(name, required) { return this.value(name, required) }
  getInteger(name, required) { return this.value(name, required) }
  getNumber(name, required) { return this.value(name, required) }
  getBoolean(name, required) { return this.value(name, required) }
  getUser(name, required) { const id = this.value(name, required); return id ? this.interaction.client.users.add(this.resolved.users?.[id] || { id }) : null }
  getMember(name) { const id = this.value(name); return id && this.interaction.server ? this.interaction.server.members.get(id) || null : null }
  getChannel(name, required) { const id = this.value(name, required); return id ? this.interaction.client.channels.get(id) || this.resolved.channels?.[id] || null : null }
  getRole(name, required) { const id = this.value(name, required); return id ? this.interaction.server?.roles.get(id) || this.resolved.roles?.[id] || null : null }
  getMentionable(name, required) { const id = this.value(name, required); return id ? (this.resolved.users?.[id] ? this.getUser(name) : this.getRole(name)) : null }
  getAttachment(name, required) { const id = this.value(name, required); return id ? this.resolved.attachments?.[id] || null : null }
  // Otomatik tamamlamada odaktaki seçenek
  getFocused(full = false) { const option = (this.data.options || []).find(item => item.focused); return full ? option : option?.value ?? '' }
}

export class ModalSubmitFields {
  constructor(fields = []) { this.fields = new Collection(fields.map(field => [field.customId, field])) }
  getField(customId) { const field = this.fields.get(customId); if (!field) throw new TypeError(`"${customId}" alanı yok.`); return field }
  getTextInputValue(customId) { return this.getField(customId).value ?? '' }
  getSelectedValues(customId) { return this.getField(customId).values ?? [] }
}

export class BaseInteraction {
  constructor(client, data) {
    Object.defineProperty(this, 'client', { value: client, enumerable: false })
    Object.assign(this, { id: data.id, token: data.token, applicationId: data.applicationId, type: data.type, context: data.context || 'server', locale: data.locale, guildLocale: data.guildLocale, appPermissions: new Set(data.appPermissions || []), entitlements: data.entitlements || [], authorizingIntegrationOwners: data.authorizingIntegrationOwners || {}, raw: data })
    this.server = data.serverId ? client.servers.get(data.serverId) || null : null
    this.serverId = data.serverId || null
    this.channelId = data.channelId || data.channel?.id || null
    this.channel = this.serverId ? client.channels.get(this.channelId) || null : client.dmChannel(data.user?.id || data.member?.user?.id)
    this.user = client.users.add(data.user || data.member?.user)
    this.member = this.server && data.member ? this.server.addMember({ ...data.member, user: data.member.user }) : null
    this.message = data.message ? client.messageFrom(data.message, this.channel) : null
    this.replied = false
    this.deferred = false
    this.ephemeral = null
  }
  get createdAt() { return new Date(this.raw.createdAt) }
  get base() { return `/interactions/${this.id}/${this.token}` }
  inServer() { return Boolean(this.serverId) }
  inGuild() { return this.inServer() }
  isRepliable() { return this.type !== 'autocomplete' }
  isCommand() { return this.type === 'command' }
  isChatInputCommand() { return this.type === 'command' && this.raw.data?.type === 'chat' }
  isContextMenuCommand() { return this.type === 'command' && ['user', 'message'].includes(this.raw.data?.type) }
  isUserContextMenuCommand() { return this.type === 'command' && this.raw.data?.type === 'user' }
  isMessageContextMenuCommand() { return this.type === 'command' && this.raw.data?.type === 'message' }
  isAutocomplete() { return this.type === 'autocomplete' }
  isMessageComponent() { return this.type === 'component' }
  isButton() { return this.type === 'component' && this.raw.data?.componentType === 'button' }
  isAnySelectMenu() { return this.type === 'component' && this.raw.data?.componentType !== 'button' }
  isStringSelectMenu() { return this.raw.data?.componentType === 'select' }
  isUserSelectMenu() { return this.raw.data?.componentType === 'user_select' }
  isRoleSelectMenu() { return this.raw.data?.componentType === 'role_select' }
  isChannelSelectMenu() { return this.raw.data?.componentType === 'channel_select' }
  isMentionableSelectMenu() { return this.raw.data?.componentType === 'mentionable_select' }
  isModalSubmit() { return this.type === 'modal_submit' }

  callback(type, data) { return this.client.rest.post(`${this.base}/callback`, { type, data }) }
  // Dosyalar önce kanala (DM'de DM'e) yüklenir, yanıt yalnızca kimliklerini taşır
  async withFiles(options) {
    const { body, files } = messagePayload(options)
    if (files.length) body.attachments = (await this.channel.uploadFiles(files)).map(id => ({ id }))
    return body
  }
  async reply(options) {
    if (this.replied || this.deferred) throw new Error('Bu etkileşime zaten yanıt verildi. followUp() veya editReply() kullan.')
    const body = await this.withFiles(options)
    this.ephemeral = Boolean(body.flags?.includes('ephemeral'))
    const result = await this.callback('reply', body)
    this.replied = true
    return options?.fetchReply || options?.withResponse ? this.client.messageFrom(result.message, this.channel) : undefined
  }
  async deferReply({ ephemeral = false, flags } = {}) {
    if (this.replied || this.deferred) throw new Error('Bu etkileşime zaten yanıt verildi.')
    await this.callback('defer', { ephemeral: ephemeral || (flags || []).includes('ephemeral') })
    this.deferred = true
    this.ephemeral = ephemeral
  }
  async editReply(options) { const { body } = messagePayload(options); const result = await this.client.rest.patch(`${this.base}/messages/@original`, body); this.replied = true; return this.client.messageFrom(result.message, this.channel) }
  async fetchReply() { return this.client.messageFrom((await this.client.rest.get(`${this.base}/messages/@original`)).message, this.channel) }
  deleteReply() { return this.client.rest.delete(`${this.base}/messages/@original`) }
  async followUp(options) { const body = await this.withFiles(options); return this.client.messageFrom((await this.client.rest.post(`${this.base}/followups`, body)).message, this.channel) }
  async editFollowUp(message, options) { const { body } = messagePayload(options); return this.client.messageFrom((await this.client.rest.patch(`${this.base}/followups/${message?.id ?? message}`, body)).message, this.channel) }
  deleteFollowUp(message) { return this.client.rest.delete(`${this.base}/followups/${message?.id ?? message}`) }
  async showModal(modal) { await this.callback('modal', toJSON(modal)); this.replied = true }
  // Ses kanalındaki kullanıcı için uygulamanın gömülü etkinliğini başlatır
  async launchActivity() { const result = await this.callback('launch_activity', {}); this.replied = true; return result.activity }
  awaitModalSubmit({ filter = () => true, time = 900_000 } = {}) { return this.client.awaitInteraction({ filter: interaction => interaction.isModalSubmit() && interaction.user.id === this.user.id && filter(interaction), time }) }
}

export class CommandInteraction extends BaseInteraction {
  constructor(client, data) {
    super(client, data)
    this.commandId = data.data.id
    this.commandName = data.data.name
    this.commandType = data.data.type
    this.options = new CommandInteractionOptionResolver(this, data.data)
    this.targetId = data.data.targetId || null
  }
  get targetUser() { return this.targetId && this.raw.data.resolved?.users?.[this.targetId] ? this.client.users.add(this.raw.data.resolved.users[this.targetId]) : null }
  get targetMember() { return this.targetId && this.server ? this.server.members.get(this.targetId) || null : null }
  get targetMessage() { return this.targetId && this.raw.data.resolved?.messages?.[this.targetId] ? this.client.messageFrom(this.raw.data.resolved.messages[this.targetId], this.channel) : null }
}
export class AutocompleteInteraction extends CommandInteraction {
  respond(choices) { return this.callback('autocomplete', { choices: choices.slice(0, 25) }) }
}
export class MessageComponentInteraction extends BaseInteraction {
  constructor(client, data) {
    super(client, data)
    this.customId = data.data.customId
    this.componentType = data.data.componentType
    this.values = data.data.values || []
    this.resolved = data.data.resolved || {}
  }
  get users() { return new Collection(Object.values(this.resolved.users || {}).map(user => [user.id, this.client.users.add(user)])) }
  get roles() { return new Collection(Object.entries(this.resolved.roles || {}).map(([id, role]) => [id, this.server?.roles.get(id) || role])) }
  get channels() { return new Collection(Object.entries(this.resolved.channels || {}).map(([id, channel]) => [id, this.client.channels.get(id) || channel])) }
  async update(options) { const { body } = messagePayload(options); await this.callback('update', body); this.replied = true }
  async deferUpdate() { await this.callback('defer_update', {}); this.deferred = true }
}
export class ModalSubmitInteraction extends BaseInteraction {
  constructor(client, data) {
    super(client, data)
    this.customId = data.data.customId
    this.fields = new ModalSubmitFields(data.data.fields)
  }
  isFromMessage() { return Boolean(this.message) }
  async update(options) { const { body } = messagePayload(options); await this.callback('update', body); this.replied = true }
  async deferUpdate() { await this.callback('defer_update', {}); this.deferred = true }
}

export function createInteraction(client, data) {
  if (data.type === 'autocomplete') return new AutocompleteInteraction(client, data)
  if (data.type === 'command') return new CommandInteraction(client, data)
  if (data.type === 'component') return new MessageComponentInteraction(client, data)
  if (data.type === 'modal_submit') return new ModalSubmitInteraction(client, data)
  return new BaseInteraction(client, data)
}
