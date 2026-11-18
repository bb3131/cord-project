import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { botAuthor, getAccountRecord, getBotRecord, getPublicUserById, listPublicBots, saveAccounts } from './auth.js'
import { canViewServerChannel, getCanonicalServer, getSharedServerIdsForMember, getServerChannelPermissions, getSharedServerForMember, mutateServer, serverPermissionsFor } from './invites.js'
import { findStoredMessage, storeAndBroadcast, updateStoredMessage } from './channelMessages.js'
import { cleanEmbeds, cleanMessageParts, cleanModal, flattenComponents } from './messageComponents.js'
import { botDirectMessageAllowed, deleteBotDirectMessage, findBotDirectMessage, storeBotDirectMessage, updateBotDirectMessage } from './directMessages.js'
import { validateMessageMedia } from './messageMedia.js'
import { botIsConnected, emitToMember } from './botGateway.js'
import { activeEntitlementsFor, launchActivityFor, postInteraction } from './platformFeatures.js'
import { messageLengthError } from './messageLimits.js'

// Duckie uygulama platformu: komutlar (slash, kullanıcı ve mesaj bağlam menüsü), etkileşimler
// (düğme, seçim menüsü, modal, otomatik tamamlama), webhook'lar, olaylar ve uygulama dizini.
// Davranış ve sınırlar Discord ile aynıdır; ayrıntılar: client/src/pages/DevelopersDocsPage.jsx

let io = null
export function setPlatformRealtime(realtime) { io = realtime }
const push = (userId, event, payload) => emitToMember(userId, event, payload)
const fail = (res, status, message, code) => res.status(status).json({ message, ...(code ? { code } : {}) })
const hash = value => createHash('sha256').update(String(value)).digest('hex')
const sameHash = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : ''

/// ---------------------------------------------------------------- Komutlar
export const OPTION_TYPES = ['subcommand', 'subcommand_group', 'string', 'integer', 'number', 'boolean', 'user', 'channel', 'role', 'mentionable', 'attachment']
const LEAF_TYPES = OPTION_TYPES.filter(type => !type.startsWith('subcommand'))
const COMMAND_TYPES = { 1: 'chat', 2: 'user', 3: 'message', chat: 'chat', user: 'user', message: 'message' }
const NAME = /^[-_\p{Ll}\p{Lo}\p{N}]{1,32}$/u
export const COMMAND_CONTEXTS = ['server', 'bot_dm', 'private_channel']
export const INTEGRATION_TYPES = ['server', 'user']
const CHANNEL_TYPE_NAMES = ['text', 'voice', 'announcements', 'forum', 'stage', 'thread']
export const LOCALES = ['tr', 'en-US', 'en-GB', 'de', 'fr', 'es-ES', 'it', 'nl', 'pt-BR', 'ru', 'uk', 'pl', 'ja', 'ko', 'zh-CN', 'zh-TW', 'ar', 'az', 'ku']

// { "en-US": "ping", "de": "ping" } gibi yerelleştirme sözlüğü
function cleanLocalizations(input, where, max, check) {
  if (input === undefined || input === null) return undefined
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error(`${where} bir nesne olmalı ({ "en-US": "..." }).`)
  const entries = Object.entries(input).filter(([locale]) => LOCALES.includes(locale)).map(([locale, value]) => [locale, check ? String(value || '').toLocaleLowerCase(locale) : text(value, max)])
  for (const [locale, value] of entries) if (!value || (check && !check(value))) throw new Error(`${where}.${locale} geçersiz.`)
  return entries.length ? Object.fromEntries(entries) : undefined
}

function cleanOption(option, at, depth) {
  const optionType = OPTION_TYPES.includes(option?.type) ? option.type : null
  if (!optionType) throw new Error(`${at}.type şunlardan biri olmalı: ${OPTION_TYPES.join(', ')}.`)
  const optionName = String(option.name || '').toLocaleLowerCase('tr-TR')
  if (!NAME.test(optionName)) throw new Error(`${at}.name geçersiz (1–32 karakter, küçük harf, rakam, - veya _).`)
  const optionDescription = text(option.description, 100)
  if (!optionDescription) throw new Error(`${at}.description zorunlu.`)
  const clean = { type: optionType, name: optionName, description: optionDescription }
  const nameLocalizations = cleanLocalizations(option.nameLocalizations, `${at}.nameLocalizations`, 32, value => NAME.test(value))
  const descriptionLocalizations = cleanLocalizations(option.descriptionLocalizations, `${at}.descriptionLocalizations`, 100)
  if (nameLocalizations) clean.nameLocalizations = nameLocalizations
  if (descriptionLocalizations) clean.descriptionLocalizations = descriptionLocalizations
  if (optionType === 'subcommand_group') {
    if (depth > 0) throw new Error(`${at}: alt komut grubu yalnızca en üst düzeyde olabilir.`)
    const children = Array.isArray(option.options) ? option.options : []
    if (!children.length || children.length > 25 || children.some(child => child?.type !== 'subcommand')) throw new Error(`${at}: alt komut grubu 1–25 alt komut (subcommand) içermeli.`)
    clean.options = cleanOptionList(children, at, depth + 1)
    return clean
  }
  if (optionType === 'subcommand') {
    if (depth > 1) throw new Error(`${at}: alt komut en fazla bir grup içinde olabilir.`)
    const children = Array.isArray(option.options) ? option.options : []
    if (children.some(child => !LEAF_TYPES.includes(child?.type))) throw new Error(`${at}: alt komutun içinde yalnızca değer seçenekleri olabilir.`)
    clean.options = cleanOptionList(children, at, depth + 1)
    return clean
  }
  clean.required = Boolean(option.required)
  const choices = Array.isArray(option.choices) ? option.choices : []
  if (choices.length > 25) throw new Error(`${at}: en çok 25 hazır seçim olabilir.`)
  if (choices.length && option.autocomplete) throw new Error(`${at}: choices ve autocomplete birlikte kullanılamaz.`)
  if (choices.length) {
    if (!['string', 'integer', 'number'].includes(optionType)) throw new Error(`${at}: hazır seçim yalnızca string, integer ve number türlerinde olur.`)
    clean.choices = choices.map((choice, index) => {
      const item = { name: text(choice?.name, 100), value: optionType === 'string' ? text(String(choice?.value ?? ''), 100) : Number(choice?.value) }
      if (!item.name || (optionType !== 'string' && !Number.isFinite(item.value))) throw new Error(`${at}.choices[${index}] geçersiz.`)
      const localized = cleanLocalizations(choice?.nameLocalizations, `${at}.choices[${index}].nameLocalizations`, 100)
      if (localized) item.nameLocalizations = localized
      return item
    })
  }
  if (option.autocomplete && ['string', 'integer', 'number'].includes(optionType)) clean.autocomplete = true
  if (['integer', 'number'].includes(optionType)) {
    if (Number.isFinite(option.minValue)) clean.minValue = option.minValue
    if (Number.isFinite(option.maxValue)) clean.maxValue = option.maxValue
  }
  if (optionType === 'string') {
    if (Number.isInteger(option.minLength)) clean.minLength = Math.max(0, Math.min(6000, option.minLength))
    if (Number.isInteger(option.maxLength)) clean.maxLength = Math.max(1, Math.min(6000, option.maxLength))
  }
  if (optionType === 'channel' && Array.isArray(option.channelTypes)) {
    const types = [...new Set(option.channelTypes.filter(type => CHANNEL_TYPE_NAMES.includes(type)))]
    if (option.channelTypes.length && !types.length) throw new Error(`${at}.channelTypes şunlardan oluşmalı: ${CHANNEL_TYPE_NAMES.join(', ')}.`)
    if (types.length) clean.channelTypes = types
  }
  return clean
}

function cleanOptionList(options, where, depth) {
  if (options.length > 25) throw new Error(`${where}: en çok 25 seçenek olabilir.`)
  const names = new Set()
  let optionalSeen = false
  const list = options.map((option, index) => {
    const clean = cleanOption(option, `${where}.options[${index}]`, depth)
    if (names.has(clean.name)) throw new Error(`${where}.options[${index}].name tekrarlı.`)
    names.add(clean.name)
    if (clean.required && optionalSeen) throw new Error(`${where}.options[${index}]: zorunlu seçenekler isteğe bağlı olanlardan önce gelmeli.`)
    if (LEAF_TYPES.includes(clean.type) && !clean.required) optionalSeen = true
    return clean
  })
  const nested = list.filter(option => option.type.startsWith('subcommand'))
  if (nested.length && nested.length !== list.length) throw new Error(`${where}: alt komutlar ile değer seçenekleri aynı düzeyde karışık kullanılamaz.`)
  return list
}

