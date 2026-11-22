import { cleanMessageGif } from './gifs.js'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { areFriends, botAuthor, getAccountRecord, getBotRecord, getFederatedProfile, getPublicUserById, isBlocked, isDirectMessageHidden, privacyOf } from './auth.js'
import { usersShareServer } from './invites.js'
import { emitToMember } from './botGateway.js'
import { cleanAllowedMentions, cleanMessageParts } from './messageComponents.js'
import { validateMessageMedia } from './messageMedia.js'
import { decodeChatSnapshot, encodeChatSnapshot, hasMessageEncryptionKey } from './secureChatStore.js'
import { replaceFileAtomically } from './filePersistence.js'
import { dataFile } from './dataStorage.js'
import { createDmRequest, decideDmRequest, hasAcceptedDmRequest, listDmRequests } from './dmRequests.js'
import { messageLengthError } from './messageLimits.js'
import { e2eeRequiredBetween, pendingRecipientsOf, validateDmEnvelope, validateRecipientAddition } from './e2ee.js'

const dataPath = process.env.DUCKIE_DM_FILE || dataFile('direct-messages.json')
const botProfilePath = dataFile('duckie-bot-profile.json')
let conversations = {}
let systemBotProfile = { displayName: 'Duckie', username: 'duckie', bio: 'Duckie resmi bildirim hesabı.', avatar: '/assets/duckie-logo.png', banner: '', customStatus: '', nameplate: '' }
let legacyPlaintext = false
try {
  const snapshot = decodeChatSnapshot(await readFile(dataPath))
  conversations = snapshot.data
  legacyPlaintext = !snapshot.encrypted
} catch (error) { if (error.code !== 'ENOENT') throw error }
try { systemBotProfile = { ...systemBotProfile, ...JSON.parse(await readFile(botProfilePath, 'utf8')) } } catch (error) { if (error.code !== 'ENOENT') throw error }
let writeQueue = Promise.resolve()

const conversationKey = (leftId, rightId) => [leftId, rightId].sort().join(':')
export const DUCKIE_SYSTEM_BOT_ID = 'duckie-system-bot'
export const DUCKIE_SYSTEM_BOT = Object.freeze({
  id: DUCKIE_SYSTEM_BOT_ID,
  username: 'duckie',
  displayName: 'Duckie',
  avatar: '/assets/duckie-logo.png',
  status: 'online',
  isBot: true,
})

export function getDuckieSystemBotProfile() {
  return { ...DUCKIE_SYSTEM_BOT, ...systemBotProfile, isBot: true, isOfficial: true, verified: true }
}

