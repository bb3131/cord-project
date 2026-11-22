import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { replaceFileAtomically } from './filePersistence.js'
import { platformApis } from './platformApis.js'
import { dataFile } from './dataStorage.js'
import { withCurrentArt } from './gameArt.js'
import { createRateLimiter } from './rateLimiter.js'

// Sunucu silme onayında authenticator kodu denemeleri (kullanıcı başına)
const allowDeleteAttempt = createRateLimiter()
const deleteAttemptBucket = {}

const storePath = process.env.DUCKIE_INVITES_FILE || dataFile('invites.json')
const deletedServersPath = dataFile('deleted-servers.json')
let invites = {}
let deletedServerIds = new Set()
try { invites = JSON.parse(readFileSync(storePath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
try { deletedServerIds = new Set(JSON.parse(readFileSync(deletedServersPath, 'utf8'))) } catch (error) { if (error.code !== 'ENOENT') throw error }

// Bir kerelik geçiş: eski sürümler @everyone rolünü "bağlan" izniyle ama "konuş" izni
// olmadan oluşturuyordu; sunucu sahibi dışındaki herkes seste duyuluyor ama konuşamıyordu.
// Bağlanabilen @everyone rolüne konuşma iznini ekle (yalnızca bir kez; sonradan bilinçli
// olarak kaldırılırsa dokunulmaz).
let speakMigrationChanged = false
for (const record of Object.values(invites)) {
  const server = record?.server
  if (!server || server.voiceSpeakMigrated) continue
  for (const role of Array.isArray(server.roles) ? server.roles : []) {
    if (role?.name !== '@everyone' || !Array.isArray(role.permissions)) continue
    if (role.permissions.includes('connect') && !role.permissions.includes('speak')) role.permissions = [...role.permissions, 'speak']
  }
  server.voiceSpeakMigrated = true
  speakMigrationChanged = true
}
let writeQueue = Promise.resolve()
const RESERVED_INVITE_CODES = new Set(['login', 'register', 'admin-panel', 'oauth', 'settings', 'join', 'friends', 'dm', 'servers', 'nitro', 'shop', 'quests', 'api', 'auth', 'users', 'admin', 'socket.io', 'v1', 'userinfo', 'assets'])
const normalizeCode = value => String(value || '').trim().normalize('NFC').toLocaleLowerCase('tr-TR')
const sameServerId = (left, right) => String(left ?? '') === String(right ?? '')
const officialVoiceCategoryName = 'Ses Kanalları'

const OFFICIAL_OWNER_ID = 'duckie-system'
// Resmi Duckie sunucusunun değişmez kuralları. Değişiklik yoksa aynı nesne döner.
// - Yalnızca metin kanalları vardır: ses kanalları ve "Ses Kanalları" kategorisi kaldırılır.
// - Sahibi yönetim panelidir (duckie-system); paneli kuran yönetici hesabı üye ya da sahip görünmez.
// - Rozet yönetim panelinden açıkça kaldırılmadıkça doğrulanmıştır.
// - @everyone mesaj yazabilir; kanal bazında "Herkes mesaj gönderebilsin" ve
//   "Yalnızca yöneticiler yazabilsin" ayarları bunu kanal kanal kapatır.
function normalizeOfficialServer(server) {
  const normalizeName = value => String(value || '').trim().toLocaleLowerCase('tr-TR')
  const canonicalName = normalizeName(officialVoiceCategoryName)
  const categories = Array.isArray(server.categories) ? server.categories : []
  const channels = Array.isArray(server.channels) ? server.channels : []
  const removedCategoryIds = new Set(categories.filter(category => String(category?.id || '') === `${server.id}-ses-kanallari` || normalizeName(category?.name) === canonicalName).map(category => String(category.id)))
  const previousOwnerId = String(server.ownerId || '')
  const next = {
    ...server,
    ownerId: OFFICIAL_OWNER_ID,
    verified: server.verified !== false,
    members: (server.members || []).filter(member => previousOwnerId === OFFICIAL_OWNER_ID || String(member.id) !== previousOwnerId),
    roles: (server.roles || []).map(role => role.name === '@everyone' ? { ...role, permissions: [...new Set([...(role.permissions || []), 'viewChannels', 'sendMessages', 'attachFiles'])] } : role),
    categories: categories.filter(category => !removedCategoryIds.has(String(category.id))),
    channels: channels.filter(channel => channel?.type !== 'voice').map(channel => removedCategoryIds.has(String(channel.categoryId || '')) ? { ...channel, categoryId: '' } : channel),
  }
  return JSON.stringify(next) === JSON.stringify(server) ? server : next
}

export function getAdminServers(req, res) {
  const activeIds = req.activeUserIds || new Set()
  const unique = new Map()
  for (const invite of Object.values(invites)) {
    const server = invite.server
    if (!server?.id) continue
    const id = String(server.id)
    const current = unique.get(id)
    if (!current || (invite.updatedAt || 0) > current.updatedAt) unique.set(id, { server, updatedAt: invite.updatedAt || 0 })
  }
  const servers = [...unique.values()].map(({ server, updatedAt }) => ({ id: String(server.id), name: server.name, isOfficial: Boolean(server.isOfficial), verified: Boolean(server.verified), ownerId: server.ownerId, memberCount: server.members?.length || 0, activeMemberCount: (server.members || []).filter(member => activeIds.has(member.id)).length, channelCount: server.channels?.length || 0, createdAt: server.createdAt || null, updatedAt, inviteCount: Object.values(invites).filter(invite => sameServerId(invite.serverId, server.id)).length })).sort((a, b) => b.updatedAt - a.updatedAt)
  res.json({ servers })
}

export async function updateAdminServerVerification(req, res) {
  const serverId = String(req.params.serverId || '')
  const matching = Object.values(invites).filter(invite => sameServerId(invite.serverId, serverId) && invite.server?.id)
  if (!matching.length) return res.status(404).json({ message: 'Sunucu bulunamadı.' })
  const verified = req.body?.verified
  if (typeof verified !== 'boolean') return res.status(400).json({ message: 'Doğrulanma durumu geçersiz.' })
  const updatedAt = Date.now()
  const previous = matching[0].server
  const canonical = { ...previous, verified }
  for (const invite of matching) {
    invite.server = { ...invite.server, verified }
    invite.updatedAt = updatedAt
  }
  await persist()
  // Üyelerin istemcisi sunucuyu yeniden çeker; rozet sunucu başlığında anında görünür
  notifyServerChange(serverId, canonical, [], previous)
  res.set('Cache-Control', 'no-store').json({ server: { id: serverId, name: canonical.name, verified } })
}

export async function getAdminOfficialServer(_req, res) {
  const latest = Object.values(invites)
    .filter(item => item.server?.isOfficial)
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0]
  if (!latest) return res.status(404).json({ message: 'Resmi Duckie sunucusu henüz oluşturulmadı.' })
  const server = normalizeOfficialServer(latest.server)
  if (server !== latest.server) {
    const updatedAt = Date.now()
    for (const invite of Object.values(invites).filter(item => sameServerId(item.serverId, server.id))) {
      invite.server = { ...server }
      invite.updatedAt = updatedAt
    }
    await persist()
  }
  res.set('Cache-Control', 'no-store').json({ server: {
    id: String(server.id), name: server.name, description: server.description || '', icon: server.icon || '', access: server.access || 'invite',
    settings: server.settings || {}, categories: server.categories || [], channels: server.channels || [],
  } })
}

export async function updateAdminOfficialServer(req, res) {
  const latest = Object.values(invites)
    .filter(item => item.server?.isOfficial)
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0]
  if (!latest) return res.status(404).json({ message: 'Resmi Duckie sunucusu henüz oluşturulmadı.' })
  const body = req.body || {}
  const current = latest.server
  const name = body.name === undefined ? current.name : String(body.name).trim().slice(0, 80)
  const description = body.description === undefined ? current.description || '' : String(body.description).trim().slice(0, 500)
  const icon = body.icon === undefined ? current.icon || null : (String(body.icon || '').trim().slice(0, 500) || null)
  const access = body.access === undefined ? current.access || 'invite' : body.access
  if (!name || !['invite', 'discoverable'].includes(access)) return res.status(400).json({ message: 'Sunucu adı veya katılım ayarı geçersiz.' })
  if (body.channels !== undefined && (!Array.isArray(body.channels) || body.channels.length > 50)) return res.status(400).json({ message: 'Kanal listesi geçersiz.' })
  if (body.categories !== undefined && (!Array.isArray(body.categories) || body.categories.length > 20)) return res.status(400).json({ message: 'Kategori listesi geçersiz.' })
  const channelInput = body.channels === undefined ? current.channels || [] : body.channels
  const categoryInput = body.categories === undefined ? current.categories || [] : body.categories
  if (!Array.isArray(channelInput) || channelInput.length > 50) return res.status(400).json({ message: 'Kanal listesi geçersiz.' })
  if (!Array.isArray(categoryInput) || categoryInput.length > 20) return res.status(400).json({ message: 'Kategori listesi geçersiz.' })
  const channels = []
  for (const [position, channel] of channelInput.entries()) {
    const id = String(channel?.id || '').slice(0, 120)
    const channelName = String(channel?.name || '').trim().slice(0, 80)
    const type = String(channel?.type || 'text')
    if (!id || !channelName || !['text', 'voice', 'suggestions', 'changelog', 'announcements'].includes(type)) return res.status(400).json({ message: 'Kanal adı veya türü geçersiz.' })
    const channelOverwrites = Array.isArray(channel?.overwrites) ? channel.overwrites : []
    if (channelOverwrites.length > 200) return res.status(400).json({ message: 'Kanal izin listesi çok uzun.' })
    const permissionNames = new Set(['viewChannels', 'sendMessages', 'manageChannels', 'manageRoles', 'manageMessages', 'connect', 'speak', 'manageServer', 'createInvites', 'attachFiles', 'administrator', 'mentionEveryone', 'addReactions', 'readMessageHistory', 'embedLinks', 'useApplicationCommands', 'manageWebhooks', 'pinMessages', 'video', 'muteMembers', 'deafenMembers', 'moveMembers', 'prioritySpeaker', 'createPolls', 'createPublicThreads', 'manageThreads'])
    const overwrites = []
    for (const overwrite of channelOverwrites) {
      const targetType = overwrite?.targetType === 'member' ? 'member' : overwrite?.targetType === 'role' ? 'role' : ''
      const targetId = String(overwrite?.targetId || '').slice(0, 120)
      if (!targetType || !targetId) return res.status(400).json({ message: 'Kanal izin hedefi geçersiz.' })
      const allow = Array.isArray(overwrite.allow) ? overwrite.allow : Array.isArray(overwrite.allowPermissions) ? overwrite.allowPermissions : []
      const deny = Array.isArray(overwrite.deny) ? overwrite.deny : Array.isArray(overwrite.denyPermissions) ? overwrite.denyPermissions : []
      if ([...allow, ...deny].some(permission => !permissionNames.has(permission))) return res.status(400).json({ message: 'Kanal izin adı geçersiz.' })
      overwrites.push({ targetType, targetId, allow: [...new Set(allow)], deny: [...new Set(deny)] })
    }
    channels.push({
      ...channel,
      id,
      name: channelName,
      type,
      position,
      everyoneCanView: channel.everyoneCanView !== false,
      everyoneCanSend: type === 'voice' ? false : channel.everyoneCanSend !== false,
      everyoneCanConnect: type === 'voice' ? channel.everyoneCanConnect !== false : undefined,
      readOnly: type === 'text' && Boolean(channel.readOnly) || type === 'announcements' || type === 'changelog',
      overwrites,
    })
  }
  const categories = []
  for (const [position, category] of categoryInput.entries()) {
    const id = String(category?.id || '').slice(0, 120)
    const categoryName = String(category?.name || '').trim().slice(0, 80)
    if (!id || !categoryName) return res.status(400).json({ message: 'Kategori adı geçersiz.' })
    categories.push({ id, name: categoryName, position })
  }
  const channelIds = new Set(channels.map(channel => channel.id))
  const categoryIds = new Set(categories.map(category => category.id))
  if (channelIds.size !== channels.length || categoryIds.size !== categories.length) return res.status(400).json({ message: 'Kanal ve kategori kimlikleri benzersiz olmalı.' })
  const systemChannelTypes = ['suggestions', 'changelog', 'announcements']
  for (const type of systemChannelTypes) {
    const oldSystemChannel = (current.channels || []).find(channel => channel.type === type)
    const kept = channels.filter(channel => channel.type === type)
    if (!oldSystemChannel || kept.length !== 1 || kept[0].id !== oldSystemChannel.id) return res.status(400).json({ message: 'Öneriler, yamalar ve duyurular sistem kanalları korunmalı.' })
  }
  for (const channel of channels) if (channel.categoryId && !categoryIds.has(String(channel.categoryId))) channel.categoryId = ''
  const incomingSettings = body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : {}
  const settings = {
    ...(current.settings || {}),
    showMemberList: incomingSettings.showMemberList === undefined ? current.settings?.showMemberList !== false : Boolean(incomingSettings.showMemberList),
    defaultNotifications: ['all', 'mentions'].includes(incomingSettings.defaultNotifications) ? incomingSettings.defaultNotifications : (current.settings?.defaultNotifications === 'all' ? 'all' : 'mentions'),
    discoverable: access === 'discoverable',
  }
  const updatedServer = normalizeOfficialServer({ ...current, name, description, icon, access, settings, channels, categories })
  const updatedAt = Date.now()
  for (const invite of Object.values(invites)) if (sameServerId(invite.serverId, current.id)) { invite.server = { ...updatedServer }; invite.updatedAt = updatedAt }
  await persist()
  // Üyelerin uygulaması yeni kanal yapısını hemen alır
  notifyServerChange(updatedServer.id, updatedServer, [], current)
  res.json({ server: { id: String(updatedServer.id), name, description, icon, access, settings, channels: updatedServer.channels, categories: updatedServer.categories } })
}

export function getDiscoverableServers(req, res) {
  const ids = [...new Set(Object.values(invites).map(invite => String(invite.serverId)))]
  const userId = String(req.authUser?.id || '')
  const discoverable = ids.map(id => getCanonicalServer(id)).filter(server => server && server.access === 'discoverable' && server.settings?.discoverable !== false)
  res.set('Cache-Control', 'no-store').json({ servers: discoverable.map(server => ({
    id: String(server.id), name: server.name, description: server.description || '', icon: server.icon || null, banner: server.banner || null,
    verified: Boolean(server.verified),
    letter: server.letter || (server.name || 'S').slice(0, 1).toLocaleUpperCase('tr-TR'),
    memberCount: server.members?.length || 0,
    onlineCount: (server.members || []).filter(member => req.activeUserIds?.has(String(member.id)) && member.status !== 'invisible').length,
    tag: server.tag?.enabled && server.tag.text ? { text: server.tag.text, icon: server.tag.icon, color: server.tag.color } : null,
    categories: server.discoverCategories || [],
    isMember: (server.members || []).some(member => String(member.id) === userId),
    access: server.access,
  })).sort((left, right) => Number(right.verified) - Number(left.verified) || right.onlineCount - left.onlineCount || right.memberCount - left.memberCount || left.name.localeCompare(right.name, 'tr')) })
}

export async function createAdminServer(req, res) {
  const current = Object.values(invites).find(item => item.server?.isOfficial)
  if (!current && invites.duckie) {
    return res.status(409).json({ message: 'duckie davet kodu başka bir sunucu tarafından kullanılıyor. Resmi sunucuyu kurmadan önce kod çakışmasını çöz.' })
  }
  if (current) {
    const server = normalizeOfficialServer({ ...current.server, isOfficial: true, name: 'Duckie', customInviteCode: 'duckie' })
    const everyoneId = server.roles?.find(role => role.name === '@everyone')?.id || `${server.id}-everyone`
    server.roles = [{ id: everyoneId, name: '@everyone', color: '#a7adb7', style: 'solid', permissions: ['viewChannels', 'sendMessages', 'attachFiles', 'connect', 'speak'], position: 0 }, ...(server.roles || []).filter(role => role.name !== '@everyone')]
    const existingChannels = Array.isArray(server.channels) ? server.channels : []
    const extraChannels = existingChannels.filter(channel => !['suggestions', 'changelog', 'announcements'].includes(channel.type))
    server.channels = [
      { id: `${server.id}-oneriler`, name: 'öneriler', type: 'suggestions', position: 0, topic: 'Önerilerini Duckie ekibine özel gönder.' },
      { id: `${server.id}-yamalar`, name: 'yamalar', type: 'changelog', position: 1, topic: 'Duckie güncellemeleri.' },
      { id: `${server.id}-duyurular`, name: 'duyurular', type: 'announcements', position: 2, topic: 'Duckie duyuruları.' },
      ...extraChannels.map((channel, index) => ({ ...channel, position: index + 3 })),
    ]
    for (const item of Object.values(invites).filter(entry => sameServerId(entry.serverId, server.id))) { item.server = { ...server }; item.updatedAt = Date.now() }
    invites.duckie = { code: 'duckie', serverId: String(server.id), server: { ...server, invites: [{ code: 'duckie', createdAt: Date.now(), expiresAt: null, maxUses: null, uses: 0, createdBy: 'Duckie' }] }, updatedAt: Date.now() }
    await persist()
    const publicOrigin = String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')
    return res.json({ server: clientServer(invites.duckie.server, 'duckie'), inviteCode: 'duckie', inviteUrl: `${publicOrigin}/duckie` })
  }
  const id = randomUUID()
  const code = 'duckie'
  const everyoneId = `${id}-everyone`
  const server = {
    id, ownerId: OFFICIAL_OWNER_ID, name: 'Duckie', description: 'Duckie resmi topluluk sunucusu', isOfficial: true, verified: true,
    letter: 'D', color: '#b78227', icon: null,
    createdAt: Date.now(), customInviteCode: code,
    channels: [
      { id: `${id}-oneriler`, name: 'öneriler', type: 'suggestions', position: 0, topic: 'Önerilerini Duckie ekibine özel gönder.' },
      { id: `${id}-yamalar`, name: 'yamalar', type: 'changelog', position: 1, topic: 'Duckie güncellemeleri.' },
      { id: `${id}-duyurular`, name: 'duyurular', type: 'announcements', position: 2, topic: 'Duckie duyuruları.' },
    ],
    categories: [],
    roles: [{ id: everyoneId, name: '@everyone', color: '#a7adb7', style: 'solid', permissions: ['viewChannels', 'sendMessages', 'attachFiles', 'connect', 'speak'], position: 0 }],
    members: [],
    invites: [{ code, createdAt: Date.now(), expiresAt: null, maxUses: null, uses: 0, createdBy: 'Duckie' }],
    settings: { showMemberList: true, defaultNotifications: 'mentions' },
  }
  invites[code] = { code, serverId: id, server, updatedAt: Date.now() }
  await persist()
  const publicOrigin = String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')
  res.status(201).json({ server: clientServer(server, code), inviteCode: code, inviteUrl: `${publicOrigin}/${code}` })
}

// Keep the official community available even before the first administrator
// opens the control panel. The invite store is the canonical source for both
// the server and its stable public invite code.
export async function ensureOfficialServer() {
  const current = Object.values(invites).find(item => item.server?.isOfficial)
  if (current) {
    const migratedServer = normalizeOfficialServer(current.server)
    if (migratedServer !== current.server) {
      const updatedAt = Date.now()
      for (const invite of Object.values(invites).filter(item => sameServerId(item.serverId, current.server.id))) {
        invite.server = { ...migratedServer }
        invite.updatedAt = updatedAt
      }
      await persist()
    }
    return migratedServer
  }
  if (invites.duckie) {
    console.error('[community] cannot create the official Duckie server: invite code "duckie" is already in use')
    return null
  }

  const id = randomUUID()
  const everyoneId = `${id}-everyone`
  const createdAt = Date.now()
  const server = {
    id,
    ownerId: 'duckie-system',
    name: 'Duckie',
    description: 'Duckie resmi topluluk sunucusu',
    isOfficial: true,
    access: 'discoverable',
    settings: { showMemberList: true, defaultNotifications: 'mentions', discoverable: true },
    letter: 'D',
    color: '#b78227',
    icon: '/assets/duckie-logo.png',
    createdAt,
    customInviteCode: 'duckie',
    channels: [
      { id: `${id}-oneriler`, name: 'öneriler', type: 'suggestions', position: 0, topic: 'Önerilerini Duckie ekibine özel gönder.' },
      { id: `${id}-yamalar`, name: 'yamalar', type: 'changelog', position: 1, topic: 'Duckie güncellemeleri.' },
      { id: `${id}-duyurular`, name: 'duyurular', type: 'announcements', position: 2, topic: 'Duckie duyuruları.' },
    ],
    categories: [],
    roles: [{ id: everyoneId, name: '@everyone', color: '#a7adb7', style: 'solid', permissions: ['viewChannels', 'sendMessages', 'attachFiles', 'connect', 'speak'], position: 0 }],
    members: [],
    invites: [{ code: 'duckie', createdAt, expiresAt: null, maxUses: null, uses: 0, createdBy: 'Duckie' }],
  }
  invites.duckie = { code: 'duckie', serverId: id, server, updatedAt: createdAt }
  await persist()
  console.info('[community] official Duckie server initialized')
  return server
}

function persist() {
  const snapshot = JSON.stringify(invites, null, 2)
  const write = writeQueue.then(() => replaceFileAtomically(storePath, snapshot, 'utf8'))
  writeQueue = write.catch(() => {})
  return write
}
if (speakMigrationChanged) persist()

function clearLegacyMusicData(value) {
  let changed = false
  if (Array.isArray(value)) return value.reduce((result, item) => clearLegacyMusicData(item) || result, false)
  if (!value || typeof value !== 'object') return false
  for (const key of Object.keys(value)) {
    if (key.toLowerCase().includes('spot' + 'ify')) {
      delete value[key]
      changed = true
    } else changed = clearLegacyMusicData(value[key]) || changed
  }
  if (value.activity && typeof value.activity === 'object' && ['spot' + 'ify', 'music'].includes(value.activity.type)) {
    value.activity = null
    changed = true
  }
  return changed
}

// Legacy cleanup is best-effort and must not hold the whole HTTP/Socket.IO
// server behind a mounted-filesystem write during module evaluation.
if (clearLegacyMusicData(invites)) {
  void persist().catch(error => console.error('[invites] legacy migration write failed:', error?.message || error))
}

async function persistDeletedServers() {
  await replaceFileAtomically(deletedServersPath, JSON.stringify([...deletedServerIds], null, 2), 'utf8')
}

export async function registerInvite(req, res) {
  const code = normalizeCode(req.body?.code)
  const incoming = req.body?.server
  if (!/^[\p{L}\p{N}-]{3,24}$/u.test(code) || RESERVED_INVITE_CODES.has(code) || code.startsWith('srv-') || !incoming?.id) {
    return res.status(400).json({ message: 'Davet kodu veya sunucu bilgisi geçersiz.' })
  }
  const serverId = String(incoming.id)
  if ([...deletedServerIds].some(id => sameServerId(id, serverId))) return res.status(410).json({ message: 'Bu sunucu kalıcı olarak silinmiş.' })
  const existing = invites[code]
  if (existing && !sameServerId(existing.serverId, serverId)) return res.status(409).json({ message: 'Bu davet kodu başka bir sunucuda kullanılıyor.' })
  let previous = getCanonicalServer(serverId)
  let server
  if (!previous) {
    // Eski sürümlerde yalnızca tarayıcıda oluşturulmuş sunucuyu bir kez içeri al.
    // Üyelik, yasaklar ve sahiplik istemciden kabul edilmez; yalnızca sahibi kalır.
    if (String(incoming.ownerId) !== String(req.authUser.id)) return res.status(403).json({ message: 'Sunucu bulunamadı.' })
    server = defaultServer(req.authUser, cleanText(incoming.name, 100) || 'Sunucu')
    server.id = serverId
    const everyoneId = (Array.isArray(incoming.roles) ? incoming.roles : []).find(role => role?.name === '@everyone')?.id || `${serverId}-everyone`
    try {
      server.roles = sanitizeRoles(Array.isArray(incoming.roles) && incoming.roles.length ? incoming.roles : [{ ...server.roles[0], id: everyoneId }], { roles: [] }, new Set(ALL_SERVER_PERMISSIONS), true)
      if (!server.roles.some(role => role.name === '@everyone')) server.roles.push({ id: everyoneId, name: '@everyone', color: '#9da3ae', style: 'solid', icon: '', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak'], position: server.roles.length })
      if (Array.isArray(incoming.channels) && incoming.channels.length) server.channels = sanitizeChannels(incoming.channels, { channels: [] })
      server.categories = Array.isArray(incoming.categories) ? sanitizeCategories(incoming.categories) : []
      for (const field of ['description', 'icon', 'banner', 'color', 'settings', 'tag', 'features']) if (incoming[field] !== undefined) server[field] = field === 'icon' || field === 'banner' ? cleanMedia(incoming[field]) : structuredClone(incoming[field])
    } catch (error) {
      if (error instanceof ServerApiError) return res.status(error.status).json({ message: error.message })
      throw error
    }
    const ownerRoleIds = (incoming.members || []).find(member => String(member.id) === String(req.authUser.id))?.roleIds || []
    const validRoles = new Set(server.roles.map(role => String(role.id)))
    const roleIds = ownerRoleIds.map(String).filter(id => validRoles.has(id))
    server.members = [memberFromUser(req.authUser, roleIds.length ? roleIds : [String(server.roles.find(role => role.name === '@everyone').id)])]
    server.createdAt = Number(incoming.createdAt) || Date.now()
  } else {
    const permissions = serverPermissionsFor(previous, req.authUser.id)
    if (!previous.members?.some(member => String(member.id) === String(req.authUser.id)) || !['createInvites', 'manageServer', 'administrator'].some(permission => permissions.has(permission))) {
      return res.status(403).json({ message: 'Bu sunucuda davet oluşturma yetkin yok.' })
    }
    server = structuredClone(previous)
  }
  const requested = (incoming.invites || []).find(invite => normalizeCode(invite?.code) === code) || {}
  const details = (server.invites || []).find(invite => invite.code === code)
  if (!details && server.customInviteCode !== code) {
    server.invites = [...(server.invites || []), {
      code,
      createdAt: Date.now(),
      createdBy: String(req.authUser.id),
      expiresAt: requested.expiresAt ? Number(requested.expiresAt) || null : null,
      maxUses: requested.maxUses ? Math.max(0, Number(requested.maxUses) || 0) || null : null,
      uses: 0,
    }]
  }
  if (normalizeCode(incoming.customInviteCode) === code && String(server.ownerId) === String(req.authUser.id)) server.customInviteCode = code
  invites[code] = { code, serverId, server: structuredClone(server), updatedAt: Date.now() }
  await writeCanonicalServer(server, previous)
  res.json({ ok: true })
}

function clientServer(server, code, activeUserIds = new Set(), profileForUser = null) {
  const memberPresence = (member, currentProfile) => {
    if (!activeUserIds.has(String(member.id))) return 'offline'
    const statusUntil = currentProfile?.statusUntil || member.statusUntil
    if (statusUntil && statusUntil <= Date.now()) return 'online'
    const status = currentProfile?.status || member.status
    // Invisible accounts remain connected but should be rendered in the offline roster.
    if (status === 'invisible') return 'offline'
    return ['online', 'idle', 'dnd'].includes(status) ? status : 'online'
  }
  const profileFields = [
    'username', 'displayName', 'avatar', 'avatarColor', 'avatarMediaKey', 'avatarMediaType', 'avatarDecoration',
    'banner', 'bannerColor', 'bannerMediaKey', 'bannerMediaType', 'bio', 'pronouns', 'customStatus',
    'profileTheme', 'nameStyle', 'nameEffect', 'nameColor', 'profileEffect', 'nameplate', 'status', 'statusUntil',
    'voice', 'activity', 'activitySharingEnabled', 'shareActivityWhenOnline',
  ]
  return {
    id: String(server.id), name: server.name, ownerId: String(server.ownerId || ''), description: server.description || '', verified: Boolean(server.verified), isOfficial: Boolean(server.isOfficial),
    letter: server.letter || (server.name || 'S').trim().slice(0, 1).toLocaleUpperCase('tr-TR'),
    color: server.color || '#087f73', icon: server.icon || null, iconColor: server.iconColor, banner: server.banner || null,
    channels: (server.channels || []).map(({ id, name, type, topic, position, categoryId, slowMode, visibility, readOnly, everyoneCanView, everyoneCanSend, everyoneCanConnect, overwrites, parentId, archived, threadOwnerId, starterMessageId }) => ({ id: String(id), name, type, topic, position, categoryId: categoryId ? String(categoryId) : '', slowMode, visibility, readOnly: Boolean(readOnly), everyoneCanView, everyoneCanSend, everyoneCanConnect, overwrites: Array.isArray(overwrites) ? overwrites : [], ...(type === 'thread' ? { parentId: String(parentId || ''), archived: Boolean(archived), threadOwnerId: String(threadOwnerId || ''), starterMessageId: starterMessageId || null } : {}) })),
    scheduledEvents: (server.scheduledEvents || []).filter(event => event.status !== 'canceled'),
    categories: (server.categories || []).map(({ id, name, position }) => ({ id, name, position })),
    roles: (server.roles || []).map(({ id, name, color, style, icon, permissions, separateMembers, position }) => ({ id, name, color, style, icon, permissions: permissions || [], separateMembers: Boolean(separateMembers), position })),
    settings: server.settings || {}, access: server.access || (server.communityEnabled ? 'discoverable' : 'invite'), tag: server.tag || null,
    members: (server.members || []).map(member => {
      const currentProfile = profileForUser?.(member.id)
      const profile = currentProfile
        ? Object.fromEntries(profileFields.filter(field => currentProfile[field] !== undefined).map(field => [field, currentProfile[field]]))
        : {}
      const current = { ...member, ...profile }
      return {
        id: member.id,
        ...(member.isBot ? { isBot: true } : {}),
        username: current.username || member.username,
        displayName: current.displayName || member.displayName,
        avatar: current.avatar || null,
        avatarColor: current.avatarColor || '#5865f2',
        avatarMediaType: current.avatarMediaType || '',
        avatarMediaKey: current.avatarMediaKey || null,
        avatarDecoration: current.avatarDecoration || '',
        banner: current.banner || null,
        bannerMediaKey: current.bannerMediaKey || null,
        bannerMediaType: current.bannerMediaType || '',
        bannerColor: current.bannerColor || '#111113',
        bio: current.bio || '',
        pronouns: current.pronouns || '',
        profileTheme: current.profileTheme || null,
        nameStyle: current.nameStyle || 'classic',
        nameEffect: current.nameEffect || 'static',
        nameColor: current.nameColor || '#f2f3f5',
        profileEffect: current.profileEffect || '',
        nameplate: current.nameplate || '',
        status: memberPresence(current, currentProfile),
        statusUntil: current.statusUntil || null,
        customStatus: current.customStatus || '',
        activitySharingEnabled: Boolean(current.activitySharingEnabled),
        shareActivityWhenOnline: Boolean(current.shareActivityWhenOnline),
        activity: current.activitySharingEnabled ? withCurrentArt(current.activity) || null : null,
        voice: current.voice || null,
        roleIds: member.roleIds || [],
        serverTagClaimed: Boolean(member.serverTagClaimed),
      }
    }),
    removedMemberIds: server.removedMemberIds || [],
    memberTags: server.memberTags || {}, customInviteCode: server.customInviteCode || '',
    invites: (server.invites || []).filter(invite => invite.code === code),
  }
}

export function getInvite(req, res) {
  const invite = invites[normalizeCode(req.params.code)]
  if (!invite || invite.storageOnly) return res.status(404).json({ message: 'Davet bağlantısı bulunamadı veya geçersiz.' })
  if ([...deletedServerIds].some(id => sameServerId(id, invite.serverId))) return res.status(404).json({ message: 'Bu sunucu kalıcı olarak silinmiş.' })
  const latest = Object.values(invites)
    .filter(item => sameServerId(item.serverId, invite.serverId))
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0] || invite
  res.json({ server: clientServer(latest.server, invite.code) })
}

export async function getJoinedServers(req, res) {
  const grouped = new Map()
  for (const invite of Object.values(invites)) {
    const serverId = String(invite.serverId)
    const list = grouped.get(serverId) || []
    list.push(invite)
    grouped.set(serverId, list)
  }
  let normalized = false
  const byId = new Map()
  for (const [serverId, serverInvites] of grouped) {
    if ([...deletedServerIds].some(id => sameServerId(id, serverId))) continue
    const latest = [...serverInvites].sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0]
    if (!latest?.server) continue
    let updatedAt = latest.updatedAt || Date.now()
    // Older versions stored a separate server snapshot per invite. Consolidate
    // those snapshots on read so every account resolves identical channels,
    // roles, settings, and member assignments from one current server state.
    const inviteDetails = new Map()
    for (const item of serverInvites) for (const detail of item.server?.invites || []) {
      const previous = inviteDetails.get(detail.code)
      inviteDetails.set(detail.code, { ...previous, ...detail, uses: Math.max(previous?.uses || 0, detail.uses || 0) })
    }
    const canonical = { ...latest.server, invites: [...inviteDetails.values()] }
    const hasVoiceChannels = (canonical.channels || []).some(channel => channel.type === 'voice')
    const hasVoiceAccessRole = (canonical.roles || []).some(role => (role.permissions || []).includes('connect'))
    const everyoneRole = (canonical.roles || []).find(role => role.name === '@everyone')
    // Older server defaults omitted the voice-connect permission entirely,
    // which made every non-owner unable to join a voice channel. Migrate those
    // old defaults once so the visible permission toggle matches runtime access.
    if (hasVoiceChannels && !hasVoiceAccessRole && everyoneRole) {
      everyoneRole.permissions = [...new Set([...(everyoneRole.permissions || []), 'connect'])]
      updatedAt = Date.now()
      normalized = true
    }
    for (const item of serverInvites) {
      if (item.updatedAt !== updatedAt || JSON.stringify(item.server) !== JSON.stringify(canonical)) normalized = true
      item.server = { ...canonical }
      item.updatedAt = updatedAt
    }
    if (canonical.members?.some(member => member.id === req.authUser.id)) {
      byId.set(String(serverId), { updatedAt, server: { ...clientServer(canonical, latest.code, req.activeUserIds, req.profileForUser), updatedAt } })
    }
  }
  if (normalized) await persist()
  res.json({ servers: [...byId.values()].map(item => item.server) })
}

export function getFederatedServers(userId) {
  const serverIds = [...new Set(Object.values(invites).map(invite => String(invite.serverId)))]
  const origin = platformApis.duckie.origin || (process.env.APP_ORIGIN || (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',')[0]).replace(/\/+$/, '')
  return serverIds.map(id => getSharedServerForMember(id, userId)).filter(Boolean).map(server => ({
    id: server.id,
    name: server.name,
    description: server.description || '',
    icon: server.icon || null,
    memberCount: (server.members || []).length,
    url: `${origin}/servers/${encodeURIComponent(server.id)}`,
  }))
}

// Bir sunucunun tüm üye kimlikleri (sunucunun tüm davet kopyalarında tek geçişte)
export function getServerMemberIds(serverId) {
  const ids = new Set()
  for (const item of Object.values(invites)) if (sameServerId(item.serverId, serverId)) for (const member of item.server?.members || []) ids.add(String(member.id))
  return ids
}

export function getSharedServerForMember(serverId, userId) {
  const memberId = String(userId)
  const matches = Object.values(invites).filter(item => sameServerId(item.serverId, serverId) && item.server?.members?.some(member => String(member.id) === memberId))
  return matches.sort((left, right) => right.updatedAt - left.updatedAt)[0]?.server || null
}

const channelPermissionNames = new Set(['viewChannels', 'sendMessages', 'manageChannels', 'manageRoles', 'manageMessages', 'connect', 'speak', 'manageServer', 'createInvites', 'attachFiles', 'administrator', 'mentionEveryone', 'addReactions', 'readMessageHistory', 'embedLinks', 'useApplicationCommands', 'manageWebhooks', 'pinMessages', 'video', 'muteMembers', 'deafenMembers', 'moveMembers', 'prioritySpeaker', 'createPolls', 'createPublicThreads', 'manageThreads', 'sendTtsMessages', 'sendVoiceMessages', 'createPrivateThreads', 'sendMessagesInThreads', 'useExternalApps', 'useExternalEmojis', 'useSoundboard', 'useEmbeddedActivities', 'requestToSpeak'])

export function getServerChannelPermissions(server, channel, userId) {
  const member = server?.members?.find(item => String(item.id) === String(userId))
  if (!member || !channel) return new Set()
  const roleIds = new Set((member.roleIds || []).map(String))
  const roles = (server.roles || []).filter(role => roleIds.has(String(role.id)))
  const permissions = new Set(roles.flatMap(role => role.permissions || []).map(permission => ({ view: 'viewChannels', send: 'sendMessages' })[permission] || permission))
  // Legacy Duckie servers that never declared connect permissions have always
  // allowed voice joins; keep that behavior while still applying channel denies.
  if (server.roles?.length && !server.roles.some(role => (role.permissions || []).includes('connect'))) permissions.add('connect')
  // Aynı şekilde konuşma iznini hiç tanımlamamış eski sunucularda sese bağlanabilen herkes
  // konuşabilir. Bu olmadan sunucu sahibi dışındaki herkes sesi duyuyor ama konuşamıyordu.
  if (server.roles?.length && !server.roles.some(role => (role.permissions || []).includes('speak'))) permissions.add('speak')
  // Sonradan eklenen izinler: hiçbir rolde tanımlanmamışsa (eski sunucular) herkese açık kabul edilir,
  // böylece güncellemeden sonra üyeler tepki ekleme veya geçmişi okuma gibi temel haklarını kaybetmez.
  for (const permission of LEGACY_OPEN_PERMISSIONS) if (server.roles?.length && !server.roles.some(role => (role.permissions || []).includes(permission))) permissions.add(permission)
  const manager = String(server.ownerId) === String(userId) || ['administrator', 'manageServer', 'manageChannels'].some(permission => permissions.has(permission))
  if (manager) return new Set([...channelPermissionNames, ...permissions])

  const overrides = Array.isArray(channel.overwrites) ? channel.overwrites : []
  const apply = entries => {
    const deny = new Set(entries.flatMap(entry => entry.deny || entry.denyPermissions || []))
    const allow = new Set(entries.flatMap(entry => entry.allow || entry.allowPermissions || []))
    for (const permission of deny) permissions.delete(permission)
    for (const permission of allow) permissions.add(permission)
  }
  const everyoneRole = (server.roles || []).find(role => role.everyone || role.name === '@everyone')
  if (everyoneRole) apply(overrides.filter(entry => entry.targetType === 'role' && String(entry.targetId) === String(everyoneRole.id)))
  apply(overrides.filter(entry => entry.targetType === 'role' && roleIds.has(String(entry.targetId)) && String(entry.targetId) !== String(everyoneRole?.id)))
  apply(overrides.filter(entry => entry.targetType === 'member' && String(entry.targetId) === String(userId)))

  // Preserve legacy channel flags while allowing an explicit channel grant to
  // override them, as Duckie's deny/allow rules require.
  const explicitAllow = new Set(overrides.filter(entry =>
    (entry.targetType === 'member' && String(entry.targetId) === String(userId)) ||
    (entry.targetType === 'role' && roleIds.has(String(entry.targetId)))
  ).flatMap(entry => entry.allow || entry.allowPermissions || []))
  if (channel.everyoneCanView === false && !explicitAllow.has('viewChannels')) permissions.delete('viewChannels')
  if (channel.everyoneCanSend === false && !explicitAllow.has('sendMessages')) permissions.delete('sendMessages')
  if (channel.everyoneCanConnect === false && !explicitAllow.has('connect')) permissions.delete('connect')
  if (!server.roles?.length) {
    if (channel.everyoneCanView !== false) permissions.add('viewChannels')
    if (channel.everyoneCanSend !== false) permissions.add('sendMessages')
    if (channel.everyoneCanConnect !== false) { permissions.add('connect'); permissions.add('speak') }
  }
  return permissions
}

export function canViewServerChannel(server, channel, userId) {
  // Özel alt başlık: yalnızca üyeleri, açan kişi ve alt başlıkları yönetebilenler görür
  if (channel?.type === 'thread' && channel.private) {
    const id = String(userId)
    const parent = server?.channels?.find(item => String(item.id) === String(channel.parentId))
    if (parent && !getServerChannelPermissions(server, parent, userId).has('viewChannels')) return false
    const permissions = getServerChannelPermissions(server, parent || channel, userId)
    if (String(server.ownerId) === id || permissions.has('manageThreads') || permissions.has('administrator')) return true
    return String(channel.threadOwnerId) === id || (channel.memberIds || []).map(String).includes(id)
  }
  return getServerChannelPermissions(server, channel, userId).has('viewChannels')
}

export function getSharedServerIdsForMember(userId) {
  const memberId = String(userId)
  return [...new Set(Object.values(invites)
    .filter(item => item.server?.members?.some(member => String(member.id) === memberId))
    .map(item => String(item.serverId)))]
}

export function usersShareServer(leftId, rightId) {
  const left = String(leftId)
  const right = String(rightId)
  return Object.values(invites).some(invite => {
    const members = invite.server?.members || []
    return members.some(member => String(member.id) === left) && members.some(member => String(member.id) === right)
  })
}

export async function syncMemberProfile(user) {
  if (!user?.id) return
  const fields = ['username', 'displayName', 'avatar', 'avatarMediaKey', 'avatarMediaType', 'avatarDecoration', 'nameplate', 'avatarColor', 'banner', 'bannerMediaKey', 'bannerMediaType', 'bannerColor', 'status', 'statusUntil', 'customStatus', 'bio', 'pronouns', 'profileTheme', 'nameStyle', 'nameEffect', 'nameColor', 'profileEffect', 'activity', 'activitySharingEnabled', 'shareActivityWhenOnline', 'voice']
  if (!user.activitySharingEnabled) user.activity = null
  const profile = Object.fromEntries(fields.filter(field => user[field] !== undefined).map(field => [field, user[field]]))
  let changed = false
  for (const invite of Object.values(invites)) {
    const member = invite.server?.members?.find(item => item.id === user.id)
    if (!member) continue
    invite.server.members = invite.server.members.map(item => item.id === user.id ? { ...item, ...profile } : item)
    invite.updatedAt = Date.now()
    changed = true
  }
  if (changed) await persist()
}

export async function joinInvite(req, res) {
  const code = normalizeCode(req.params.code)
  const invite = invites[code]
  if (!invite || invite.storageOnly) return res.status(404).json({ message: 'Davet bağlantısı bulunamadı veya geçersiz.' })
  const previous = getCanonicalServer(invite.serverId)
  if (!previous) return res.status(404).json({ message: 'Bu sunucu kalıcı olarak silinmiş.' })
  const server = structuredClone(previous)
  const userId = String(req.authUser.id)
  const alreadyJoined = (server.members || []).some(member => String(member.id) === userId)
  let details = (server.invites || []).find(item => item.code === code)
  if (!details && (server.customInviteCode === code || (server.isOfficial && code === 'duckie'))) {
    details = { code, expiresAt: null, maxUses: null, uses: 0 }
    server.invites = [...(server.invites || []), details]
  }
  if (!details || (!alreadyJoined && details.expiresAt && details.expiresAt < Date.now()) || (!alreadyJoined && details.maxUses && details.uses >= details.maxUses)) {
    return res.status(410).json({ message: 'Bu davet bağlantısının süresi dolmuş veya kullanım sınırına ulaşılmış.' })
  }
  if ((server.bans || []).map(String).includes(userId)) return res.status(403).json({ message: 'Bu sunucudan engellendiğin için katılamazsın.' })
  if (!alreadyJoined) {
    details.uses = (details.uses || 0) + 1
    addMemberToServer(server, req.authUser)
    // Geçici üyelik: üye çevrimdışı olunca rol almadıysa sunucudan çıkar
    if (details.temporary) server.members = server.members.map(member => String(member.id) === userId ? { ...member, temporary: true } : member)
    await writeCanonicalServer(server, previous)
  }
  res.json({ server: clientServer(server, code) })
}

function addMemberToServer(server, user) {
  const userId = String(user.id)
  const everyoneId = String(server.roles?.find(role => role.name === '@everyone')?.id || `${server.id}-everyone`)
  const members = server.members || []
  const index = members.findIndex(member => String(member.id) === userId)
  const member = memberFromUser(user, [everyoneId])
  if (index < 0) members.push(member)
  else members[index] = { ...members[index], ...member, roleIds: members[index].roleIds?.length ? members[index].roleIds : member.roleIds }
  server.members = members
  server.removedMemberIds = (server.removedMemberIds || []).filter(id => String(id) !== userId)
}

export { addMemberToServer }

export async function joinDiscoverableServer(req, res) {
  const serverId = String(req.params.serverId || '')
  const previous = getCanonicalServer(serverId)
  if (!previous) return res.status(404).json({ message: 'Sunucu bulunamadı.' })
  if (previous.access !== 'discoverable' || previous.settings?.discoverable === false) return res.status(403).json({ message: 'Bu sunucu keşfe açık değil.' })
  const userId = String(req.authUser.id)
  if ((previous.bans || []).map(String).includes(userId)) return res.status(403).json({ message: 'Bu sunucudan engellendiğin için katılamazsın.' })
  const server = structuredClone(previous)
  if (!server.members?.some(member => String(member.id) === userId)) {
    addMemberToServer(server, req.authUser)
    await writeCanonicalServer(server, previous)
  }
  res.json({ server: clientServer(server, server.customInviteCode || '') })
}

export async function updateServerMember(req, res) {
  const serverId = String(req.params.serverId || '')
  const userId = String(req.params.userId || '')
  const operation = String(req.body?.operation || '')
  const previous = getCanonicalServer(serverId)
  if (!previous) return res.status(404).json({ message: 'Sunucu bulunamadı.' })
  if (!userId) return res.status(400).json({ message: 'Üye kimliği geçersiz.' })
  const server = structuredClone(previous)
  const actorId = String(req.authUser.id)
  const ownerId = String(server.ownerId)
  const removeMember = ban => {
    server.members = (server.members || []).filter(current => String(current.id) !== userId)
    server.removedMemberIds = [...new Set([...(server.removedMemberIds || []).map(String), userId])]
    if (server.memberTags) delete server.memberTags[userId]
    if (ban) {
      server.bans = [...new Set([...(server.bans || []).map(String), userId])]
      server.banDetails = { ...(server.banDetails || {}), [userId]: { reason: cleanText(req.body?.reason ?? auditContext.getStore()?.reason ?? '', 512) || null, bannedBy: String(req.authUser.id), bannedAt: Date.now() } }
    }
    // Botun kendine ait rolü bot ayrılınca silinir
    server.roles = (server.roles || []).filter(role => !(role.managed && String(role.tags?.botId) === userId))
  }
  if (operation === 'leave') {
    if (userId !== actorId) return res.status(403).json({ message: 'Yalnızca kendi üyeliğini sonlandırabilirsin.' })
    if (userId === ownerId) return res.status(400).json({ message: 'Sunucu sahibi sunucudan ayrılamaz.' })
    removeMember(false)
    await writeCanonicalServer(server, previous)
    return res.json({ ok: true })
  }
  if (operation === 'tag') {
    if (userId !== actorId) return res.status(403).json({ message: 'Yalnızca kendi sunucu etiketini değiştirebilirsin.' })
    if (!server.tag?.enabled) return res.status(400).json({ message: 'Bu sunucuda etiket kullanılamıyor.' })
    if (!server.members?.some(member => String(member.id) === userId)) return res.status(404).json({ message: 'Sunucu üyesi bulunamadı.' })
    const claimed = Boolean(req.body?.claimed)
    server.memberTags = { ...(server.memberTags || {}), [userId]: claimed }
    server.members = server.members.map(member => String(member.id) === userId ? { ...member, serverTagClaimed: claimed } : member)
    await writeCanonicalServer(server, previous)
    return res.json({ ok: true, claimed })
  }
  if (userId === ownerId) return res.status(400).json({ message: 'Sunucu sahibi üzerinde bu işlem yapılamaz.' })
  if (!server.members?.some(member => String(member.id) === actorId)) return res.status(403).json({ message: 'Bu sunucunun üyesi değilsin.' })
  const permissions = serverPermissionsFor(server, actorId)
  const member = server.members?.find(item => String(item.id) === userId)
  if (!member) return res.status(404).json({ message: 'Sunucu üyesi bulunamadı.' })
  // Rol hiyerarşisi: yalnızca sahibi, en yüksek rolü kendinden düşük olan üyeyi yönetebilir.
  const rolePosition = id => {
    const roleIds = new Set((server.members.find(item => String(item.id) === id)?.roleIds || []).map(String))
    const positions = (server.roles || []).filter(role => roleIds.has(String(role.id)) && role.name !== '@everyone').map(role => Number(role.position ?? 999))
    return positions.length ? Math.min(...positions) : Infinity
  }
  const outranks = actorId === ownerId || rolePosition(actorId) < rolePosition(userId)
  if (operation === 'role') {
    const roleId = String(req.body?.roleId || '')
    const enabled = Boolean(req.body?.enabled)
    if (!permissions.has('manageRoles') && !permissions.has('manageServer')) return res.status(403).json({ message: 'Rol yönetme yetkin yok.' })
    const role = server.roles?.find(item => String(item.id) === roleId)
    if (!role) return res.status(404).json({ message: 'Rol bulunamadı.' })
    if (actorId !== ownerId && Number(role.position ?? 999) <= rolePosition(actorId)) return res.status(403).json({ message: 'Kendi en yüksek rolünden yüksek veya ona eşit bir rolü veremezsin.' })
    if (actorId !== ownerId && userId !== actorId && !outranks) return res.status(403).json({ message: 'Rolü seninkine eşit veya daha yüksek olan bir üyenin rollerini değiştiremezsin.' })
    server.members = server.members.map(current => String(current.id) !== userId ? current : {
      ...current,
      roleIds: enabled ? [...new Set([...(current.roleIds || []).map(String), roleId])] : (current.roleIds || []).map(String).filter(id => id !== roleId),
    })
    appendAudit(server, req.authUser, { action: `${member.displayName || member.username} üyesine ${role.name} rolü ${enabled ? 'verildi' : 'alındı'}`, type: 'member_role_update', targetId: userId, targetType: 'user', changes: [{ key: enabled ? 'roleAdded' : 'roleRemoved', new: { id: roleId, name: role.name } }] })
  } else if (operation === 'kick' || operation === 'ban') {
    if (operation === 'kick' && !permissions.has('kickMembers') && !permissions.has('manageServer')) return res.status(403).json({ message: 'Üye atma yetkin yok.' })
    if (operation === 'ban' && !permissions.has('banMembers') && !permissions.has('manageServer')) return res.status(403).json({ message: 'Üye engelleme yetkin yok.' })
    if (!outranks) return res.status(403).json({ message: 'Rolü seninkine eşit veya daha yüksek olan bir üyeye bu işlemi yapamazsın.' })
    removeMember(operation === 'ban')
    appendAudit(server, req.authUser, { action: operation === 'ban' ? `${member.displayName || member.username} yasaklandı` : `${member.displayName || member.username} sunucudan atıldı`, type: operation === 'ban' ? 'member_ban_add' : 'member_kick', targetId: userId, targetType: 'user', reason: req.body?.reason })
  } else if (operation === 'timeout') {
    if (!permissions.has('moderateMembers') && !permissions.has('manageServer')) return res.status(403).json({ message: 'Üyeye zaman aşımı verme yetkin yok.' })
    if (!outranks) return res.status(403).json({ message: 'Rolü seninkine eşit veya daha yüksek olan bir üyeye bu işlemi yapamazsın.' })
    const durationMs = Math.max(0, Math.min(28 * 24 * 3600_000, Number(req.body?.durationMs) || 0))
    server.members = server.members.map(current => String(current.id) === userId ? { ...current, timeoutUntil: durationMs ? Date.now() + durationMs : null } : current)
    appendAudit(server, req.authUser, { action: durationMs ? `${member.displayName || member.username} zaman aşımına alındı` : `${member.displayName || member.username} zaman aşımı kaldırıldı`, type: 'member_timeout', targetId: userId, targetType: 'user', changes: [{ key: 'timeoutUntil', old: member.timeoutUntil || null, new: durationMs ? Date.now() + durationMs : null }], reason: req.body?.reason })
  } else return res.status(400).json({ message: 'Üye işlemi geçersiz.' })
  await writeCanonicalServer(server, previous)
  res.json({ ok: true })
}

export async function deleteServer(req, res) {
  const serverId = String(req.params.serverId || '')
  const entries = Object.entries(invites).filter(([, item]) => sameServerId(item.serverId, serverId))
  const latest = entries.map(([, item]) => item).sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0]
  if (!latest) return res.status(404).json({ message: 'Sunucu bulunamadı.' })
  if (latest.server?.isOfficial) return res.status(403).json({ message: 'Resmi Duckie sunucusu silinemez.' })
  const actor = latest.server.members?.find(member => member.id === req.authUser.id)
  const permissions = (actor?.roleIds || []).flatMap(id => latest.server.roles?.find(role => role.id === id)?.permissions || [])
  const canDelete = req.authUser.id === latest.server.ownerId || permissions.some(permission => ['manageServer', 'administrator'].includes(permission))
  if (!canDelete) return res.status(403).json({ message: 'Sunucuyu silme yetkin yok.' })
  // Onay: iki adımlı doğrulama açık hesapta authenticator kodu, değilse sunucunun adı birebir yazılmalı
  if (req.authUser.totpSecret) {
    const code = String(req.body?.code ?? '').replace(/\s+/g, '')
    if (!code) return res.status(400).json({ message: 'Sunucuyu silmek için authenticator uygulamandaki 6 haneli kodu gir.', code: 'TOTP_REQUIRED' })
    if (!allowDeleteAttempt(deleteAttemptBucket, String(req.authUser.id), { max: 5, windowMs: 15 * 60_000 })) return res.status(429).json({ message: 'Çok fazla hatalı deneme yaptın. Birkaç dakika sonra tekrar dene.' })
    if (!req.verifyTotp?.(req.authUser, code)) return res.status(403).json({ message: 'Authenticator kodu hatalı.', code: 'TOTP_INVALID' })
  } else if (String(req.body?.name ?? '') !== String(latest.server.name ?? '')) {
    return res.status(400).json({ message: 'Sunucuyu silmek için sunucu adını birebir yaz.', code: 'NAME_MISMATCH' })
  }
  deletedServerIds.add(serverId)
  await persistDeletedServers()
  for (const [code] of entries) delete invites[code]
  await persist()
  notifyServerChange(serverId, { id: serverId, members: [] }, (latest.server?.members || []).map(member => member.id))
  res.json({ ok: true })
}