function cleanCommand(raw, index = 0) {
  const where = `commands[${index}]`
  if (!raw || typeof raw !== 'object') throw new Error(`${where} bir nesne olmalı.`)
  const type = COMMAND_TYPES[raw.type ?? 'chat']
  if (!type) throw new Error(`${where}.type "chat", "user" veya "message" olmalı.`)
  const name = type === 'chat' ? String(raw.name || '').toLocaleLowerCase('tr-TR') : text(raw.name, 32)
  if (type === 'chat' ? !NAME.test(name) : !name) throw new Error(`${where}.name geçersiz. Slash komut adları 1–32 karakter, küçük harf, rakam, - veya _ olmalı.`)
  const description = type === 'chat' ? text(raw.description, 100) : ''
  if (type === 'chat' && !description) throw new Error(`${where}.description zorunlu (en çok 100 karakter).`)
  const options = Array.isArray(raw.options) ? raw.options : []
  if (type !== 'chat' && options.length) throw new Error(`${where}: bağlam menüsü komutlarında seçenek olamaz.`)
  const cleanOptions = cleanOptionList(options, where, 0)
  const perms = Array.isArray(raw.defaultMemberPermissions) ? raw.defaultMemberPermissions.map(String).slice(0, 20) : null
  const contexts = Array.isArray(raw.contexts) ? [...new Set(raw.contexts.filter(item => COMMAND_CONTEXTS.includes(item)))] : ['server']
  const integrationTypes = Array.isArray(raw.integrationTypes) ? [...new Set(raw.integrationTypes.filter(item => INTEGRATION_TYPES.includes(item)))] : ['server']
  if (!contexts.length) throw new Error(`${where}.contexts şunlardan oluşmalı: ${COMMAND_CONTEXTS.join(', ')}.`)
  if (!integrationTypes.length) throw new Error(`${where}.integrationTypes şunlardan oluşmalı: ${INTEGRATION_TYPES.join(', ')}.`)
  const command = { type, name, description, options: cleanOptions, defaultMemberPermissions: perms, contexts, integrationTypes, nsfw: Boolean(raw.nsfw) }
  const nameLocalizations = cleanLocalizations(raw.nameLocalizations, `${where}.nameLocalizations`, 32, type === 'chat' ? value => NAME.test(value) : null)
  const descriptionLocalizations = type === 'chat' ? cleanLocalizations(raw.descriptionLocalizations, `${where}.descriptionLocalizations`, 100) : undefined
  if (nameLocalizations) command.nameLocalizations = nameLocalizations
  if (descriptionLocalizations) command.descriptionLocalizations = descriptionLocalizations
  return command
}
function cleanCommandList(input) {
  if (!Array.isArray(input)) throw new Error('Gövde bir komut dizisi olmalı.')
  if (input.length > 100) throw new Error('Bir uygulamanın en çok 100 komutu olabilir.')
  const commands = input.map(cleanCommand)
  const keys = new Set()
  for (const command of commands) {
    const key = `${command.type}:${command.name}`
    if (keys.has(key)) throw new Error(`"${command.name}" komutu iki kez tanımlanmış.`)
    keys.add(key)
  }
  if (commands.filter(command => command.type === 'user').length > 5 || commands.filter(command => command.type === 'message').length > 5) throw new Error('En çok 5 kullanıcı ve 5 mesaj bağlam menüsü komutu olabilir.')
  return commands
}

const commandList = (bot, serverId) => serverId ? (bot.botServerCommands?.[serverId] || []) : (bot.botCommands || [])
const withId = (bot, command, serverId) => ({ id: hash(`${bot.id}:${serverId || 'global'}:${command.type}:${command.name}`).slice(0, 20), applicationId: bot.id, serverId: serverId || null, ...command })

export function listCommands(req, res) {
  const serverId = req.params.serverId ? String(req.params.serverId) : null
  if (serverId && !getSharedServerForMember(serverId, req.authUser.id)) return fail(res, 403, 'Bot bu sunucunun üyesi değil.')
  res.json({ commands: commandList(req.authUser, serverId).map(command => withId(req.authUser, command, serverId)) })
}

export async function overwriteCommands(req, res) {
  const serverId = req.params.serverId ? String(req.params.serverId) : null
  if (serverId && !getSharedServerForMember(serverId, req.authUser.id)) return fail(res, 403, 'Bot bu sunucunun üyesi değil.')
  let commands
  try { commands = cleanCommandList(req.body) } catch (error) { return fail(res, 400, error.message) }
  if (serverId) req.authUser.botServerCommands = { ...(req.authUser.botServerCommands || {}), [serverId]: commands }
  else req.authUser.botCommands = commands
  await saveAccounts()
  notifyCommandsChanged(req.authUser.id, serverId)
  res.json({ commands: commands.map(command => withId(req.authUser, command, serverId)) })
}

export async function upsertCommand(req, res) {
  const serverId = req.params.serverId ? String(req.params.serverId) : null
  if (serverId && !getSharedServerForMember(serverId, req.authUser.id)) return fail(res, 403, 'Bot bu sunucunun üyesi değil.')
  let command
  try { command = cleanCommand(req.body) } catch (error) { return fail(res, 400, error.message) }
  const list = commandList(req.authUser, serverId).filter(item => !(item.type === command.type && item.name === command.name))
  let next
  try { next = cleanCommandList([...list, command]) } catch (error) { return fail(res, 400, error.message) }
  if (serverId) req.authUser.botServerCommands = { ...(req.authUser.botServerCommands || {}), [serverId]: next }
  else req.authUser.botCommands = next
  await saveAccounts()
  notifyCommandsChanged(req.authUser.id, serverId)
  res.status(201).json({ command: withId(req.authUser, command, serverId) })
}

export async function deleteCommand(req, res) {
  const serverId = req.params.serverId ? String(req.params.serverId) : null
  const list = commandList(req.authUser, serverId)
  const next = list.filter(item => withId(req.authUser, item, serverId).id !== req.params.commandId && item.name !== req.params.commandId)
  if (next.length === list.length) return fail(res, 404, 'Komut bulunamadı.')
  if (serverId) req.authUser.botServerCommands = { ...(req.authUser.botServerCommands || {}), [serverId]: next }
  else req.authUser.botCommands = next
  await saveAccounts()
  notifyCommandsChanged(req.authUser.id, serverId)
  res.status(204).end()
}

// Komutlar değişince botun bulunduğu sunuculardaki üyelerin istemcileri listeyi yeniler
function notifyCommandsChanged(botId, serverId) {
  const serverIds = serverId ? [serverId] : getSharedServerIdsForMember(botId)
  for (const id of serverIds) for (const member of getCanonicalServer(id)?.members || []) push(member.id, 'commands:changed', { applicationId: botId, serverId: String(id) })
}

/// Sunucu bazlı komut izinleri (Discord "command permissions" karşılığı).
// server.commandPermissions[komutKimliği | uygulamaKimliği] = [{ type: 'role'|'user'|'channel', id, permission: true|false }]
// Önce komuta özel liste, yoksa uygulamanın tüm komutları için liste uygulanır.
// Kanal kaydı false ise komut o kanalda kapalıdır. Kullanıcı kaydı rol kaydından önce gelir.
// "Tüm kanallar" için kanal kimliği olarak `${serverId}-all` kullanılır.
export function commandPermissionDecision(server, channel, userId, commandId, applicationId) {
  const member = server.members?.find(item => String(item.id) === String(userId))
  const roleIds = new Set((member?.roleIds || []).map(String))
  const everyoneId = String((server.roles || []).find(role => role.name === '@everyone')?.id || '')
  for (const key of [commandId, applicationId]) {
    const list = server.commandPermissions?.[key]
    if (!Array.isArray(list) || !list.length) continue
    const channelEntry = list.find(entry => entry.type === 'channel' && String(entry.id) === String(channel?.id)) || list.find(entry => entry.type === 'channel' && String(entry.id) === `${server.id}-all`)
    if (channelEntry && channelEntry.permission === false) return false
    const userEntry = list.find(entry => entry.type === 'user' && String(entry.id) === String(userId))
    if (userEntry) return userEntry.permission !== false
    const roleEntries = list.filter(entry => entry.type === 'role' && roleIds.has(String(entry.id)) && String(entry.id) !== everyoneId)
    if (roleEntries.some(entry => entry.permission !== false)) return true
    if (roleEntries.length) return false
    const everyoneEntry = list.find(entry => entry.type === 'role' && String(entry.id) === everyoneId)
    if (everyoneEntry) return everyoneEntry.permission !== false
  }
  return null
}