export async function updateDuckieSystemBotProfile(input = {}) {
  const displayName = String(input.displayName ?? systemBotProfile.displayName).trim().slice(0, 32)
  const username = String(input.username ?? systemBotProfile.username).trim().replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 32)
  const bio = String(input.bio ?? systemBotProfile.bio).trim().slice(0, 300)
  const avatar = String(input.avatar ?? systemBotProfile.avatar).trim().slice(0, 500)
  const banner = String(input.banner ?? systemBotProfile.banner ?? '').trim().slice(0, 500)
  const customStatus = String(input.customStatus ?? systemBotProfile.customStatus ?? '').trim().slice(0, 80)
  const allowedNameplates = new Set(['', 'turkey-flag', 'duckie-germany-flag', 'duckie-canada-flag', 'duckie-cyprus-flag', 'duckie-turkey-flag', 'aurora-plate', 'neon-plate', 'royal-plate', 'void-plate', 'ember-plate', 'ice-plate', 'gold-plate'])
  const nameplate = String(input.nameplate ?? systemBotProfile.nameplate ?? '')
  const allowedMediaTypes = new Set(['', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'])
  const allowedNameStyles = new Set(['classic', 'rounded', 'bubble', 'heavy', 'serif', 'display', 'pixel', 'condensed', 'italic', 'wide', 'gothic', 'script', 'mono', 'outline', 'editorial', 'comic'])
  const allowedNameEffects = new Set(['static', 'gradient', 'neon', 'film', 'pop', 'candy', 'prism'])
  const isAdminUploadedBotMedia = value => {
    try {
      const url = new URL(value, 'https://duckie.com.tr')
      const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', 'duckie.localhost'].includes(url.hostname)
      return (url.protocol === 'https:' || localHttp) && /^\/users\/duckie-system-bot\/media\/(avatar|banner)\/\1-[a-f0-9-]{36}\.(png|jpg|webp|gif|mp4|webm)$/i.test(url.pathname)
    } catch {
      return false
    }
  }
  const validMediaUrl = value => !value || value.startsWith('/assets/') || value.startsWith('/uploads/') || /^https:\/\//i.test(value) || isAdminUploadedBotMedia(value)
  if (displayName.length < 2 || username.length < 2 || !validMediaUrl(avatar) || !validMediaUrl(banner) || !allowedNameplates.has(nameplate)) {
    const error = new Error('Duckie bot profilindeki ad, kullanıcı adı veya avatar geçersiz.')
    error.status = 400
    throw error
  }
  const profileThemeInput = input.profileTheme && typeof input.profileTheme === 'object' ? input.profileTheme : systemBotProfile.profileTheme || {}
  const safeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : fallback
  const updated = {
    displayName,
    username,
    bio,
    avatar,
    avatarMediaType: allowedMediaTypes.has(String(input.avatarMediaType ?? systemBotProfile.avatarMediaType ?? '')) ? String(input.avatarMediaType ?? systemBotProfile.avatarMediaType ?? '') : '',
    banner,
    bannerMediaType: allowedMediaTypes.has(String(input.bannerMediaType ?? systemBotProfile.bannerMediaType ?? '')) ? String(input.bannerMediaType ?? systemBotProfile.bannerMediaType ?? '') : '',
    customStatus,
    pronouns: String(input.pronouns ?? systemBotProfile.pronouns ?? '').trim().slice(0, 40),
    bannerColor: safeColor(input.bannerColor ?? systemBotProfile.bannerColor, '#111113'),
    profileTheme: {
      id: String(profileThemeInput.id || 'violet').slice(0, 32),
      primary: safeColor(profileThemeInput.primary, '#cf3fc2'),
      secondary: safeColor(profileThemeInput.secondary, '#3212a7'),
      accent: safeColor(profileThemeInput.accent, '#ff93ef'),
      label: String(profileThemeInput.label || '').slice(0, 40),
    },
    nameStyle: allowedNameStyles.has(String(input.nameStyle ?? systemBotProfile.nameStyle ?? '')) ? String(input.nameStyle ?? systemBotProfile.nameStyle) : 'classic',
    nameEffect: allowedNameEffects.has(String(input.nameEffect ?? systemBotProfile.nameEffect ?? '')) ? String(input.nameEffect ?? systemBotProfile.nameEffect) : 'static',
    nameColor: safeColor(input.nameColor ?? systemBotProfile.nameColor, '#f2f3f5'),
    nameplate,
  }
  await replaceFileAtomically(botProfilePath, JSON.stringify(updated, null, 2), 'utf8')
  systemBotProfile = updated
  return getDuckieSystemBotProfile()
}

// Engellenen kullanıcının mesajı: metin, ekler ve şifreli zarf birlikte gizlenir
const censorMessage = ({ e2ee: _envelope, gif: _gif, ...message }) => ({ ...message, content: 'Engellediğin kullanıcıdan gelen mesaj gizlendi.', attachments: [], censored: true })

function isSystemBotConversation(conversation, userId, peerId) {
  return peerId === DUCKIE_SYSTEM_BOT_ID && conversation?.system === true &&
    conversation.users?.includes(userId) && conversation.messages?.some(message => message.author?.id === DUCKIE_SYSTEM_BOT_ID)
}

function persist() {
  const write = writeQueue.catch(() => {}).then(async () => replaceFileAtomically(dataPath, await encodeChatSnapshot(conversations)))
  writeQueue = write.catch(() => {})
  return write
}

if (legacyPlaintext && hasMessageEncryptionKey()) await persist()

function validateFriend(req, res, friendId) {
  if (!friendId || friendId === req.authUser.id) {
    res.status(400).json({ message: 'Geçerli bir arkadaş seç.' })
    return false
  }
  const blocked = isBlocked(req.authUser.id, friendId) || isBlocked(friendId, req.authUser.id)
  if (blocked) {
    res.status(403).json({ message: 'Engellenen kullanıcılarla mesajlaşamazsın.', blocked: true })
    return false
  }
  if (!areFriends(req.authUser.id, friendId) && !hasAcceptedDmRequest(req.authUser.id, friendId) && !botDirectMessageAllowed(req.authUser.id, friendId)) {
    res.status(403).json({ message: 'Direkt mesaj göndermek için önce arkadaş olmalısınız.' })
    return false
  }
  return true
}

export function getDirectMessages(req, res) {
  const friendId = String(req.params.userId || '')
  if (!friendId || friendId === req.authUser.id) return res.status(400).json({ message: 'Geçerli bir arkadaş seç.' })
  const blockedByMe = isBlocked(req.authUser.id, friendId)
  const blockedMe = isBlocked(friendId, req.authUser.id)
  const key = conversationKey(req.authUser.id, friendId)
  const conversation = conversations[key]
  const systemBotConversation = isSystemBotConversation(conversation, req.authUser.id, friendId)
  const isFriend = areFriends(req.authUser.id, friendId)
  const acceptedRequest = hasAcceptedDmRequest(req.authUser.id, friendId)
  if (!systemBotConversation && !isFriend && !acceptedRequest && !blockedByMe && !blockedMe && !botDirectMessageAllowed(req.authUser.id, friendId)) {
    const peer = getPublicUserById(friendId)
    if (!peer) return res.status(404).json({ message: 'Kullanıcı bulunamadı.' })
    return res.json({ user: peer, messages: [], requestRequired: true, requestPending: listDmRequests(friendId).some(item => item.sender.id === req.authUser.id) })
  }
  if (blockedMe) return res.status(403).json({ message: 'Bu kullanıcıyla mesajlaşamazsın.', blocked: true })
  const messages = conversation?.messages || []
  res.json({ messages: blockedByMe ? messages.map(message => message.author?.id === friendId ? censorMessage(message) : message) : messages, blocked: blockedByMe, peerReadAt: visiblePeerReadAt(conversation, req.authUser.id, friendId) })
}

export function getDirectMessageInbox(req, res) {
  res.json({ conversations: getFederatedDirectMessageInbox(req.authUser.id) })
}

export function getDirectMessageRequests(req, res) {
  res.json({ requests: listDmRequests(req.authUser.id) })
}

export async function sendDirectMessageRequest(req, res, io) {
  const targetId = String(req.params.userId || '')
  if (targetId === DUCKIE_SYSTEM_BOT_ID) return res.status(403).json({ message: 'Duckie bildirim hesabına istek gönderilemez.' })
  let e2ee = null
  if (req.body?.e2ee !== undefined) {
    try { e2ee = validateDmEnvelope(req.body.e2ee, req.authUser.id, targetId) } catch (error) { return res.status(error.status || 400).json({ message: error.message, code: error.code }) }
  } else if (e2eeRequiredBetween(req.authUser.id, targetId)) return res.status(409).json({ message: 'Mesaj isteği şifrelenmeli. Şifreli mesaj anahtarlarını aç.', code: 'E2EE_REQUIRED' })
  const result = await createDmRequest(req.authUser.id, targetId, req.body?.content, e2ee)
  if (!result.duplicate) io?.to(`user:${targetId}`).emit('dm:requests:updated')
  res.status(202).json({ ok: true, pending: true, duplicate: result.duplicate, request: { id: result.request.id, createdAt: result.request.createdAt } })
}

export async function decideDirectMessageRequest(req, res, io) {
  const action = req.params.action
  if (!['accept', 'decline'].includes(action)) return res.status(400).json({ message: 'Geçersiz istek işlemi.' })
  const request = await decideDmRequest(req.params.requestId, req.authUser.id, action)
  let message = null
  if (action === 'accept') {
    const sender = getPublicUserById(request.senderId)
    if (sender && (request.body || request.e2ee)) {
      const key = conversationKey(request.senderId, req.authUser.id)
      message = { id: `${Date.now()}-${randomUUID()}`, author: { id: sender.id, username: sender.username, displayName: sender.displayName || sender.username, avatar: sender.avatar || null, avatarMediaKey: sender.avatarMediaKey || null, avatarMediaType: sender.avatarMediaType || '', avatarColor: sender.avatarColor || '#5865f2' }, content: request.e2ee ? '' : request.body, ...(request.e2ee ? { e2ee: request.e2ee, ...pendingField(request.e2ee, [req.authUser.id]) } : {}), attachments: [], mentionIds: [], replyTo: null, timestamp: new Date(request.createdAt).toISOString() }
      conversations[key] ||= { users: [request.senderId, req.authUser.id], messages: [] }
      conversations[key].messages.push(message)
      void persist().catch(error => console.error('[direct-messages] accepted request persistence failed:', error?.message || error))
      io?.to(`user:${request.senderId}`).emit('message:new', { kind: 'dm', userId: req.authUser.id, message })
    }
  }
  io?.to(`user:${request.senderId}`).emit('dm:requests:updated')
  io?.to(`user:${req.authUser.id}`).emit('dm:requests:updated')
  res.json({ ok: true, message })
}

export function getFederatedDirectMessageInbox(userId) {
  return Object.entries(conversations).flatMap(([key, conversation]) => {
    if (!conversation.users?.includes(userId) || !conversation.messages?.length) return []
    const peerId = conversation.users.find(id => id !== userId)
    const systemBotConversation = isSystemBotConversation(conversation, userId, peerId)
    if (!peerId || isDirectMessageHidden(userId, peerId) || (!systemBotConversation && !areFriends(userId, peerId) && !hasAcceptedDmRequest(userId, peerId) && !isBlocked(userId, peerId) && !botDirectMessageAllowed(userId, peerId))) return []
    if (isBlocked(peerId, userId)) return []
    const blockedByMe = isBlocked(userId, peerId)
    const messages = conversation.messages.slice(-200)
    const visibleMessages = blockedByMe ? messages.map(message => message.author?.id === peerId ? censorMessage(message) : message) : messages
    return [{ userId: peerId, user: systemBotConversation ? getDuckieSystemBotProfile() : undefined, blocked: blockedByMe, messages: visibleMessages }]
  })
}

export async function sendSystemDirectMessage(userId, content, io, reference = '') {
  const normalizedContent = String(content || '').trim()
  if (!userId || userId === DUCKIE_SYSTEM_BOT_ID || !normalizedContent || normalizedContent.length > 4000) {
    throw new Error('System DM target or message is invalid.')
  }
  const key = conversationKey(userId, DUCKIE_SYSTEM_BOT_ID)
  const referenceKey = String(reference || '').slice(0, 160)
  if (referenceKey) {
    const existing = conversations[key]?.messages?.find(item => item.systemReference === referenceKey)
    if (existing) return existing
  }
  const message = {
    id: `${Date.now()}-${randomUUID()}`,
    author: getDuckieSystemBotProfile(),
    content: normalizedContent,
    attachments: [],
    mentionIds: [],
    replyTo: null,
    timestamp: new Date().toISOString(),
    ...(referenceKey ? { systemReference: referenceKey } : {}),
  }
  conversations[key] ||= { users: [userId, DUCKIE_SYSTEM_BOT_ID], system: true, messages: [] }
  conversations[key].system = true
  conversations[key].messages.push(message)
  try { await persist() } catch (error) {
    conversations[key].messages.pop()
    throw error
  }
  io?.to(`user:${userId}`).emit('message:new', { kind: 'dm', userId: DUCKIE_SYSTEM_BOT_ID, message })
  return message
}

export function getFederatedDmParticipants(userId) {
  const seen = new Set()
  return Object.values(conversations).flatMap(conversation => {
    if (!conversation.users?.includes(userId) || !conversation.messages?.length) return []
    const peerId = conversation.users.find(id => id !== userId)
    if (!peerId || seen.has(peerId) || (!areFriends(userId, peerId) && !hasAcceptedDmRequest(userId, peerId)) || isBlocked(userId, peerId) || isBlocked(peerId, userId)) return []
    const profile = getFederatedProfile(peerId)
    if (!profile) return []
    seen.add(peerId)
    return [{
      id: profile.id,
      publicId: profile.id,
      username: profile.username,
      displayName: profile.displayName || profile.username,
      name: profile.displayName || profile.username,
      avatar: profile.avatar || null,
      online: !['offline', 'invisible'].includes(profile.status),
    }]
  })
}

export function getFederatedDirectMessageConversation(userId, peerId) {
  if (!peerId || peerId === userId || (!areFriends(userId, peerId) && !hasAcceptedDmRequest(userId, peerId)) || isBlocked(peerId, userId)) return null
  const key = conversationKey(userId, peerId)
  const messages = conversations[key]?.messages || []
  const blockedByMe = isBlocked(userId, peerId)
  const visibleMessages = blockedByMe ? messages.slice(-200).map(message => message.author?.id === peerId ? censorMessage(message) : message) : messages.slice(-200)
  return { userId: peerId, blocked: blockedByMe, messages: visibleMessages }
}

export async function sendFederatedDirectMessage(userId, peerId, content) {
  if (!peerId || peerId === userId || (!areFriends(userId, peerId) && !hasAcceptedDmRequest(userId, peerId))) {
    const error = new Error('A direct message can only be sent to a Duckie friend.')
    error.status = 403
    throw error
  }
  if (isBlocked(userId, peerId) || isBlocked(peerId, userId)) {
    const error = new Error('Messages cannot be sent to a blocked user.')
    error.status = 403
    throw error
  }
  // OAuth uygulamaları zarf üretemez: şifreli sohbete düz metin yazamaz
  if (e2eeRequiredBetween(userId, peerId)) {
    const error = new Error('This conversation is end-to-end encrypted; plaintext messages cannot be sent through the API.')
    error.status = 409
    error.code = 'e2ee_required'
    throw error
  }
  const normalizedContent = String(content || '').trim()
  if (!normalizedContent || messageLengthError(normalizedContent)) {
    const error = new Error(messageLengthError(normalizedContent) || 'Mesaj boş olamaz.')
    error.status = 400
    throw error
  }
  const profile = getFederatedProfile(userId)
  if (!profile) {
    const error = new Error('Duckie account not found.')
    error.status = 404
    throw error
  }
  const key = conversationKey(userId, peerId)
  const message = {
    id: `${Date.now()}-${randomUUID()}`,
    author: { id: profile.id, username: profile.username, displayName: profile.displayName || profile.username, avatar: profile.avatar || null, avatarColor: profile.avatarColor || '#5865f2' },
    content: normalizedContent,
    attachments: [],
    mentionIds: [],
    replyTo: null,
    timestamp: new Date().toISOString(),
  }
  conversations[key] ||= { users: [userId, peerId], messages: [] }
  conversations[key].messages.push(message)
  try { await persist() } catch (error) {
    conversations[key].messages.pop()
    throw error
  }
  return message
}

export async function sendDirectMessage(req, res, io) {
  const friendId = String(req.params.userId || '')
  if (friendId === DUCKIE_SYSTEM_BOT_ID) return res.status(403).json({ message: 'Duckie bildirim hesabına yanıt gönderilemez.' })
  if (!validateFriend(req, res, friendId)) return
  const attachmentIds = (Array.isArray(req.body?.attachments) ? req.body.attachments : []).map(item => item?.id)
  // Uçtan uca şifreli mesaj: sunucu yalnızca zarfı saklar. Metin, GIF, alıntı ve bahsetmeler zarfın
  // içindedir; burada bahsetme ayrıştırma, bağlantı önizleme veya bildirim metni üretilmez.
  if (req.body?.e2ee !== undefined) {
    let e2ee
    try { e2ee = validateDmEnvelope(req.body.e2ee, req.authUser.id, friendId) } catch (error) { return res.status(error.status || 400).json({ message: error.message, code: error.code }) }
    if (String(req.body?.content || '').trim() || req.body?.gif) return res.status(400).json({ message: 'Şifreli mesajda düz metin alanı gönderilemez.', code: 'E2EE_PLAINTEXT_FIELD' })
    const attachments = await validateMessageMedia(attachmentIds, req, { kind: 'dm', peerId: friendId }, { e2ee: true })
    if (!attachments) return res.status(400).json({ message: 'Eklerden biri geçersiz veya bu DM için şifreli olarak yüklenmemiş.' })
    const replyId = req.body?.replyTo && typeof req.body.replyTo === 'object' ? String(req.body.replyTo.id || '').slice(0, 100) : ''
    return storeUserDirectMessage(req, res, io, friendId, { content: '', attachments, e2ee, ...pendingField(e2ee, [friendId]), mentionIds: [], replyTo: replyId ? { id: replyId } : null })
  }
  if (e2eeRequiredBetween(req.authUser.id, friendId)) return res.status(409).json({ message: 'Bu sohbet uçtan uca şifreli. Mesaj göndermek için şifreli mesaj anahtarlarını aç.', code: 'E2EE_REQUIRED' })
  const content = String(req.body?.content || '').trim()
  let gif = null
  try { gif = cleanMessageGif(req.body?.gif) } catch (error) { return res.status(400).json({ message: error.message }) }
  if (!content && !attachmentIds.length && !gif) return res.status(400).json({ message: 'Mesaj boş olamaz.' })
  const lengthError = messageLengthError(content)
  if (lengthError) return res.status(400).json({ message: lengthError })
  const attachments = await validateMessageMedia(attachmentIds, req, { kind: 'dm', peerId: friendId })
  if (!attachments) return res.status(400).json({ message: 'Eklerden biri geçersiz veya bu DM için yüklenmemiş.' })
  return storeUserDirectMessage(req, res, io, friendId, {
    content,
    attachments,
    ...(gif ? { gif } : {}),
    mentionIds: [...new Set((Array.isArray(req.body?.mentionIds) ? req.body.mentionIds : []).filter(id => id === req.authUser.id || id === friendId))],
    replyTo: req.body?.replyTo && typeof req.body.replyTo === 'object' ? {
      id: String(req.body.replyTo.id || '').slice(0, 100),
      author: {
        id: String(req.body.replyTo.author?.id || '').slice(0, 100),
        username: String(req.body.replyTo.author?.username || '').slice(0, 64),
        displayName: String(req.body.replyTo.author?.displayName || req.body.replyTo.author?.username || 'Kullanıcı').slice(0, 80),
      },
      content: String(req.body.replyTo.content || '').slice(0, 240),
    } : null,
  })
}

function storeUserDirectMessage(req, res, io, friendId, fields) {
  const key = conversationKey(req.authUser.id, friendId)
  const message = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author: { id: req.authUser.id, username: req.authUser.username, displayName: req.authUser.displayName || req.authUser.username, avatar: req.authUser.avatar || null, avatarMediaKey: req.authUser.avatarMediaKey || null, avatarMediaType: req.authUser.avatarMediaType || '', avatarColor: req.authUser.avatarColor || '#5865f2' },
    ...fields,
    timestamp: new Date().toISOString(),
  }
  conversations[key] ||= { users: [req.authUser.id, friendId], messages: [] }
  conversations[key].messages.push(message)
  // Alıcı bot ise olay Gateway'e (directMessages intent'i), kullanıcıysa kullanıcı odasına gider
  if (getBotRecord(friendId)) emitToMember(friendId, 'message:new', { kind: 'dm', userId: req.authUser.id, message })
  else io?.to(`user:${friendId}`).emit('message:new', { kind: 'dm', userId: req.authUser.id, message })
  res.status(201).json({ message })
  // Do not make the sender wait for an encrypted whole-store rewrite before
  // seeing the ACK or delivering the socket event to the recipient.
  void persist().catch(error => {
    console.error('[direct-messages] background persistence failed:', error?.message || error)
  })
}