export async function deleteInvite(req, res) {
  const code = normalizeCode(req.params.code)
  const invite = invites[code]
  if (!invite) return res.json({ ok: true })
  if (invite.server?.isOfficial || code === 'duckie') return res.status(403).json({ message: 'Resmi Duckie davet bağlantısı kaldırılamaz.' })
  if (invite.server?.ownerId !== req.authUser.id) return res.status(403).json({ message: 'Bu davet bağlantısını kaldırma yetkin yok.' })
  delete invites[code]
  const updatedAt = Date.now()
  for (const item of Object.values(invites).filter(current => sameServerId(current.serverId, invite.serverId))) {
    item.server.invites = (item.server.invites || []).filter(detail => detail.code !== code)
    if (item.server.customInviteCode === code) item.server.customInviteCode = ''
    item.updatedAt = updatedAt
  }
  await persist()
  res.json({ ok: true })
}

// ---------------------------------------------------------------------------
// Sunucu-yetkili sunucu mekanizması.
// Sunucular backend'de oluşturulur ve her değişiklik yetki denetimiyle burada
// uygulanır; istemci artık sunucunun tamamını göndermez. Kayıtlar mevcut
// invites.json deposunda tutulur: her sunucunun gizli bir depolama kaydı
// ("srv-<id>") ve varsa davet kodu kayıtları aynı kanonik anlık görüntüyü taşır.
// ---------------------------------------------------------------------------
const SERVER_STORAGE_PREFIX = 'srv-'
export const ALL_SERVER_PERMISSIONS = ['viewChannels', 'sendMessages', 'manageChannels', 'manageRoles', 'manageMessages', 'connect', 'speak', 'manageServer', 'createInvites', 'attachFiles', 'administrator', 'kickMembers', 'banMembers', 'moderateMembers', 'mentionEveryone', 'addReactions', 'readMessageHistory', 'embedLinks', 'useApplicationCommands', 'manageWebhooks', 'viewAuditLog', 'manageNicknames', 'changeNickname', 'pinMessages', 'manageExpressions', 'muteMembers', 'deafenMembers', 'moveMembers', 'video', 'prioritySpeaker', 'createPolls', 'createPublicThreads', 'manageThreads', 'manageEvents', 'sendTtsMessages', 'sendVoiceMessages', 'createPrivateThreads', 'sendMessagesInThreads', 'useExternalApps', 'useExternalEmojis', 'useSoundboard', 'useEmbeddedActivities', 'requestToSpeak', 'inviteBots']
const LEGACY_OPEN_PERMISSIONS = ['addReactions', 'readMessageHistory', 'embedLinks', 'useApplicationCommands', 'changeNickname', 'video', 'createPolls', 'createPublicThreads', 'sendMessagesInThreads', 'useExternalApps', 'useExternalEmojis', 'sendVoiceMessages', 'useSoundboard', 'useEmbeddedActivities', 'requestToSpeak']
const CHANNEL_TYPES = new Set(['text', 'voice', 'announcements', 'suggestions', 'changelog', 'forum', 'stage', 'thread'])
let serverChangeListener = () => {}