const appSummary = bot => ({ id: bot.id, name: bot.displayName, avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2' })

// Bir kanalda üyenin kullanabileceği tüm komutlar:
//  - sunucuya kurulu botların global + sunucuya özel komutları (integrationTypes: server)
//  - kullanıcının kendi hesabına kurduğu uygulamaların komutları (integrationTypes: user)
function availableCommands(server, channel, userId) {
  const permissions = getServerChannelPermissions(server, channel, userId)
  const owner = String(server.ownerId) === String(userId)
  const admin = owner || serverPermissionsFor(server, userId).has('administrator')
  if (!owner && !permissions.has('useApplicationCommands')) return []
  const result = []
  const seen = new Set()
  const add = (bot, command, scope, installation) => {
    const item = withId(bot, command, scope)
    if (seen.has(item.id)) return
    if (!(command.contexts || ['server']).includes('server')) return
    if (command.nsfw && !channel.nsfw) return
    const decision = admin ? true : commandPermissionDecision(server, channel, userId, item.id, bot.id)
    if (decision === false) return
    if (decision === null && command.defaultMemberPermissions?.length && !command.defaultMemberPermissions.every(permission => serverPermissionsFor(server, userId).has(permission))) return
    seen.add(item.id)
    result.push({ ...item, installation, application: appSummary(bot) })
  }
  for (const member of server.members || []) {
    if (!member.isBot) continue
    const bot = getBotRecord(member.id)
    if (!bot) continue
    for (const command of bot.botCommands || []) if ((command.integrationTypes || ['server']).includes('server')) add(bot, command, null, 'server')
    for (const command of bot.botServerCommands?.[String(server.id)] || []) add(bot, command, String(server.id), 'server')
  }
  for (const appId of getAccountRecord(userId)?.installedApps || []) {
    const bot = getBotRecord(appId)
    if (!bot) continue
    for (const command of bot.botCommands || []) if ((command.integrationTypes || []).includes('user')) add(bot, command, null, 'user')
  }
  return result
}

// Bot ile DM'de kullanılabilen komutlar (contexts: bot_dm)
function dmCommands(bot) {
  return (bot.botCommands || []).filter(command => (command.contexts || ['server']).includes('bot_dm')).map(command => ({ ...withId(bot, command, null), installation: 'bot_dm', application: appSummary(bot) }))
}

// Botla DM'de kullanılabilen komutlar (istemcinin DM yazma alanı için)
export function getDmCommands(req, res) {
  const bot = getBotRecord(req.params.userId)
  if (!bot || !botDirectMessageAllowed(req.authUser.id, bot.id)) return res.json({ commands: [] })
  res.json({ commands: dmCommands(bot) })
}

export function getChannelCommands(req, res) {
  const server = getSharedServerForMember(String(req.params.serverId), req.authUser.id)
  if (!server) return fail(res, 403, 'Bu sunucunun üyesi değilsin.')
  const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId))
  if (!channel || !canViewServerChannel(server, channel, req.authUser.id)) return fail(res, 404, 'Kanal bulunamadı.')
  res.json({ commands: availableCommands(server, channel, req.authUser.id) })
}

// ---------------------------------------------------------------- Etkileşimler
const interactions = new Map()
const INTERACTION_TTL = 15 * 60 * 1000
const ACK_DEADLINE = 3000
setInterval(() => { const now = Date.now(); for (const [id, item] of interactions) if (item.createdAt + INTERACTION_TTL < now) interactions.delete(id) }, 60_000).unref?.()

function memberPayload(server, userId) {
  const member = server.members?.find(item => String(item.id) === String(userId))
  const profile = getPublicUserById(userId)
  return {
    user: { id: String(userId), username: profile?.username || member?.username || '', displayName: profile?.displayName || member?.displayName || '', avatar: profile?.avatar || null, isBot: Boolean(member?.isBot) },
    nickname: member?.serverNickname || null,
    roleIds: (member?.roleIds || []).map(String),
    permissions: [...serverPermissionsFor(server, userId)],
  }
}

