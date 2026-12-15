import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, timingSafeEqual } from 'node:crypto'
import { getAccountRecord, getBotRecord, getPublicUserById, saveAccounts } from './auth.js'
import { canViewServerChannel, getCanonicalServer, getServerChannelPermissions, getSharedServerForMember, getSharedServerIdsForMember, mutateServer, serverPermissionsFor } from './invites.js'
import { findStoredMessage, markThreadStarter } from './channelMessages.js'
import { credit, spendCoins } from './economy.js'
import { emitToMember } from './botGateway.js'

// Uygulama platformunun ek özellikleri:
//   alt başlıklar · zamanlanmış etkinlikler · emoji ve çıkartma yönetimi · HTTP etkileşim adresi (Ed25519 imzalı)
//   kullanıcı OAuth2 (identify, email, guilds, connections) · uygulama mağazası (DuckCoin ile satın alma, abonelik)
//   gömülü etkinlikler (ses kanalında uygulama) · botların sese bağlanması
// Belgeler: client/src/pages/DevelopersDocsPage.jsx

const fail = (res, status, message, code) => res.status(status).json({ message, ...(code ? { code } : {}) })
const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : ''
const hash = value => createHash('sha256').update(String(value)).digest('hex')
const sameHash = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
const httpsUrl = value => typeof value === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(value) ? value : null
const has = (server, userId, ...permissions) => { const set = serverPermissionsFor(server, userId); return permissions.some(permission => set.has(permission)) || set.has('administrator') }
const member = (req, res) => {
  const server = getSharedServerForMember(String(req.params.serverId || ''), req.authUser.id)
  if (!server) fail(res, 403, 'Bu sunucunun üyesi değilsin.')
  return server
}
const notifyServer = (server, event, payload) => { for (const item of server.members || []) emitToMember(item.id, event, payload) }

// ================================================================ Alt başlıklar (thread)
export function listThreads(req, res) {
  const server = member(req, res)
  if (!server) return
  const parent = server.channels?.find(channel => String(channel.id) === String(req.params.channelId))
  if (!parent || !canViewServerChannel(server, parent, req.authUser.id)) return fail(res, 404, 'Kanal bulunamadı.')
  const threads = (server.channels || []).filter(channel => channel.type === 'thread' && String(channel.parentId) === String(parent.id) && (req.query.archived === 'true' || !channel.archived) && canViewServerChannel(server, channel, req.authUser.id))
  res.json({ threads: threads.map(threadView) })
}
const threadView = thread => ({ id: String(thread.id), name: thread.name, parentId: String(thread.parentId), archived: Boolean(thread.archived), private: Boolean(thread.private), invitable: thread.invitable !== false, locked: Boolean(thread.locked), autoArchiveDuration: thread.autoArchiveDuration || 4320, memberCount: (thread.memberIds || []).length, appliedTags: thread.appliedTags || [], ownerId: String(thread.threadOwnerId || ''), starterMessageId: thread.starterMessageId || null, createdAt: thread.createdAt || null, ...(thread.branch ? { branch: true } : {}) })

export async function createThread(req, res) {
  const server = member(req, res)
  if (!server) return
  const parent = server.channels?.find(channel => String(channel.id) === String(req.params.channelId) && channel.type === 'text')
  if (!parent) return fail(res, 404, 'Alt başlık yalnızca metin kanallarında açılır.')
  const permissions = getServerChannelPermissions(server, parent, req.authUser.id)
  const isPrivate = req.body?.type === 'private'
  if (!permissions.has('viewChannels') || (!permissions.has(isPrivate ? 'createPrivateThreads' : 'createPublicThreads') && !has(server, req.authUser.id, 'manageThreads', 'manageChannels', 'manageServer'))) return fail(res, 403, isPrivate ? 'Bu kanalda özel alt başlık açma iznin yok.' : 'Bu kanalda alt başlık açma iznin yok.')
  if (isPrivate && req.body?.messageId) return fail(res, 400, 'Özel alt başlık bir mesajdan açılamaz.')
  const autoArchiveDuration = [60, 1440, 4320, 10080].includes(Number(req.body?.autoArchiveDuration)) ? Number(req.body.autoArchiveDuration) : 4320
  const name = text(req.body?.name, 100)
  if (!name) return fail(res, 400, 'Alt başlık adı zorunlu (en çok 100 karakter).')
  const starterId = req.body?.messageId ? String(req.body.messageId) : null
  if (starterId && !findStoredMessage(server.id, parent.id, starterId)) return fail(res, 404, 'Başlangıç mesajı bulunamadı.')
  if ((server.channels || []).filter(channel => channel.type === 'thread' && String(channel.parentId) === String(parent.id) && !channel.archived).length >= 50) return fail(res, 400, 'Bir kanalda en çok 50 açık alt başlık olabilir.')
  const thread = { id: randomUUID(), name, type: 'thread', parentId: String(parent.id), categoryId: parent.categoryId || '', archived: false, threadOwnerId: String(req.authUser.id), starterMessageId: starterId, ...(isPrivate ? { private: true, invitable: req.body?.invitable !== false } : {}), memberIds: [String(req.authUser.id)], autoArchiveDuration, createdAt: Date.now(), ...(req.body?.branch ? { branch: true } : {}), position: (server.channels || []).length, topic: '', overwrites: structuredClone(parent.overwrites || []) }
  await mutateServer(server.id, next => { next.channels = [...(next.channels || []), thread] }, req.authUser, `"${name}" alt başlığı açıldı`)
  if (starterId) markThreadStarter(server.id, parent.id, starterId, { id: thread.id, name })
  for (const item of server.members || []) if (!thread.private || canViewServerChannel({ ...server, channels: [...(server.channels || []), thread] }, thread, item.id)) emitToMember(item.id, 'thread:create', { serverId: String(server.id), thread: threadView(thread) })
  res.status(201).json({ thread: threadView(thread) })
}

export async function updateThread(req, res) {
  const server = member(req, res)
  if (!server) return
  const thread = server.channels?.find(channel => String(channel.id) === String(req.params.threadId) && channel.type === 'thread')
  if (!thread) return fail(res, 404, 'Alt başlık bulunamadı.')
  const owner = String(thread.threadOwnerId) === String(req.authUser.id)
  if (!owner && !has(server, req.authUser.id, 'manageThreads', 'manageChannels', 'manageServer')) return fail(res, 403, 'Alt başlığı yönetme iznin yok.')
  let updated = null
  await mutateServer(server.id, next => {
    const target = next.channels.find(channel => String(channel.id) === String(thread.id))
    if (req.body?.name !== undefined) target.name = text(req.body.name, 100) || target.name
    if (req.body?.archived !== undefined) target.archived = Boolean(req.body.archived)
    if (req.body?.locked !== undefined && has(server, req.authUser.id, 'manageThreads', 'manageServer')) target.locked = Boolean(req.body.locked)
    if (req.body?.invitable !== undefined && target.private) target.invitable = Boolean(req.body.invitable)
    if ([60, 1440, 4320, 10080].includes(Number(req.body?.autoArchiveDuration))) target.autoArchiveDuration = Number(req.body.autoArchiveDuration)
    if (Array.isArray(req.body?.appliedTags)) { const parentChannel = next.channels.find(channel => String(channel.id) === String(target.parentId)); target.appliedTags = req.body.appliedTags.map(String).filter(id => (parentChannel?.availableTags || []).some(tag => tag.id === id)).slice(0, 5) }
    updated = target
  }, req.authUser, 'Alt başlık güncellendi')
  notifyServer(server, 'thread:update', { serverId: String(server.id), thread: threadView(updated) })
  res.json({ thread: threadView(updated) })
}

