import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { canViewServerChannel, getServerChannelPermissions, getSharedServerForMember } from './invites.js'
import { validateMessageMedia } from './messageMedia.js'
import { decodeChatSnapshot, encodeChatSnapshot, hasMessageEncryptionKey } from './secureChatStore.js'
import { replaceFileAtomically } from './filePersistence.js'
import { dataFile } from './dataStorage.js'
import { messageLengthError } from './messageLimits.js'
import { cleanAllowedMentions, cleanComponents, cleanEmbeds, cleanMessageParts, cleanPoll } from './messageComponents.js'
import { cleanMessageGif } from './gifs.js'
import { emitToMember } from './botGateway.js'

const dataPath = dataFile('channel-messages.json')
let messagesByServer = {}
let legacyPlaintext = false
try {
  const snapshot = decodeChatSnapshot(await readFile(dataPath))
  messagesByServer = snapshot.data
  legacyPlaintext = !snapshot.encrypted
} catch (error) { if (error.code !== 'ENOENT') throw error }
let writeQueue = Promise.resolve()
// Kanal başına saklanan en yeni mesaj sayısı. Daha eskisi silinir.
export const CHANNEL_HISTORY_LIMIT = 5000
// AutoMod gibi mesaj süzgeçleri (botExtensions.js bağlar). { block, reason, alert } döner.
let messageFilter = null
export function setMessageFilter(filter) { messageFilter = typeof filter === 'function' ? filter : null }
// Canlı olay yayıncısı (index.js bağlar). Tüm mesaj olayları kanalı görebilen üyelere gider.
let realtime = null
export function setMessageRealtime(io) { realtime = io }
function broadcast(server, channel, event, payload) {
  for (const member of server.members || []) {
    if (canViewServerChannel(server, channel, member.id)) emitToMember(member.id, event, payload)
  }
}

function persist() {
  const write = writeQueue.catch(() => {}).then(async () => replaceFileAtomically(dataPath, await encodeChatSnapshot(messagesByServer)))
  writeQueue = write.catch(() => {})
  return write
}

if (legacyPlaintext && hasMessageEncryptionKey()) await persist()

export function validateChannel(req, res) {
  const serverId = String(req.params.serverId || '')
  const channelId = String(req.params.channelId || '')
  const server = getSharedServerForMember(serverId, req.authUser.id)
  if (!server) { res.status(403).json({ message: 'Bu sunucunun üyesi değilsin.' }); return null }
  const target = server.channels?.find(channel => String(channel.id) === channelId && ['text', 'thread', 'announcements'].includes(channel.type) && !(server.isOfficial && channel.type === 'announcements'))
  if (!target) {
    res.status(404).json({ message: 'Metin kanalı bulunamadı.' })
    return null
  }
  const member = server.members?.find(item => item.id === req.authUser.id)
  const normalizedPermissions = getServerChannelPermissions(server, target, req.authUser.id)
  const isModerator = req.authUser.id === server.ownerId || normalizedPermissions.has('administrator') || normalizedPermissions.has('manageServer') || normalizedPermissions.has('manageChannels')
  if (!canViewServerChannel(server, target, req.authUser.id)) {
    res.status(403).json({ message: 'Bu kanalı görüntüleme yetkin yok.' })
    return null
  }
  return { server, serverId, channelId, member, permissions: normalizedPermissions, channel: target }
}

export function getChannelMessages(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  if (!channel.permissions.has('readMessageHistory')) return res.status(403).json({ message: 'Bu kanalın mesaj geçmişini okuma iznin yok.' })
  let messages = messagesByServer[channel.serverId]?.[channel.channelId] || []
  // Sayfalama: before / after (mesaj kimliği), around yok; limit en çok 200
  const indexOf = id => messages.findIndex(message => message.id === String(id))
  if (req.query.before) { const index = indexOf(req.query.before); messages = index < 0 ? [] : messages.slice(0, index) }
  if (req.query.after) { const index = indexOf(req.query.after); messages = index < 0 ? [] : messages.slice(index + 1) }
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 200))
  // around: verilen mesajın çevresindeki mesajlar (yarısı önce, yarısı sonra)
  if (req.query.around) {
    const index = indexOf(req.query.around)
    if (index < 0) return res.json({ messages: [] })
    const start = Math.max(0, index - Math.floor(limit / 2))
    return res.json({ messages: messages.slice(start, start + limit) })
  }
  messages = req.query.after ? messages.slice(0, limit) : messages.slice(-limit)
  res.json({ messages })
}