/// Seçenek değerlerini doğrular ve kullanıcı/kanal/rol değerlerini çözer.
// Alt komutlarda girdi iç içe ({ name, options }) ya da düz verilebilir; düz verilirse
// subcommandGroup ve subcommand alanları yolu belirtir. Çıktı Discord gibi iç içedir.
function resolveOptions(command, input, server, path = {}) {
  const resolved = { users: {}, channels: {}, roles: {}, attachments: {} }
  const attachmentIds = []
  const top = command.options || []
  let given = Array.isArray(input) ? input : []
  const route = []
  let level = top
  // Alt komut grubu ve alt komutu seç
  for (const kind of ['subcommand_group', 'subcommand']) {
    const candidates = level.filter(option => option.type === kind)
    if (!candidates.length) continue
    const nested = given.find(item => candidates.some(option => option.name === item?.name) && (item?.type === kind || Array.isArray(item?.options)))
    const wanted = nested?.name || (kind === 'subcommand_group' ? path.subcommandGroup : path.subcommand)
    const picked = candidates.find(option => option.name === wanted)
    if (!picked) throw new Error(kind === 'subcommand_group' ? `Bir alt komut grubu seç: ${candidates.map(option => option.name).join(', ')}.` : `Bir alt komut seç: ${candidates.map(option => option.name).join(', ')}.`)
    route.push({ name: picked.name, type: kind })
    if (nested) given = Array.isArray(nested.options) ? nested.options : []
    level = picked.options || []
  }
  const leaves = []
  for (const option of level) {
    const raw = given.find(item => item?.name === option.name)
    if (raw === undefined || raw.value === undefined || raw.value === '') {
      if (option.required) throw new Error(`"${option.name}" seçeneği zorunlu.`)
      continue
    }
    let value = raw.value
    if (option.type === 'string') {
      value = String(value).slice(0, 6000)
      if (option.minLength && value.length < option.minLength) throw new Error(`"${option.name}" en az ${option.minLength} karakter olmalı.`)
      if (option.maxLength && value.length > option.maxLength) throw new Error(`"${option.name}" en çok ${option.maxLength} karakter olabilir.`)
    } else if (option.type === 'integer' || option.type === 'number') {
      value = Number(value)
      if (!Number.isFinite(value) || (option.type === 'integer' && !Number.isInteger(value))) throw new Error(`"${option.name}" ${option.type === 'integer' ? 'tam sayı' : 'sayı'} olmalı.`)
      if (option.minValue !== undefined && value < option.minValue) throw new Error(`"${option.name}" en az ${option.minValue} olmalı.`)
      if (option.maxValue !== undefined && value > option.maxValue) throw new Error(`"${option.name}" en çok ${option.maxValue} olabilir.`)
    } else if (option.type === 'boolean') {
      value = value === true || value === 'true' || value === 'evet'
    } else if (option.type === 'attachment') {
      value = String(value?.id ?? value)
      attachmentIds.push(value)
    } else {
      value = String(value).replace(/^<[@#&]?!?|>$/g, '')
      const member = server?.members?.find(item => String(item.id) === value)
      const channel = server?.channels?.find(item => String(item.id) === value)
      const role = server?.roles?.find(item => String(item.id) === value)
      if ((option.type === 'user' || option.type === 'mentionable') && member) resolved.users[value] = memberPayload(server, value).user
      else if (option.type === 'channel' && channel) {
        if (option.channelTypes?.length && !option.channelTypes.includes(channel.type)) throw new Error(`"${option.name}" için şu türde bir kanal seç: ${option.channelTypes.join(', ')}.`)
        resolved.channels[value] = { id: String(channel.id), name: channel.name, type: channel.type, parentId: channel.parentId || channel.categoryId || null }
      } else if ((option.type === 'role' || option.type === 'mentionable') && role) resolved.roles[value] = { id: String(role.id), name: role.name, color: role.color, mentionable: Boolean(role.mentionable) }
      else throw new Error(`"${option.name}" için geçerli bir ${({ user: 'üye', channel: 'kanal', role: 'rol', mentionable: 'üye veya rol' })[option.type]} seç.`)
    }
    if (option.choices?.length && !option.choices.some(choice => choice.value === value)) throw new Error(`"${option.name}" için listeden bir seçim yap.`)
    leaves.push({ name: option.name, type: option.type, value })
  }
  // Rotayı iç içe seçeneklere sar: [grup → [alt komut → [değerler]]]
  let options = leaves
  for (const step of [...route].reverse()) options = [{ name: step.name, type: step.type, options }]
  return {
    options, resolved, attachmentIds,
    ...(route.find(step => step.type === 'subcommand_group') ? { subcommandGroup: route.find(step => step.type === 'subcommand_group').name } : {}),
    ...(route.find(step => step.type === 'subcommand') ? { subcommand: route.find(step => step.type === 'subcommand').name } : {}),
  }
}

const botOnline = async botId => botIsConnected(botId)

export async function createInteraction(req, res) {
  const type = String(req.body?.type || '')
  // Bağlam: sunucu kanalı (varsayılan) veya botla DM ("bot_dm")
  const dm = req.body?.context === 'bot_dm'
  let server = null, channel = null, dmBot = null
  if (dm) {
    dmBot = getBotRecord(String(req.body?.dmUserId || req.body?.applicationId || ''))
    if (!dmBot) return fail(res, 404, 'Uygulama bulunamadı.')
    if (!botDirectMessageAllowed(req.authUser.id, dmBot.id)) return fail(res, 403, 'Bu uygulamayla DM üzerinden etkileşim kuramazsın.')
  } else {
    server = getSharedServerForMember(String(req.body?.serverId || ''), req.authUser.id)
    if (!server) return fail(res, 403, 'Bu sunucunun üyesi değilsin.')
    channel = server.channels?.find(item => String(item.id) === String(req.body?.channelId || '') && ['text', 'thread', 'announcements', 'forum', 'stage', 'voice'].includes(item.type))
    if (!channel || !canViewServerChannel(server, channel, req.authUser.id)) return fail(res, 404, 'Kanal bulunamadı.')
    const member = server.members?.find(item => String(item.id) === String(req.authUser.id))
    if (Number(member?.timeoutUntil) > Date.now() && String(server.ownerId) !== String(req.authUser.id)) return fail(res, 403, 'Zaman aşımındayken uygulama kullanamazsın.')
  }
  const findMessage = id => dm ? findBotDirectMessage(dmBot.id, req.authUser.id, id) : findStoredMessage(server.id, channel.id, id)

  let botId, data, message = null, installation = 'server'
  try {
    if (type === 'command' || type === 'autocomplete') {
      const commandType = COMMAND_TYPES[req.body?.commandType || 'chat']
      const pool = dm ? dmCommands(dmBot) : availableCommands(server, channel, req.authUser.id)
      const command = pool.find(item => (item.id === req.body?.commandId || (item.name === req.body?.commandName && item.applicationId === (req.body?.applicationId || item.applicationId))) && item.type === commandType)
      if (!command) return fail(res, 404, 'Komut bulunamadı veya kullanma iznin yok.')
      botId = command.applicationId
      installation = command.installation || 'server'
      if (type === 'autocomplete') {
        const flat = []
        const walk = list => (list || []).forEach(option => option.type.startsWith('subcommand') ? walk(option.options) : flat.push(option))
        walk(command.options)
        const focused = flat.find(option => option.name === req.body?.focused && option.autocomplete)
        if (!focused) return fail(res, 400, 'Bu seçenekte otomatik tamamlama yok.')
        data = { id: command.id, name: command.name, type: command.type, ...(req.body?.subcommandGroup ? { subcommandGroup: String(req.body.subcommandGroup) } : {}), ...(req.body?.subcommand ? { subcommand: String(req.body.subcommand) } : {}), options: (Array.isArray(req.body?.options) ? req.body.options : []).map(item => ({ name: String(item?.name || ''), value: String(item?.value ?? '').slice(0, 100), focused: item?.name === focused.name })) }
      } else if (command.type === 'chat') {
        const { attachmentIds, ...parsed } = resolveOptions(command, req.body?.options, server, { subcommandGroup: req.body?.subcommandGroup, subcommand: req.body?.subcommand })
        if (attachmentIds.length) {
          const scope = dm ? { kind: 'dm', peerId: dmBot.id } : { kind: 'channel', serverId: String(server.id), channelId: String(channel.id) }
          const files = await validateMessageMedia(attachmentIds, req, scope)
          if (!files) return fail(res, 400, 'Ek seçeneğindeki dosya geçersiz veya bu kanala yüklenmemiş.')
          for (const file of files) parsed.resolved.attachments[file.id] = { ...file, url: `/api/media/${file.id}` }
        }
        data = { id: command.id, name: command.name, type: 'chat', ...parsed }
      } else {
        const targetId = String(req.body?.targetId || '')
        if (dm && command.type === 'user' && ![String(req.authUser.id), dmBot.id].includes(targetId)) return fail(res, 404, 'Kullanıcı bulunamadı.')
        if (!dm && command.type === 'user' && !server.members?.some(item => String(item.id) === targetId)) return fail(res, 404, 'Üye bulunamadı.')
        const target = command.type === 'message' ? findMessage(targetId) : null
        if (command.type === 'message' && !target) return fail(res, 404, 'Mesaj bulunamadı.')
        const targetUser = command.type === 'user' ? (server ? memberPayload(server, targetId).user : publicUserView(targetId)) : null
        data = { id: command.id, name: command.name, type: command.type, targetId, resolved: command.type === 'user' ? { users: { [targetId]: targetUser } } : { messages: { [targetId]: target } } }
      }
    } else if (type === 'component') {
      message = findMessage(req.body?.messageId)
      if (!message?.author?.isBot) return fail(res, 404, 'Mesaj bulunamadı.')
      const component = flattenComponents(message.components || []).find(item => item.customId === String(req.body?.customId || ''))
      if (!component || component.disabled) return fail(res, 400, 'Bu bileşen kullanılamaz.')
      botId = message.interaction?.applicationId || message.author.id
      installation = message.interaction?.installation || 'server'
      let values
      if (component.type !== 'button') {
        values = cleanSelectValues(component, req.body?.values, server, dm ? [String(req.authUser.id), dmBot.id] : null)
      }
      data = { customId: component.customId, componentType: component.type, ...(values ? { values, resolved: resolveSelectValues(component, values, server) } : {}) }
    } else if (type === 'modal_submit') {
      const source = interactions.get(String(req.body?.interactionId || ''))
      if (!source?.modal || source.userId !== req.authUser.id) return fail(res, 404, 'Form süresi doldu.')
      botId = source.botId
      installation = source.installation || 'server'
      const fields = Array.isArray(req.body?.fields) ? req.body.fields : []
      const values = source.modal.components.filter(field => field.type !== 'text_display').map(field => {
        const given = fields.find(item => item?.customId === field.customId)
        if (field.type !== 'text_input') {
          const picked = Array.isArray(given?.values) ? given.values : []
          if (!picked.length && field.required === false) return { customId: field.customId, type: field.type, values: [] }
          const clean = cleanSelectValues(field, picked, server, dm ? [String(req.authUser.id), dmBot.id] : null, field.label)
          return { customId: field.customId, type: field.type, values: clean }
        }
        const value = String(given?.value ?? '').slice(0, field.maxLength)
        if (field.required && !value.trim()) throw new Error(`"${field.label}" alanı zorunlu.`)
        if (value && value.length < field.minLength) throw new Error(`"${field.label}" en az ${field.minLength} karakter olmalı.`)
        return { customId: field.customId, value }
      })
      data = { customId: source.modal.customId, fields: values }
      source.modal = null
      if (source.message) message = source.message
    } else return fail(res, 400, 'type "command", "autocomplete", "component" veya "modal_submit" olmalı.')
  } catch (error) { return fail(res, 400, error.message) }

  const app = getBotRecord(botId)
  if (!app?.botInteractionsUrl && !await botOnline(botId)) return fail(res, 503, 'Uygulama şu anda çevrimdışı. Bot çalışmıyor olabilir.', 'APPLICATION_OFFLINE')
  const account = getAccountRecord(req.authUser.id)
  const botIsMember = Boolean(server?.members?.some(item => String(item.id) === String(botId)))
  const interaction = {
    id: randomUUID(), token: randomBytes(32).toString('base64url'), applicationId: botId, type, data,
    context: dm ? 'bot_dm' : 'server',
    serverId: server ? String(server.id) : null, channelId: channel ? String(channel.id) : null,
    ...(channel ? { channel: { id: String(channel.id), name: channel.name, type: channel.type, parentId: channel.parentId || channel.categoryId || null, nsfw: Boolean(channel.nsfw) } } : { channel: { id: String(req.authUser.id), type: 'dm' } }),
    ...(server ? { guild: { id: String(server.id), name: server.name, locale: server.preferredLocale || 'tr' } } : {}),
    member: server ? memberPayload(server, req.authUser.id) : null,
    user: publicUserView(req.authUser.id),
    locale: account?.locale || 'tr',
    guildLocale: server ? server.preferredLocale || 'tr' : null,
    // Botun bu kanaldaki kendi izinleri. Kullanıcıya kurulu uygulama sunucuda üye değilse yalnızca yanıt izinleri vardır.
    appPermissions: botIsMember ? [...getServerChannelPermissions(server, channel, botId)] : ['viewChannels', 'sendMessages', 'embedLinks', 'attachFiles', 'useApplicationCommands'],
    authorizingIntegrationOwners: installation === 'user' ? { user: String(req.authUser.id) } : server ? { server: String(server.id) } : { user: String(req.authUser.id) },
    ...(message ? { message } : {}), entitlements: activeEntitlementsFor(req.authUser.id, botId), createdAt: Date.now(), version: 2,
  }
  const record = { ...interaction, userId: req.authUser.id, botId, installation, dm, acknowledged: false, responded: false, originalMessageId: null, originalEphemeral: false, modal: null, autocomplete: null }
  interactions.set(interaction.id, record)
  if (app?.botInteractionsUrl) {
    // Etkileşim adresi tanımlıysa olay Gateway yerine imzalı HTTP isteğiyle gider; yanıt gövdesi
    // geri çağrı (callback) gibi uygulanır. Ek mesajlar ve düzenleme yine REST ile yapılır.
    try {
      const reply = await postInteraction(app, interaction)
      const captured = { status: 200, body: null }
      const fakeRes = { status(code) { captured.status = code; return this }, json(body) { captured.body = body; return this }, end() { return this } }
      await respondToInteraction({ params: { interactionId: interaction.id, token: interaction.token }, body: reply, authUser: app }, fakeRes)
      if (captured.status >= 400) throw new Error(captured.body?.message || 'Geçersiz yanıt')
    } catch (error) {
      interactions.delete(interaction.id)
      return fail(res, 502, `Uygulama yanıt vermedi: ${error.message}`, 'APPLICATION_ERROR')
    }
    if (type === 'autocomplete') return res.json({ choices: record.autocompleteChoices || [] })
    return res.status(202).json({ id: interaction.id })
  }
  push(botId, 'interaction:create', interaction)

  if (type === 'autocomplete') {
    // Otomatik tamamlama yanıtı beklenir (en çok 3 saniye)
    const choices = await new Promise(resolve => { record.autocomplete = resolve; setTimeout(() => resolve([]), ACK_DEADLINE) })
    interactions.delete(interaction.id)
    return res.json({ choices })
  }
  setTimeout(() => {
    if (record.acknowledged) return
    interactions.delete(interaction.id)
    push(record.userId, 'interaction:failed', { id: interaction.id, serverId: interaction.serverId, channelId: interaction.channelId, dmUserId: dm ? botId : undefined, message: 'Uygulama yanıt vermedi.' })
  }, ACK_DEADLINE)
  res.status(202).json({ id: interaction.id })
}

const publicUserView = userId => {
  const profile = getPublicUserById(userId)
  return { id: String(userId), username: profile?.username || '', displayName: profile?.displayName || profile?.username || '', avatar: profile?.avatar || null, isBot: Boolean(profile?.isBot) }
}

// Seçim menüsü değerlerini doğrular (mesaj bileşeni ve modal alanı için ortak)
function cleanSelectValues(component, input, server, dmUserIds, label = '') {
  const values = (Array.isArray(input) ? input : []).map(String).slice(0, 25)
  const name = label ? `"${label}": ` : ''
  if (values.length < (component.minValues ?? 1) || values.length > (component.maxValues ?? 1)) throw new Error(`${name}${component.minValues ?? 1}–${component.maxValues ?? 1} seçim yapmalısın.`)
  const isMember = value => dmUserIds ? dmUserIds.includes(value) : server?.members?.some(item => String(item.id) === value)
  const isRole = value => server?.roles?.some(item => String(item.id) === value)
  const isChannel = value => server?.channels?.some(item => String(item.id) === value && (!component.channelTypes?.length || component.channelTypes.includes(item.type)))
  const check = {
    select: value => component.options.some(option => option.value === value),
    user_select: isMember,
    role_select: isRole,
    channel_select: isChannel,
    mentionable_select: value => isMember(value) || isRole(value),
  }[component.type]
  if (!check || values.some(value => !check(value))) throw new Error(`${name}Geçersiz seçim.`)
  return values
}
function resolveSelectValues(component, values, server) {
  if (component.type === 'select') return undefined
  const resolved = { users: {}, roles: {}, channels: {} }
  for (const value of values) {
    const role = server?.roles?.find(item => String(item.id) === value)
    const channel = server?.channels?.find(item => String(item.id) === value)
    if (role && component.type !== 'user_select') resolved.roles[value] = { id: value, name: role.name, color: role.color }
    else if (channel && component.type === 'channel_select') resolved.channels[value] = { id: value, name: channel.name, type: channel.type }
    else resolved.users[value] = server ? memberPayload(server, value).user : publicUserView(value)
  }
  return resolved
}

function interactionFor(req, res) {
  const record = interactions.get(String(req.params.interactionId || ''))
  if (!record || record.botId !== req.authUser.id || !sameHash(hash(record.token), hash(req.params.token || ''))) { fail(res, 404, 'Etkileşim bulunamadı veya süresi doldu (15 dakika).', 'UNKNOWN_INTERACTION'); return null }
  if (record.dm) return { record, server: null, channel: null }
  const server = getCanonicalServer(record.serverId)
  const channel = server?.channels?.find(item => String(item.id) === record.channelId)
  if (!server || !channel) { fail(res, 404, 'Kanal artık yok.'); return null }
  return { record, server, channel }
}

// Yanıt ekleri: bot dosyayı önce kanala (veya DM'e) yükler, sonra { attachments: [{ id }] } verir
async function resolveAttachments(record, req, body) {
  const ids = (Array.isArray(body?.attachments) ? body.attachments : []).map(item => item?.id)
  if (!ids.length) return []
  const scope = record.dm ? { kind: 'dm', peerId: record.userId } : { kind: 'channel', serverId: record.serverId, channelId: record.channelId }
  const files = await validateMessageMedia(ids, req, scope)
  if (!files) throw new Error('Eklerden biri geçersiz veya bu kanala yüklenmemiş.')
  return files
}

function buildContent(body, user, { allowEmpty = false } = {}) {
  const parts = cleanMessageParts(body, { allowEmpty: true })
  const lengthError = messageLengthError(parts.content)
  if (lengthError) throw new Error(lengthError)
  if (!allowEmpty && !parts.content && !parts.embeds.length && !parts.components.length) throw new Error('Yanıt boş olamaz (content, embeds veya components gerekli).')
  return parts
}

function interactionMessage(record, bot, parts, { ephemeral = false, loading = false } = {}) {
  return {
    id: randomUUID(), author: botAuthor(bot), content: parts.content, attachments: parts.attachments || [], mentionIds: [], reactions: [], pinned: false,
    ...(parts.embeds.length ? { embeds: parts.embeds } : {}), ...(parts.components.length ? { components: parts.components } : {}),
    ...(parts.flags?.length ? { flags: parts.flags } : {}), ...(parts.tts ? { tts: true } : {}),
    interaction: { id: record.id, type: record.type, name: record.data?.name || null, applicationId: record.botId, installation: record.installation || 'server', user: { id: String(record.userId), displayName: record.user?.displayName || record.member?.user?.displayName || record.member?.user?.username || '' } },
    ...(ephemeral ? { ephemeral: true } : {}), ...(loading ? { loading: true } : {}),
    timestamp: new Date().toISOString(),
  }
}

function deliver(record, server, channel, message) {
  if (record.dm) {
    if (message.ephemeral) push(record.userId, 'message:ephemeral', { kind: 'dm', userId: record.botId, message })
    else storeBotDirectMessage(record.botId, record.userId, message)
    return message
  }
  if (message.ephemeral) push(record.userId, 'message:ephemeral', { kind: 'channel', serverId: record.serverId, channelId: record.channelId, message })
  else storeAndBroadcast(server, channel, message)
  return message
}
const findRecordMessage = (record, id) => record.dm ? findBotDirectMessage(record.botId, record.userId, id) : findStoredMessage(record.serverId, record.channelId, id)
const updateRecordMessage = (record, server, channel, message, changes) => record.dm ? updateBotDirectMessage(record.botId, record.userId, message, changes) : updateStoredMessage(server, channel, message, changes)
const partChanges = (body, parts) => {
  const changes = {}
  if (body?.content !== undefined) changes.content = parts.content
  if (body?.embeds !== undefined) changes.embeds = parts.embeds
  if (body?.components !== undefined) changes.components = parts.components
  if (body?.flags !== undefined) changes.flags = parts.flags
  return changes
}

export async function respondToInteraction(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  if (record.responded) return fail(res, 400, 'Bu etkileşime zaten yanıt verildi. Sonraki mesajlar için followups kullan.', 'INTERACTION_ALREADY_ACKNOWLEDGED')
  const type = String(req.body?.type || '')
  const data = req.body?.data || {}
  try {
    if (type === 'autocomplete') {
      if (record.type !== 'autocomplete') return fail(res, 400, 'Yalnızca otomatik tamamlama etkileşimine choices dönülebilir.')
      const choices = (Array.isArray(data.choices) ? data.choices : []).slice(0, 25).map(choice => ({ name: text(choice?.name, 100), value: choice?.value }))
      record.autocompleteChoices = choices
      record.autocomplete?.(choices)
      record.acknowledged = record.responded = true
      return res.status(204).end()
    }
    if (record.type === 'autocomplete') return fail(res, 400, 'Otomatik tamamlamaya yalnızca "autocomplete" ile yanıt verilir.')
    if (type === 'modal') {
      if (record.type === 'modal_submit') return fail(res, 400, 'Form gönderimine form ile yanıt verilemez.')
      record.modal = cleanModal(data)
      record.acknowledged = record.responded = true
      push(record.userId, 'interaction:modal', { interactionId: record.id, applicationId: record.botId, serverId: record.serverId, channelId: record.channelId, ...(record.dm ? { context: 'bot_dm', dmUserId: record.botId } : {}), modal: record.modal })
      return res.status(204).end()
    }
    if (type === 'launch_activity') {
      // Kullanıcının bulunduğu ses kanalında uygulamanın gömülü etkinliğini başlatır
      if (record.dm) return fail(res, 400, 'Etkinlik yalnızca sunucuda, bir ses kanalındayken başlatılabilir.')
      const activity = await launchActivityFor(server, req.authUser, record.userId)
      record.acknowledged = record.responded = true
      return res.json({ activity })
    }
    const bot = req.authUser
    const ephemeral = Boolean(data.ephemeral) || (Array.isArray(data.flags) && data.flags.includes('ephemeral'))
    if (type === 'reply') {
      const parts = buildContent(data, bot, { allowEmpty: Boolean(data.attachments?.length) })
      parts.attachments = await resolveAttachments(record, req, data)
      if (!parts.content && !parts.embeds.length && !parts.components.length && !parts.attachments.length) throw new Error('Yanıt boş olamaz (content, embeds, components veya attachments gerekli).')
      const message = deliver(record, server, channel, interactionMessage(record, bot, parts, { ephemeral }))
      Object.assign(record, { acknowledged: true, responded: true, originalMessageId: message.id, originalEphemeral: ephemeral, originalMessage: message })
      return res.json({ message })
    }
    if (type === 'defer') {
      const message = deliver(record, server, channel, interactionMessage(record, bot, { content: '', embeds: [], components: [] }, { ephemeral, loading: true }))
      Object.assign(record, { acknowledged: true, responded: true, originalMessageId: message.id, originalEphemeral: ephemeral, originalMessage: message })
      return res.json({ message })
    }
    if (type === 'update' || type === 'defer_update') {
      if (record.type !== 'component' && record.type !== 'modal_submit') return fail(res, 400, '"update" yalnızca bileşen ve form etkileşimlerinde kullanılır.')
      const source = record.message && findRecordMessage(record, record.message.id)
      if (type === 'update') {
        if (!source) return fail(res, 404, 'Güncellenecek mesaj bulunamadı.')
        const parts = buildContent(data, bot, { allowEmpty: true })
        updateRecordMessage(record, server, channel, source, { edited: true, editedAt: new Date().toISOString(), ...partChanges(data, parts) })
      }
      Object.assign(record, { acknowledged: true, responded: true, originalMessageId: source?.id || null, originalMessage: source || null })
      return res.status(204).end()
    }
    return fail(res, 400, 'type şunlardan biri olmalı: reply, defer, update, defer_update, modal, autocomplete, launch_activity.')
  } catch (error) { return fail(res, error.status || 400, error.message) }
}

export async function editOriginalResponse(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  if (!record.originalMessageId) return fail(res, 404, 'Önce etkileşime yanıt ver (reply veya defer).')
  try {
    const parts = buildContent(req.body, req.authUser, { allowEmpty: true })
    const changes = { loading: false, edited: !record.originalMessage?.loading, editedAt: new Date().toISOString(), ...partChanges(req.body, parts) }
    if (record.originalEphemeral) {
      Object.assign(record.originalMessage, changes)
      push(record.userId, 'message:ephemeral', record.dm ? { kind: 'dm', userId: record.botId, message: record.originalMessage } : { kind: 'channel', serverId: record.serverId, channelId: record.channelId, message: record.originalMessage })
      return res.json({ message: record.originalMessage })
    }
    const stored = findRecordMessage(record, record.originalMessageId)
    if (!stored) return fail(res, 404, 'Özgün yanıt silinmiş.')
    res.json({ message: updateRecordMessage(record, server, channel, stored, changes) })
  } catch (error) { fail(res, 400, error.message) }
}

// Özgün yanıtı getir (Discord GET @original karşılığı)
export function getOriginalResponse(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record } = found
  if (!record.originalMessageId) return fail(res, 404, 'Henüz yanıt verilmedi.')
  const message = record.originalEphemeral ? record.originalMessage : findRecordMessage(record, record.originalMessageId)
  if (!message) return fail(res, 404, 'Özgün yanıt silinmiş.')
  res.json({ message })
}

export async function deleteOriginalResponse(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  if (!record.originalMessageId) return fail(res, 404, 'Silinecek yanıt yok.')
  if (record.originalEphemeral) push(record.userId, 'message:ephemeral:delete', { serverId: record.serverId, channelId: record.channelId, ...(record.dm ? { kind: 'dm', userId: record.botId } : {}), messageId: record.originalMessageId })
  else if (record.dm) deleteBotDirectMessage(record.botId, record.userId, record.originalMessageId)
  else {
    const stored = findStoredMessage(record.serverId, record.channelId, record.originalMessageId)
    if (stored) updateStoredMessage(server, channel, stored, { deleted: true, content: '', embeds: [], components: [] })
    io && server.members?.forEach(member => canViewServerChannel(server, channel, member.id) && push(member.id, 'message:delete', { kind: 'channel', serverId: record.serverId, channelId: record.channelId, messageId: record.originalMessageId }))
  }
  res.status(204).end()
}

export async function createFollowup(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  if (!record.responded) return fail(res, 400, 'Önce etkileşime yanıt ver (reply veya defer).')
  try {
    const ephemeral = Boolean(req.body?.ephemeral) || (Array.isArray(req.body?.flags) && req.body.flags.includes('ephemeral'))
    const parts = buildContent(req.body, req.authUser, { allowEmpty: Boolean(req.body?.attachments?.length) })
    parts.attachments = await resolveAttachments(record, req, req.body)
    const message = deliver(record, server, channel, interactionMessage(record, req.authUser, parts, { ephemeral }))
    record.followups = [...(record.followups || []), { id: message.id, ephemeral, message }]
    res.status(201).json({ message })
  } catch (error) { fail(res, 400, error.message) }
}

// Ek mesajı düzenle / sil (Discord webhooks/{app}/{token}/messages/{id} karşılığı)
export async function editFollowup(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  const followup = (record.followups || []).find(item => item.id === String(req.params.messageId))
  if (!followup) return fail(res, 404, 'Ek mesaj bulunamadı.')
  try {
    const parts = buildContent(req.body, req.authUser, { allowEmpty: true })
    const changes = { edited: true, editedAt: new Date().toISOString(), ...partChanges(req.body, parts) }
    if (followup.ephemeral) {
      Object.assign(followup.message, changes)
      push(record.userId, 'message:ephemeral', record.dm ? { kind: 'dm', userId: record.botId, message: followup.message } : { kind: 'channel', serverId: record.serverId, channelId: record.channelId, message: followup.message })
      return res.json({ message: followup.message })
    }
    const stored = findRecordMessage(record, followup.id)
    if (!stored) return fail(res, 404, 'Ek mesaj silinmiş.')
    res.json({ message: updateRecordMessage(record, server, channel, stored, changes) })
  } catch (error) { fail(res, 400, error.message) }
}
export async function deleteFollowup(req, res) {
  const found = interactionFor(req, res)
  if (!found) return
  const { record, server, channel } = found
  const followup = (record.followups || []).find(item => item.id === String(req.params.messageId))
  if (!followup) return fail(res, 404, 'Ek mesaj bulunamadı.')
  record.followups = record.followups.filter(item => item !== followup)
  if (followup.ephemeral) push(record.userId, 'message:ephemeral:delete', { serverId: record.serverId, channelId: record.channelId, ...(record.dm ? { kind: 'dm', userId: record.botId } : {}), messageId: followup.id })
  else if (record.dm) deleteBotDirectMessage(record.botId, record.userId, followup.id)
  else {
    const stored = findStoredMessage(record.serverId, record.channelId, followup.id)
    if (stored) updateStoredMessage(server, channel, stored, { deleted: true, content: '', embeds: [], components: [] })
    server.members?.forEach(member => canViewServerChannel(server, channel, member.id) && push(member.id, 'message:delete', { kind: 'channel', serverId: record.serverId, channelId: record.channelId, messageId: followup.id }))
  }
  res.status(204).end()
}

// ---------------------------------------------------------------- Webhook'lar
const webhookView = (webhook, token) => ({ id: webhook.id, name: webhook.name, channelId: webhook.channelId, avatar: webhook.avatar || null, createdAt: webhook.createdAt, createdBy: webhook.createdBy, ...(token ? { token, url: `${String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')}/api/webhooks/${webhook.id}/${token}` } : {}) })
function requireWebhookManager(req, res) {
  const server = getSharedServerForMember(String(req.params.serverId || ''), req.authUser.id)
  if (!server) { fail(res, 403, 'Bu sunucunun üyesi değilsin.'); return null }
  const permissions = serverPermissionsFor(server, req.authUser.id)
  if (!['manageWebhooks', 'manageServer', 'administrator'].some(permission => permissions.has(permission))) { fail(res, 403, "Webhook'ları yönetmek için webhook yönetme yetkisi gerekir."); return null }
  return server
}
export function listWebhooks(req, res) {
  const server = requireWebhookManager(req, res)
  if (server) res.json({ webhooks: (server.webhooks || []).map(webhook => webhookView(webhook)) })
}
export async function createWebhook(req, res) {
  const server = requireWebhookManager(req, res)
  if (!server) return
  const name = text(req.body?.name, 80)
  const channelId = String(req.body?.channelId || '')
  if (name.length < 1) return fail(res, 400, 'Webhook adı zorunlu.')
  if (!server.channels?.some(channel => String(channel.id) === channelId && channel.type === 'text')) return fail(res, 400, 'Geçerli bir metin kanalı seç.')
  if ((server.webhooks || []).length >= 15) return fail(res, 400, 'Bir sunucuda en çok 15 webhook olabilir.')
  const token = randomBytes(32).toString('base64url')
  const webhook = { id: randomUUID(), name, channelId, avatar: /^https:\/\//.test(String(req.body?.avatar || '')) ? String(req.body.avatar).slice(0, 600) : null, tokenHash: hash(token), createdBy: req.authUser.id, createdAt: Date.now() }
  await mutateServer(server.id, next => { next.webhooks = [...(next.webhooks || []), webhook] }, req.authUser, `${name} webhook'u oluşturuldu`)
  res.status(201).json({ webhook: webhookView(webhook, token) })
}
export async function updateWebhook(req, res) {
  const server = requireWebhookManager(req, res)
  if (!server) return
  let updated = null
  await mutateServer(server.id, next => {
    const webhook = (next.webhooks || []).find(item => item.id === req.params.webhookId)
    if (!webhook) return false
    if (req.body?.name !== undefined) webhook.name = text(req.body.name, 80) || webhook.name
    if (req.body?.channelId !== undefined && next.channels?.some(channel => String(channel.id) === String(req.body.channelId) && channel.type === 'text')) webhook.channelId = String(req.body.channelId)
    if (req.body?.avatar !== undefined) webhook.avatar = /^https:\/\//.test(String(req.body.avatar || '')) ? String(req.body.avatar).slice(0, 600) : null
    updated = webhook
  }, req.authUser, 'Webhook güncellendi')
  if (!updated) return fail(res, 404, 'Webhook bulunamadı.')
  res.json({ webhook: webhookView(updated) })
}
export async function deleteWebhook(req, res) {
  const server = requireWebhookManager(req, res)
  if (!server) return
  const exists = (server.webhooks || []).some(item => item.id === req.params.webhookId)
  if (!exists) return fail(res, 404, 'Webhook bulunamadı.')
  await mutateServer(server.id, next => { next.webhooks = (next.webhooks || []).filter(item => item.id !== req.params.webhookId) }, req.authUser, 'Webhook silindi')
  res.status(204).end()
}

// Webhook ile mesaj gönderme: kimlik doğrulama yok, URL'deki gizli anahtar yeterli
const webhookHits = new Map()
let webhookIndex = null
export function setWebhookLookup(lookup) { webhookIndex = lookup }
export async function executeWebhook(req, res) {
  const found = webhookIndex?.(String(req.params.webhookId || ''))
  if (!found || !sameHash(found.webhook.tokenHash, hash(req.params.token || ''))) return fail(res, 404, 'Webhook bulunamadı.', 'UNKNOWN_WEBHOOK')
  const now = Date.now()
  const hits = (webhookHits.get(found.webhook.id) || []).filter(stamp => now - stamp < 2000)
  if (hits.length >= 5) return res.status(429).json({ message: 'Webhook için en çok 2 saniyede 5 istek.', retryAfterMs: 2000 - (now - hits[0]) })
  webhookHits.set(found.webhook.id, [...hits, now])
  const parent = found.server.channels?.find(item => String(item.id) === found.webhook.channelId)
  if (!parent) return fail(res, 404, 'Webhook kanalı silinmiş.')
  // ?threadId=: webhook kanalının bir alt başlığına gönder
  const channel = req.query.threadId ? found.server.channels?.find(item => item.type === 'thread' && String(item.id) === String(req.query.threadId) && String(item.parentId) === String(parent.id)) : parent
  if (!channel) return fail(res, 404, 'Alt başlık bulunamadı veya bu webhook kanalına ait değil.', 'UNKNOWN_CHANNEL')
  if (channel.archived) return fail(res, 403, 'Bu alt başlık arşivlendi.', 'THREAD_ARCHIVED')
  let parts
  try {
    const cleaned = cleanMessageParts({ content: req.body?.content, embeds: req.body?.embeds, flags: (Array.isArray(req.body?.flags) ? req.body.flags : []).filter(flag => ['suppressEmbeds', 'suppressNotifications'].includes(flag)) }, { allowEmpty: true })
    parts = { content: cleaned.content, embeds: cleaned.embeds, components: [], flags: cleaned.flags, tts: req.body?.tts === true }
  } catch (error) { return fail(res, 400, error.message) }
  const lengthError = messageLengthError(parts.content)
  if (lengthError) return fail(res, 400, lengthError)
  if (!parts.content && !parts.embeds.length) return fail(res, 400, 'content veya embeds gerekli.')
  const username = text(req.body?.username, 80) || found.webhook.name
  const avatar = /^https:\/\//.test(String(req.body?.avatarUrl || '')) ? String(req.body.avatarUrl).slice(0, 600) : found.webhook.avatar
  const message = {
    id: randomUUID(), webhookId: found.webhook.id,
    author: { id: `webhook:${found.webhook.id}`, isBot: true, webhook: true, username, displayName: username, avatar: avatar || null, avatarColor: '#5865f2' },
    content: parts.content, attachments: [], mentionIds: [], reactions: [], pinned: false, ...(parts.embeds.length ? { embeds: parts.embeds } : {}),
    ...(parts.flags.length ? { flags: parts.flags } : {}), ...(parts.tts ? { tts: true } : {}),
    timestamp: new Date().toISOString(),
  }
  storeAndBroadcast(found.server, channel, message)
  res.status(req.query.wait === 'true' ? 200 : 204)[req.query.wait === 'true' ? 'json' : 'end'](req.query.wait === 'true' ? { message } : undefined)
}

// Webhook mesajını getir / düzenle / sil (yalnızca bu webhook'un gönderdiği mesajlar). ?threadId= desteklenir.
function webhookMessage(req, res) {
  const found = webhookIndex?.(String(req.params.webhookId || ''))
  if (!found || !sameHash(found.webhook.tokenHash, hash(req.params.token || ''))) { fail(res, 404, 'Webhook bulunamadı.', 'UNKNOWN_WEBHOOK'); return null }
  const channelId = req.query.threadId ? String(req.query.threadId) : found.webhook.channelId
  const channel = found.server.channels?.find(item => String(item.id) === channelId)
  const message = channel ? findStoredMessage(found.server.id, channel.id, req.params.messageId) : null
  if (!message || message.webhookId !== found.webhook.id) { fail(res, 404, 'Mesaj bulunamadı.', 'UNKNOWN_MESSAGE'); return null }
  return { ...found, channel, message }
}
export function getWebhookMessage(req, res) {
  const found = webhookMessage(req, res)
  if (found) res.json({ message: found.message })
}
export async function editWebhookMessage(req, res) {
  const found = webhookMessage(req, res)
  if (!found) return
  let parts
  try { parts = cleanMessageParts({ content: req.body?.content ?? found.message.content, embeds: req.body?.embeds ?? found.message.embeds, flags: req.body?.flags ?? found.message.flags }, { allowEmpty: true }) } catch (error) { return fail(res, 400, error.message) }
  const lengthError = messageLengthError(parts.content)
  if (lengthError) return fail(res, 400, lengthError)
  const changes = { edited: true, editedAt: new Date().toISOString() }
  if (req.body?.content !== undefined) changes.content = parts.content
  if (req.body?.embeds !== undefined) changes.embeds = parts.embeds
  if (req.body?.flags !== undefined) changes.flags = parts.flags.filter(flag => ['suppressEmbeds', 'suppressNotifications'].includes(flag))
  if (!(changes.content ?? found.message.content) && !(changes.embeds ?? found.message.embeds ?? []).length) return fail(res, 400, 'Mesaj boş olamaz.')
  res.json({ message: updateStoredMessage(found.server, found.channel, found.message, changes) })
}
export async function deleteWebhookMessage(req, res) {
  const found = webhookMessage(req, res)
  if (!found) return
  updateStoredMessage(found.server, found.channel, found.message, { deleted: true, content: '', embeds: [], components: [] })
  for (const member of found.server.members || []) if (canViewServerChannel(found.server, found.channel, member.id)) push(member.id, 'message:delete', { kind: 'channel', serverId: String(found.server.id), channelId: String(found.channel.id), messageId: found.message.id })
  res.status(204).end()
}
// Webhook bilgisi (token ile, kimlik doğrulamasız)
export function getWebhookWithToken(req, res) {
  const found = webhookIndex?.(String(req.params.webhookId || ''))
  if (!found || !sameHash(found.webhook.tokenHash, hash(req.params.token || ''))) return fail(res, 404, 'Webhook bulunamadı.', 'UNKNOWN_WEBHOOK')
  res.json({ webhook: { ...webhookView(found.webhook), serverId: String(found.server.id) } })
}

// ---------------------------------------------------------------- Denetim kaydı ve uygulama dizini
export function getAuditLog(req, res) {
  const server = getCanonicalServer(String(req.params.serverId || ''))
  if (!server?.members?.some(member => String(member.id) === String(req.authUser.id))) return fail(res, 403, 'Bu sunucunun üyesi değilsin.')
  const permissions = serverPermissionsFor(server, req.authUser.id)
  if (!['viewAuditLog', 'manageServer', 'administrator'].some(permission => permissions.has(permission))) return fail(res, 403, 'Denetim kaydını görme yetkin yok.')
  // Süzgeçler: userId (işlemi yapan), actionType, targetId, before / after (girdi kimliği), limit (1–100)
  let entries = server.auditLog || []
  if (req.query.userId) entries = entries.filter(entry => entry.actorId === String(req.query.userId))
  if (req.query.actionType) entries = entries.filter(entry => (entry.actionType || 'server_update') === String(req.query.actionType))
  if (req.query.targetId) entries = entries.filter(entry => entry.targetId === String(req.query.targetId))
  if (req.query.before) { const index = entries.findIndex(entry => entry.id === String(req.query.before)); entries = index < 0 ? [] : entries.slice(index + 1) }
  if (req.query.after) { const index = entries.findIndex(entry => entry.id === String(req.query.after)); entries = index < 0 ? [] : entries.slice(0, index) }
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50))
  res.json({ entries: entries.slice(0, limit), actionTypes: [...new Set((server.auditLog || []).map(entry => entry.actionType || 'server_update'))] })
}