export function setServerChangeListener(listener) {
  serverChangeListener = typeof listener === 'function' ? listener : () => {}
}

export class ServerApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const fail = (status, message) => { throw new ServerApiError(status, message) }

function serverRecords(serverId) {
  return Object.values(invites).filter(item => sameServerId(item.serverId, serverId))
}

// Silinmemiş tüm sunucu kimlikleri
export function listServerIds() {
  return [...new Set(Object.values(invites).map(item => String(item.serverId || '')).filter(Boolean))].filter(id => ![...deletedServerIds].some(deleted => sameServerId(deleted, id)))
}

export function getCanonicalServer(serverId) {
  if ([...deletedServerIds].some(id => sameServerId(id, serverId))) return null
  const latest = serverRecords(serverId).sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0]
  return latest?.server ? structuredClone(latest.server) : null
}

function notifyServerChange(serverId, server, previousMemberIds = [], previous = null) {
  const memberIds = new Set([...(server?.members || []).map(member => String(member.id)), ...previousMemberIds.map(String)])
  try { serverChangeListener({ serverId: String(serverId), server, previous, memberIds: [...memberIds] }) } catch (error) { console.error('[servers] change listener failed:', error) }
}

async function writeCanonicalServer(server, previous = null) {
  const serverId = String(server.id)
  const updatedAt = Date.now()
  const records = serverRecords(serverId)
  if (!records.some(item => item.code === `${SERVER_STORAGE_PREFIX}${serverId}`)) {
    invites[`${SERVER_STORAGE_PREFIX}${serverId}`] = { code: `${SERVER_STORAGE_PREFIX}${serverId}`, serverId, server: null, updatedAt, storageOnly: true }
  }
  for (const item of serverRecords(serverId)) {
    item.server = structuredClone(server)
    item.updatedAt = updatedAt
  }
  await persist()
  notifyServerChange(serverId, server, (previous?.members || []).map(member => member.id), previous)
  return updatedAt
}