// Kanalda basit metin araması (saklanan son 5000 mesaj içinde)
export function searchChannelMessages(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  if (!channel.permissions.has('readMessageHistory')) return res.status(403).json({ message: 'Bu kanalın mesaj geçmişini okuma iznin yok.' })
  const query = String(req.query.q || '').trim().toLocaleLowerCase('tr-TR')
  if (query.length < 2) return res.status(400).json({ message: 'Arama en az 2 karakter olmalı.' })
  const authorId = req.query.authorId ? String(req.query.authorId) : ''
  const messages = (messagesByServer[channel.serverId]?.[channel.channelId] || [])
    .filter(message => String(message.content || '').toLocaleLowerCase('tr-TR').includes(query) && (!authorId || message.author?.id === authorId))
    .slice(-50)
  res.json({ messages })
}

export async function sendChannelMessage(req, res, io) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const isOwner = channel.server.ownerId === req.authUser.id
  const isModerator = channel.server.ownerId === req.authUser.id || [...channel.permissions].some(permission => ['manageServer', 'manageChannels', 'administrator'].includes(permission))
  if (!isModerator && !channel.permissions.has('sendMessages')) return res.status(403).json({ message: 'Bu kanalda mesaj gönderme iznin yok.' })
  if (channel.channel.readOnly && req.authUser.id !== channel.server.ownerId && ![...channel.permissions].some(permission => ['manageServer', 'administrator'].includes(permission))) {
    return res.status(403).json({ message: 'Bu kanalda yalnızca yöneticiler mesaj gönderebilir.' })
  }
  // Zaman aşımındaki üye, süre dolana kadar yazamaz
  if (!isOwner && Number(channel.member?.timeoutUntil) > Date.now()) return res.status(403).json({ message: 'Zaman aşımındasın; süre dolana kadar mesaj gönderemezsin.' })
  const content = String(req.body?.content || '').trim()
  const clientMessageId = typeof req.body?.clientMessageId === 'string' && /^[\w-]{8,80}$/.test(req.body.clientMessageId)
    ? req.body.clientMessageId
    : undefined
  const attachmentIds = (Array.isArray(req.body?.attachments) ? req.body.attachments : []).map(item => item?.id)
  // Zengin içerik (embed, bileşen, bayrak, sesli okuma) yalnızca botlardan gelebilir
  let embeds = [], components = [], flags = [], tts = false, allowedMentions = null
  try {
    if (req.authUser.isBot) ({ embeds, components, flags, tts } = cleanMessageParts(req.body, { allowEmpty: true }))
    else if (Array.isArray(req.body?.flags) && req.body.flags.includes('suppressNotifications')) flags = ['suppressNotifications']
    allowedMentions = req.authUser.isBot ? cleanAllowedMentions(req.body?.allowedMentions) : null
  } catch (error) { return res.status(400).json({ message: error.message }) }
  if (tts && !isModerator && !channel.permissions.has('sendTtsMessages') && (channel.server.roles || []).some(role => (role.permissions || []).includes('sendTtsMessages'))) tts = false
  if (embeds.length && !isModerator && !channel.permissions.has('embedLinks')) return res.status(403).json({ message: 'Bu kanalda bağlantı gömme (embedLinks) iznin yok.' })
  if (channel.channel.type === 'thread' && channel.channel.archived) return res.status(403).json({ message: 'Bu alt başlık arşivlendi; yazmak için önce arşivden çıkar.', code: 'THREAD_ARCHIVED' })
  if (channel.channel.type === 'thread' && channel.channel.locked && !isModerator && !channel.permissions.has('manageThreads')) return res.status(403).json({ message: 'Bu alt başlık kilitli; yalnızca alt başlıkları yönetebilenler yazabilir.', code: 'THREAD_LOCKED' })
  let gif = null, poll = null
  try { gif = cleanMessageGif(req.body?.gif); poll = cleanPoll(req.body?.poll) } catch (error) { return res.status(400).json({ message: error.message }) }
  if (poll && !isModerator && !channel.permissions.has('createPolls')) return res.status(403).json({ message: 'Bu kanalda anket oluşturma iznin yok.' })
  // Çıkartma: sunucunun kendi çıkartmaları (en çok 3)
  const stickerIds = (Array.isArray(req.body?.stickerIds) ? req.body.stickerIds : []).map(String).slice(0, 3)
  const stickers = stickerIds.map(id => (channel.server.stickers || []).find(item => String(item.id) === id)).filter(Boolean).map(item => ({ id: String(item.id), name: item.name, image: item.image || item.url || null, format: item.format || 'png' }))
  if (stickerIds.length !== stickers.length) return res.status(400).json({ message: 'Çıkartma bulunamadı. Yalnızca bu sunucunun çıkartmaları gönderilebilir.' })
  // Mesaj yönlendirme (forward): başka bir kanaldaki mesajın anlık görüntüsü eklenir
  let forwarded = null
  const reference = req.body?.messageReference
  if (reference?.type === 'forward') {
    const sourceServer = getSharedServerForMember(String(reference.serverId || channel.serverId), req.authUser.id)
    const sourceChannel = sourceServer?.channels?.find(item => String(item.id) === String(reference.channelId))
    const source = sourceChannel && canViewServerChannel(sourceServer, sourceChannel, req.authUser.id) ? (messagesByServer[String(sourceServer.id)]?.[String(sourceChannel.id)] || []).find(item => item.id === String(reference.messageId)) : null
    if (!source) return res.status(404).json({ message: 'Yönlendirilecek mesaj bulunamadı veya görme iznin yok.' })
    forwarded = { serverId: String(sourceServer.id), channelId: String(sourceChannel.id), messageId: source.id, author: { id: source.author?.id, displayName: source.author?.displayName || source.author?.username || '' }, content: String(source.content || '').slice(0, 4000), embeds: source.embeds || [], attachments: source.attachments || [], timestamp: source.timestamp }
  }
  // Sesli mesaj: tek bir ses eki, süre ve dalga biçimi
  const voiceMessage = req.body?.voiceMessage && typeof req.body.voiceMessage === 'object' ? { durationSecs: Math.max(0, Math.min(1200, Number(req.body.voiceMessage.durationSecs) || 0)), waveform: String(req.body.voiceMessage.waveform || '').replace(/[^A-Za-z0-9+/=]/g, '').slice(0, 400) } : null
  if (voiceMessage && (attachmentIds.length !== 1 || content || embeds.length)) return res.status(400).json({ message: 'Sesli mesaj yalnızca tek bir ses eki içerebilir; metin veya embed eklenemez.' })
  if (!content && !attachmentIds.length && !embeds.length && !components.length && !gif && !poll && !stickers.length && !forwarded) return res.status(400).json({ message: 'Mesaj boş olamaz.' })
  // AutoMod: kurallara uymayan mesaj engellenir; uyarı kanalına bildirim ve zaman aşımı uygulanabilir
  const verdict = messageFilter ? await messageFilter({ server: channel.server, channel: channel.channel, author: req.authUser, member: channel.member, content, moderator: isModerator }) : null
  if (verdict?.block) return res.status(403).json({ message: verdict.reason || 'Bu mesaj sunucunun otomatik moderasyon kurallarına takıldı.', code: 'AUTOMOD_BLOCKED' })
  // Dosya ekleme izni. Bu izni hiç tanımlamamış eski sunucularda herkes ekleyebilir.
  const declaresAttach = (channel.server.roles || []).some(role => (role.permissions || []).includes('attachFiles'))
  if (attachmentIds.length && !isModerator && declaresAttach && !channel.permissions.has('attachFiles')) return res.status(403).json({ message: 'Bu kanalda dosya ekleme iznin yok.' })
  const lengthError = messageLengthError(content)
  if (lengthError) return res.status(400).json({ message: lengthError })
  const memberIds = new Set((channel.server.members || []).map(member => member.id))
  // @everyone ve @here yalnızca izni olan üyede herkese bildirim gönderir
  const silent = flags.includes('suppressNotifications')
  const mentionsEveryone = !silent && /(^|\s)@(everyone|here)(?![A-Za-z0-9_])/.test(content) && (isModerator || channel.permissions.has('mentionEveryone')) && (!allowedMentions || allowedMentions.parse.includes('everyone'))
  // allowedMentions verilmişse yalnızca izin verilen kullanıcılar bildirim alır; rol bahsetmeleri rol üyelerine açılır
  const allowedUser = id => !allowedMentions || allowedMentions.parse.includes('users') || allowedMentions.users.includes(String(id))
  const roleMentionIds = allowedMentions ? (channel.server.roles || []).filter(role => role.name !== '@everyone' && content.includes(`<@&${role.id}>`) && (allowedMentions.parse.includes('roles') || allowedMentions.roles.includes(String(role.id))) && (role.mentionable || isModerator || channel.permissions.has('mentionEveryone'))).map(role => String(role.id)) : []
  const roleMemberIds = roleMentionIds.length ? (channel.server.members || []).filter(member => (member.roleIds || []).some(id => roleMentionIds.includes(String(id)))).map(member => member.id) : []
  const requestedMentions = silent ? [] : [...(Array.isArray(req.body?.mentionIds) ? req.body.mentionIds : []).filter(id => memberIds.has(id) && allowedUser(id)), ...roleMemberIds]
  const everyoneIds = mentionsEveryone ? (channel.server.members || []).filter(member => member.id !== req.authUser.id && canViewServerChannel(channel.server, channel.channel, member.id)).map(member => member.id) : []
  const mentionIds = [...new Set([...requestedMentions, ...everyoneIds])]
  const attachments = await validateMessageMedia(attachmentIds, req, { kind: 'channel', serverId: channel.serverId, channelId: channel.channelId })
  if (!attachments) return res.status(400).json({ message: 'Eklerden biri geçersiz veya bu kanala yüklenmemiş.' })
  // Yanıtlanan mesaj (aynı kanalda olmalı)
  const replyId = String(req.body?.replyTo?.messageId || req.body?.replyTo?.id || req.body?.messageReference?.messageId || '')
  const replied = replyId ? (messagesByServer[channel.serverId]?.[channel.channelId] || []).find(item => item.id === replyId) : null
  if (replyId && !replied) return res.status(404).json({ message: 'Yanıtlanan mesaj bulunamadı.' })
  // Ağ kesintisinde istemci aynı mesajı yeniden gönderirse ikinci kopya oluşmaz; ilk kayıt döner.
  // Bu noktadan sonra await yok, eşzamanlı iki istek de buradan tek tek geçer.
  if (clientMessageId) {
    const existing = (messagesByServer[channel.serverId]?.[channel.channelId] || []).findLast(item => item.clientMessageId === clientMessageId && item.author?.id === req.authUser.id)
    if (existing) return res.status(200).json({ message: existing, duplicate: true })
  }
  const message = {
    id: randomUUID(),
    ...(clientMessageId ? { clientMessageId } : {}),
    ...(replied ? { replyTo: { id: replied.id, authorId: replied.author?.id, author: replied.author?.displayName || replied.author?.username || '', content: String(replied.content || '').slice(0, 200), ...(allowedMentions && !allowedMentions.repliedUser ? { silent: true } : {}) } } : {}),
    ...(flags.length ? { flags } : {}),
    ...(tts ? { tts: true } : {}),
    ...(stickers.length ? { stickers } : {}),
    ...(forwarded ? { forwarded } : {}),
    ...(voiceMessage ? { voiceMessage } : {}),
    ...(roleMentionIds.length ? { mentionRoleIds: roleMentionIds } : {}),
    ...(embeds.length ? { embeds } : {}),
    ...(components.length ? { components } : {}),
    ...(gif ? { gif } : {}),
    ...(poll ? { poll } : {}),
    author: {
      id: req.authUser.id,
      ...(req.authUser.isBot ? { isBot: true } : {}),
      username: req.authUser.username,
      displayName: req.authUser.displayName || req.authUser.username,
      avatar: req.authUser.avatar || null,
      avatarMediaKey: req.authUser.avatarMediaKey || null,
      avatarMediaType: req.authUser.avatarMediaType || '',
      avatarColor: req.authUser.avatarColor || '#5865f2',
    },
    content,
    attachments,
    mentionIds,
    ...(mentionsEveryone ? { mentionEveryone: true } : {}),
    reactions: [],
    pinned: false,
    timestamp: new Date().toISOString(),
  }
  storeAndBroadcast(channel.server, channel.channel, message)
  res.status(201).json({ message })
}