export async function editDirectMessage(req, res) {
  const friendId = String(req.params.userId || '')
  const key = conversationKey(req.authUser.id, friendId)
  const conversation = conversations[key]
  if (!conversation?.users?.includes(req.authUser.id) || !conversation.users.includes(friendId)) return res.status(404).json({ message: 'Konuşma bulunamadı.' })
  const message = conversation.messages.find(item => item.id === req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (message.author?.id !== req.authUser.id) return res.status(403).json({ message: 'Yalnızca kendi mesajını düzenleyebilirsin.' })
  // Şifreli mesaj yalnızca yeniden şifrelenmiş bir zarfla düzenlenir (ekler değişmez)
  if (message.e2ee || req.body?.e2ee !== undefined) {
    if (!message.e2ee || req.body?.e2ee === undefined) return res.status(400).json({ message: 'Şifreli mesaj yalnızca yeniden şifrelenerek düzenlenebilir.', code: 'E2EE_EDIT' })
    let e2ee
    try { e2ee = validateDmEnvelope(req.body.e2ee, req.authUser.id, friendId) } catch (error) { return res.status(error.status || 400).json({ message: error.message, code: error.code }) }
    const previous = { e2ee: message.e2ee, edited: message.edited, pendingRecipients: message.pendingRecipients }
    message.e2ee = e2ee
    message.edited = true
    delete message.pendingRecipients
    Object.assign(message, pendingField(e2ee, [friendId]))
    try {
      await persist()
      return res.json({ message })
    } catch {
      Object.assign(message, previous)
      return res.status(500).json({ message: 'Mesaj düzenlenemedi.' })
    }
  }
  const content = String(req.body?.content || '').trim()
  if (!content) return res.status(400).json({ message: 'Mesaj boş olamaz.' })
  const editLengthError = messageLengthError(content)
  if (editLengthError) return res.status(400).json({ message: editLengthError })
  const previous = { content: message.content, edited: message.edited }
  message.content = content
  message.edited = true
  try {
    await persist()
    res.json({ message })
  } catch {
    Object.assign(message, previous)
    res.status(500).json({ message: 'Mesaj düzenlenemedi.' })
  }
}

export async function deleteDirectMessage(req, res) {
  const friendId = String(req.params.userId || '')
  const key = conversationKey(req.authUser.id, friendId)
  const conversation = conversations[key]
  if (!conversation?.users?.includes(req.authUser.id) || !conversation.users.includes(friendId)) return res.status(404).json({ message: 'Konuşma bulunamadı.' })
  const index = conversation.messages.findIndex(message => message.id === req.params.messageId)
  if (index < 0) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (conversation.messages[index].author?.id !== req.authUser.id) return res.status(403).json({ message: 'Yalnızca kendi mesajını silebilirsin.' })
  const [message] = conversation.messages.splice(index, 1)
  try {
    await persist()
    res.json({ ok: true })
  } catch {
    conversation.messages.splice(index, 0, message)
    res.status(500).json({ message: 'Mesaj silinemedi.' })
  }
}

// ---- Uçtan uca şifreleme: bekleyen alıcılar
// Karşı tarafın henüz anahtarı yokken gönderilen şifreli mesaj yalnızca gönderene şifrelenir ve
// pendingRecipients ile işaretlenir. Karşı taraf anahtar oluşturunca (e2ee:keys-ready) gönderenin
// istemcisi içerik anahtarını ona da mühürler ve buraya "alıcı ekle" güncellemesi gönderir.
function pendingField(envelope, peerIds) {
  const pending = pendingRecipientsOf(envelope, peerIds)
  return pending.length ? { pendingRecipients: pending } : {}
}

export async function resealDirectMessage(req, res, io) {
  const friendId = String(req.params.userId || '')
  const conversation = conversations[conversationKey(req.authUser.id, friendId)]
  if (!conversation?.users?.includes(req.authUser.id) || !conversation.users.includes(friendId)) return res.status(404).json({ message: 'Konuşma bulunamadı.' })
  const message = conversation.messages.find(item => item.id === req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (message.author?.id !== req.authUser.id) return res.status(403).json({ message: 'Yalnızca mesajı gönderen alıcı ekleyebilir.', code: 'E2EE_SENDER_MISMATCH' })
  if (!message.e2ee || !message.pendingRecipients?.length) return res.status(409).json({ message: 'Bu mesajda bekleyen alıcı yok.', code: 'E2EE_NOT_PENDING' })
  let result
  try { result = await validateRecipientAddition(message.e2ee, req.body?.e2ee, { senderId: req.authUser.id, pending: message.pendingRecipients }) } catch (error) { return res.status(error.status || 400).json({ message: error.message, code: error.code }) }
  const previous = { e2ee: message.e2ee, pendingRecipients: message.pendingRecipients }
  message.e2ee = result.envelope
  if (result.pending.length) message.pendingRecipients = result.pending
  else delete message.pendingRecipients
  try { await persist() } catch {
    Object.assign(message, previous)
    return res.status(500).json({ message: 'Alıcı eklenemedi.' })
  }
  io?.to(`user:${friendId}`).emit('message:update', { kind: 'dm', userId: req.authUser.id, message })
  io?.to(`user:${req.authUser.id}`).emit('message:update', { kind: 'dm', userId: friendId, message })
  res.json({ message })
}

// İlk anahtar kurulumu: kullanıcının DM ortaklarına haber verilir; çevrimiçi istemcileri bekleyen mesajları yeniden mühürler
export function notifyE2eeKeysReady(userId, io) {
  const peers = new Set(Object.values(conversations).filter(conversation => conversation.users?.includes(userId)).map(conversation => conversation.users.find(id => id !== userId)).filter(id => id && !getBotRecord(id)))
  for (const peerId of peers) io?.to(`user:${peerId}`).emit('e2ee:keys-ready', { userId })
  return [...peers]
}

// ---- Görüldü bilgisi
// Her kullanıcı için sohbette en son okuduğu mesajın zamanı tutulur. Görüldü bilgisi karşılıklıdır:
// biri kapatırsa ne kendi görüldüsünü gönderir ne de karşı tarafınkini görür (WhatsApp gibi).
const receiptsOn = userId => privacyOf(getAccountRecord(userId)).readReceipts !== false
function visiblePeerReadAt(conversation, userId, peerId) {
  if (!conversation?.readAt || !receiptsOn(userId) || !receiptsOn(peerId)) return null
  return conversation.readAt[peerId] || null
}

export async function markDirectMessagesRead(req, res, io) {
  const peerId = String(req.params.userId || '')
  const conversation = conversations[conversationKey(req.authUser.id, peerId)]
  if (!conversation?.users?.includes(req.authUser.id)) return res.status(404).json({ message: 'Sohbet bulunamadı.' })
  const latest = [...(conversation.messages || [])].reverse().find(message => message.author?.id === peerId)
  if (!latest) return res.json({ readAt: null })
  const readAt = latest.timestamp
  if (conversation.readAt?.[req.authUser.id] === readAt) return res.json({ readAt })
  conversation.readAt = { ...(conversation.readAt || {}), [req.authUser.id]: readAt }
  void persist().catch(error => console.error('[direct-messages] read state persistence failed:', error?.message || error))
  if (receiptsOn(req.authUser.id) && receiptsOn(peerId)) io?.to(`user:${peerId}`).emit('dm:read', { userId: req.authUser.id, readAt })
  res.json({ readAt })
}

// ---------------------------------------------------------------- Botlarla DM
// Bot ile kullanıcı, ortak bir sunucuları varsa (ya da kullanıcı uygulamayı hesabına kurduysa) ve
// kullanıcı DM'leri kapatmadıysa DM'leşebilir. Engelleme iki yönde de geçerlidir.
// Bu konuşmalar arkadaşlık veya mesaj isteği gerektirmez.
export function botDirectMessageAllowed(userId, peerId) {
  const a = String(userId), b = String(peerId)
  const bot = getBotRecord(a) || getBotRecord(b)
  if (!bot || a === b) return false
  const humanId = bot.id === a ? b : a
  if (getBotRecord(humanId)) return false
  if (isBlocked(humanId, bot.id) || isBlocked(bot.id, humanId)) return false
  const human = getAccountRecord(humanId)
  if (!human || privacyOf(human).dmPolicy === 'none') return false
  return usersShareServer(humanId, bot.id) || (human.installedApps || []).includes(bot.id)
}
const emitDm = (botId, userId, event, message) => {
  emitToMember(String(userId), event, { kind: 'dm', userId: String(botId), message })
  emitToMember(String(botId), event, { kind: 'dm', userId: String(userId), message })
}
export function storeBotDirectMessage(botId, userId, message) {
  const key = conversationKey(String(botId), String(userId))
  conversations[key] ||= { users: [String(botId), String(userId)], messages: [] }
  conversations[key].messages.push(message)
  conversations[key].messages = conversations[key].messages.slice(-5000)
  emitDm(botId, userId, 'message:new', message)
  void persist().catch(error => console.error('[direct-messages] background persistence failed:', error?.message || error))
  return message
}
export function findBotDirectMessage(botId, userId, messageId) {
  return conversations[conversationKey(String(botId), String(userId))]?.messages?.find(item => item.id === String(messageId)) || null
}
export function updateBotDirectMessage(botId, userId, message, changes) {
  Object.assign(message, changes)
  emitDm(botId, userId, 'message:update', message)
  void persist().catch(error => console.error('[direct-messages] background persistence failed:', error?.message || error))
  return message
}
export function deleteBotDirectMessage(botId, userId, messageId) {
  const conversation = conversations[conversationKey(String(botId), String(userId))]
  if (!conversation) return false
  const before = conversation.messages.length
  conversation.messages = conversation.messages.filter(item => item.id !== String(messageId))
  if (conversation.messages.length === before) return false
  for (const [target, peer] of [[userId, botId], [botId, userId]]) emitToMember(String(target), 'message:delete', { kind: 'dm', userId: String(peer), messageId: String(messageId) })
  void persist().catch(error => console.error('[direct-messages] background persistence failed:', error?.message || error))
  return true
}

// Bot REST: DM kanalı aç, geçmişi oku, mesaj gönder / düzenle / sil
const dmPeer = (req, res) => {
  const userId = String(req.params.userId || req.body?.recipientId || '')
  if (!getPublicUserById(userId)) { res.status(404).json({ message: 'Kullanıcı bulunamadı.' }); return null }
  if (!botDirectMessageAllowed(req.authUser.id, userId)) { res.status(403).json({ message: 'Bu kullanıcıya DM gönderemezsin. Ortak bir sunucunuz olmalı ve kullanıcı DM almayı kapatmamış olmalı.', code: 'CANNOT_DM_USER' }); return null }
  return userId
}
export function openBotDirectMessage(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  const peer = getPublicUserById(userId)
  res.json({ channel: { id: userId, type: 'dm', recipient: { id: userId, username: peer.username, displayName: peer.displayName || peer.username, avatar: peer.avatar || null } } })
}
export function getBotDirectMessages(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  let messages = conversations[conversationKey(String(req.authUser.id), userId)]?.messages || []
  const indexOf = id => messages.findIndex(message => message.id === String(id))
  if (req.query.before) { const index = indexOf(req.query.before); messages = index < 0 ? [] : messages.slice(0, index) }
  if (req.query.after) { const index = indexOf(req.query.after); messages = index < 0 ? [] : messages.slice(index + 1) }
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50))
  res.json({ messages: req.query.after ? messages.slice(0, limit) : messages.slice(-limit) })
}
export function getBotDirectMessage(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  const message = findBotDirectMessage(req.authUser.id, userId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  res.json({ message })
}
export async function sendBotDirectMessage(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  let parts
  try { parts = cleanMessageParts(req.body); cleanAllowedMentions(req.body?.allowedMentions) } catch (error) { return res.status(400).json({ message: error.message }) }
  const lengthError = messageLengthError(parts.content)
  if (lengthError) return res.status(400).json({ message: lengthError })
  const attachments = await validateMessageMedia((Array.isArray(req.body?.attachments) ? req.body.attachments : []).map(item => item?.id), req, { kind: 'dm', peerId: userId })
  if (!attachments) return res.status(400).json({ message: 'Eklerden biri geçersiz veya bu DM için yüklenmemiş.' })
  const message = {
    id: randomUUID(), author: botAuthor(req.authUser), content: parts.content, attachments, mentionIds: [], reactions: [], pinned: false,
    ...(parts.embeds.length ? { embeds: parts.embeds } : {}), ...(parts.components.length ? { components: parts.components } : {}),
    ...(parts.flags.length ? { flags: parts.flags } : {}), ...(parts.tts ? { tts: true } : {}),
    timestamp: new Date().toISOString(),
  }
  res.status(201).json({ message: storeBotDirectMessage(req.authUser.id, userId, message) })
}
export async function editBotDirectMessage(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  const message = findBotDirectMessage(req.authUser.id, userId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (message.author?.id !== req.authUser.id) return res.status(403).json({ message: 'Yalnızca kendi mesajını düzenleyebilirsin.' })
  let parts
  try { parts = cleanMessageParts({ flags: message.flags, ...req.body }, { allowEmpty: true }) } catch (error) { return res.status(400).json({ message: error.message }) }
  const changes = { edited: true, editedAt: new Date().toISOString() }
  if (req.body?.content !== undefined) changes.content = parts.content
  if (req.body?.embeds !== undefined) changes.embeds = parts.embeds
  if (req.body?.components !== undefined) changes.components = parts.components
  if (req.body?.flags !== undefined) changes.flags = parts.flags
  res.json({ message: updateBotDirectMessage(req.authUser.id, userId, message, changes) })
}
export function deleteBotDirectMessageRoute(req, res) {
  const userId = dmPeer(req, res)
  if (!userId) return
  const message = findBotDirectMessage(req.authUser.id, userId, req.params.messageId)
  if (!message) return res.status(404).json({ message: 'Mesaj bulunamadı.' })
  if (message.author?.id !== req.authUser.id) return res.status(403).json({ message: "DM'de yalnızca kendi mesajını silebilirsin." })
  deleteBotDirectMessage(req.authUser.id, userId, message.id)
  res.status(204).end()
}