export function serverPermissionsFor(server, userId) {
  const id = String(userId)
  if (!server) return new Set()
  if (String(server.ownerId) === id) return new Set(ALL_SERVER_PERMISSIONS)
  const member = server.members?.find(item => String(item.id) === id)
  if (!member) return new Set()
  const roleIds = new Set((member.roleIds || []).map(String))
  const permissions = new Set((server.roles || []).filter(role => roleIds.has(String(role.id))).flatMap(role => role.permissions || []))
  if (permissions.has('administrator')) return new Set(ALL_SERVER_PERMISSIONS)
  return permissions
}

function requireServerPermission(server, userId, permission, message) {
  if (!server) fail(404, 'Sunucu bulunamadı.')
  if (!server.members?.some(member => String(member.id) === String(userId))) fail(403, 'Bu sunucunun üyesi değilsin.')
  const permissions = serverPermissionsFor(server, userId)
  const wanted = Array.isArray(permission) ? permission : [permission]
  if (!wanted.some(item => permissions.has(item) || (item !== 'administrator' && permissions.has('manageServer') && ['manageChannels', 'manageRoles', 'createInvites'].includes(item)))) fail(403, message || 'Bu işlem için yetkin yok.')
  return permissions
}

const cleanText = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
const cleanId = value => String(value ?? '').trim().slice(0, 128)
const cleanMedia = (value, max = 4_000_000) => {
  if (value === null || value === '' || value === undefined) return ''
  const text = String(value)
  if (text.length > max) fail(413, 'Görsel çok büyük.')
  if (!/^(data:image\/(png|jpe?g|gif|webp|avif);base64,|https:\/\/|\/)/i.test(text)) fail(400, 'Görsel biçimi desteklenmiyor.')
  return text
}
const cleanColor = (value, fallback) => /^#[0-9a-f]{3,8}$/i.test(String(value || '')) ? String(value) : fallback