// Bellekte saklar, kanalı görebilenlere yayınlar ve arka planda diske yazar.
// Etkileşim yanıtları ve webhook mesajları da bu yolu kullanır.
export function storeAndBroadcast(server, channel, message) {
  const serverId = String(server.id), channelId = String(channel.id)
  messagesByServer[serverId] ||= {}
  messagesByServer[serverId][channelId] ||= []
  messagesByServer[serverId][channelId].push(message)
  messagesByServer[serverId][channelId] = messagesByServer[serverId][channelId].slice(-CHANNEL_HISTORY_LIMIT)
  // Deliver from memory first so chat does not wait for encryption and a
  // whole-file disk replacement. Writes stay ordered by persist()'s queue.
  broadcast(server, channel, 'message:new', { kind: 'channel', serverId, channelId, message })
  void persist().catch(error => {
    console.error('[channel-messages] background persistence failed:', error?.message || error)
  })
  return message
}

export function findStoredMessage(serverId, channelId, messageId) {
  return (messagesByServer[String(serverId)]?.[String(channelId)] || []).find(message => message.id === String(messageId)) || null
}

// Mesajı değiştirir ve message:update olayını yayınlar
export function updateStoredMessage(server, channel, message, changes) {
  Object.assign(message, changes)
  broadcast(server, channel, 'message:update', { kind: 'channel', serverId: String(server.id), channelId: String(channel.id), message })
  void persist().catch(error => console.error('[channel-messages] background persistence failed:', error?.message || error))
  return message
}