export async function deleteThread(req, res) {
  const server = member(req, res)
  if (!server) return
  const thread = server.channels?.find(channel => String(channel.id) === String(req.params.threadId) && channel.type === 'thread')
  if (!thread) return fail(res, 404, 'Alt başlık bulunamadı.')
  if (!has(server, req.authUser.id, 'manageThreads', 'manageChannels', 'manageServer')) return fail(res, 403, 'Alt başlığı silmek için alt başlık yönetme izni gerekir.')
  await mutateServer(server.id, next => { next.channels = next.channels.filter(channel => String(channel.id) !== String(thread.id)) }, req.authUser, 'Alt başlık silindi')
  notifyServer(server, 'thread:delete', { serverId: String(server.id), thread: threadView(thread) })
  res.status(204).end()
}

// ================================================================ Zamanlanmış etkinlikler
const eventView = (event, userId) => ({ ...event, interestedCount: event.interestedUserIds?.length || 0, interested: Boolean(userId && event.interestedUserIds?.includes(String(userId))), interestedUserIds: undefined })
function cleanEvent(input, server, previous = {}) {
  const name = text(input.name ?? previous.name, 100)
  if (!name) throw new Error('Etkinlik adı zorunlu.')
  const startAt = Date.parse(input.startAt ?? previous.startAt)
  if (!Number.isFinite(startAt)) throw new Error('Başlangıç zamanı (startAt) geçerli bir tarih olmalı.')
  const endAt = input.endAt ?? previous.endAt ? Date.parse(input.endAt ?? previous.endAt) : null
  if (endAt !== null && (!Number.isFinite(endAt) || endAt <= startAt)) throw new Error('Bitiş zamanı başlangıçtan sonra olmalı.')
  const channelId = input.channelId ?? previous.channelId ?? null
  if (channelId && !server.channels?.some(channel => String(channel.id) === String(channelId) && channel.type === 'voice')) throw new Error('Etkinlik kanalı bir ses kanalı olmalı.')
  const location = text(input.location ?? previous.location ?? '', 100)
  if (!channelId && !location) throw new Error('Bir ses kanalı (channelId) veya konum (location) ver.')
  const status = ['scheduled', 'active', 'completed', 'canceled'].includes(input.status) ? input.status : previous.status || 'scheduled'
  return { name, description: text(input.description ?? previous.description ?? '', 1000), startAt: new Date(startAt).toISOString(), endAt: endAt ? new Date(endAt).toISOString() : null, channelId: channelId ? String(channelId) : null, location, status, image: httpsUrl(input.image ?? previous.image) }
}
export function listScheduledEvents(req, res) {
  const server = member(req, res)
  if (server) res.json({ events: (server.scheduledEvents || []).filter(event => event.status !== 'canceled').sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)).map(event => eventView(event, req.authUser.id)) })
}
export async function createScheduledEvent(req, res) {
  const server = member(req, res)
  if (!server) return
  if (!has(server, req.authUser.id, 'manageEvents', 'manageServer')) return fail(res, 403, 'Etkinlik oluşturmak için etkinlikleri yönetme izni gerekir.')
  if ((server.scheduledEvents || []).filter(event => ['scheduled', 'active'].includes(event.status)).length >= 100) return fail(res, 400, 'En çok 100 etkin etkinlik olabilir.')
  let event
  try { event = { id: randomUUID(), ...cleanEvent(req.body || {}, server), creatorId: String(req.authUser.id), interestedUserIds: [], createdAt: Date.now() } } catch (error) { return fail(res, 400, error.message) }
  await mutateServer(server.id, next => { next.scheduledEvents = [...(next.scheduledEvents || []), event] }, req.authUser, `"${event.name}" etkinliği oluşturuldu`)
  notifyServer(server, 'scheduled-event:create', { serverId: String(server.id), event: eventView(event) })
  res.status(201).json({ event: eventView(event, req.authUser.id) })
}
export async function updateScheduledEvent(req, res) {
  const server = member(req, res)
  if (!server) return
  const previous = (server.scheduledEvents || []).find(event => event.id === req.params.eventId)
  if (!previous) return fail(res, 404, 'Etkinlik bulunamadı.')
  if (!has(server, req.authUser.id, 'manageEvents', 'manageServer') && previous.creatorId !== String(req.authUser.id)) return fail(res, 403, 'Etkinliği düzenleme iznin yok.')
  let changes
  try { changes = cleanEvent(req.body || {}, server, previous) } catch (error) { return fail(res, 400, error.message) }
  let updated
  await mutateServer(server.id, next => { const target = next.scheduledEvents.find(event => event.id === previous.id); Object.assign(target, changes); updated = target }, req.authUser, 'Etkinlik güncellendi')
  notifyServer(server, updated.status === 'canceled' ? 'scheduled-event:delete' : 'scheduled-event:update', { serverId: String(server.id), event: eventView(updated) })
  res.json({ event: eventView(updated, req.authUser.id) })
}
export async function deleteScheduledEvent(req, res) {
  const server = member(req, res)
  if (!server) return
  const event = (server.scheduledEvents || []).find(item => item.id === req.params.eventId)
  if (!event) return fail(res, 404, 'Etkinlik bulunamadı.')
  if (!has(server, req.authUser.id, 'manageEvents', 'manageServer') && event.creatorId !== String(req.authUser.id)) return fail(res, 403, 'Etkinliği silme iznin yok.')
  await mutateServer(server.id, next => { next.scheduledEvents = next.scheduledEvents.filter(item => item.id !== event.id) }, req.authUser, 'Etkinlik silindi')
  notifyServer(server, 'scheduled-event:delete', { serverId: String(server.id), event: eventView(event) })
  res.status(204).end()
}
export async function setEventInterest(req, res, interested) {
  const server = member(req, res)
  if (!server) return
  const event = (server.scheduledEvents || []).find(item => item.id === req.params.eventId)
  if (!event) return fail(res, 404, 'Etkinlik bulunamadı.')
  let updated
  await mutateServer(server.id, next => {
    const target = next.scheduledEvents.find(item => item.id === event.id)
    const ids = new Set(target.interestedUserIds || [])
    if (interested) ids.add(String(req.authUser.id)); else ids.delete(String(req.authUser.id))
    target.interestedUserIds = [...ids]
    updated = target
  })
  notifyServer(server, interested ? 'scheduled-event:user-add' : 'scheduled-event:user-remove', { serverId: String(server.id), eventId: event.id, userId: String(req.authUser.id) })
  res.json({ event: eventView(updated, req.authUser.id) })
}