function sanitizeRoles(roles, server, actorPermissions, actorIsOwner, actorId = '') {
  if (!Array.isArray(roles) || roles.length > 250) fail(400, 'Rol listesi geçersiz.')
  const previousById = new Map((server.roles || []).map(role => [String(role.id), role]))
  const seen = new Set()
  const next = roles.map((role, position) => {
    const id = cleanId(role?.id) || randomUUID()
    if (seen.has(id)) fail(400, 'Aynı rol kimliği iki kez kullanıldı.')
    seen.add(id)
    const previous = previousById.get(id)
    const name = previous?.name === '@everyone' ? '@everyone' : cleanText(role?.name, 100) || 'yeni rol'
    let permissions = [...new Set((Array.isArray(role?.permissions) ? role.permissions : []).map(String).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission)))]
    // Yönetici olmayan biri kendinde olmayan yetkiyi bir role veremez.
    if (!actorIsOwner && !actorPermissions.has('administrator')) {
      const previousPermissions = new Set(previous?.permissions || [])
      permissions = permissions.filter(permission => previousPermissions.has(permission) || actorPermissions.has(permission))
    }
    // Herkes rolüne bot daveti verilemez; aksi halde sunucudaki herkes bot ekleyebilirdi
    if (name === '@everyone' && permissions.includes('inviteBots')) fail(400, '@everyone rolüne "Bot daveti" izni verilemez. Bu izni ayrı bir role ver.')
    return {
      ...(previous || {}),
      id, name, position,
      color: cleanColor(role?.color, previous?.color || '#9da3ae'),
      style: ['solid', 'gradient', 'holographic'].includes(role?.style) ? role.style : previous?.style || 'solid',
      icon: typeof role?.icon === 'string' ? cleanMedia(role.icon, 600_000) : previous?.icon || '',
      separateMembers: Boolean(role?.separateMembers ?? role?.hoist),
      mentionable: Boolean(role?.mentionable),
      unicodeEmoji: typeof role?.unicodeEmoji === 'string' ? cleanText(role.unicodeEmoji, 16) : previous?.unicodeEmoji || '',
      ...(previous?.managed ? { managed: true, tags: previous.tags } : {}),
      permissions,
    }
  })
  const everyone = (server.roles || []).find(role => role.name === '@everyone')
  if (everyone && !next.some(role => String(role.id) === String(everyone.id))) next.push({ ...everyone, position: next.length })
  // Rol hiyerarşisi: sahip veya yönetici değilsen kendi en yüksek rolüne eşit ya da üstündeki roller
  // taşınamaz, silinemez, düzenlenemez ve araya rol eklenemez. Eskiden sıra doğrudan istemcinin gönderdiği
  // diziden alındığı için rol yönetme izni olan biri kendi rolünü en üste taşıyıp yönetici olabiliyordu.
  if (!actorIsOwner && !actorPermissions.has('administrator')) {
    const ordered = [...(server.roles || [])].filter(role => role.name !== '@everyone').sort((left, right) => Number(left.position ?? 0) - Number(right.position ?? 0))
    const actorRoleIds = new Set(((server.members || []).find(member => String(member.id) === String(actorId))?.roleIds || []).map(String))
    const topIndex = ordered.findIndex(role => actorRoleIds.has(String(role.id)))
    const protectedCount = topIndex < 0 ? ordered.length : topIndex + 1
    for (let index = 0; index < protectedCount; index++) {
      if (String(next[index]?.id) !== String(ordered[index].id)) fail(403, 'Kendi en yüksek rolüne eşit veya ondan yüksek rolleri taşıyamaz, silemez ya da üstlerine rol ekleyemezsin.')
      next[index] = { ...ordered[index], position: index }
    }
  }
  for (const role of server.roles || []) {
    if (!role.managed || next.some(item => String(item.id) === String(role.id))) continue
    if ((server.members || []).some(member => String(member.id) === String(role.tags?.botId))) fail(400, `${role.name} rolü bir bota ait; bot sunucudayken silinemez.`)
  }
  return next
}

