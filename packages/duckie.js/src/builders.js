// Builder'lar: JSON'u elle yazmadan komut, embed, bileşen ve form oluşturmak için.
// Her builder .toJSON() verir; gönderirken builder'ı doğrudan verebilirsin (duckie.js toJSON çağırır).

const resolve = value => (value && typeof value.toJSON === 'function' ? value.toJSON() : value)
export const toJSON = resolve
const colorOf = value => {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return Number.parseInt(value.replace(/^#/, ''), 16)
  if (Array.isArray(value)) return (value[0] << 16) + (value[1] << 8) + value[2]
  return undefined
}

// ---------------------------------------------------------------- Komutlar
class OptionBase {
  constructor(type) { this.data = { type } }
  setName(name) { this.data.name = name; return this }
  setDescription(description) { this.data.description = description; return this }
  setNameLocalizations(map) { this.data.nameLocalizations = map; return this }
  setDescriptionLocalizations(map) { this.data.descriptionLocalizations = map; return this }
  setRequired(required = true) { this.data.required = required; return this }
  toJSON() { return { ...this.data } }
}
export class SlashCommandStringOption extends OptionBase {
  constructor() { super('string') }
  addChoices(...choices) { this.data.choices = [...(this.data.choices || []), ...choices.flat()]; return this }
  setChoices(...choices) { this.data.choices = choices.flat(); return this }
  setAutocomplete(value = true) { this.data.autocomplete = value; return this }
  setMinLength(value) { this.data.minLength = value; return this }
  setMaxLength(value) { this.data.maxLength = value; return this }
}
class NumericOption extends OptionBase {
  addChoices(...choices) { this.data.choices = [...(this.data.choices || []), ...choices.flat()]; return this }
  setAutocomplete(value = true) { this.data.autocomplete = value; return this }
  setMinValue(value) { this.data.minValue = value; return this }
  setMaxValue(value) { this.data.maxValue = value; return this }
}
export class SlashCommandIntegerOption extends NumericOption { constructor() { super('integer') } }
export class SlashCommandNumberOption extends NumericOption { constructor() { super('number') } }
export class SlashCommandBooleanOption extends OptionBase { constructor() { super('boolean') } }
export class SlashCommandUserOption extends OptionBase { constructor() { super('user') } }
export class SlashCommandRoleOption extends OptionBase { constructor() { super('role') } }
export class SlashCommandMentionableOption extends OptionBase { constructor() { super('mentionable') } }
export class SlashCommandAttachmentOption extends OptionBase { constructor() { super('attachment') } }
export class SlashCommandChannelOption extends OptionBase {
  constructor() { super('channel') }
  addChannelTypes(...types) { this.data.channelTypes = [...(this.data.channelTypes || []), ...types.flat()]; return this }
}
const optionAdders = {
  addStringOption: SlashCommandStringOption, addIntegerOption: SlashCommandIntegerOption, addNumberOption: SlashCommandNumberOption,
  addBooleanOption: SlashCommandBooleanOption, addUserOption: SlashCommandUserOption, addChannelOption: SlashCommandChannelOption,
  addRoleOption: SlashCommandRoleOption, addMentionableOption: SlashCommandMentionableOption, addAttachmentOption: SlashCommandAttachmentOption,
}
function withOptions(Class) {
  for (const [method, Option] of Object.entries(optionAdders)) {
    Class.prototype[method] = function add(input) {
      const option = typeof input === 'function' ? input(new Option()) : input
      this.data.options = [...(this.data.options || []), resolve(option)]
      return this
    }
  }
  return Class
}
export const SlashCommandSubcommandBuilder = withOptions(class SlashCommandSubcommandBuilder extends OptionBase {
  constructor() { super('subcommand'); this.data.options = [] }
  toJSON() { const { required, ...rest } = this.data; return rest }
})
export class SlashCommandSubcommandGroupBuilder extends OptionBase {
  constructor() { super('subcommand_group'); this.data.options = [] }
  addSubcommand(input) { const sub = typeof input === 'function' ? input(new SlashCommandSubcommandBuilder()) : input; this.data.options.push(resolve(sub)); return this }
  toJSON() { const { required, ...rest } = this.data; return rest }
}
export const SlashCommandBuilder = withOptions(class SlashCommandBuilder {
  constructor() { this.data = { type: 'chat', options: [] } }
  setName(name) { this.data.name = name; return this }
  setDescription(description) { this.data.description = description; return this }
  setNameLocalizations(map) { this.data.nameLocalizations = map; return this }
  setDescriptionLocalizations(map) { this.data.descriptionLocalizations = map; return this }
  // Örn. ['manageServer']. null: herkes (sunucuda izin istisnalarıyla değiştirilebilir)
  setDefaultMemberPermissions(permissions) { this.data.defaultMemberPermissions = permissions === null ? null : [].concat(permissions); return this }
  setContexts(...contexts) { this.data.contexts = contexts.flat(); return this }
  setIntegrationTypes(...types) { this.data.integrationTypes = types.flat(); return this }
  setNSFW(nsfw = true) { this.data.nsfw = nsfw; return this }
  addSubcommand(input) { const sub = typeof input === 'function' ? input(new SlashCommandSubcommandBuilder()) : input; this.data.options.push(resolve(sub)); return this }
  addSubcommandGroup(input) { const group = typeof input === 'function' ? input(new SlashCommandSubcommandGroupBuilder()) : input; this.data.options.push(resolve(group)); return this }
  toJSON() { return { ...this.data, options: [...this.data.options] } }
})
export class ContextMenuCommandBuilder {
  constructor() { this.data = { type: 'user' } }
  setName(name) { this.data.name = name; return this }
  setType(type) { this.data.type = type; return this }
  setNameLocalizations(map) { this.data.nameLocalizations = map; return this }
  setDefaultMemberPermissions(permissions) { this.data.defaultMemberPermissions = permissions === null ? null : [].concat(permissions); return this }
  setContexts(...contexts) { this.data.contexts = contexts.flat(); return this }
  setIntegrationTypes(...types) { this.data.integrationTypes = types.flat(); return this }
  toJSON() { return { ...this.data } }
}

// ---------------------------------------------------------------- Embed
export class EmbedBuilder {
  constructor(data = {}) { this.data = { ...data, fields: [...(data.fields || [])] } }
  setTitle(title) { this.data.title = title; return this }
  setDescription(description) { this.data.description = description; return this }
  setURL(url) { this.data.url = url; return this }
  setColor(color) { this.data.color = colorOf(color); return this }
  setTimestamp(date = Date.now()) { this.data.timestamp = new Date(date).toISOString(); return this }
  setAuthor(author) { this.data.author = author ? { name: author.name, url: author.url, iconUrl: author.iconURL ?? author.iconUrl } : undefined; return this }
  setFooter(footer) { this.data.footer = footer ? { text: footer.text, iconUrl: footer.iconURL ?? footer.iconUrl } : undefined; return this }
  setImage(url) { this.data.image = url ? { url } : undefined; return this }
  setThumbnail(url) { this.data.thumbnail = url ? { url } : undefined; return this }
  addFields(...fields) { this.data.fields.push(...fields.flat()); return this }
  setFields(...fields) { this.data.fields = fields.flat(); return this }
  spliceFields(index, remove, ...fields) { this.data.fields.splice(index, remove, ...fields.flat()); return this }
  toJSON() { const data = { ...this.data }; if (!data.fields.length) delete data.fields; return data }
}

// ---------------------------------------------------------------- Bileşenler
export class ActionRowBuilder {
  constructor(data = {}) { this.data = { type: 'row' }; this.components = (data.components || []).map(resolve) }
  addComponents(...components) { this.components.push(...components.flat()); return this }
  setComponents(...components) { this.components = components.flat(); return this }
  toJSON() { return { type: 'row', components: this.components.map(resolve) } }
}
export class ButtonBuilder {
  constructor(data = {}) { this.data = { type: 'button', style: 'secondary', ...data } }
  setCustomId(id) { this.data.customId = id; return this }
  setLabel(label) { this.data.label = label; return this }
  setStyle(style) { this.data.style = style; return this }
  setEmoji(emoji) { this.data.emoji = typeof emoji === 'string' ? emoji : emoji?.name; return this }
  setURL(url) { this.data.url = url; this.data.style = 'link'; return this }
  setSKUId(skuId) { this.data.skuId = skuId; this.data.style = 'premium'; return this }
  setDisabled(disabled = true) { this.data.disabled = disabled; return this }
  toJSON() { return { ...this.data } }
}
class SelectBase {
  constructor(type, data = {}) { this.data = { type, ...data } }
  setCustomId(id) { this.data.customId = id; return this }
  setPlaceholder(text) { this.data.placeholder = text; return this }
  setMinValues(value) { this.data.minValues = value; return this }
  setMaxValues(value) { this.data.maxValues = value; return this }
  setDisabled(disabled = true) { this.data.disabled = disabled; return this }
  setRequired(required = true) { this.data.required = required; return this }
  setLabel(label) { this.data.label = label; return this }
  setDefaultValues(...values) { this.data.defaultValues = values.flat(); return this }
  toJSON() { return { ...this.data } }
}
export class StringSelectMenuBuilder extends SelectBase {
  constructor(data = {}) { super('select', { options: [], ...data }) }
  addOptions(...options) { this.data.options.push(...options.flat().map(resolve)); return this }
  setOptions(...options) { this.data.options = options.flat().map(resolve); return this }
}
export class StringSelectMenuOptionBuilder {
  constructor(data = {}) { this.data = { ...data } }
  setLabel(label) { this.data.label = label; return this }
  setValue(value) { this.data.value = value; return this }
  setDescription(description) { this.data.description = description; return this }
  setEmoji(emoji) { this.data.emoji = emoji; return this }
  setDefault(value = true) { this.data.default = value; return this }
  toJSON() { return { ...this.data } }
}
export class UserSelectMenuBuilder extends SelectBase { constructor(data) { super('user_select', data) } }
export class RoleSelectMenuBuilder extends SelectBase { constructor(data) { super('role_select', data) } }
export class MentionableSelectMenuBuilder extends SelectBase { constructor(data) { super('mentionable_select', data) } }
export class ChannelSelectMenuBuilder extends SelectBase {
  constructor(data) { super('channel_select', data) }
  addChannelTypes(...types) { this.data.channelTypes = [...(this.data.channelTypes || []), ...types.flat()]; return this }
}

// ---------------------------------------------------------------- Form (modal)
export class TextInputBuilder {
  constructor(data = {}) { this.data = { type: 'text_input', style: 'short', ...data } }
  setCustomId(id) { this.data.customId = id; return this }
  setLabel(label) { this.data.label = label; return this }
  setDescription(text) { this.data.description = text; return this }
  setStyle(style) { this.data.style = style; return this }
  setPlaceholder(text) { this.data.placeholder = text; return this }
  setValue(value) { this.data.value = value; return this }
  setRequired(required = true) { this.data.required = required; return this }
  setMinLength(value) { this.data.minLength = value; return this }
  setMaxLength(value) { this.data.maxLength = value; return this }
  toJSON() { return { ...this.data } }
}
export class ModalBuilder {
  constructor(data = {}) { this.data = { ...data }; this.components = (data.components || []).map(resolve) }
  setCustomId(id) { this.data.customId = id; return this }
  setTitle(title) { this.data.title = title; return this }
  // Metin alanı, seçim menüsü veya bilgi metni (TextDisplayBuilder); satır (row) içinde de verilebilir
  addComponents(...components) { this.components.push(...components.flat()); return this }
  setComponents(...components) { this.components = components.flat(); return this }
  toJSON() { return { ...this.data, components: this.components.map(resolve).map(item => (item.type === 'row' && item.components?.length === 1 ? item.components[0] : item)) } }
}

// ---------------------------------------------------------------- Bileşen V2 (flags: ['componentsV2'])
export class TextDisplayBuilder {
  constructor(data = {}) { this.data = { type: 'text_display', ...data } }
  setContent(content) { this.data.content = content; return this }
  toJSON() { return { ...this.data } }
}
export class ThumbnailBuilder {
  constructor(data = {}) { this.data = { type: 'thumbnail', ...data } }
  setURL(url) { this.data.media = { url }; return this }
  setDescription(text) { this.data.description = text; return this }
  setSpoiler(spoiler = true) { this.data.spoiler = spoiler; return this }
  toJSON() { return { ...this.data } }
}
export class MediaGalleryItemBuilder {
  constructor(data = {}) { this.data = { ...data } }
  setURL(url) { this.data.media = { url }; return this }
  setDescription(text) { this.data.description = text; return this }
  setSpoiler(spoiler = true) { this.data.spoiler = spoiler; return this }
  toJSON() { return { ...this.data } }
}
export class MediaGalleryBuilder {
  constructor() { this.items = [] }
  addItems(...items) { this.items.push(...items.flat().map(item => (typeof item === 'function' ? item(new MediaGalleryItemBuilder()) : item))); return this }
  toJSON() { return { type: 'media_gallery', items: this.items.map(resolve) } }
}
export class FileBuilder {
  constructor(data = {}) { this.data = { type: 'file', ...data } }
  setURL(url) { this.data.file = { url }; return this }
  setName(name) { this.data.name = name; return this }
  setSpoiler(spoiler = true) { this.data.spoiler = spoiler; return this }
  toJSON() { return { ...this.data } }
}
export class SeparatorBuilder {
  constructor(data = {}) { this.data = { type: 'separator', divider: true, spacing: 'small', ...data } }
  setDivider(divider = true) { this.data.divider = divider; return this }
  setSpacing(spacing) { this.data.spacing = spacing; return this }
  toJSON() { return { ...this.data } }
}
export class SectionBuilder {
  constructor() { this.texts = []; this.accessory = null }
  addTextDisplayComponents(...items) { this.texts.push(...items.flat().map(item => (typeof item === 'function' ? item(new TextDisplayBuilder()) : item))); return this }
  setButtonAccessory(input) { this.accessory = typeof input === 'function' ? input(new ButtonBuilder()) : input; return this }
  setThumbnailAccessory(input) { this.accessory = typeof input === 'function' ? input(new ThumbnailBuilder()) : input; return this }
  toJSON() { return { type: 'section', components: this.texts.map(resolve), accessory: resolve(this.accessory) } }
}
export class ContainerBuilder {
  constructor() { this.data = { type: 'container' }; this.components = [] }
  setAccentColor(color) { this.data.accentColor = colorOf(color); return this }
  setSpoiler(spoiler = true) { this.data.spoiler = spoiler; return this }
  addTextDisplayComponents(...items) { return this.add(items, TextDisplayBuilder) }
  addSectionComponents(...items) { return this.add(items, SectionBuilder) }
  addMediaGalleryComponents(...items) { return this.add(items, MediaGalleryBuilder) }
  addSeparatorComponents(...items) { return this.add(items, SeparatorBuilder) }
  addFileComponents(...items) { return this.add(items, FileBuilder) }
  addActionRowComponents(...items) { return this.add(items, ActionRowBuilder) }
  add(items, Builder) { this.components.push(...items.flat().map(item => (typeof item === 'function' ? item(new Builder()) : item))); return this }
  toJSON() { return { ...this.data, components: this.components.map(resolve) } }
}

// ---------------------------------------------------------------- Anket ve AutoMod kuralı
export class PollBuilder {
  constructor() { this.data = { answers: [], durationHours: 24, allowMultiselect: false } }
  setQuestion(question) { this.data.question = question; return this }
  addAnswers(...answers) { this.data.answers.push(...answers.flat().map(answer => (typeof answer === 'string' ? answer : answer.text))); return this }
  setDuration(hours) { this.data.durationHours = hours; return this }
  setAllowMultiselect(value = true) { this.data.allowMultiselect = value; return this }
  toJSON() { return { ...this.data } }
}
export class AutoModerationRuleBuilder {
  constructor() { this.data = { triggerType: 'keyword', triggerMetadata: {}, actions: [], enabled: true, exemptRoles: [], exemptChannels: [] } }
  setName(name) { this.data.name = name; return this }
  setTriggerType(type) { this.data.triggerType = type; return this }
  setKeywords(...words) { this.data.triggerMetadata.keywordFilter = words.flat(); return this }
  setRegexPatterns(...patterns) { this.data.triggerMetadata.regexPatterns = patterns.flat(); return this }
  setPresets(...presets) { this.data.triggerMetadata.presets = presets.flat(); return this }
  setAllowList(...words) { this.data.triggerMetadata.allowList = words.flat(); return this }
  setMentionLimit(limit) { this.data.triggerMetadata.mentionTotalLimit = limit; return this }
  blockMessage(customMessage) { this.data.actions.push({ type: 'block_message', metadata: { customMessage } }); return this }
  sendAlert(channelId) { this.data.actions.push({ type: 'send_alert_message', metadata: { channelId } }); return this }
  timeout(durationSeconds) { this.data.actions.push({ type: 'timeout', metadata: { durationSeconds } }); return this }
  setExemptRoles(...ids) { this.data.exemptRoles = ids.flat(); return this }
  setExemptChannels(...ids) { this.data.exemptChannels = ids.flat(); return this }
  setEnabled(enabled = true) { this.data.enabled = enabled; return this }
  toJSON() { return structuredClone(this.data) }
}

// Dosya eki: Buffer + ad + tür. message.reply({ files: [new AttachmentBuilder(buf, { name: 'a.png' })] })
export class AttachmentBuilder {
  constructor(data, { name = 'dosya', contentType, description } = {}) { this.data = data; this.name = name; this.contentType = contentType || guessType(name); this.description = description }
  setName(name) { this.name = name; this.contentType = guessType(name); return this }
  setDescription(text) { this.description = text; return this }
}
const guessType = name => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' })[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream'