// ================================================================ Emoji ve çıkartma yönetimi
const EXPRESSION_LIMITS = { emojis: 100, stickers: 30 }
function cleanImage(value, maxBytes) {
  if (httpsUrl(value)) return value
  const match = typeof value === 'string' ? /^data:(image\/(png|gif|webp|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(value) : null
  if (!match || Math.floor(match[3].length * 3 / 4) > maxBytes) return null
  return value
}
export function listExpressions(kind) {
  return (req, res) => {
    const server = member(req, res)
    if (server) res.json({ [kind]: (server[kind] || []).map(({ id, name, type, data, createdAt, createdBy }) => ({ id, name, type, image: data, createdAt, createdBy: createdBy || null })) })
  }
}
export function createExpression(kind) {
  return async (req, res) => {
    const server = member(req, res)
    if (!server) return
    if (!has(server, req.authUser.id, 'manageExpressions', 'manageServer')) return fail(res, 403, 'İfade eklemek için ifadeleri yönetme izni gerekir.')
    const name = kind === 'emojis' ? String(req.body?.name || '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 32) : text(req.body?.name, 30)
    if (name.length < 2) return fail(res, 400, kind === 'emojis' ? 'Emoji adı 2–32 harf, rakam veya _ olmalı.' : 'Çıkartma adı 2–30 karakter olmalı.')
    const image = cleanImage(req.body?.image, kind === 'emojis' ? 256 * 1024 : 512 * 1024)
    if (!image) return fail(res, 400, `image: https adresi veya PNG/GIF/WEBP/JPEG data URL olmalı (en çok ${kind === 'emojis' ? '256' : '512'} KB).`)
    if ((server[kind] || []).length >= EXPRESSION_LIMITS[kind]) return fail(res, 400, `Bir sunucuda en çok ${EXPRESSION_LIMITS[kind]} ${kind === 'emojis' ? 'emoji' : 'çıkartma'} olabilir.`)
    const item = { id: randomUUID(), name, type: /^data:([^;]+)/.exec(image)?.[1] || 'image/png', data: image, createdAt: Date.now(), createdBy: String(req.authUser.id) }
    await mutateServer(server.id, next => { next[kind] = [...(next[kind] || []), item] }, req.authUser, `${name} ${kind === 'emojis' ? 'emojisi' : 'çıkartması'} eklendi`)
    notifyServer(server, `${kind === 'emojis' ? 'emoji' : 'sticker'}:create`, { serverId: String(server.id), [kind === 'emojis' ? 'emoji' : 'sticker']: { id: item.id, name, image } })
    res.status(201).json({ [kind === 'emojis' ? 'emoji' : 'sticker']: { id: item.id, name, type: item.type, image } })
  }
}
export function updateExpression(kind) {
  return async (req, res) => {
    const server = member(req, res)
    if (!server) return
    if (!has(server, req.authUser.id, 'manageExpressions', 'manageServer')) return fail(res, 403, 'İfadeleri yönetme iznin yok.')
    if (!(server[kind] || []).some(item => item.id === req.params.itemId)) return fail(res, 404, 'Bulunamadı.')
    let updated
    await mutateServer(server.id, next => { const target = next[kind].find(item => item.id === req.params.itemId); const name = text(req.body?.name, 32); if (name.length >= 2) target.name = kind === 'emojis' ? name.replace(/[^\p{L}\p{N}_]/gu, '') : name; updated = target }, req.authUser, 'İfade güncellendi')
    res.json({ [kind === 'emojis' ? 'emoji' : 'sticker']: { id: updated.id, name: updated.name, type: updated.type, image: updated.data } })
  }
}
export function deleteExpression(kind) {
  return async (req, res) => {
    const server = member(req, res)
    if (!server) return
    if (!has(server, req.authUser.id, 'manageExpressions', 'manageServer')) return fail(res, 403, 'İfadeleri yönetme iznin yok.')
    if (!(server[kind] || []).some(item => item.id === req.params.itemId)) return fail(res, 404, 'Bulunamadı.')
    await mutateServer(server.id, next => { next[kind] = next[kind].filter(item => item.id !== req.params.itemId) }, req.authUser, 'İfade silindi')
    notifyServer(server, `${kind === 'emojis' ? 'emoji' : 'sticker'}:delete`, { serverId: String(server.id), id: req.params.itemId })
    res.status(204).end()
  }
}

// ================================================================ Uygulama ayarları (portal)
// Etkileşim adresi, OAuth2 yönlendirmeleri ve gizli anahtar, mağaza ürünleri, gömülü etkinlik adresi
const ownedApp = (req, res) => {
  const bot = getBotRecord(req.params.botId)
  if (!bot || bot.botOwnerId !== req.authUser.id) { fail(res, 404, 'Uygulama bulunamadı.'); return null }
  return bot
}
function ensureSigningKey(bot) {
  if (bot.botSigningPrivateKey) return
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  bot.botSigningPrivateKey = privateKey.export({ format: 'pem', type: 'pkcs8' })
  bot.botPublicKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex')
}
const appSettingsView = bot => ({
  interactionsUrl: bot.botInteractionsUrl || '', publicKey: bot.botPublicKey || '',
  redirectUris: bot.botRedirectUris || [], hasClientSecret: Boolean(bot.botClientSecretHash),
  activityUrl: bot.botActivityUrl || '', skus: bot.botSkus || [],
  messageContentIntent: bot.botMessageContent !== false,
  // Kullanıcı hesabına kurulum ve davet bağlantısının varsayılan izinleri
  userInstall: bot.botIntegrationTypes?.user === true,
  installPermissions: bot.botInstallParams?.permissions || [],
})
export function getAppSettings(req, res) {
  const bot = ownedApp(req, res)
  if (!bot) return
  if (!bot.botPublicKey) { ensureSigningKey(bot); void saveAccounts() }
  res.json({ settings: appSettingsView(bot) })
}

// Etkileşim adresi: herkese açık https adresi olmalı. Sunucunun iç ağına (localhost, 10.x, 192.168.x …)
// istek attırılamasın diye özel adresler reddedilir. Yalnızca otomatik testlerde yerel http kabul edilir.
function publicEndpoint(value) {
  let url
  try { url = new URL(String(value)) } catch { return null }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const local = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd)/i.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith('.local') || host.endsWith('.internal')
  if (process.env.NODE_ENV === 'test' && url.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(host)) return url.toString()
  if (url.protocol !== 'https:' || local || value.length > 600) return null
  return url.toString()
}

// İmzalı HTTP isteği (etkileşim adresi): X-Signature-Ed25519 = imza(zaman + gövde)
export function signedBody(bot, payload) {
  ensureSigningKey(bot)
  const body = JSON.stringify(payload)
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = sign(null, Buffer.from(timestamp + body), bot.botSigningPrivateKey).toString('hex')
  return { body, headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': timestamp, 'User-Agent': 'DuckieBot (https://duckie.com.tr, 1)' } }
}
export async function postInteraction(bot, payload, timeout = 3000) {
  const request = signedBody(bot, payload)
  const response = await fetch(bot.botInteractionsUrl, { method: 'POST', headers: request.headers, body: request.body, signal: AbortSignal.timeout(timeout) })
  if (!response.ok) throw new Error(`Etkileşim adresi ${response.status} döndü.`)
  return response.json().catch(() => { throw new Error('Etkileşim adresi geçerli JSON döndürmedi.') })
}

export async function updateAppSettings(req, res) {
  const bot = ownedApp(req, res)
  if (!bot) return
  ensureSigningKey(bot)
  const body = req.body || {}
  if (body.userInstall !== undefined) bot.botIntegrationTypes = { server: true, user: Boolean(body.userInstall) }
  if (body.installPermissions !== undefined) bot.botInstallParams = { scopes: ['bot', 'applications.commands'], permissions: (Array.isArray(body.installPermissions) ? body.installPermissions : []).map(String).filter(permission => /^[a-zA-Z]{3,40}$/.test(permission)).slice(0, 60) }
  if (body.interactionsUrl !== undefined) {
    const url = body.interactionsUrl ? publicEndpoint(body.interactionsUrl) : ''
    if (body.interactionsUrl && !url) return fail(res, 400, 'Etkileşim adresi herkese açık bir https:// adresi olmalı (yerel ağ adresleri kabul edilmez).')
    if (url) {
      // Doğrulama: adres imzalı bir "ping" almalı ve { "type": "pong" } dönmeli
      try {
        const previous = bot.botInteractionsUrl
        bot.botInteractionsUrl = url
        const reply = await postInteraction(bot, { type: 'ping', applicationId: bot.id }, 5000)
        if (reply?.type !== 'pong') { bot.botInteractionsUrl = previous; return fail(res, 400, 'Adres ping isteğine { "type": "pong" } ile yanıt vermedi.', 'INTERACTIONS_URL_INVALID') }
      } catch (error) { bot.botInteractionsUrl = ''; return fail(res, 400, `Etkileşim adresi doğrulanamadı: ${error.message}`, 'INTERACTIONS_URL_INVALID') }
    } else bot.botInteractionsUrl = ''
  }
  if (body.redirectUris !== undefined) {
    const uris = (Array.isArray(body.redirectUris) ? body.redirectUris : []).map(String).map(item => item.trim()).filter(Boolean)
    if (uris.length > 10 || uris.some(uri => !/^(https:\/\/|http:\/\/localhost(:\d+)?\/|http:\/\/127\.0\.0\.1(:\d+)?\/)[^\s"'<>]{0,500}$/.test(uri))) return fail(res, 400, 'En çok 10 yönlendirme adresi; https:// (yerel geliştirmede http://localhost) olmalı.')
    bot.botRedirectUris = [...new Set(uris)]
  }
  if (body.activityUrl !== undefined) {
    const url = body.activityUrl ? httpsUrl(body.activityUrl) : ''
    if (body.activityUrl && !url) return fail(res, 400, 'Etkinlik adresi https:// ile başlamalı.')
    bot.botActivityUrl = url
  }
  if (body.messageContentIntent !== undefined) bot.botMessageContent = Boolean(body.messageContentIntent)
  if (body.skus !== undefined) {
    const list = Array.isArray(body.skus) ? body.skus.slice(0, 50) : []
    try {
      bot.botSkus = list.map((sku, index) => {
        const name = text(sku?.name, 60)
        if (!name) throw new Error(`skus[${index}].name zorunlu.`)
        const type = ['durable', 'consumable', 'subscription'].includes(sku.type) ? sku.type : 'durable'
        const price = Math.floor(Number(sku.price))
        if (!Number.isFinite(price) || price < 1 || price > 1_000_000) throw new Error(`skus[${index}].price 1–1.000.000 DuckCoin olmalı.`)
        return { id: /^[\w-]{3,40}$/.test(String(sku.id || '')) ? String(sku.id) : randomUUID(), name, description: text(sku.description, 200), type, price, periodDays: type === 'subscription' ? Math.max(1, Math.min(365, Math.floor(Number(sku.periodDays) || 30))) : null }
      })
    } catch (error) { return fail(res, 400, error.message) }
  }
  await saveAccounts()
  res.json({ settings: appSettingsView(bot) })
}

// OAuth2 gizli anahtarı yalnızca üretildiğinde bir kez gösterilir
export async function resetClientSecret(req, res) {
  const bot = ownedApp(req, res)
  if (!bot) return
  const secret = randomBytes(32).toString('base64url')
  bot.botClientSecretHash = hash(secret)
  await saveAccounts()
  res.json({ clientSecret: secret })
}

// ================================================================ Kullanıcı OAuth2 (identify, email, guilds, connections)
export const USER_SCOPES = { 'guilds.join': 'Seni sunuculara katmak', 'guilds.members.read': 'Sunuculardaki üyelik bilgilerini (takma ad, roller) görmek', 'webhook.incoming': 'Seçtiğin bir kanala mesaj gönderebilen bir webhook oluşturmak', 'applications.commands': 'Komutlarını kullanabilmen için uygulamayı eklemek', 'role_connections.write': 'Bağlantılı roller için hesap bilgilerini güncellemek', identify: 'Kullanıcı adını, görünen adını ve avatarını görmek', email: 'E-posta adresini görmek', guilds: 'Üyesi olduğun sunucuları listelemek', connections: 'Bağlı oyun ve yayın hesaplarını görmek' }
const codes = new Map()
setInterval(() => { const now = Date.now(); for (const [key, item] of codes) if (item.expiresAt < now) codes.delete(key) }, 60_000).unref?.()

function parseScopes(value) {
  const scopes = [...new Set(String(value || '').split(/[\s+]+/).filter(Boolean))]
  return scopes
}

export function describeAuthorization(req, res) {
  const bot = getBotRecord(req.query.client_id)
  if (!bot) return fail(res, 404, 'Uygulama bulunamadı.')
  const scopes = parseScopes(req.query.scope)
  const unknown = scopes.filter(scope => scope !== 'bot' && !USER_SCOPES[scope])
  if (!scopes.length || unknown.length) return fail(res, 400, `Geçersiz kapsam: ${unknown.join(', ') || '(boş)'}`)
  const userScopes = scopes.filter(scope => scope !== 'bot')
  // bot ve applications.commands yönlendirme adresi gerektirmez (yalnızca sunucuya kurulum)
  const needsRedirect = userScopes.some(scope => scope !== 'applications.commands')
  if (needsRedirect && !(bot.botRedirectUris || []).includes(String(req.query.redirect_uri || ''))) return fail(res, 400, 'redirect_uri bu uygulamanın kayıtlı yönlendirme adreslerinden biri değil.', 'INVALID_REDIRECT_URI')
  const requestedPermissions = String(req.query.permissions || '').split(/[\s,+]+/).filter(Boolean)
  res.json({ application: { id: bot.id, name: bot.displayName, avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2', description: bot.bio || '' }, scopes: userScopes.map(scope => ({ scope, description: USER_SCOPES[scope] })), bot: scopes.includes('bot'), permissions: requestedPermissions.length ? requestedPermissions : bot.botInstallParams?.permissions || [], needsWebhookChannel: scopes.includes('webhook.incoming') })
}

export async function approveAuthorization(req, res) {
  const bot = getBotRecord(req.body?.clientId)
  if (!bot) return fail(res, 404, 'Uygulama bulunamadı.')
  const scopes = parseScopes(req.body?.scope).filter(scope => USER_SCOPES[scope])
  const redirectUri = String(req.body?.redirectUri || '')
  if (!scopes.length) return fail(res, 400, 'Kapsam gerekli.')
  if (!(bot.botRedirectUris || []).includes(redirectUri)) return fail(res, 400, 'redirect_uri kayıtlı değil.', 'INVALID_REDIRECT_URI')
  let webhook = null
  if (scopes.includes('webhook.incoming')) {
    const server = getSharedServerForMember(String(req.body?.webhook?.serverId || ''), req.authUser.id)
    const channel = server?.channels?.find(item => String(item.id) === String(req.body?.webhook?.channelId || '') && item.type === 'text')
    if (!channel) return fail(res, 400, 'webhook.incoming için bir sunucu ve metin kanalı seç.', 'WEBHOOK_CHANNEL_REQUIRED')
    if (!has(server, req.authUser.id, 'manageWebhooks', 'manageServer')) return fail(res, 403, 'Bu sunucuda webhook oluşturma iznin yok.', 'MISSING_PERMISSIONS')
    if ((server.webhooks || []).length >= 15) return fail(res, 400, 'Bir sunucuda en çok 15 webhook olabilir.')
    const token = randomBytes(32).toString('base64url')
    const record = { id: randomUUID(), name: bot.displayName, channelId: String(channel.id), avatar: null, tokenHash: hash(token), createdBy: String(req.authUser.id), createdAt: Date.now(), applicationId: bot.id }
    await mutateServer(server.id, next => { next.webhooks = [...(next.webhooks || []), record] }, req.authUser, { action: `${bot.displayName} uygulaması için webhook oluşturuldu`, type: 'webhook_create', targetId: record.id, targetType: 'webhook' })
    webhook = { id: record.id, token, name: record.name, channelId: record.channelId, serverId: String(server.id), url: `${String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')}/api/webhooks/${record.id}/${token}` }
  }
  const code = randomBytes(24).toString('base64url')
  const challenge = typeof req.body?.codeChallenge === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(req.body.codeChallenge) ? req.body.codeChallenge : null
  codes.set(hash(code), { appId: bot.id, userId: String(req.authUser.id), scopes, redirectUri, challenge, webhook, expiresAt: Date.now() + 10 * 60 * 1000 })
  const target = new URL(redirectUri)
  target.searchParams.set('code', code)
  if (req.body?.state) target.searchParams.set('state', String(req.body.state).slice(0, 500))
  res.json({ redirect: target.toString() })
}

function clientCredentials(req) {
  const header = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]
  if (header) { const [id, secret] = Buffer.from(header, 'base64').toString().split(':'); return { id, secret } }
  return { id: req.body?.client_id, secret: req.body?.client_secret }
}
function issueAppTokens(user, appId, scopes) {
  const access = `dua_${randomBytes(32).toString('base64url')}`
  const refresh = `dur_${randomBytes(32).toString('base64url')}`
  user.appGrants = { ...(user.appGrants || {}), [appId]: { scopes, accessHash: hash(access), refreshHash: hash(refresh), expiresAt: Date.now() + 7 * 24 * 3600_000, createdAt: user.appGrants?.[appId]?.createdAt || Date.now() } }
  return { access_token: access, token_type: 'Bearer', expires_in: 7 * 24 * 3600, refresh_token: refresh, scope: scopes.join(' ') }
}

export async function exchangeAppToken(req, res) {
  const credentials = clientCredentials(req)
  const bot = getBotRecord(credentials.id)
  if (!bot?.botClientSecretHash || !credentials.secret || !sameHash(bot.botClientSecretHash, hash(credentials.secret))) return res.status(401).json({ error: 'invalid_client', error_description: 'İstemci kimliği veya gizli anahtar hatalı.' })
  const grant = String(req.body?.grant_type || '')
  if (grant === 'authorization_code') {
    const record = codes.get(hash(req.body?.code || ''))
    codes.delete(hash(req.body?.code || ''))
    if (!record || record.appId !== bot.id || record.expiresAt < Date.now() || record.redirectUri !== String(req.body?.redirect_uri || '')) return res.status(400).json({ error: 'invalid_grant', error_description: 'Kod geçersiz, süresi dolmuş veya redirect_uri eşleşmiyor.' })
    if (record.challenge && createHash('sha256').update(String(req.body?.code_verifier || '')).digest('base64url') !== record.challenge) return res.status(400).json({ error: 'invalid_grant', error_description: 'code_verifier hatalı.' })
    const user = getAccountRecord(record.userId)
    if (!user) return res.status(400).json({ error: 'invalid_grant' })
    const tokens = issueAppTokens(user, bot.id, record.scopes)
    await saveAccounts()
    emitToMember(bot.id, 'application:authorized', { userId: String(user.id), scopes: record.scopes, integrationType: 'user' })
    return res.json({ ...tokens, ...(record.webhook ? { webhook: record.webhook } : {}) })
  }
  // client_credentials: uygulama sahibinin hesabı adına kısa yollu anahtar (test ve sunucu-sunucu çağrıları)
  if (grant === 'client_credentials') {
    const owner = getAccountRecord(bot.botOwnerId)
    if (!owner) return res.status(400).json({ error: 'invalid_grant', error_description: 'Uygulama sahibi bulunamadı.' })
    const scopes = parseScopes(req.body?.scope || 'identify').filter(scope => ['identify', 'email', 'guilds', 'connections', 'applications.commands', 'role_connections.write'].includes(scope))
    if (!scopes.length) return res.status(400).json({ error: 'invalid_scope' })
    const { refresh_token: _unused, ...tokens } = issueAppTokens(owner, bot.id, scopes)
    await saveAccounts()
    return res.json(tokens)
  }
  if (grant === 'refresh_token') {
    const digest = hash(req.body?.refresh_token || '')
    const user = findGrantOwner(bot.id, grant => sameHash(grant.refreshHash, digest))
    if (!user) return res.status(400).json({ error: 'invalid_grant', error_description: 'Yenileme anahtarı geçersiz.' })
    const tokens = issueAppTokens(user, bot.id, user.appGrants[bot.id].scopes)
    await saveAccounts()
    return res.json(tokens)
  }
  res.status(400).json({ error: 'unsupported_grant_type' })
}

let userScanner = () => []
export function setUserScanner(scanner) { userScanner = scanner }
function findGrantOwner(appId, predicate) {
  return userScanner().find(user => user.appGrants?.[appId] && predicate(user.appGrants[appId])) || null
}

export async function revokeAppToken(req, res) {
  const credentials = clientCredentials(req)
  const bot = getBotRecord(credentials.id)
  if (!bot?.botClientSecretHash || !sameHash(bot.botClientSecretHash, hash(credentials.secret || ''))) return res.status(401).json({ error: 'invalid_client' })
  const digest = hash(req.body?.token || '')
  const user = findGrantOwner(bot.id, grant => sameHash(grant.accessHash, digest) || sameHash(grant.refreshHash, digest))
  if (user) { delete user.appGrants[bot.id]; await saveAccounts() }
  res.status(200).json({})
}

// Uygulama adına çağrılar: Authorization: Bearer dua_...
export function authenticateAppUser(req, res, next) {
  const token = /^Bearer\s+(dua_\S+)$/i.exec(req.headers.authorization || '')?.[1]
  const digest = token ? hash(token) : ''
  let found = null
  for (const user of token ? userScanner() : []) for (const [appId, grant] of Object.entries(user.appGrants || {})) if (sameHash(grant.accessHash, digest) && grant.expiresAt > Date.now()) found = { user, appId, scopes: grant.scopes }
  if (!found) return res.status(401).json({ message: 'Erişim anahtarı geçersiz veya süresi dolmuş.', code: 'INVALID_ACCESS_TOKEN' })
  req.appGrant = found
  next()
}
const needScope = (req, res, scope) => { if (req.appGrant.scopes.includes(scope)) return true; fail(res, 403, `Bu istek için "${scope}" kapsamı gerekir.`, 'MISSING_SCOPE'); return false }
export function oauthMe(req, res) {
  if (!needScope(req, res, 'identify')) return
  const { user, scopes } = req.appGrant
  const profile = getPublicUserById(user.id)
  res.json({ id: user.id, username: user.username, displayName: user.displayName || user.username, avatar: profile?.avatar || null, ...(scopes.includes('email') ? { email: user.email, emailVerified: Boolean(user.emailVerified) } : {}) })
}
export function oauthGuilds(req, res) {
  if (!needScope(req, res, 'guilds')) return
  res.json({ guilds: getSharedServerIdsForMember(req.appGrant.user.id).map(id => getCanonicalServer(id)).filter(Boolean).map(server => ({ id: String(server.id), name: server.name, icon: server.icon || null, owner: String(server.ownerId) === String(req.appGrant.user.id), permissions: [...serverPermissionsFor(server, req.appGrant.user.id)] })) })
}
export function oauthConnections(req, res) {
  if (!needScope(req, res, 'connections')) return
  res.json({ connections: Object.entries(req.appGrant.user.connections || {}).filter(([, connection]) => connection.visible !== false).map(([provider, connection]) => ({ type: provider, id: connection.id || null, name: connection.name, verified: Boolean(connection.verified) })) })
}

// guilds.members.read: kullanıcının bir sunucudaki üyelik bilgisi
export function oauthGuildMember(req, res) {
  if (!needScope(req, res, 'guilds.members.read')) return
  const server = getSharedServerForMember(String(req.params.serverId || ''), req.appGrant.user.id)
  const member = server?.members?.find(item => String(item.id) === String(req.appGrant.user.id))
  if (!member) return fail(res, 404, 'Bu sunucunun üyesi değilsin.', 'UNKNOWN_MEMBER')
  res.json({ member: { userId: String(member.id), nickname: member.serverNickname || null, roleIds: (member.roleIds || []).map(String), joinedAt: member.joinedAt ? new Date(member.joinedAt).toISOString() : null, timeoutUntil: Number(member.timeoutUntil) > Date.now() ? new Date(Number(member.timeoutUntil)).toISOString() : null } })
}
// role_connections.write: bağlantılı roller için kullanıcının bu uygulamadaki verisi
export function getRoleConnection(req, res) {
  if (!needScope(req, res, 'role_connections.write')) return
  res.json(req.appGrant.user.roleConnections?.[req.appGrant.appId] || { platformName: null, platformUsername: null, metadata: {} })
}
export async function putRoleConnection(req, res) {
  if (!needScope(req, res, 'role_connections.write')) return
  const definitions = getBotRecord(req.appGrant.appId)?.botRoleMetadata || []
  const metadata = {}
  for (const [key, value] of Object.entries(req.body?.metadata || {})) {
    const definition = definitions.find(item => item.key === key)
    if (!definition) return fail(res, 400, `Tanımsız ölçüt: ${key}. Önce uygulamanın role-connections/metadata listesine ekle.`)
    metadata[key] = definition.type.startsWith('datetime') ? new Date(value).toISOString() : String(Number(value))
  }
  const record = { platformName: text(req.body?.platformName, 50) || null, platformUsername: text(req.body?.platformUsername, 100) || null, metadata, updatedAt: new Date().toISOString() }
  req.appGrant.user.roleConnections = { ...(req.appGrant.user.roleConnections || {}), [req.appGrant.appId]: record }
  await saveAccounts()
  res.json(record)
}

// Kullanıcının yetki verdiği uygulamalar (Gizlilik ve Güvenlik sekmesinde)
export function listAuthorizedApps(req, res) {
  res.json({ apps: Object.entries(req.authUser.appGrants || {}).map(([appId, grant]) => { const bot = getBotRecord(appId); return bot ? { id: appId, name: bot.displayName, avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2', scopes: grant.scopes, createdAt: grant.createdAt } : null }).filter(Boolean) })
}
export async function revokeAuthorizedApp(req, res) {
  if (req.authUser.appGrants?.[req.params.appId]) { delete req.authUser.appGrants[req.params.appId]; await saveAccounts() }
  res.status(204).end()
}

// ================================================================ Uygulama mağazası (DuckCoin)
const entitlementActive = item => !item.consumed && !item.canceledAt && (!item.endsAt || Date.parse(item.endsAt) > Date.now())
// Abonelik süresi dolduysa ve otomatik yenileme açıksa, yeterli DuckCoin varsa yenilenir
function renewSubscriptions(user) {
  let changed = false
  for (const item of user.entitlements || []) {
    if (item.type !== 'subscription' || item.canceledAt || !item.endsAt || Date.parse(item.endsAt) > Date.now() || item.renewFailed) continue
    const bot = getBotRecord(item.appId)
    const sku = bot?.botSkus?.find(entry => entry.id === item.skuId)
    if (!sku) { item.renewFailed = true; changed = true; continue }
    const payment = spendCoins(user.id, sku.price)
    if (!payment.ok) { item.renewFailed = true; changed = true; continue }
    credit(bot.botOwnerId, sku.price, 'app-sale')
    item.endsAt = new Date(Date.parse(item.endsAt) + sku.periodDays * 86400_000).toISOString()
    changed = true
    emitToMember(bot.id, 'entitlement:update', entitlementView(item))
  }
  if (changed) void saveAccounts()
}
const entitlementView = item => ({ id: item.id, skuId: item.skuId, applicationId: item.appId, userId: item.userId, type: item.type, startsAt: item.startsAt, endsAt: item.endsAt || null, consumed: Boolean(item.consumed), canceledAt: item.canceledAt || null, active: entitlementActive(item), ...(item.test ? { test: true } : {}) })

export function getAppStore(req, res) {
  const bot = getBotRecord(req.params.appId)
  if (!bot) return fail(res, 404, 'Uygulama bulunamadı.')
  renewSubscriptions(req.authUser)
  const mine = (req.authUser.entitlements || []).filter(item => item.appId === bot.id)
  res.json({ application: { id: bot.id, name: bot.displayName, avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2' }, skus: bot.botSkus || [], entitlements: mine.map(entitlementView) })
}
export async function purchaseSku(req, res) {
  const bot = getBotRecord(req.params.appId)
  const sku = bot?.botSkus?.find(item => item.id === req.params.skuId)
  if (!sku) return fail(res, 404, 'Ürün bulunamadı.')
  if (bot.botOwnerId === req.authUser.id) return fail(res, 400, 'Kendi uygulamandan satın alamazsın.')
  const owned = (req.authUser.entitlements || []).find(item => item.appId === bot.id && item.skuId === sku.id && entitlementActive(item))
  if (owned && sku.type !== 'consumable') return fail(res, 409, 'Bu ürüne zaten sahipsin.')
  const payment = spendCoins(req.authUser.id, sku.price)
  if (!payment.ok) return fail(res, 402, `Bu ürün için ${payment.missing} DuckCoin daha gerekiyor.`, 'INSUFFICIENT_COINS')
  credit(bot.botOwnerId, sku.price, 'app-sale')
  const entitlement = { id: randomUUID(), appId: bot.id, skuId: sku.id, userId: String(req.authUser.id), type: sku.type, startsAt: new Date().toISOString(), endsAt: sku.type === 'subscription' ? new Date(Date.now() + sku.periodDays * 86400_000).toISOString() : null, price: sku.price }
  req.authUser.entitlements = [...(req.authUser.entitlements || []), entitlement]
  await saveAccounts()
  emitToMember(bot.id, 'entitlement:create', entitlementView(entitlement))
  res.status(201).json({ entitlement: entitlementView(entitlement), coins: payment.coins })
}
export async function cancelSubscription(req, res) {
  const item = (req.authUser.entitlements || []).find(entry => entry.id === req.params.entitlementId && entry.type === 'subscription')
  if (!item) return fail(res, 404, 'Abonelik bulunamadı.')
  item.canceledAt = new Date().toISOString()
  await saveAccounts()
  emitToMember(item.appId, 'entitlement:update', entitlementView(item))
  res.json({ entitlement: entitlementView(item) })
}
// Bot tarafı: ürünler (SKU) ve test hakları
export function listSkus(req, res) {
  res.json({ skus: (req.authUser.botSkus || []).map(sku => ({ ...sku, applicationId: req.authUser.id })) })
}
export function getEntitlement(req, res) {
  for (const user of userScanner()) {
    const item = (user.entitlements || []).find(entry => entry.id === req.params.entitlementId && entry.appId === req.authUser.id)
    if (item) return res.json({ entitlement: entitlementView(item) })
  }
  fail(res, 404, 'Hak bulunamadı.', 'UNKNOWN_ENTITLEMENT')
}
// Test hakkı: ödeme alınmaz, "test: true" işaretlidir. Yalnızca bu uygulamanın ürünleri için.
export async function createTestEntitlement(req, res) {
  const sku = (req.authUser.botSkus || []).find(item => item.id === String(req.body?.skuId || ''))
  if (!sku) return fail(res, 404, 'Ürün bulunamadı.', 'UNKNOWN_SKU')
  const user = getAccountRecord(String(req.body?.ownerId || ''))
  if (!user || (req.body?.ownerType && req.body.ownerType !== 'user')) return fail(res, 400, 'ownerId bir kullanıcı kimliği olmalı (ownerType: "user").')
  const entitlement = { id: randomUUID(), appId: req.authUser.id, skuId: sku.id, userId: String(user.id), type: sku.type, startsAt: new Date().toISOString(), endsAt: sku.type === 'subscription' ? new Date(Date.now() + sku.periodDays * 86400_000).toISOString() : null, price: 0, test: true }
  user.entitlements = [...(user.entitlements || []), entitlement]
  await saveAccounts()
  emitToMember(req.authUser.id, 'entitlement:create', { ...entitlementView(entitlement), test: true })
  res.status(201).json({ entitlement: { ...entitlementView(entitlement), test: true } })
}
export async function deleteTestEntitlement(req, res) {
  for (const user of userScanner()) {
    const item = (user.entitlements || []).find(entry => entry.id === req.params.entitlementId && entry.appId === req.authUser.id)
    if (!item) continue
    if (!item.test) return fail(res, 400, 'Yalnızca test hakları silinebilir.')
    user.entitlements = user.entitlements.filter(entry => entry !== item)
    await saveAccounts()
    emitToMember(req.authUser.id, 'entitlement:delete', entitlementView(item))
    return res.status(204).end()
  }
  fail(res, 404, 'Hak bulunamadı.', 'UNKNOWN_ENTITLEMENT')
}

// Bot tarafı: kullanıcının haklarını sorgula ve tüketilebilir ürünü kullanıldı say
export function listEntitlements(req, res) {
  const users = req.query.userId ? [getAccountRecord(req.query.userId)].filter(Boolean) : userScanner()
  const items = users.flatMap(user => { renewSubscriptions(user); return (user.entitlements || []).filter(item => item.appId === req.authUser.id) })
  res.json({ entitlements: items.filter(item => req.query.activeOnly === 'false' || entitlementActive(item)).slice(-500).map(entitlementView) })
}
export async function consumeEntitlement(req, res) {
  for (const user of userScanner()) {
    const item = (user.entitlements || []).find(entry => entry.id === req.params.entitlementId && entry.appId === req.authUser.id)
    if (!item) continue
    if (item.type !== 'consumable') return fail(res, 400, 'Yalnızca tüketilebilir ürünler kullanılmış sayılabilir.')
    if (item.consumed) return fail(res, 409, 'Zaten kullanılmış.')
    item.consumed = true
    await saveAccounts()
    emitToMember(req.authUser.id, 'entitlement:update', entitlementView(item))
    return res.json({ entitlement: entitlementView(item) })
  }
  fail(res, 404, 'Hak bulunamadı.')
}
export function activeEntitlementsFor(userId, appId) {
  const user = getAccountRecord(userId)
  if (!user) return []
  renewSubscriptions(user)
  return (user.entitlements || []).filter(item => item.appId === appId && entitlementActive(item)).map(entitlementView)
}

// ================================================================ Gömülü etkinlikler (ses kanalında uygulama)
const activities = new Map() // `${serverId}:${channelId}` -> { applicationId, url, instanceId, startedBy, startedAt }
let voiceMembersOf = () => []
export function setVoiceMemberLookup(lookup) { voiceMembersOf = lookup }
const activityView = (activity, bot) => activity && ({ ...activity, application: bot ? { id: bot.id, name: bot.displayName, avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2' } : null })

export function listActivityApps(req, res) {
  const server = member(req, res)
  if (!server) return
  const apps = (server.members || []).filter(item => item.isBot).map(item => getBotRecord(item.id)).filter(bot => bot?.botActivityUrl)
  const current = activities.get(`${server.id}:${req.params.channelId}`)
  res.json({ applications: apps.map(bot => ({ id: bot.id, name: bot.displayName, description: bot.bio || '', avatar: bot.avatar || null, avatarColor: bot.avatarColor || '#5865f2' })), activity: activityView(current, current && getBotRecord(current.applicationId)) })
}
function broadcastActivity(serverId, channelId, activity) {
  const payload = { serverId: String(serverId), channelId: String(channelId), activity }
  for (const userId of voiceMembersOf(serverId, channelId)) emitToMember(userId, 'voice:activity', payload)
}
export async function startActivity(req, res) {
  const server = member(req, res)
  if (!server) return
  const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'voice')
  if (!channel) return fail(res, 404, 'Ses kanalı bulunamadı.')
  if (!voiceMembersOf(server.id, channel.id).includes(String(req.authUser.id))) return fail(res, 403, 'Etkinlik başlatmak için bu ses kanalında olmalısın.')
  const bot = getBotRecord(req.body?.applicationId)
  if (!bot?.botActivityUrl || !server.members?.some(item => String(item.id) === bot.id)) return fail(res, 404, 'Bu sunucuda böyle bir etkinlik uygulaması yok.')
  const activity = { applicationId: bot.id, url: bot.botActivityUrl, instanceId: randomUUID(), startedBy: String(req.authUser.id), startedAt: Date.now() }
  activities.set(`${server.id}:${channel.id}`, activity)
  broadcastActivity(server.id, channel.id, activityView(activity, bot))
  emitToMember(bot.id, 'activity:start', { serverId: String(server.id), channelId: String(channel.id), instanceId: activity.instanceId, startedBy: activity.startedBy })
  res.status(201).json({ activity: activityView(activity, bot) })
}
export async function stopActivity(req, res) {
  const key = `${req.params.serverId}:${req.params.channelId}`
  const activity = activities.get(key)
  if (!activity) return res.status(204).end()
  const server = getCanonicalServer(String(req.params.serverId))
  if (activity.startedBy !== String(req.authUser.id) && !(server && has(server, req.authUser.id, 'moveMembers', 'manageChannels', 'manageServer'))) return fail(res, 403, 'Etkinliği yalnızca başlatan kişi veya yönetici bitirebilir.')
  activities.delete(key)
  broadcastActivity(req.params.serverId, req.params.channelId, null)
  emitToMember(activity.applicationId, 'activity:end', { serverId: String(req.params.serverId), channelId: String(req.params.channelId), instanceId: activity.instanceId })
  res.status(204).end()
}
export async function launchActivityFor(server, bot, userId) {
  const error = (status, message) => Object.assign(new Error(message), { status })
  if (!bot?.botActivityUrl) throw error(400, 'Uygulamanın etkinlik adresi yok. Portalda "Gömülü etkinlik" adresini ayarla.')
  const channel = (server.channels || []).find(item => item.type === 'voice' && voiceMembersOf(server.id, item.id).includes(String(userId)))
  if (!channel) throw error(400, 'Etkinlik başlatmak için kullanıcı bu sunucuda bir ses kanalında olmalı.')
  const activity = { applicationId: bot.id, url: bot.botActivityUrl, instanceId: randomUUID(), startedBy: String(userId), startedAt: Date.now() }
  activities.set(`${server.id}:${channel.id}`, activity)
  broadcastActivity(server.id, channel.id, activityView(activity, bot))
  emitToMember(bot.id, 'activity:start', { serverId: String(server.id), channelId: String(channel.id), instanceId: activity.instanceId, startedBy: activity.startedBy })
  return activityView(activity, bot)
}

// Etkinlik katılımcıları (SDK getParticipants): ses kanalındaki kişiler
export function listActivityParticipants(req, res) {
  const server = member(req, res)
  if (!server) return
  const channelId = String(req.params.channelId)
  const ids = voiceMembersOf(server.id, channelId)
  if (!ids.includes(String(req.authUser.id))) return fail(res, 403, 'Bu ses kanalında değilsin.')
  const activity = activities.get(`${server.id}:${channelId}`) || null
  res.json({ instanceId: activity?.instanceId || null, participants: ids.map(id => { const profile = getPublicUserById(id); return { id, username: profile?.username || '', displayName: profile?.displayName || profile?.username || '', avatar: profile?.avatar || null, isBot: Boolean(profile?.isBot) } }) })
}
export const currentActivity = (serverId, channelId) => activities.get(`${serverId}:${channelId}`) || null
export const broadcastActivityEvent = (serverId, channelId, event, payload) => { for (const userId of voiceMembersOf(serverId, channelId)) emitToMember(userId, event, { serverId: String(serverId), channelId: String(channelId), ...payload }) }

// Gömülü uygulamanın kullanıcıyı tanıması için kısa ömürlü identify kodu (SDK "authorize" komutu)
export async function activityAuthorize(req, res) {
  const bot = getBotRecord(req.body?.applicationId)
  if (!bot) return fail(res, 404, 'Uygulama bulunamadı.')
  const code = randomBytes(24).toString('base64url')
  codes.set(hash(code), { appId: bot.id, userId: String(req.authUser.id), scopes: ['identify'], redirectUri: 'activity', challenge: null, expiresAt: Date.now() + 5 * 60 * 1000 })
  res.json({ code })
}
export const activityKey = (serverId, channelId) => `${serverId}:${channelId}`
export const clearActivityIfEmpty = (serverId, channelId) => { if (!voiceMembersOf(serverId, channelId).length) activities.delete(activityKey(serverId, channelId)) }
void getServerChannelPermissions