function sanitizeChannel(channel, previous = null, position = 0) {
  const type = previous?.type || (CHANNEL_TYPES.has(channel?.type) ? channel.type : 'text')
  const name = cleanText(channel?.name ?? previous?.name, 100)
  if (!name) fail(400, 'Kanal adı boş olamaz.')
  const overwrites = Array.isArray(channel?.overwrites ?? previous?.overwrites) ? (channel?.overwrites ?? previous?.overwrites).slice(0, 200).map(entry => ({
    targetType: entry?.targetType === 'member' ? 'member' : 'role',
    targetId: cleanId(entry?.targetId),
    allow: [...new Set((entry?.allow || entry?.allowPermissions || []).map(String).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission)))],
    deny: [...new Set((entry?.deny || entry?.denyPermissions || []).map(String).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission)))],
  })).filter(entry => entry.targetId) : []
  const pick = key => channel?.[key] !== undefined ? channel[key] : previous?.[key]
  return {
    ...(previous || {}),
    id: cleanId(previous?.id || channel?.id) || randomUUID(),
    name,
    type,
    topic: cleanText(pick('topic'), 1024),
    position: Number.isFinite(Number(channel?.position)) ? Number(channel.position) : position,
    categoryId: cleanId(pick('categoryId')),
    slowMode: cleanText(pick('slowMode') || 'off', 16),
    visibility: cleanText(pick('visibility') || 'default', 16),
    readOnly: Boolean(pick('readOnly')),
    nsfw: Boolean(pick('nsfw')),
    // Duyuru kanalı: takip edilebilir ve mesajları yayınlanabilir (crosspost)
    ...(pick('announcement') !== undefined ? { announcement: Boolean(pick('announcement')) } : {}),
    ...(pick('userLimit') !== undefined ? { userLimit: Math.max(0, Math.min(99, Number(pick('userLimit')) || 0)) } : {}),
    ...(pick('everyoneCanView') !== undefined ? { everyoneCanView: pick('everyoneCanView') !== false } : {}),
    ...(pick('everyoneCanSend') !== undefined ? { everyoneCanSend: pick('everyoneCanSend') !== false } : {}),
    ...(pick('everyoneCanConnect') !== undefined ? { everyoneCanConnect: pick('everyoneCanConnect') !== false } : {}),
    overwrites,
  }
}

function sanitizeChannels(channels, server) {
  if (!Array.isArray(channels) || channels.length > 500) fail(400, 'Kanal listesi geçersiz.')
  const previousById = new Map((server.channels || []).map(channel => [String(channel.id), channel]))
  const seen = new Set()
  return channels.map((channel, index) => {
    const id = cleanId(channel?.id)
    if (id && seen.has(id)) fail(400, 'Aynı kanal kimliği iki kez kullanıldı.')
    if (id) seen.add(id)
    return sanitizeChannel({ ...channel, position: index }, previousById.get(id) ? { ...previousById.get(id), type: previousById.get(id).type } : null, index)
  })
}

function sanitizeCategories(categories) {
  if (!Array.isArray(categories) || categories.length > 100) fail(400, 'Kategori listesi geçersiz.')
  return categories.map((category, position) => ({ id: cleanId(category?.id) || randomUUID(), name: cleanText(category?.name, 100) || 'Kategori', position }))
}

function sanitizeInvites(list, server) {
  if (!Array.isArray(list) || list.length > 200) fail(400, 'Davet listesi geçersiz.')
  const previous = new Map((server.invites || []).map(invite => [invite.code, invite]))
  return list.map(invite => {
    const code = normalizeCode(invite?.code)
    if (!/^[\p{L}\p{N}-]{3,24}$/u.test(code) || RESERVED_INVITE_CODES.has(code)) fail(400, 'Davet kodu geçersiz.')
    const owner = invites[code]
    if (owner && !sameServerId(owner.serverId, server.id)) fail(409, 'Bu davet kodu başka bir sunucuda kullanılıyor.')
    const old = previous.get(code)
    return {
      ...(old || {}),
      code,
      createdAt: old?.createdAt || Date.now(),
      createdBy: old?.createdBy || cleanId(invite?.createdBy),
      expiresAt: invite?.expiresAt ? Number(invite.expiresAt) || null : null,
      maxUses: invite?.maxUses ? Math.max(0, Number(invite.maxUses) || 0) || null : null,
      uses: old?.uses || 0,
      ...(invite?.channelId || old?.channelId ? { channelId: cleanId(invite?.channelId || old?.channelId) } : {}),
      ...(invite?.maxAge !== undefined || old?.maxAge !== undefined ? { maxAge: Math.max(0, Number(invite?.maxAge ?? old?.maxAge) || 0) } : {}),
      ...(invite?.temporary || old?.temporary ? { temporary: true } : {}),
    }
  })
}

const MANAGE_SERVER_FIELDS = ['name', 'description', 'icon', 'banner', 'color', 'letter', 'iconColor', 'settings', 'tag', 'access', 'communityEnabled', 'features', 'stickers', 'voiceSounds', 'integrations', 'customInviteCode', 'emojis', 'soundboard', 'welcomeScreen', 'onboarding', 'commandPermissions', 'preferredLocale']

function defaultServer(owner, name) {
  const serverId = `${Date.now()}${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`
  const everyoneId = `${serverId}-everyone`
  return {
    id: serverId,
    ownerId: String(owner.id),
    createdAt: Date.now(),
    name,
    letter: name.slice(0, 1).toLocaleUpperCase('tr-TR'),
    color: '#087f73',
    description: '',
    banner: '',
    icon: '',
    features: ['', '', '', '', ''],
    tag: { text: '', icon: 'sword', color: '#9b7cff', enabled: false },
    communityEnabled: false,
    access: 'invite',
    settings: { welcomeMessage: true, responseEncouragement: true, boostMessage: true, setupTips: true, activityNotifications: true, defaultNotifications: 'all', showMemberList: false, rulesEnabled: false, rules: [], autoMod: false },
    roles: [{ id: everyoneId, name: '@everyone', color: '#9da3ae', style: 'solid', icon: '', permissions: ['viewChannels', 'sendMessages', 'connect', 'speak', 'createInvites', 'attachFiles', 'addReactions', 'readMessageHistory', 'embedLinks', 'useApplicationCommands', 'changeNickname', 'video', 'createPolls', 'createPublicThreads'], position: 0 }],
    memberTags: {},
    invites: [],
    stickers: [],
    voiceSounds: [],
    integrations: [],
    auditLog: [],
    bans: [],
    removedMemberIds: [],
    categories: [
      { id: `${serverId}-metin`, name: 'Metin Kanalları', position: 0 },
      { id: `${serverId}-ses-kategori`, name: 'Ses Kanalları', position: 1 },
    ],
    channels: [
      { id: `${serverId}-genel`, name: 'genel', type: 'text', position: 0, topic: '', slowMode: 'off', visibility: 'default', categoryId: `${serverId}-metin`, overwrites: [] },
      { id: `${serverId}-ses`, name: 'Genel', type: 'voice', position: 1, topic: '', slowMode: 'off', visibility: 'default', categoryId: `${serverId}-ses-kategori`, overwrites: [] },
    ],
    members: [memberFromUser(owner, [everyoneId])],
  }
}

function memberFromUser(user, roleIds) {
  return {
    id: String(user.id), ...(user.isBot ? { isBot: true } : {}), username: user.username, displayName: user.displayName || user.username,
    avatar: user.avatar || null, avatarMediaKey: user.avatarMediaKey || null, avatarMediaType: user.avatarMediaType || '',
    avatarDecoration: user.avatarDecoration || '', nameplate: user.nameplate || '', avatarColor: user.avatarColor || '#5865f2',
    profileTheme: user.profileTheme || null, profileEffect: user.profileEffect || '', nameStyle: user.nameStyle || 'classic',
    banner: user.banner || null, bannerMediaKey: user.bannerMediaKey || null, bannerMediaType: user.bannerMediaType || '', bannerColor: user.bannerColor || '#111113',
    status: user.status || 'online', customStatus: user.customStatus || '', bio: user.bio || '', roleIds, joinedAt: Date.now(),
  }
}