const isManager = channel => channel.server.ownerId === channel.member?.id || ['manageMessages', 'manageServer', 'administrator'].some(permission => channel.permissions.has(permission))

// Mesaj düzenleme: yalnızca yazarı düzenleyebilir
export async function editChannelMessage(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  // Başkasının mesajında yalnızca "suppressEmbeds" bayrağı değiştirilebilir (mesaj yönetme izni gerekir)
  if (message.author?.id !== req.authUser.id) {
    const onlyFlags = req.body && Object.keys(req.body).every(key => key === 'flags')
    if (!onlyFlags || !isManager(channel)) return res.status(403).json({ message: 'Yalnızca kendi mesajını düzenleyebilirsin.' })
    const suppress = Array.isArray(req.body.flags) && req.body.flags.includes('suppressEmbeds')
    const flags = [...new Set([...(message.flags || []).filter(flag => flag !== 'suppressEmbeds'), ...(suppress ? ['suppressEmbeds'] : [])])]
    return res.json({ message: updateStoredMessage(channel.server, channel.channel, message, { flags }) })
  }
  const changes = { edited: true, editedAt: new Date().toISOString() }
  if (req.body?.content !== undefined) {
    const content = String(req.body.content || '').trim()
    const lengthError = messageLengthError(content)
    if (lengthError) return res.status(400).json({ message: lengthError })
    changes.content = content
  }
  try {
    if (req.authUser.isBot && (req.body?.embeds !== undefined || req.body?.components !== undefined || req.body?.flags !== undefined)) {
      const parts = cleanMessageParts({ flags: req.body?.flags ?? message.flags, content: req.body?.content ?? message.content, embeds: req.body?.embeds ?? message.embeds, components: req.body?.components ?? message.components }, { allowEmpty: true })
      if (req.body?.embeds !== undefined) changes.embeds = parts.embeds
      if (req.body?.components !== undefined) changes.components = parts.components
      if (req.body?.flags !== undefined) changes.flags = parts.flags
    } else if (Array.isArray(req.body?.flags)) changes.flags = req.body.flags.includes('suppressEmbeds') ? [...new Set([...(message.flags || []), 'suppressEmbeds'])] : (message.flags || []).filter(flag => flag !== 'suppressEmbeds')
  } catch (error) { return res.status(400).json({ message: error.message }) }
  const next = { ...message, ...changes }
  if (!next.content && !(next.attachments || []).length && !(next.embeds || []).length && !(next.components || []).length && !(next.stickers || []).length) return res.status(400).json({ message: 'Mesaj boş olamaz.' })
  res.json({ message: updateStoredMessage(channel.server, channel.channel, message, changes) })
}