export function getApplicationDirectory(req, res) {
  const query = String(req.query.q || '').trim().toLocaleLowerCase('tr-TR')
  const bots = listPublicBots()
    .filter(bot => !query || bot.name.toLocaleLowerCase('tr-TR').includes(query) || bot.description.toLocaleLowerCase('tr-TR').includes(query) || bot.tags.some(tag => tag.toLocaleLowerCase('tr-TR').includes(query)))
    .sort((a, b) => b.serverCount - a.serverCount)
    .slice(0, 100)
  res.json({ applications: bots })
}

// ---------------------------------------------------------------- Sunucu olayları (botlara)
// Sunucu kaydı her değiştiğinde önceki hâliyle karşılaştırılır; botlara ayrıntılı olaylar gider.
export function emitServerDiff(previous, server) {
  if (!io || !server) return
  const serverId = String(server.id)
  const bots = new Set([...(server.members || []), ...(previous?.members || [])].filter(member => member.isBot).map(member => String(member.id)))
  if (!bots.size) return
  const events = []
  const diff = (key, name, project = item => item) => {
    const field = name.split(/[:-]/).pop()
    const prop = { 'stage-instance': 'stageInstance', 'automod:rule': 'rule', 'soundboard:sound': 'sound' }[name] || field
    const before = new Map((previous?.[key] || []).map(item => [String(item.id), item]))
    const after = new Map((server[key] || []).map(item => [String(item.id), item]))
    for (const [id, item] of after) {
      if (!before.has(id)) events.push([`${name}:create`, { serverId, [prop]: project(item) }])
      else if (JSON.stringify(before.get(id)) !== JSON.stringify(item)) events.push([`${name}:update`, { serverId, [prop]: project(item) }])
    }
    for (const [id, item] of before) if (!after.has(id)) events.push([`${name}:delete`, { serverId, [prop]: project(item) }])
  }
  if (previous) {
    diff('channels', 'channel', ({ id, name, type, topic, position, categoryId }) => ({ id: String(id), name, type, topic: topic || '', position, categoryId: categoryId || null }))
    diff('roles', 'role', ({ id, name, color, permissions, position, separateMembers, mentionable, icon, unicodeEmoji, managed, tags }) => ({ id: String(id), name, color, permissions: permissions || [], position, hoist: Boolean(separateMembers), mentionable: Boolean(mentionable), icon: icon || null, unicodeEmoji: unicodeEmoji || null, managed: Boolean(managed), tags: tags || null }))
    const before = new Map((previous.members || []).map(item => [String(item.id), item]))
    const after = new Map((server.members || []).map(item => [String(item.id), item]))
    const view = member => ({ id: String(member.id), username: member.username, displayName: member.displayName, isBot: Boolean(member.isBot), roleIds: (member.roleIds || []).map(String), nickname: member.serverNickname || null, timeoutUntil: member.timeoutUntil || null })
    for (const [id, member] of after) {
      if (!before.has(id)) events.push(['member:add', { serverId, member: view(member) }])
      else {
        const a = before.get(id)
        if (JSON.stringify([a.roleIds, a.serverNickname, a.timeoutUntil]) !== JSON.stringify([member.roleIds, member.serverNickname, member.timeoutUntil])) events.push(['member:update', { serverId, member: view(member) }])
      }
    }
    for (const [id, member] of before) if (!after.has(id)) events.push(['member:remove', { serverId, member: view(member), banned: (server.bans || []).map(String).includes(id) }])
    for (const id of (server.bans || []).map(String)) if (!(previous.bans || []).map(String).includes(id)) events.push(['ban:add', { serverId, userId: id }])
    for (const id of (previous.bans || []).map(String)) if (!(server.bans || []).map(String).includes(id)) events.push(['ban:remove', { serverId, userId: id }])
    // Davetler: kod kimlik yerine geçer
    const inviteDiff = (before, after) => {
      const a = new Map((before || []).map(item => [item.code, item])), b = new Map((after || []).map(item => [item.code, item]))
      for (const [code, item] of b) if (!a.has(code)) events.push(['invite:create', { serverId, invite: { code, channelId: item.channelId || null, maxUses: item.maxUses || null, uses: item.uses || 0, expiresAt: item.expiresAt || null, temporary: Boolean(item.temporary), createdBy: item.createdBy || null, createdAt: item.createdAt || null } }])
      for (const [code, item] of a) if (!b.has(code)) events.push(['invite:delete', { serverId, invite: { code, channelId: item.channelId || null } }])
    }
    inviteDiff(previous.invites, server.invites)
    // Webhook'lar: kanal bazında tek olay (Discord WEBHOOKS_UPDATE gibi)
    const hooks = list => new Map((list || []).map(item => [item.id, JSON.stringify([item.name, item.channelId, item.avatar])]))
    const beforeHooks = hooks(previous.webhooks), afterHooks = hooks(server.webhooks)
    const touched = new Set()
    for (const item of [...(previous.webhooks || []), ...(server.webhooks || [])]) if (beforeHooks.get(item.id) !== afterHooks.get(item.id)) touched.add(String(item.channelId))
    for (const channelId of touched) events.push(['webhook:update', { serverId, channelId }])
    // Denetim kaydına yeni yazılan girdiler
    const knownAudit = new Set((previous.auditLog || []).map(entry => entry.id))
    for (const entry of [...(server.auditLog || [])].reverse()) if (!knownAudit.has(entry.id)) events.push(['audit-log:entry', { serverId, entry }])
    // AutoMod kuralları, sahne oturumları, ses efektleri, entegrasyonlar
    diff('automodRules', 'automod:rule', rule => rule)
    diff('stageInstances', 'stage-instance', instance => instance)
    diff('soundboard', 'soundboard:sound', ({ id, name, emoji, volume, createdBy }) => ({ id: String(id), name, emoji: emoji || null, volume: volume ?? 1, createdBy: createdBy || null }))
    // Alt başlık üyeleri
    for (const thread of (server.channels || []).filter(channel => channel.type === 'thread')) {
      const old = (previous.channels || []).find(channel => String(channel.id) === String(thread.id))
      const before = new Set((old?.memberIds || []).map(String)), after = new Set((thread.memberIds || []).map(String))
      const added = [...after].filter(id => !before.has(id)), removed = [...before].filter(id => !after.has(id))
      if (added.length || removed.length) events.push(['thread:members:update', { serverId, threadId: String(thread.id), memberCount: after.size, addedMemberIds: added, removedMemberIds: removed }])
    }
    const pick = item => JSON.stringify([item.name, item.description, item.icon, item.banner, item.settings, item.access, item.allowBotInvites])
    if (pick(previous) !== pick(server)) events.push(['server:update', { serverId, name: server.name, description: server.description || '', icon: server.icon || null }])
  } else events.push(['server:create', { serverId, name: server.name }])
  for (const botId of bots) for (const [event, payload] of events) push(botId, event, payload)
}