// Denetim kaydı. İstek "X-Audit-Log-Reason" başlığı taşıyorsa sebep olarak yazılır (auditContext).
// action metin ya da { action, type, targetId, targetType, changes, reason } nesnesi olabilir.
export const auditContext = new AsyncLocalStorage()
const AUDIT_TYPES = [
  [/kanalı oluşturuldu/, 'channel_create', 'channel'], [/kanalı güncellendi/, 'channel_update', 'channel'], [/kanalı silindi/, 'channel_delete', 'channel'],
  [/botu sunucuya eklendi/, 'bot_add', 'user'], [/yasağı kaldırıldı/, 'member_ban_remove', 'user'], [/webhook'u oluşturuldu/, 'webhook_create', 'webhook'],
  [/Webhook güncellendi/, 'webhook_update', 'webhook'], [/Webhook silindi/, 'webhook_delete', 'webhook'], [/alt başlığı açıldı/, 'thread_create', 'channel'],
  [/Alt başlık güncellendi/, 'thread_update', 'channel'], [/Alt başlık silindi/, 'thread_delete', 'channel'], [/İfade/, 'expression_update', 'expression'],
  [/[Ee]tkinlik/, 'scheduled_event_update', 'event'], [/[Rr]ol/, 'role_update', 'role'], [/[Dd]avet/, 'invite_update', 'invite'],
]
const AUDIT_FIELDS = ['name', 'description', 'icon', 'banner', 'access', 'communityEnabled', 'customInviteCode', 'preferredLocale', 'verificationLevel', 'afkChannelId', 'systemChannelId']
function auditChanges(previous, server) {
  if (!previous) return undefined
  const changes = []
  for (const key of AUDIT_FIELDS) if (JSON.stringify(previous[key] ?? null) !== JSON.stringify(server[key] ?? null)) changes.push({ key, old: typeof previous[key] === 'string' && previous[key].length > 200 ? '(medya)' : previous[key] ?? null, new: typeof server[key] === 'string' && server[key].length > 200 ? '(medya)' : server[key] ?? null })
  for (const key of ['roles', 'channels', 'categories']) {
    const before = new Map((previous[key] || []).map(item => [String(item.id), item]))
    const after = new Map((server[key] || []).map(item => [String(item.id), item]))
    const added = [...after.keys()].filter(id => !before.has(id)).map(id => after.get(id).name)
    const removed = [...before.keys()].filter(id => !after.has(id)).map(id => before.get(id).name)
    const updated = [...after.keys()].filter(id => before.has(id) && JSON.stringify({ ...before.get(id), position: 0 }) !== JSON.stringify({ ...after.get(id), position: 0 })).map(id => after.get(id).name)
    if (added.length || removed.length || updated.length) changes.push({ key, added, removed, updated })
  }
  return changes.length ? changes : undefined
}
function appendAudit(server, actor, action, previous = null) {
  const details = action && typeof action === 'object' ? action : { action }
  const text = cleanText(details.action, 200) || 'Sunucu ayarları güncellendi'
  const inferred = AUDIT_TYPES.find(([pattern]) => pattern.test(text))
  const reason = cleanText(details.reason ?? auditContext.getStore()?.reason ?? '', 512)
  const changes = details.changes || auditChanges(previous, server)
  const entry = {
    id: randomUUID(), action: text, actionType: details.type || inferred?.[1] || 'server_update', actor: actor?.displayName || actor?.username || 'Kullanıcı', actorId: String(actor?.id || ''),
    ...(actor?.isBot ? { actorIsBot: true } : {}), ...(details.targetId ? { targetId: String(details.targetId), targetType: details.targetType || inferred?.[2] || 'server' } : {}),
    ...(changes ? { changes } : {}), ...(reason ? { reason } : {}), timestamp: Date.now(),
  }
  server.auditLog = [entry, ...(server.auditLog || [])].slice(0, 500)
}

const respond = (res, payload) => res.set('Cache-Control', 'no-store').json(payload)
const handleApiError = (res, error) => {
  if (error instanceof ServerApiError) return res.status(error.status).json({ message: error.message })
  throw error
}
const serverResponse = (server, req) => ({ server: { ...clientServer(server, server.customInviteCode || '', req.activeUserIds, req.profileForUser), invites: server.invites || [], bans: undefined, updatedAt: Date.now() } })

export async function createServerRecord(req, res) {
  try {
    const name = cleanText(req.body?.name, 100)
    if (!name) fail(400, 'Sunucu adı boş olamaz.')
    const owned = new Set(Object.values(invites).filter(item => String(item.server?.ownerId) === String(req.authUser.id)).map(item => String(item.serverId)))
    if (owned.size >= 100) fail(429, 'En fazla 100 sunucuya sahip olabilirsin.')
    const server = defaultServer(req.authUser, name)
    if (req.body?.icon) server.icon = cleanMedia(req.body.icon)
    appendAudit(server, req.authUser, 'Sunucu oluşturuldu')
    await writeCanonicalServer(server)
    respond(res.status(201), serverResponse(server, req))
  } catch (error) { handleApiError(res, error) }
}

export function getServerRecord(req, res) {
  try {
    const server = getCanonicalServer(req.params.serverId)
    if (!server || !server.members?.some(member => String(member.id) === String(req.authUser.id))) fail(404, 'Sunucu bulunamadı.')
    respond(res, serverResponse(server, req))
  } catch (error) { handleApiError(res, error) }
}

export async function updateServerRecord(req, res) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    if (!previous) fail(404, 'Sunucu bulunamadı.')
    const server = structuredClone(previous)
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const userId = String(req.authUser.id)
    if (!server.members?.some(member => String(member.id) === userId)) fail(403, 'Bu sunucunun üyesi değilsin.')
    const permissions = serverPermissionsFor(server, userId)
    const isOwner = String(server.ownerId) === userId
    const can = permission => permissions.has(permission) || permissions.has('administrator') || (permissions.has('manageServer') && ['manageChannels', 'manageRoles', 'createInvites'].includes(permission))
    const fields = Object.keys(body.updates && typeof body.updates === 'object' ? body.updates : body).filter(key => key !== 'action')
    const updates = body.updates && typeof body.updates === 'object' ? body.updates : body
    if (server.isOfficial && fields.some(field => ['channels', 'categories', 'roles'].includes(field))) fail(403, 'Resmi Duckie sunucusunun yapısı yönetim panelinden değiştirilir.')
    for (const field of fields) {
      if (MANAGE_SERVER_FIELDS.includes(field)) {
        if (!can('manageServer')) fail(403, 'Sunucu ayarlarını değiştirme yetkin yok.')
        const value = updates[field]
        if (field === 'name') { server.name = cleanText(value, 100) || server.name; server.letter = server.name.slice(0, 1).toLocaleUpperCase('tr-TR') }
        else if (field === 'description') server.description = cleanText(value, 1000)
        else if (field === 'icon' || field === 'banner') server[field] = cleanMedia(value)
        else if (field === 'color' || field === 'iconColor') server[field] = cleanColor(value, server[field] || '#087f73')
        else if (field === 'letter') server.letter = cleanText(value, 2) || server.letter
        else if (field === 'access') server.access = value === 'discoverable' ? 'discoverable' : 'invite'
        else if (field === 'communityEnabled') server.communityEnabled = Boolean(value)
        else if (field === 'preferredLocale') server.preferredLocale = /^[a-z]{2}(-[A-Z]{2})?$/.test(String(value || '')) ? String(value) : 'tr'
        else if (field === 'commandPermissions') {
          // Komut izinleri: { [komut veya uygulama kimliği]: [ { type: role|user|channel, id, permission } ] }
          if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 500) fail(400, 'commandPermissions bir nesne olmalı (en çok 500 komut/uygulama).')
          server.commandPermissions = Object.fromEntries(Object.entries(value).map(([key, list]) => {
            if (!Array.isArray(list) || list.length > 100) fail(400, `commandPermissions.${key} en çok 100 kayıtlık bir dizi olmalı.`)
            return [cleanId(key), list.map((entry, index) => {
              if (!['role', 'user', 'channel'].includes(entry?.type) || !cleanId(entry?.id)) fail(400, `commandPermissions.${key}[${index}]: type role, user veya channel; id zorunlu.`)
              return { type: entry.type, id: cleanId(entry.id), permission: entry.permission !== false }
            })]
          }).filter(([, list]) => list.length))
        }
        else if (field === 'customInviteCode') {
          const code = normalizeCode(value)
          if (code) {
            if (!/^[\p{L}\p{N}-]{3,24}$/u.test(code) || RESERVED_INVITE_CODES.has(code)) fail(400, 'Özel davet bağlantısı geçersiz.')
            if (invites[code] && !sameServerId(invites[code].serverId, server.id)) fail(409, 'Bu davet kodu başka bir sunucuda kullanılıyor.')
          }
          server.customInviteCode = code
        } else if (field === 'tag') {
          const tag = value && typeof value === 'object' ? value : {}
          server.tag = { ...(server.tag || {}), ...tag, text: cleanText(tag.text, 4).toLocaleUpperCase('tr-TR'), icon: cleanText(tag.icon || server.tag?.icon || 'sword', 40), color: cleanColor(tag.color, server.tag?.color || '#9b7cff'), enabled: Boolean(tag.enabled) }
        } else {
          const json = JSON.stringify(value ?? null)
          if (json.length > 2_000_000) fail(413, 'Ayar verisi çok büyük.')
          server[field] = JSON.parse(json)
        }
      } else if (field === 'roles') {
        if (!can('manageRoles')) fail(403, 'Rolleri yönetme yetkin yok.')
        server.roles = sanitizeRoles(updates.roles, server, permissions, isOwner, userId)
        const roleIds = new Set(server.roles.map(role => String(role.id)))
        const everyoneId = server.roles.find(role => role.name === '@everyone')?.id
        server.members = (server.members || []).map(member => {
          const kept = (member.roleIds || []).map(String).filter(id => roleIds.has(id))
          return { ...member, roleIds: kept.length ? kept : everyoneId ? [String(everyoneId)] : [] }
        })
      } else if (field === 'channels') {
        if (!can('manageChannels')) fail(403, 'Kanalları yönetme yetkin yok.')
        server.channels = sanitizeChannels(updates.channels, server)
      } else if (field === 'categories') {
        if (!can('manageChannels')) fail(403, 'Kanalları yönetme yetkin yok.')
        server.categories = sanitizeCategories(updates.categories)
      } else if (field === 'invites') {
        if (!can('createInvites')) fail(403, 'Davet oluşturma yetkin yok.')
        server.invites = sanitizeInvites(updates.invites, server)
      } else if (field === 'members') {
        // Takma ad dışında üye listesi istemciden değiştirilemez.
        if (!Array.isArray(updates.members)) fail(400, 'Üye listesi geçersiz.')
        const nicknames = new Map(updates.members.map(member => [String(member?.id), member?.serverNickname]))
        server.members = (server.members || []).map(member => {
          if (!nicknames.has(String(member.id))) return member
          const nickname = cleanText(nicknames.get(String(member.id)), 32)
          const own = String(member.id) === userId
          if (nickname === (member.serverNickname || '')) return member
          if (!own && !can('manageServer') && !permissions.has('manageNicknames')) fail(403, 'Başkasının takma adını değiştirme yetkin yok.')
          return { ...member, serverNickname: nickname }
        })
      } else if (['memberNotes', 'ignoredMemberIds', 'auditLog', 'mutedChannelIds', 'collapsedCategories'].includes(field)) {
        // Kişisel veya sunucunun kendi tuttuğu alanlar; istemciden paylaşılmaz.
      } else if (['ownerId', 'bans', 'removedMemberIds', 'memberTags', 'isOfficial', 'verified', 'id', 'createdAt', 'updatedAt', 'isRemoteSynced', 'allowBotInvites'].includes(field)) {
        // Korunan alanlar sessizce yok sayılır. allowBotInvites eski "Bot davetine izin ver" anahtarıydı; artık
        // bot daveti rol izniyle (inviteBots) verilir, eski istemciler hata almasın diye yok sayılır.
      } else fail(400, `Bilinmeyen sunucu alanı: ${field}`)
    }
    appendAudit(server, req.authUser, body.action, previous)
    await writeCanonicalServer(server, previous)
    for (const invite of server.invites || []) {
      if (!invites[invite.code]) invites[invite.code] = { code: invite.code, serverId: String(server.id), server: structuredClone(server), updatedAt: Date.now() }
    }
    if (server.customInviteCode && !invites[server.customInviteCode]) invites[server.customInviteCode] = { code: server.customInviteCode, serverId: String(server.id), server: structuredClone(server), updatedAt: Date.now() }
    for (const [code, item] of Object.entries(invites)) {
      if (!sameServerId(item.serverId, server.id) || item.storageOnly || code === 'duckie' || code === `${SERVER_STORAGE_PREFIX}${server.id}`) continue
      if (code !== server.customInviteCode && !(server.invites || []).some(invite => invite.code === code)) delete invites[code]
    }
    await persist()
    respond(res, serverResponse(server, req))
  } catch (error) { handleApiError(res, error) }
}