// Tepkiler: ekleme (addReactions izni), kendi tepkini kaldırma, başkasınınkini kaldırma (manageMessages)
const cleanEmoji = value => { const emoji = String(value || '').trim(); return emoji && emoji.length <= 64 && !/[\u0000-\u001f]/.test(emoji) ? emoji : '' }
export async function addMessageReaction(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  const emoji = cleanEmoji(req.params.emoji)
  if (!emoji) return res.status(400).json({ message: 'Tepki geçersiz.' })
  const reactions = message.reactions || []
  const existing = reactions.find(reaction => reaction.emoji === emoji)
  if (!existing && !channel.permissions.has('addReactions') && !isManager(channel)) return res.status(403).json({ message: 'Bu kanalda yeni tepki ekleme iznin yok.' })
  if (!existing && reactions.length >= 20) return res.status(400).json({ message: 'Bir mesajda en çok 20 farklı tepki olabilir.' })
  if (existing?.userIds.includes(req.authUser.id)) return res.status(204).end()
  const nextReactions = existing ? reactions.map(reaction => reaction === existing ? { ...reaction, userIds: [...reaction.userIds, req.authUser.id] } : reaction) : [...reactions, { emoji, userIds: [req.authUser.id] }]
  updateStoredMessage(channel.server, channel.channel, message, { reactions: nextReactions })
  broadcast(channel.server, channel.channel, 'message:reaction:add', { serverId: channel.serverId, channelId: channel.channelId, messageId: message.id, emoji, userId: req.authUser.id })
  res.status(204).end()
}
export async function removeMessageReaction(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  const emoji = cleanEmoji(req.params.emoji)
  const targetId = req.params.userId && req.params.userId !== '@me' ? String(req.params.userId) : req.authUser.id
  if (targetId !== req.authUser.id && !isManager(channel)) return res.status(403).json({ message: 'Başkasının tepkisini kaldırmak için mesaj yönetme yetkisi gerekir.' })
  const reactions = (message.reactions || []).map(reaction => reaction.emoji === emoji ? { ...reaction, userIds: reaction.userIds.filter(id => id !== targetId) } : reaction).filter(reaction => reaction.userIds.length)
  updateStoredMessage(channel.server, channel.channel, message, { reactions })
  broadcast(channel.server, channel.channel, 'message:reaction:remove', { serverId: channel.serverId, channelId: channel.channelId, messageId: message.id, emoji, userId: targetId })
  res.status(204).end()
}

// Sabitleme: mesaj yönetme izni gerekir
export function getPinnedMessages(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  res.json({ messages: (messagesByServer[channel.serverId]?.[channel.channelId] || []).filter(message => message.pinned) })
}
export async function setMessagePinned(req, res, pinned) {
  const channel = validateChannel(req, res)
  if (!channel) return
  if (!isManager(channel) && !channel.permissions.has('pinMessages')) return res.status(403).json({ message: 'Mesaj sabitlemek için mesaj yönetme yetkisi gerekir.' })
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (pinned && !message.pinned && (messagesByServer[channel.serverId][channel.channelId] || []).filter(item => item.pinned).length >= 50) return res.status(400).json({ message: 'Bir kanalda en çok 50 sabit mesaj olabilir.' })
  updateStoredMessage(channel.server, channel.channel, message, { pinned: Boolean(pinned) })
  res.status(204).end()
}

// Toplu silme: en çok 100 mesaj, mesaj yönetme izni gerekir
export async function bulkDeleteChannelMessages(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  if (!isManager(channel)) return res.status(403).json({ message: 'Toplu silme için mesaj yönetme yetkisi gerekir.' })
  const ids = new Set((Array.isArray(req.body?.messageIds) ? req.body.messageIds : []).map(String))
  if (ids.size < 2 || ids.size > 100) return res.status(400).json({ message: '2 ile 100 arasında mesaj kimliği gönder.' })
  const list = messagesByServer[channel.serverId]?.[channel.channelId] || []
  const deleted = list.filter(message => ids.has(message.id)).map(message => message.id)
  messagesByServer[channel.serverId][channel.channelId] = list.filter(message => !ids.has(message.id))
  await persist()
  broadcast(channel.server, channel.channel, 'message:delete-bulk', { serverId: channel.serverId, channelId: channel.channelId, messageIds: deleted })
  res.json({ deleted: deleted.length })
}