export async function createServerChannel(req, res) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    requireServerPermission(previous, req.authUser.id, 'manageChannels', 'Kanal oluşturma yetkin yok.')
    if (previous.isOfficial) fail(403, 'Resmi Duckie sunucusunun yapısı yönetim panelinden değiştirilir.')
    if ((previous.channels || []).length >= 500) fail(400, 'Bu sunucuda en fazla 500 kanal olabilir.')
    const server = structuredClone(previous)
    const categoryId = cleanId(req.body?.categoryId)
    if (categoryId && !(server.categories || []).some(category => String(category.id) === categoryId)) fail(404, 'Kategori bulunamadı.')
    const channel = sanitizeChannel({ ...req.body, id: randomUUID(), categoryId }, null, (server.channels || []).length)
    server.channels = [...(server.channels || []), channel]
    appendAudit(server, req.authUser, { action: `#${channel.name} kanalı oluşturuldu`, type: 'channel_create', targetId: channel.id, targetType: 'channel' })
    await writeCanonicalServer(server, previous)
    respond(res.status(201), { channel, ...serverResponse(server, req) })
  } catch (error) { handleApiError(res, error) }
}

export async function updateServerChannel(req, res) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    requireServerPermission(previous, req.authUser.id, 'manageChannels', 'Kanalı düzenleme yetkin yok.')
    const server = structuredClone(previous)
    const index = (server.channels || []).findIndex(channel => String(channel.id) === String(req.params.channelId))
    if (index < 0) fail(404, 'Kanal bulunamadı.')
    if (server.isOfficial && ['suggestions', 'changelog', 'announcements'].includes(server.channels[index].type)) fail(403, 'Resmi sistem kanalları değiştirilemez.')
    const categoryId = req.body?.categoryId !== undefined ? cleanId(req.body.categoryId) : server.channels[index].categoryId
    if (categoryId && !(server.categories || []).some(category => String(category.id) === categoryId)) fail(404, 'Kategori bulunamadı.')
    server.channels[index] = sanitizeChannel({ ...req.body, categoryId, position: req.body?.position ?? server.channels[index].position }, server.channels[index], index)
    appendAudit(server, req.authUser, { action: `#${server.channels[index].name} kanalı güncellendi`, type: 'channel_update', targetId: server.channels[index].id, targetType: 'channel' }, previous)
    await writeCanonicalServer(server, previous)
    respond(res, { channel: server.channels[index], ...serverResponse(server, req) })
  } catch (error) { handleApiError(res, error) }
}

export async function deleteServerChannel(req, res) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    requireServerPermission(previous, req.authUser.id, 'manageChannels', 'Kanalı silme yetkin yok.')
    const server = structuredClone(previous)
    const channel = (server.channels || []).find(item => String(item.id) === String(req.params.channelId))
    if (!channel) fail(404, 'Kanal bulunamadı.')
    if (server.isOfficial && ['suggestions', 'changelog', 'announcements'].includes(channel.type)) fail(403, 'Resmi sistem kanalları silinemez.')
    server.channels = server.channels.filter(item => item !== channel)
    appendAudit(server, req.authUser, { action: `#${channel.name} kanalı silindi`, type: 'channel_delete', targetId: channel.id, targetType: 'channel' })
    await writeCanonicalServer(server, previous)
    respond(res, { ok: true, ...serverResponse(server, req) })
  } catch (error) { handleApiError(res, error) }
}

export function getServerBans(req, res) {
  try {
    const server = getCanonicalServer(req.params.serverId)
    requireServerPermission(server, req.authUser.id, 'banMembers', 'Yasaklı listesini görme yetkin yok.')
    respond(res, { bans: (server.bans || []).map(id => {
      const profile = req.profileForUser?.(id)
      return { id: String(id), reason: server.banDetails?.[String(id)]?.reason || null, bannedAt: server.banDetails?.[String(id)]?.bannedAt || null, username: profile?.username || '', displayName: profile?.displayName || profile?.username || 'Kullanıcı', avatar: profile?.avatar || null, avatarColor: profile?.avatarColor || '#5865f2' }
    }) })
  } catch (error) { handleApiError(res, error) }
}

export async function removeServerBan(req, res) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    requireServerPermission(previous, req.authUser.id, 'banMembers', 'Yasak kaldırma yetkin yok.')
    const server = structuredClone(previous)
    const userId = String(req.params.userId)
    server.bans = (server.bans || []).filter(id => String(id) !== userId)
    if (server.banDetails) delete server.banDetails[userId]
    appendAudit(server, req.authUser, { action: 'Bir üyenin yasağı kaldırıldı', type: 'member_ban_remove', targetId: userId, targetType: 'user' })
    await writeCanonicalServer(server, previous)
    respond(res, { ok: true })
  } catch (error) { handleApiError(res, error) }
}

export async function setServerDiscoverable(req, res, discoverable) {
  try {
    const previous = getCanonicalServer(req.params.serverId)
    requireServerPermission(previous, req.authUser.id, 'manageServer', 'Keşfet ayarını değiştirme yetkin yok.')
    const server = structuredClone(previous)
    server.access = discoverable ? 'discoverable' : 'invite'
    server.communityEnabled = discoverable
    server.settings = { ...(server.settings || {}), discoverable }
    if (discoverable && req.body && typeof req.body === 'object') {
      if (req.body.description !== undefined) server.description = cleanText(req.body.description, 1000)
      if (Array.isArray(req.body.categories)) server.discoverCategories = req.body.categories.slice(0, 5).map(item => cleanText(item, 40)).filter(Boolean)
    }
    appendAudit(server, req.authUser, discoverable ? 'Sunucu keşfete açıldı' : 'Sunucu keşiften kaldırıldı')
    await writeCanonicalServer(server, previous)
    respond(res, serverResponse(server, req))
  } catch (error) { handleApiError(res, error) }
}

export function searchServers(req, res) {
  const query = cleanText(req.query?.q, 80).toLocaleLowerCase('tr-TR')
  const seen = new Set(), results = []
  for (const item of Object.values(invites)) {
    const server = item.server
    if (!server?.id || seen.has(String(server.id))) continue
    seen.add(String(server.id))
    if ([...deletedServerIds].some(id => sameServerId(id, server.id))) continue
    const latest = getCanonicalServer(server.id)
    if (!latest || latest.access !== 'discoverable' || latest.settings?.discoverable === false) continue
    const haystack = `${latest.name} ${latest.description || ''} ${(latest.discoverCategories || []).join(' ')} ${latest.tag?.enabled ? latest.tag.text : ''}`.toLocaleLowerCase('tr-TR')
    if (query && !haystack.includes(query)) continue
    results.push({ id: String(latest.id), name: latest.name, description: latest.description || '', icon: latest.icon || null, banner: latest.banner || null, verified: Boolean(latest.verified),
      letter: latest.letter || latest.name.slice(0, 1).toLocaleUpperCase('tr-TR'), memberCount: latest.members?.length || 0,
      onlineCount: (latest.members || []).filter(member => req.activeUserIds?.has(String(member.id))).length,
      categories: latest.discoverCategories || [], tag: latest.tag?.enabled ? latest.tag : null, access: latest.access })
  }
  results.sort((left, right) => Number(right.verified) - Number(left.verified) || right.memberCount - left.memberCount || left.name.localeCompare(right.name, 'tr'))
  respond(res, { servers: results.slice(0, 100) })
}

export function getServerTagPreview(req, res) {
  const server = getCanonicalServer(req.params.serverId)
  if (!server || !server.tag?.enabled) return res.status(404).json({ message: 'Sunucu etiketi bulunamadı.' })
  respond(res, { server: { id: String(server.id), name: server.name, icon: server.icon || null, letter: server.letter || server.name.slice(0, 1), memberCount: server.members?.length || 0, access: server.access, verified: Boolean(server.verified) }, tag: server.tag })
}

export { notifyServerChange }

// ---- Botlar ----
// Botu sunucuya sunucu sahibi, yönetici ya da "Bot daveti" (inviteBots) izinli bir rolü olan üye ekleyebilir.
// serverPermissionsFor sahip ve yönetici için tüm izinleri döndürdüğünden tek kontrol yeterli.
export async function installBotToServer(req, res) {
  const previous = getCanonicalServer(String(req.body?.serverId || ''))
  if (!previous) return res.status(404).json({ message: 'Sunucu bulunamadı.' })
  const permissions = serverPermissionsFor(previous, req.authUser.id)
  if (!permissions.has('inviteBots')) return res.status(403).json({ message: 'Bu sunucuya bot eklemek için sunucu sahibi, yönetici ya da "Bot daveti" izni olan bir rolün sahibi olmalısın.', code: 'MISSING_INVITE_BOTS' })
  const bot = req.botForInstall?.(req.params.botId, req.authUser.id)
  if (!bot) return res.status(404).json({ message: 'Bot bulunamadı veya herkese açık değil.' })
  if ((previous.bans || []).map(String).includes(String(bot.id))) return res.status(403).json({ message: 'Bu bot sunucudan engellenmiş.' })
  if ((previous.members || []).some(member => String(member.id) === String(bot.id))) return res.json({ ok: true, alreadyInstalled: true })
  const server = structuredClone(previous)
  addMemberToServer(server, bot)
  // Davet bağlantısındaki izinler (permissions=...) botun kendine ait rolüne yazılır
  const requested = [...new Set((Array.isArray(req.body?.permissions) ? req.body.permissions : String(req.body?.permissions || '').split(/[\s,]+/)).map(String).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission)))]
  const actorPermissions = serverPermissionsFor(previous, req.authUser.id)
  const granted = requested.filter(permission => actorPermissions.has(permission) || actorPermissions.has('administrator'))
  if (granted.length) {
    const roleId = `${server.id}-bot-${bot.id}`
    // Botun rolü kuran kişinin en yüksek rolünün hemen altına konur (sahip kurarsa en üste); eskiden hep en
    // üste konuyordu ve yönetici olmayan biri bot üzerinden herkesi atabiliyordu
    const ordered = [...(server.roles || [])].filter(role => String(role.id) !== roleId).sort((left, right) => Number(left.position ?? 0) - Number(right.position ?? 0))
    const installerRoles = new Set(((server.members || []).find(member => String(member.id) === String(req.authUser.id))?.roleIds || []).map(String))
    const installerTop = String(server.ownerId) === String(req.authUser.id) ? -1 : ordered.findIndex(role => installerRoles.has(String(role.id)) && role.name !== '@everyone')
    const insertAt = installerTop < 0 && String(server.ownerId) !== String(req.authUser.id) ? Math.max(0, ordered.findIndex(role => role.name === '@everyone')) : installerTop + 1
    ordered.splice(insertAt < 0 ? ordered.length : insertAt, 0, { id: roleId, name: bot.displayName, color: '#9da3ae', style: 'solid', icon: '', separateMembers: false, mentionable: false, managed: true, tags: { botId: String(bot.id) }, permissions: granted })
    server.roles = ordered.map((role, position) => ({ ...role, position }))
    server.members = server.members.map(member => String(member.id) === String(bot.id) ? { ...member, roleIds: [...new Set([...(member.roleIds || []), roleId])] } : member)
  }
  appendAudit(server, req.authUser, { action: `${bot.displayName} botu sunucuya eklendi`, type: 'bot_add', targetId: bot.id, targetType: 'user', ...(granted.length ? { changes: [{ key: 'permissions', new: granted }] } : {}) })
  await writeCanonicalServer(server, previous)
  res.json({ ok: true })
}

// Silinen botu üyesi olduğu tüm sunuculardan çıkarır.
export async function removeMemberFromAllServers(userId) {
  const id = String(userId)
  for (const serverId of getSharedServerIdsForMember(id)) {
    const previous = getCanonicalServer(serverId)
    if (!previous) continue
    const server = structuredClone(previous)
    server.members = (server.members || []).filter(member => String(member.id) !== id)
    await writeCanonicalServer(server, previous)
  }
}

// Sunucu kaydını yan modüllerden güvenle değiştirmek için: kopyalar, değiştirir, denetim kaydına yazar, kaydeder.
export async function mutateServer(serverId, mutate, actor = null, action = '') {
  const previous = getCanonicalServer(String(serverId))
  if (!previous) return null
  const server = structuredClone(previous)
  const result = await mutate(server)
  if (result === false) return null
  if (actor && action) appendAudit(server, actor, action, previous)
  await writeCanonicalServer(server, previous)
  return server
}

// Webhook'u kimliğiyle bulur (webhook ile mesaj gönderme için)
export function findWebhook(webhookId) {
  const seen = new Set()
  for (const record of Object.values(invites)) {
    const serverId = String(record?.serverId || '')
    if (!serverId) continue
    // Önce kopyalamadan ara; yalnızca bulunan sunucu kopyalanır (eskiden her istekte tüm sunucular kopyalanıyordu)
    if (seen.has(serverId) || !(record.server?.webhooks || []).some(item => item.id === webhookId)) continue
    seen.add(serverId)
    const server = getCanonicalServer(serverId)
    const webhook = (server?.webhooks || []).find(item => item.id === webhookId)
    if (webhook) return { server, webhook }
  }
  return null
}