export async function deleteChannelMessage(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const messages = messagesByServer[channel.serverId]?.[channel.channelId] || []
  const index = messages.findIndex(message => message.id === req.params.messageId)
  if (index < 0) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  const message = messages[index]
  const member = channel.server.members?.find(item => item.id === req.authUser.id)
  const permissions = (member?.roleIds || []).flatMap(roleId => channel.server.roles?.find(role => role.id === roleId)?.permissions || [])
  const canModerate = req.authUser.id === channel.server.ownerId || permissions.some(permission => ['manageMessages', 'manageServer', 'administrator'].includes(permission))
  if (message.author?.id !== req.authUser.id && !canModerate) return res.status(403).json({ message: 'Başka birinin mesajını silmek için mesaj yönetme yetkisi gerekir.' })
  messages.splice(index, 1)
  try {
    await persist()
    broadcast(channel.server, channel.channel, 'message:delete', { kind: 'channel', serverId: channel.serverId, channelId: channel.channelId, messageId: message.id })
    res.json({ ok: true })
  } catch {
    messages.splice(index, 0, message)
    res.status(500).json({ message: 'Mesaj silinemedi.' })
  }
}

// Anket oyu: kullanıcının oyları verilen seçeneklerle değiştirilir (boş dizi oyu geri alır)
export async function votePoll(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message?.poll) return res.status(404).json({ message: 'Anket bulunamadı.' })
  if (message.poll.closed || Date.parse(message.poll.expiresAt) <= Date.now()) return res.status(400).json({ message: 'Anket sona erdi.', code: 'POLL_CLOSED' })
  const ids = [...new Set((Array.isArray(req.body?.answerIds) ? req.body.answerIds : []).map(Number))]
  if (ids.some(id => !message.poll.answers.some(answer => answer.id === id))) return res.status(400).json({ message: 'Geçersiz seçenek.' })
  if (ids.length > 1 && !message.poll.allowMultiselect) return res.status(400).json({ message: 'Bu ankette yalnızca bir seçenek seçilebilir.' })
  const userId = req.authUser.id
  const answers = message.poll.answers.map(answer => ({ ...answer, voterIds: ids.includes(answer.id) ? [...new Set([...answer.voterIds.filter(id => id !== userId), userId])] : answer.voterIds.filter(id => id !== userId) }))
  updateStoredMessage(channel.server, channel.channel, message, { poll: { ...message.poll, answers } })
  broadcast(channel.server, channel.channel, 'poll:vote', { serverId: channel.serverId, channelId: channel.channelId, messageId: message.id, userId, answerIds: ids })
  res.json({ poll: message.poll })
}

// Anketi erken bitirme: yazarı veya mesaj yöneticisi
export async function endPoll(req, res) {
  const channel = validateChannel(req, res)
  if (!channel) return
  const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
  if (!message?.poll) return res.status(404).json({ message: 'Anket bulunamadı.' })
  if (message.author?.id !== req.authUser.id && !isManager(channel)) return res.status(403).json({ message: 'Anketi yalnızca sahibi veya mesaj yöneticisi bitirebilir.' })
  updateStoredMessage(channel.server, channel.channel, message, { poll: { ...message.poll, closed: true, expiresAt: new Date().toISOString() } })
  res.json({ poll: message.poll })
}

// Alt başlıklar için: kanalın son mesajlarından birinin başlık bilgisini günceller
export function markThreadStarter(serverId, channelId, messageId, thread) {
  const message = findStoredMessage(serverId, channelId, messageId)
  if (message) { message.thread = thread; void persist().catch(() => {}) }
  return message
}

// ---- Yan modüller için (botExtensions.js): kanal mesaj listesi, olay yayını, kalıcı kayıt
export const channelMessageList = (serverId, channelId) => messagesByServer[String(serverId)]?.[String(channelId)] || []
export const broadcastChannelEvent = (server, channel, event, payload) => broadcast(server, channel, event, payload)
export const persistChannelMessages = () => persist()
// Belirli bir kullanıcının son N saniyedeki mesajlarını siler (yasaklarken geçmiş mesajları silme)
export function deleteRecentMessagesBy(server, userId, seconds) {
  if (!seconds) return 0
  const since = Date.now() - seconds * 1000
  let removed = 0
  for (const channel of server.channels || []) {
    const list = messagesByServer[String(server.id)]?.[String(channel.id)]
    if (!list?.length) continue
    const gone = list.filter(message => message.author?.id === String(userId) && Date.parse(message.timestamp) >= since).map(message => message.id)
    if (!gone.length) continue
    messagesByServer[String(server.id)][String(channel.id)] = list.filter(message => !gone.includes(message.id))
    removed += gone.length
    broadcast(server, channel, 'message:delete-bulk', { serverId: String(server.id), channelId: String(channel.id), messageIds: gone })
  }
  if (removed) void persist().catch(() => {})
  return removed
}
