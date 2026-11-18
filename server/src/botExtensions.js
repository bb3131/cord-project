import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { getAccountRecord, getBotRecord, getPublicUserById, isAccountOnline, isUsernameTaken, listAccountRecords, listBotRecords, persistAccounts, publicBotView } from './auth.js'
import {
  ALL_SERVER_PERMISSIONS, addMemberToServer, canViewServerChannel, createServerRecord, getCanonicalServer, getServerChannelPermissions,
  getSharedServerForMember, getSharedServerIdsForMember, listServerIds, mutateServer, serverPermissionsFor, syncMemberProfile, updateServerChannel, updateServerMember, updateServerRecord,
} from './invites.js'
import { broadcastChannelEvent, channelMessageList, deleteRecentMessagesBy, findStoredMessage, setMessageFilter, storeAndBroadcast, updateStoredMessage, validateChannel } from './channelMessages.js'
import { cleanMessageParts } from './messageComponents.js'
import { messageLengthError } from './messageLimits.js'
import { emitToMember } from './botGateway.js'

// Duckie Bot API ek uç noktaları. Discord API'sinde olup önceki Duckie sürümünde eksik kalan her şey:
// bot profili ve durumu, üye listeleme/arama, rol uç noktaları, yasak ayrıntıları ve toplu yasak,
// izin istisnaları, tek mesaj, tepki listesi, duyuru kanalı takibi ve yayınlama, forum gönderileri,
// özel alt başlıklar ve üyeleri, sahne oturumları, AutoMod, davet yönetimi, hoş geldin ekranı,
// katılım akışı (onboarding), widget, özel davet bağlantısı, üye budama, sunucu şablonları,
// entegrasyonlar, ses efektleri (soundboard), uygulama emojileri, bağlantılı roller ve test hakları.
// Ayrıntılı belge: client/src/pages/DevelopersDocsPage.jsx (duckie.com.tr/developers)

const fail = (res, status, message, code) => res.status(status).json({ message, ...(code ? { code } : {}) })
const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : ''
const hash = value => createHash('sha256').update(String(value)).digest('hex')
const clamp = (value, min, max, fallback) => { const number = Number(value); return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback }

// Mevcut bir istek işleyicisini (updateServerRecord gibi) aynı izin denetimleriyle iç çağrı olarak çalıştırır
export async function invoke(handler, req, { body, params, query } = {}) {
  const fake = { authUser: req.authUser, activeUserIds: req.activeUserIds, profileForUser: req.profileForUser, headers: req.headers, get: name => req.get?.(name), body: body ?? req.body, params: { ...(req.params || {}), ...(params || {}) }, query: { ...(req.query || {}), ...(query || {}) } }
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this },
      set() { return this },
      json(payload) { resolve({ status: this.statusCode, body: payload }); return this },
      end() { resolve({ status: this.statusCode, body: null }); return this },
      send(payload) { resolve({ status: this.statusCode, body: payload }); return this },
    }
    Promise.resolve(handler(fake, res)).catch(reject)
  })
}
const forward = (res, result) => result.body === null ? res.status(result.status).end() : res.status(result.status).json(result.body)

// Sunucu üyesi ve izin denetimi
function memberServer(req, res) {
  const server = getSharedServerForMember(String(req.params.serverId || ''), req.authUser.id)
  if (!server) { fail(res, 403, 'Bu sunucunun üyesi değilsin.', 'UNKNOWN_SERVER'); return null }
  return server
}
const can = (server, userId, ...permissions) => {
  const set = serverPermissionsFor(server, userId)
  return String(server.ownerId) === String(userId) || set.has('administrator') || permissions.some(permission => set.has(permission))
}
function requirePermission(req, res, ...permissions) {
  const server = memberServer(req, res)
  if (!server) return null
  if (!can(server, req.authUser.id, ...permissions)) { fail(res, 403, `Bu işlem için şu izinlerden biri gerekir: ${permissions.join(', ')}.`, 'MISSING_PERMISSIONS'); return null }
  return server
}
// Rol hiyerarşisi: küçük position daha yüksek roldür; @everyone en alttadır
const highestRolePosition = (server, userId) => {
  if (String(server.ownerId) === String(userId)) return -1
  const roleIds = new Set((server.members?.find(member => String(member.id) === String(userId))?.roleIds || []).map(String))
  const positions = (server.roles || []).filter(role => roleIds.has(String(role.id)) && role.name !== '@everyone').map(role => Number(role.position ?? 999))
  return positions.length ? Math.min(...positions) : Infinity
}

// ---------------------------------------------------------------- Görünümler
const roleView = role => ({
  id: String(role.id), name: role.name, color: role.color || '#9da3ae', position: role.position ?? 0, permissions: role.permissions || [],
  hoist: Boolean(role.separateMembers), mentionable: Boolean(role.mentionable), icon: role.icon || null, unicodeEmoji: role.unicodeEmoji || null,
  managed: Boolean(role.managed), tags: role.tags || null, style: role.style || 'solid', everyone: role.name === '@everyone',
  ...(role.connectionRequirements?.length ? { connectionRequirements: role.connectionRequirements } : {}),
})
function memberView(server, member, { presences = false } = {}) {
  const profile = getPublicUserById(member.id)
  return {
    user: { id: String(member.id), username: profile?.username || member.username || '', displayName: profile?.displayName || member.displayName || '', avatar: profile?.avatar || member.avatar || null, isBot: Boolean(member.isBot || profile?.isBot) },
    nickname: member.serverNickname || null, roleIds: (member.roleIds || []).map(String), joinedAt: member.joinedAt ? new Date(member.joinedAt).toISOString() : null,
    timeoutUntil: Number(member.timeoutUntil) > Date.now() ? new Date(Number(member.timeoutUntil)).toISOString() : null, pending: Boolean(member.pending), temporary: Boolean(member.temporary),
    permissions: [...serverPermissionsFor(server, member.id)],
    ...(presences ? { presence: { status: isAccountOnline(String(member.id)) ? profile?.status || 'online' : 'offline', activity: profile?.activity || null } } : {}),
  }
}
const publicUser = userId => {
  const profile = getPublicUserById(userId)
  if (!profile) return null
  return { id: String(userId), username: profile.username, displayName: profile.displayName || profile.username, avatar: profile.avatar || null, banner: profile.banner || null, bio: profile.bio || '', isBot: Boolean(profile.isBot), badges: profile.badges || [], createdAt: profile.createdAt || null }
}

// ================================================================ Bot kimliği ve durumu
// Durum: online | idle | dnd | invisible. Etkinlik türleri: playing, streaming, listening, watching, competing, custom.
export const ACTIVITY_TYPES = { playing: 'Oynuyor', streaming: 'Yayında', listening: 'Dinliyor', watching: 'İzliyor', competing: 'Yarışıyor', custom: '' }
export function cleanPresence(input = {}) {
  const status = ['online', 'idle', 'dnd', 'invisible'].includes(input.status) ? input.status : 'online'
  const list = Array.isArray(input.activities) ? input.activities : input.activity ? [input.activity] : []
  const activities = list.slice(0, 1).map(activity => {
    const type = Object.hasOwn(ACTIVITY_TYPES, activity?.type) ? activity.type : 'playing'
    const name = text(activity?.name, 128)
    const state = text(activity?.state, 128)
    if (!name && !(type === 'custom' && state)) throw Object.assign(new Error('Etkinlik adı (name) zorunlu.'), { status: 400 })
    const url = type === 'streaming' && /^https:\/\/[^\s]{4,500}$/.test(String(activity?.url || '')) ? activity.url : undefined
    return { type, name: name || state, ...(state ? { state } : {}), ...(text(activity?.details, 128) ? { details: text(activity.details, 128) } : {}), ...(url ? { url } : {}) }
  })
  return { status, activities, afk: Boolean(input.afk) }
}
export async function applyBotPresence(bot, input, broadcastPresence) {
  const presence = cleanPresence(input)
  bot.status = presence.status
  const activity = presence.activities[0]
  bot.activitySharingEnabled = Boolean(activity)
  bot.activity = activity ? { ...activity, source: 'bot', label: ACTIVITY_TYPES[activity.type], startedAt: Date.now() } : null
  bot.customStatus = activity?.type === 'custom' ? activity.state || activity.name : ''
  await persistAccounts()
  await syncMemberProfile(bot)
  broadcastPresence?.(bot.id)
  return { status: presence.status, activities: presence.activities }
}

// ================================================================ AutoMod
const AUTOMOD_TRIGGERS = { keyword: 6, spam: 1, keyword_preset: 1, mention_spam: 1 }
const AUTOMOD_ACTIONS = ['block_message', 'send_alert_message', 'timeout']
// Hazır listeler kısa tutulur; asıl liste sunucunun kendi anahtar sözcükleridir
const PRESETS = {
  profanity: ['amk', 'aq', 'orospu', 'piç', 'siktir', 'yarrak', 'fuck', 'shit', 'bitch', 'motherfucker'],
  sexual_content: ['porno', 'porn', 'nsfw', 'seks', 'sex'],
  slurs: ['nigger', 'faggot', 'retard'],
}
function cleanRule(input, server, previous = {}) {
  const name = text(input.name ?? previous.name, 100)
  if (!name) throw new Error('Kural adı (name) zorunlu.')
  const triggerType = previous.triggerType || (Object.hasOwn(AUTOMOD_TRIGGERS, input.triggerType) ? input.triggerType : null)
  if (!triggerType) throw new Error(`triggerType şunlardan biri olmalı: ${Object.keys(AUTOMOD_TRIGGERS).join(', ')}.`)
  const meta = input.triggerMetadata ?? previous.triggerMetadata ?? {}
  const list = (value, max, each) => (Array.isArray(value) ? value : []).map(item => text(String(item), each)).filter(Boolean).slice(0, max)
  const triggerMetadata = {}
  if (triggerType === 'keyword') {
    triggerMetadata.keywordFilter = list(meta.keywordFilter, 1000, 60)
    triggerMetadata.regexPatterns = list(meta.regexPatterns, 10, 260)
    for (const pattern of triggerMetadata.regexPatterns) { try { new RegExp(pattern, 'iu') } catch { throw new Error(`Geçersiz düzenli ifade: ${pattern}`) } }
    if (!triggerMetadata.keywordFilter.length && !triggerMetadata.regexPatterns.length) throw new Error('keyword kuralında keywordFilter veya regexPatterns olmalı.')
  }
  if (triggerType === 'keyword_preset') {
    triggerMetadata.presets = (Array.isArray(meta.presets) ? meta.presets : []).filter(item => Object.hasOwn(PRESETS, item))
    if (!triggerMetadata.presets.length) throw new Error(`presets şunlardan oluşmalı: ${Object.keys(PRESETS).join(', ')}.`)
  }
  if (['keyword', 'keyword_preset'].includes(triggerType)) triggerMetadata.allowList = list(meta.allowList, 1000, 60)
  if (triggerType === 'mention_spam') {
    triggerMetadata.mentionTotalLimit = clamp(meta.mentionTotalLimit, 1, 50, 5)
    triggerMetadata.mentionRaidProtectionEnabled = Boolean(meta.mentionRaidProtectionEnabled)
  }
  const actions = (Array.isArray(input.actions ?? previous.actions) ? input.actions ?? previous.actions : []).map((action, index) => {
    if (!AUTOMOD_ACTIONS.includes(action?.type)) throw new Error(`actions[${index}].type şunlardan biri olmalı: ${AUTOMOD_ACTIONS.join(', ')}.`)
    if (action.type === 'send_alert_message') {
      const channelId = String(action.metadata?.channelId || '')
      if (!server.channels?.some(channel => String(channel.id) === channelId && channel.type === 'text')) throw new Error(`actions[${index}]: uyarı kanalı (metadata.channelId) bir metin kanalı olmalı.`)
      return { type: action.type, metadata: { channelId } }
    }
    if (action.type === 'timeout') {
      if (!['keyword', 'mention_spam'].includes(triggerType)) throw new Error('timeout eylemi yalnızca keyword ve mention_spam kurallarında kullanılabilir.')
      return { type: action.type, metadata: { durationSeconds: clamp(action.metadata?.durationSeconds, 1, 2419200, 60) } }
    }
    return { type: action.type, metadata: { customMessage: text(action.metadata?.customMessage, 150) || undefined } }
  })
  if (!actions.length) throw new Error('En az bir eylem (actions) gerekli.')
  const ids = (value, valid) => (Array.isArray(value) ? value : []).map(String).filter(valid).slice(0, 50)
  return {
    name, eventType: 'message_send', triggerType, triggerMetadata, actions,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : previous.enabled !== false,
    exemptRoles: ids(input.exemptRoles ?? previous.exemptRoles, id => server.roles?.some(role => String(role.id) === id)).slice(0, 20),
    exemptChannels: ids(input.exemptChannels ?? previous.exemptChannels, id => server.channels?.some(channel => String(channel.id) === id)),
  }
}
// Anahtar sözcük eşleşmesi (Discord ile aynı): "kedi" tam kelime, "kedi*" ile başlayan, "*kedi" ile biten, "*kedi*" içeren
function keywordMatch(content, keyword) {
  const lower = content.toLocaleLowerCase('tr-TR'), word = keyword.toLocaleLowerCase('tr-TR').replace(/^\*|\*$/g, '')
  if (!word) return null
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = keyword.startsWith('*') ? '' : '(?<![\\p{L}\\p{N}])'
  const end = keyword.endsWith('*') ? '' : '(?![\\p{L}\\p{N}])'
  const match = new RegExp(`${start}${escaped}${end}`, 'iu').exec(lower)
  return match ? match[0] : null
}
const recentMessages = new Map() // `${serverId}:${userId}` -> [{ content, at }]
async function automodFilter({ server, channel, author, member, content, moderator }) {
  const rules = (server.automodRules || []).filter(rule => rule.enabled !== false)
  if (!rules.length || moderator || author.isBot && String(author.id) === String(server.ownerId)) return null
  const roleIds = new Set((member?.roleIds || []).map(String))
  for (const rule of rules) {
    if (rule.exemptChannels?.includes(String(channel.id)) || rule.exemptRoles?.some(id => roleIds.has(String(id)))) continue
    let matched = null
    const meta = rule.triggerMetadata || {}
    const allowed = value => (meta.allowList || []).some(word => keywordMatch(value, word))
    if (rule.triggerType === 'keyword') {
      for (const keyword of meta.keywordFilter || []) { const hit = keywordMatch(content, keyword); if (hit && !allowed(hit)) { matched = { keyword, content: hit }; break } }
      if (!matched) for (const pattern of meta.regexPatterns || []) { const hit = new RegExp(pattern, 'iu').exec(content.slice(0, 4000)); if (hit && !allowed(hit[0])) { matched = { keyword: pattern, content: hit[0] }; break } }
    } else if (rule.triggerType === 'keyword_preset') {
      for (const preset of meta.presets || []) for (const keyword of PRESETS[preset] || []) { const hit = keywordMatch(content, keyword); if (hit && !allowed(hit)) { matched = { keyword: preset, content: hit }; break } }
    } else if (rule.triggerType === 'mention_spam') {
      const count = new Set([...(content.match(/<@!?&?[\w-]+>/g) || [])]).size + (/@(everyone|here)/.test(content) ? 1 : 0)
      if (count > (meta.mentionTotalLimit || 5)) matched = { keyword: `${count} bahsetme`, content: '' }
    } else if (rule.triggerType === 'spam') {
      const key = `${server.id}:${author.id}`
      const now = Date.now()
      const list = (recentMessages.get(key) || []).filter(item => now - item.at < 30_000)
      list.push({ content: content.trim().toLocaleLowerCase('tr-TR'), at: now })
      recentMessages.set(key, list.slice(-10))
      const repeats = content.trim() ? list.filter(item => item.content === content.trim().toLocaleLowerCase('tr-TR')).length : 0
      if (repeats >= 3 || list.length >= 8) matched = { keyword: 'spam', content: content.slice(0, 200) }
    }
    if (!matched) continue
    let block = null
    for (const action of rule.actions || []) {
      if (action.type === 'block_message') block = action.metadata?.customMessage || `Mesajın "${rule.name}" kuralına takıldı.`
      if (action.type === 'send_alert_message') {
        const alert = server.channels?.find(item => String(item.id) === String(action.metadata?.channelId))
        if (alert) storeAndBroadcast(server, alert, { id: randomUUID(), author: { id: 'automod', isBot: true, username: 'automod', displayName: 'AutoMod', avatar: null, avatarColor: '#d83c3e' }, content: '', attachments: [], mentionIds: [], reactions: [], pinned: false, automod: true, embeds: [{ title: 'AutoMod bir mesajı engelledi', color: '#d83c3e', fields: [{ name: 'Kural', value: rule.name, inline: true }, { name: 'Kanal', value: `<#${channel.id}>`, inline: true }, { name: 'Üye', value: `<@${author.id}>`, inline: true }, { name: 'Eşleşen', value: text(matched.content || matched.keyword, 200) || '-' }, { name: 'Mesaj', value: text(content, 1000) || '-' }], timestamp: new Date().toISOString() }], timestamp: new Date().toISOString() })
      }
      if (action.type === 'timeout' && String(author.id) !== String(server.ownerId)) await mutateServer(server.id, next => { next.members = (next.members || []).map(item => String(item.id) === String(author.id) ? { ...item, timeoutUntil: Date.now() + action.metadata.durationSeconds * 1000 } : item) }, { id: 'automod', displayName: 'AutoMod', isBot: true }, { action: `AutoMod: ${author.displayName || author.username} zaman aşımına alındı`, type: 'automod_timeout', targetId: author.id, targetType: 'user', reason: rule.name })
      for (const item of server.members || []) if (item.isBot && can(server, item.id, 'manageServer')) emitToMember(item.id, 'automod:action', { serverId: String(server.id), channelId: String(channel.id), userId: String(author.id), ruleId: rule.id, ruleTriggerType: rule.triggerType, action, content: text(content, 4000), matchedKeyword: matched.keyword, matchedContent: matched.content })
    }
    if (block) return { block: true, reason: block, ruleId: rule.id }
  }
  return null
}
setMessageFilter(automodFilter)

// ================================================================ Yardımcılar: davet kodu, şablon kodu
const newCode = (length = 8) => randomBytes(length).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, length).toLowerCase().padEnd(length, '0')
const inviteView = (server, invite, withCounts = false) => {
  const channel = server.channels?.find(item => String(item.id) === String(invite.channelId))
  return {
    code: invite.code, serverId: String(server.id), channelId: invite.channelId || null, channel: channel ? { id: String(channel.id), name: channel.name, type: channel.type } : null,
    server: { id: String(server.id), name: server.name, icon: server.icon || null, description: server.description || '', verified: Boolean(server.verified) },
    uses: invite.uses || 0, maxUses: invite.maxUses || 0, maxAge: invite.maxAge ?? (invite.expiresAt ? Math.round((invite.expiresAt - (invite.createdAt || Date.now())) / 1000) : 0),
    temporary: Boolean(invite.temporary), createdAt: invite.createdAt ? new Date(invite.createdAt).toISOString() : null, expiresAt: invite.expiresAt ? new Date(invite.expiresAt).toISOString() : null,
    inviter: invite.createdBy ? publicUser(invite.createdBy) || { username: invite.createdBy } : null,
    ...(withCounts ? { approximateMemberCount: (server.members || []).length, approximatePresenceCount: (server.members || []).filter(member => isAccountOnline(String(member.id))).length } : {}),
  }
}
// Kanal / rol / kategori kimliklerini yeniden üretir (şablondan sunucu kurarken)
function remapStructure(source, everyoneId) {
  const ids = new Map()
  const map = id => { if (!id) return id; const key = String(id); if (!ids.has(key)) ids.set(key, randomUUID()); return ids.get(key) }
  const sourceEveryone = (source.roles || []).find(role => role.name === '@everyone')
  if (sourceEveryone) ids.set(String(sourceEveryone.id), everyoneId)
  const roles = (source.roles || []).map(role => ({ ...role, id: map(role.id), managed: undefined, tags: undefined }))
  const categories = (source.categories || []).map(category => ({ ...category, id: map(category.id) }))
  const channels = (source.channels || []).filter(channel => channel.type !== 'thread').map(channel => ({ ...channel, id: map(channel.id), categoryId: channel.categoryId ? map(channel.categoryId) : '', overwrites: (channel.overwrites || []).filter(entry => entry.targetType === 'role').map(entry => ({ ...entry, targetId: map(entry.targetId) })) }))
  return { roles, categories, channels }
}
const templateSnapshot = server => ({
  name: server.name, description: server.description || '', icon: server.icon || '', settings: server.settings || {}, preferredLocale: server.preferredLocale || 'tr',
  roles: (server.roles || []).filter(role => !role.managed).map(({ id, name, color, style, icon, permissions, separateMembers, mentionable, unicodeEmoji, position }) => ({ id, name, color, style, icon, permissions, separateMembers, mentionable, unicodeEmoji, position })),
  categories: (server.categories || []).map(({ id, name, position }) => ({ id, name, position })),
  channels: (server.channels || []).filter(channel => channel.type !== 'thread').map(({ id, name, type, topic, position, categoryId, slowMode, nsfw, readOnly, userLimit, overwrites, everyoneCanView, everyoneCanSend, everyoneCanConnect }) => ({ id, name, type, topic, position, categoryId, slowMode, nsfw, readOnly, userLimit, overwrites, everyoneCanView, everyoneCanSend, everyoneCanConnect })),
})
// Şablonlar sunucu kaydında tutulur; kod → sunucu araması için tüm sunuculara bakılır
function findTemplate(code) {
  for (const serverId of listServerIds()) {
    const server = getCanonicalServer(serverId)
    const template = (server?.templates || []).find(item => item.code === String(code))
    if (template) return { server, template }
  }
  return null
}
const templateView = (template, server) => ({ code: template.code, name: template.name, description: template.description || '', usageCount: template.usageCount || 0, creatorId: template.creatorId, createdAt: new Date(template.createdAt).toISOString(), updatedAt: new Date(template.updatedAt || template.createdAt).toISOString(), sourceServerId: String(server.id), serializedSourceServer: template.snapshot, isDirty: JSON.stringify(templateSnapshot(server)) !== JSON.stringify(template.snapshot) })

// ================================================================ Rotalar
export function registerBotExtensions(app, { bot, authenticate, safe, broadcastPresence, activeUserIds, voiceMembers }) {
  const V1 = '/api/bot/v1'
  const withContext = (req, _res, next) => { req.activeUserIds = activeUserIds(); req.profileForUser = getPublicUserById; next() }

  // ---- Gateway bilgisi ve önerilen shard sayısı (1000 sunucu başına bir shard)
  app.get(`${V1}/gateway/bot`, bot, (req, res) => {
    const servers = getSharedServerIdsForMember(req.authUser.id).length
    res.json({ url: String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, ''), path: '/socket.io', transport: 'websocket', shards: Math.max(1, Math.ceil(servers / 1000)), maxShards: 64, servers, sessionStartLimit: { total: 1000, remaining: 1000, resetAfter: 86_400_000, maxConcurrency: 1 } })
  })

  // ---- Bot profili, durumu ve uygulama bilgisi
  app.patch(`${V1}/me`, bot, safe(async (req, res) => {
    const me = req.authUser
    if (req.body?.username !== undefined) {
      const username = String(req.body.username || '').trim().toLowerCase()
      if (!/^[a-z0-9_.-]{2,32}$/.test(username)) return fail(res, 400, 'Kullanıcı adı 2–32 karakter; küçük harf, rakam, _ . - olabilir.')
      if (isUsernameTaken(username, me.id)) return fail(res, 409, 'Bu kullanıcı adı kullanılıyor.', 'USERNAME_TAKEN')
      me.username = username
    }
    if (req.body?.displayName !== undefined || req.body?.name !== undefined) {
      const name = text(req.body.displayName ?? req.body.name, 32)
      if (name.length < 2) return fail(res, 400, 'Görünen ad 2–32 karakter olmalı.')
      me.displayName = name
    }
    if (req.body?.bio !== undefined || req.body?.description !== undefined) me.bio = text(req.body.bio ?? req.body.description, 400)
    if (req.body?.avatarColor !== undefined && /^#[0-9a-f]{6}$/i.test(String(req.body.avatarColor))) me.avatarColor = String(req.body.avatarColor)
    for (const kind of ['avatar', 'banner']) if (req.body?.[kind] === null) { me[kind] = null; if (kind === 'avatar') me.avatarMediaType = '' }
    await persistAccounts()
    await syncMemberProfile(me)
    broadcastPresence(me.id)
    res.json({ bot: publicBotView(me) })
  }))
  app.patch(`${V1}/me/presence`, bot, safe(async (req, res) => {
    try { res.json({ presence: await applyBotPresence(req.authUser, req.body || {}, broadcastPresence) }) } catch (error) { fail(res, error.status || 400, error.message) }
  }))
  app.get(`${V1}/users/:userId`, bot, (req, res) => {
    const user = req.params.userId === '@me' ? publicUser(req.authUser.id) : publicUser(req.params.userId)
    if (!user) return fail(res, 404, 'Kullanıcı bulunamadı.', 'UNKNOWN_USER')
    res.json({ user })
  })
  const applicationView = me => ({
    id: me.id, name: me.displayName, description: me.bio || '', avatar: me.avatar || null, tags: me.botTags || [], public: Boolean(me.botPublic),
    owner: publicUser(me.botOwnerId), approximateServerCount: getSharedServerIdsForMember(me.id).length, approximateUserInstallCount: listAccountRecords().filter(user => (user.installedApps || []).includes(me.id)).length,
    interactionsEndpointUrl: me.botInteractionsUrl || null, roleConnectionsVerificationUrl: me.botRoleConnectionsUrl || null, activityUrl: me.botActivityUrl || null,
    installParams: me.botInstallParams || { scopes: ['bot', 'applications.commands'], permissions: [] }, integrationTypesConfig: me.botIntegrationTypes || { server: true, user: false },
    messageContentIntent: me.botMessageContent !== false, emojiCount: (me.botEmojis || []).length,
  })
  app.get(`${V1}/applications/@me`, bot, (req, res) => res.json({ application: applicationView(req.authUser) }))
  app.patch(`${V1}/applications/@me`, bot, safe(async (req, res) => {
    const me = req.authUser
    if (req.body?.description !== undefined) me.bio = text(req.body.description, 400)
    if (req.body?.tags !== undefined) me.botTags = [...new Set((Array.isArray(req.body.tags) ? req.body.tags : []).map(tag => text(String(tag), 20)).filter(Boolean))].slice(0, 5)
    if (req.body?.installParams !== undefined) me.botInstallParams = { scopes: (req.body.installParams?.scopes || ['bot']).filter(scope => ['bot', 'applications.commands'].includes(scope)), permissions: (req.body.installParams?.permissions || []).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission)) }
    if (req.body?.integrationTypesConfig !== undefined) me.botIntegrationTypes = { server: req.body.integrationTypesConfig?.server !== false, user: Boolean(req.body.integrationTypesConfig?.user) }
    if (req.body?.roleConnectionsVerificationUrl !== undefined) me.botRoleConnectionsUrl = /^https:\/\/[^\s]{4,500}$/.test(String(req.body.roleConnectionsVerificationUrl || '')) ? req.body.roleConnectionsVerificationUrl : null
    await persistAccounts()
    res.json({ application: applicationView(me) })
  }))

  // ---- Komut izinleri: bu uygulamanın komutları için sunucudaki kurallar (sunucu yöneticisi yazar)
  app.get(`${V1}/servers/:serverId/commands/permissions`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const own = new Set([String(req.authUser.id)])
    const ids = list => (list || []).map(command => createHash('sha256').update(`${req.authUser.id}:${list === req.authUser.botCommands ? 'global' : server.id}:${command.type}:${command.name}`).digest('hex').slice(0, 20))
    for (const id of [...ids(req.authUser.botCommands), ...ids(req.authUser.botServerCommands?.[String(server.id)])]) own.add(id)
    res.json({ permissions: Object.entries(server.commandPermissions || {}).filter(([key]) => own.has(key)).map(([id, permissions]) => ({ id, applicationId: req.authUser.id, serverId: String(server.id), permissions })) })
  })

  // ---- Uygulama emojileri: yalnızca bu uygulamanın kullanabildiği emojiler (<:ad:kimlik>)
  app.get(`${V1}/applications/@me/emojis`, bot, (req, res) => res.json({ emojis: (req.authUser.botEmojis || []).map(({ image, ...emoji }) => ({ ...emoji, url: `/api/application-emojis/${emoji.id}` })) }))
  app.post(`${V1}/applications/@me/emojis`, bot, safe(async (req, res) => {
    const name = String(req.body?.name || '')
    if (!/^[A-Za-z0-9_]{2,32}$/.test(name)) return fail(res, 400, 'Emoji adı 2–32 karakter; harf, rakam ve _ olabilir.')
    const image = String(req.body?.image || '')
    if (!/^data:image\/(png|gif|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 350_000) return fail(res, 400, 'image, en çok 256 KB PNG, GIF, WebP veya JPEG data URL olmalı.')
    const list = req.authUser.botEmojis || []
    if (list.length >= 2000) return fail(res, 400, 'Bir uygulamada en çok 2000 emoji olabilir.')
    if (list.some(emoji => emoji.name === name)) return fail(res, 409, 'Bu adda bir emoji zaten var.')
    const emoji = { id: randomUUID(), name, animated: image.startsWith('data:image/gif'), image, createdAt: new Date().toISOString() }
    req.authUser.botEmojis = [...list, emoji]
    await persistAccounts()
    res.status(201).json({ emoji: { ...emoji, image: undefined, url: `/api/application-emojis/${emoji.id}` } })
  }))
  app.patch(`${V1}/applications/@me/emojis/:emojiId`, bot, safe(async (req, res) => {
    const emoji = (req.authUser.botEmojis || []).find(item => item.id === req.params.emojiId)
    if (!emoji) return fail(res, 404, 'Emoji bulunamadı.', 'UNKNOWN_EMOJI')
    if (!/^[A-Za-z0-9_]{2,32}$/.test(String(req.body?.name || ''))) return fail(res, 400, 'Emoji adı 2–32 karakter; harf, rakam ve _ olabilir.')
    emoji.name = String(req.body.name)
    await persistAccounts()
    res.json({ emoji: { ...emoji, image: undefined, url: `/api/application-emojis/${emoji.id}` } })
  }))
  app.delete(`${V1}/applications/@me/emojis/:emojiId`, bot, safe(async (req, res) => {
    const before = (req.authUser.botEmojis || []).length
    req.authUser.botEmojis = (req.authUser.botEmojis || []).filter(item => item.id !== req.params.emojiId)
    if (req.authUser.botEmojis.length === before) return fail(res, 404, 'Emoji bulunamadı.', 'UNKNOWN_EMOJI')
    await persistAccounts()
    res.status(204).end()
  }))
  // Herkese açık emoji görseli (mesajlarda <:ad:kimlik> çizilirken)
  app.get('/api/application-emojis/:emojiId', (req, res) => {
    for (const user of listBotRecords()) {
      const emoji = (user.botEmojis || []).find(item => item.id === req.params.emojiId)
      if (!emoji) continue
      const [, type, data] = /^data:([^;]+);base64,(.+)$/.exec(emoji.image) || []
      return res.set('Cache-Control', 'public, max-age=86400').type(type).send(Buffer.from(data, 'base64'))
    }
    res.status(404).end()
  })

  // ---- Üyeler: sayfalı liste, arama, tek üye, rol ekle/çıkar, takma ad, atma
  app.get(`${V1}/servers/:serverId/members`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const limit = clamp(req.query.limit, 1, 1000, 100)
    const sorted = [...(server.members || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    const start = req.query.after ? sorted.findIndex(member => String(member.id) > String(req.query.after)) : 0
    const page = start < 0 ? [] : sorted.slice(start, start + limit)
    res.json({ members: page.map(member => memberView(server, member, { presences: req.query.presences === 'true' })), total: sorted.length, hasMore: start >= 0 && start + limit < sorted.length })
  })
  app.get(`${V1}/servers/:serverId/members/search`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const query = String(req.query.query || req.query.q || '').trim().toLocaleLowerCase('tr-TR')
    if (!query) return fail(res, 400, 'query zorunlu.')
    const limit = clamp(req.query.limit, 1, 1000, 25)
    const found = (server.members || []).filter(member => {
      const profile = getPublicUserById(member.id)
      return [profile?.username, profile?.displayName, member.serverNickname, member.username, member.displayName].some(value => String(value || '').toLocaleLowerCase('tr-TR').startsWith(query))
    }).slice(0, limit)
    res.json({ members: found.map(member => memberView(server, member)) })
  })
  app.get(`${V1}/servers/:serverId/members/:userId`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const id = req.params.userId === '@me' ? String(req.authUser.id) : String(req.params.userId)
    const member = server.members?.find(item => String(item.id) === id)
    if (!member) return fail(res, 404, 'Üye bulunamadı.', 'UNKNOWN_MEMBER')
    res.json({ member: memberView(server, member, { presences: true }) })
  })
  for (const [method, enabled] of [['put', true], ['delete', false]]) {
    app[method](`${V1}/servers/:serverId/members/:userId/roles/:roleId`, bot, safe(async (req, res) => {
      const result = await invoke(updateServerMember, req, { body: { operation: 'role', roleId: req.params.roleId, enabled, reason: req.body?.reason } })
      if (result.status >= 400) return forward(res, result)
      res.status(204).end()
    }))
  }
  app.patch(`${V1}/servers/:serverId/members/@me`, bot, safe(async (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const result = await invoke(updateServerRecord, req, { body: { members: [{ id: req.authUser.id, serverNickname: text(req.body?.nickname ?? '', 32) }], action: 'Bot takma adını değiştirdi' } })
    if (result.status >= 400) return forward(res, result)
    res.json({ member: memberView(getCanonicalServer(server.id), getCanonicalServer(server.id).members.find(item => String(item.id) === String(req.authUser.id))) })
  }))
  app.delete(`${V1}/servers/:serverId/members/:userId`, bot, safe(async (req, res) => {
    const result = await invoke(updateServerMember, req, { body: { operation: 'kick', reason: req.body?.reason } })
    if (result.status >= 400) return forward(res, result)
    res.status(204).end()
  }))
  // guilds.join: kullanıcının izin verdiği OAuth2 anahtarıyla onu sunucuya ekle
  app.put(`${V1}/servers/:serverId/members/:userId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'createInvites', 'manageServer')
    if (!server) return
    const userId = String(req.params.userId)
    if (server.members?.some(member => String(member.id) === userId)) return res.status(204).end()
    const user = getAccountRecord(userId)
    const grant = user?.appGrants?.[req.authUser.id]
    const token = String(req.body?.accessToken || '')
    if (!grant || !token || hash(token) !== grant.accessHash || grant.expiresAt < Date.now()) return fail(res, 401, 'accessToken geçersiz veya bu kullanıcıya ait değil.', 'INVALID_ACCESS_TOKEN')
    if (!grant.scopes.includes('guilds.join')) return fail(res, 403, 'Bu işlem için kullanıcı "guilds.join" kapsamına izin vermiş olmalı.', 'MISSING_SCOPE')
    if ((server.bans || []).map(String).includes(userId)) return fail(res, 403, 'Kullanıcı bu sunucudan yasaklı.', 'USER_BANNED')
    const roleIds = (Array.isArray(req.body?.roles) ? req.body.roles : []).map(String).filter(id => server.roles?.some(role => String(role.id) === id && !role.managed && Number(role.position ?? 999) > highestRolePosition(server, req.authUser.id)))
    const next = await mutateServer(server.id, draft => {
      addMemberToServer(draft, { ...getPublicUserById(userId), id: userId })
      draft.members = draft.members.map(member => String(member.id) === userId ? { ...member, roleIds: [...new Set([...(member.roleIds || []), ...roleIds])], ...(req.body?.nickname ? { serverNickname: text(req.body.nickname, 32) } : {}) } : member)
    }, req.authUser, { action: `${user.displayName || user.username} uygulama tarafından sunucuya eklendi`, type: 'member_add', targetId: userId, targetType: 'user' })
    res.status(201).json({ member: memberView(next, next.members.find(member => String(member.id) === userId)) })
  }))

  // ---- Üye budama: rolü olmayan, çevrimdışı ve belirtilen gün boyunca bu sunucuda yazmamış üyeler
  const pruneCandidates = (server, days, includeRoles = []) => {
    const since = Date.now() - days * 86400_000
    const everyoneId = String((server.roles || []).find(role => role.name === '@everyone')?.id || '')
    const lastMessage = new Map()
    for (const channel of server.channels || []) for (const message of channelMessageList(server.id, channel.id)) {
      const at = Date.parse(message.timestamp) || 0
      if (at > (lastMessage.get(message.author?.id) || 0)) lastMessage.set(message.author?.id, at)
    }
    return (server.members || []).filter(member => {
      if (member.isBot || String(member.id) === String(server.ownerId) || isAccountOnline(String(member.id))) return false
      const roles = (member.roleIds || []).map(String).filter(id => id !== everyoneId)
      if (roles.some(id => !includeRoles.includes(id))) return false
      return (Number(member.joinedAt) || 0) < since && (lastMessage.get(String(member.id)) || 0) < since
    })
  }
  app.get(`${V1}/servers/:serverId/prune`, bot, (req, res) => {
    const server = requirePermission(req, res, 'kickMembers', 'manageServer')
    if (!server) return
    const includeRoles = String(req.query.includeRoles || '').split(',').filter(Boolean)
    res.json({ pruned: pruneCandidates(server, clamp(req.query.days, 1, 30, 7), includeRoles).length })
  })
  app.post(`${V1}/servers/:serverId/prune`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'kickMembers', 'manageServer')
    if (!server) return
    const days = clamp(req.body?.days, 1, 30, 7)
    const ids = new Set(pruneCandidates(server, days, (req.body?.includeRoles || []).map(String)).map(member => String(member.id)))
    if (ids.size) await mutateServer(server.id, draft => {
      draft.members = draft.members.filter(member => !ids.has(String(member.id)))
      draft.removedMemberIds = [...new Set([...(draft.removedMemberIds || []).map(String), ...ids])]
    }, req.authUser, { action: `${ids.size} etkin olmayan üye budandı (${days} gün)`, type: 'member_prune', changes: [{ key: 'pruned', new: ids.size }, { key: 'days', new: days }], reason: req.body?.reason })
    res.json({ pruned: req.body?.computePruneCount === false ? null : ids.size })
  }))

  // ---- Yasaklar: tek yasak, sebep, geçmiş mesajları silme, toplu yasak
  app.get(`${V1}/servers/:serverId/bans/:userId`, bot, (req, res) => {
    const server = requirePermission(req, res, 'banMembers')
    if (!server) return
    const id = String(req.params.userId)
    if (!(server.bans || []).map(String).includes(id)) return fail(res, 404, 'Yasak bulunamadı.', 'UNKNOWN_BAN')
    res.json({ ban: { user: publicUser(id), reason: server.banDetails?.[id]?.reason || null, bannedAt: server.banDetails?.[id]?.bannedAt ? new Date(server.banDetails[id].bannedAt).toISOString() : null, bannedBy: server.banDetails?.[id]?.bannedBy || null } })
  })
  const banUser = async (req, server, userId, reason, deleteMessageSeconds) => {
    if (server.members?.some(member => String(member.id) === userId)) {
      const result = await invoke(updateServerMember, req, { params: { userId }, body: { operation: 'ban', reason } })
      if (result.status >= 400) return result
    } else {
      if (String(server.ownerId) === userId) return { status: 400, body: { message: 'Sunucu sahibi yasaklanamaz.' } }
      await mutateServer(server.id, draft => {
        draft.bans = [...new Set([...(draft.bans || []).map(String), userId])]
        draft.banDetails = { ...(draft.banDetails || {}), [userId]: { reason: text(reason || '', 512) || null, bannedBy: String(req.authUser.id), bannedAt: Date.now() } }
      }, req.authUser, { action: 'Sunucuda olmayan bir kullanıcı yasaklandı', type: 'member_ban_add', targetId: userId, targetType: 'user', reason })
    }
    if (deleteMessageSeconds) deleteRecentMessagesBy(getCanonicalServer(server.id), userId, deleteMessageSeconds)
    return { status: 204, body: null }
  }
  app.put(`${V1}/servers/:serverId/bans/:userId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'banMembers')
    if (!server) return
    forward(res, await banUser(req, server, String(req.params.userId), req.body?.reason, clamp(req.body?.deleteMessageSeconds, 0, 604800, 0)))
  }))
  app.post(`${V1}/servers/:serverId/bulk-ban`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'banMembers')
    if (!server) return
    const ids = [...new Set((Array.isArray(req.body?.userIds) ? req.body.userIds : []).map(String))]
    if (!ids.length || ids.length > 200) return fail(res, 400, 'userIds 1–200 kullanıcı kimliği içermeli.')
    const bannedUsers = [], failedUsers = []
    for (const id of ids) {
      const current = getCanonicalServer(server.id)
      const result = await banUser(req, current, id, req.body?.reason, clamp(req.body?.deleteMessageSeconds, 0, 604800, 0))
      ;(result.status < 400 ? bannedUsers : failedUsers).push(id)
    }
    if (!bannedUsers.length) return fail(res, 500, 'Hiçbir kullanıcı yasaklanamadı.', 'BULK_BAN_FAILED')
    res.json({ bannedUsers, failedUsers })
  }))

  // ---- Roller: rol başına oluştur / düzenle / sil ve sıralama
  const roleList = server => [...(server.roles || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const saveRoles = async (req, res, roles, action) => {
    const result = await invoke(updateServerRecord, req, { body: { roles, action } })
    if (result.status >= 400) { forward(res, result); return null }
    return getCanonicalServer(req.params.serverId)
  }
  const cleanRoleInput = (body, previous = {}) => ({
    ...previous,
    ...(body.name !== undefined ? { name: text(body.name, 100) || previous.name || 'yeni rol' } : {}),
    ...(body.color !== undefined ? { color: typeof body.color === 'number' ? `#${body.color.toString(16).padStart(6, '0')}` : body.color } : {}),
    ...(body.permissions !== undefined ? { permissions: body.permissions } : {}),
    ...(body.hoist !== undefined ? { separateMembers: Boolean(body.hoist) } : {}),
    ...(body.mentionable !== undefined ? { mentionable: Boolean(body.mentionable) } : {}),
    ...(body.icon !== undefined ? { icon: body.icon || '' } : {}),
    ...(body.unicodeEmoji !== undefined ? { unicodeEmoji: body.unicodeEmoji || '' } : {}),
  })
  app.get(`${V1}/servers/:serverId/roles`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (server) res.json({ roles: roleList(server).map(roleView) })
  })
  app.get(`${V1}/servers/:serverId/roles/:roleId`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const role = server.roles?.find(item => String(item.id) === String(req.params.roleId))
    if (!role) return fail(res, 404, 'Rol bulunamadı.', 'UNKNOWN_ROLE')
    res.json({ role: roleView(role) })
  })
  app.post(`${V1}/servers/:serverId/roles`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageServer')
    if (!server) return
    const list = roleList(server)
    if (list.length >= 250) return fail(res, 400, 'Bir sunucuda en çok 250 rol olabilir.')
    const id = randomUUID()
    // Yeni rol, botun en yüksek rolünün hemen altına eklenir (Discord'da en alta eklenir, sonra taşınır)
    const insertAt = Math.min(list.length, Math.max(0, highestRolePosition(server, req.authUser.id) + 1))
    const everyone = list.filter(role => role.name === '@everyone')
    const others = list.filter(role => role.name !== '@everyone')
    others.splice(Math.min(insertAt, others.length), 0, cleanRoleInput(req.body || {}, { id, name: 'yeni rol', permissions: [] }))
    const next = await saveRoles(req, res, [...others, ...everyone], { action: `${text(req.body?.name, 100) || 'yeni rol'} rolü oluşturuldu`, type: 'role_create', targetId: id, targetType: 'role' })
    if (next) res.status(201).json({ role: roleView(next.roles.find(role => String(role.id) === id)) })
  }))
  app.patch(`${V1}/servers/:serverId/roles/:roleId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageServer')
    if (!server) return
    const role = server.roles?.find(item => String(item.id) === String(req.params.roleId))
    if (!role) return fail(res, 404, 'Rol bulunamadı.', 'UNKNOWN_ROLE')
    if (role.name !== '@everyone' && Number(role.position ?? 999) <= highestRolePosition(server, req.authUser.id)) return fail(res, 403, 'Kendi en yüksek rolüne eşit veya ondan yüksek bir rolü düzenleyemezsin.', 'ROLE_HIERARCHY')
    const next = await saveRoles(req, res, roleList(server).map(item => item === role ? cleanRoleInput(req.body || {}, item) : item), { action: `${role.name} rolü güncellendi`, type: 'role_update', targetId: role.id, targetType: 'role' })
    if (next) res.json({ role: roleView(next.roles.find(item => String(item.id) === String(role.id))) })
  }))
  app.delete(`${V1}/servers/:serverId/roles/:roleId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageServer')
    if (!server) return
    const role = server.roles?.find(item => String(item.id) === String(req.params.roleId))
    if (!role) return fail(res, 404, 'Rol bulunamadı.', 'UNKNOWN_ROLE')
    if (role.name === '@everyone') return fail(res, 400, '@everyone rolü silinemez.')
    if (Number(role.position ?? 999) <= highestRolePosition(server, req.authUser.id)) return fail(res, 403, 'Kendi en yüksek rolüne eşit veya ondan yüksek bir rolü silemezsin.', 'ROLE_HIERARCHY')
    const next = await saveRoles(req, res, roleList(server).filter(item => item !== role), { action: `${role.name} rolü silindi`, type: 'role_delete', targetId: role.id, targetType: 'role' })
    if (next) res.status(204).end()
  }))
  app.patch(`${V1}/servers/:serverId/roles`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageServer')
    if (!server) return
    const moves = Array.isArray(req.body) ? req.body : []
    if (!moves.length) return fail(res, 400, 'Gövde [{ id, position }] dizisi olmalı.')
    const own = highestRolePosition(server, req.authUser.id)
    const list = roleList(server)
    for (const move of moves) {
      const role = list.find(item => String(item.id) === String(move?.id))
      if (!role || role.name === '@everyone') return fail(res, 400, `Rol taşınamaz: ${move?.id}`)
      if (Number(role.position ?? 999) <= own || Number(move.position) <= own) return fail(res, 403, 'Rolleri yalnızca kendi en yüksek rolünün altına taşıyabilirsin.', 'ROLE_HIERARCHY')
    }
    const others = list.filter(role => role.name !== '@everyone')
    for (const move of moves) {
      const index = others.findIndex(role => String(role.id) === String(move.id))
      const [role] = others.splice(index, 1)
      others.splice(clamp(move.position, 0, others.length, others.length), 0, role)
    }
    const next = await saveRoles(req, res, [...others, ...list.filter(role => role.name === '@everyone')], { action: 'Rol sıralaması değişti', type: 'role_update' })
    if (next) res.json({ roles: roleList(next).map(roleView) })
  }))

  // ---- Kanal izin istisnaları (overwrite)
  app.put(`${V1}/servers/:serverId/channels/:channelId/permissions/:targetId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageChannels', 'manageServer')
    if (!server) return
    const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId))
    if (!channel) return fail(res, 404, 'Kanal bulunamadı.', 'UNKNOWN_CHANNEL')
    const targetType = req.body?.type === 'member' ? 'member' : 'role'
    const targetId = String(req.params.targetId)
    if (targetType === 'role' && !server.roles?.some(role => String(role.id) === targetId)) return fail(res, 404, 'Rol bulunamadı.', 'UNKNOWN_ROLE')
    if (targetType === 'member' && !server.members?.some(member => String(member.id) === targetId)) return fail(res, 404, 'Üye bulunamadı.', 'UNKNOWN_MEMBER')
    const clean = list => (Array.isArray(list) ? list : []).map(String).filter(permission => ALL_SERVER_PERMISSIONS.includes(permission))
    // Bot sahip olmadığı izni bir istisnayla veremez
    const own = getServerChannelPermissions(server, channel, req.authUser.id)
    const allow = clean(req.body?.allow), deny = clean(req.body?.deny)
    if (!can(server, req.authUser.id, 'administrator') && allow.some(permission => !own.has(permission))) return fail(res, 403, 'Kendinde olmayan bir izni istisnayla veremezsin.', 'MISSING_PERMISSIONS')
    const overwrites = [...(channel.overwrites || []).filter(entry => !(String(entry.targetId) === targetId && entry.targetType === targetType)), { targetType, targetId, allow, deny }]
    const result = await invoke(updateServerChannel, req, { body: { overwrites } })
    if (result.status >= 400) return forward(res, result)
    res.status(204).end()
  }))
  app.delete(`${V1}/servers/:serverId/channels/:channelId/permissions/:targetId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageChannels', 'manageServer')
    if (!server) return
    const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId))
    if (!channel) return fail(res, 404, 'Kanal bulunamadı.', 'UNKNOWN_CHANNEL')
    const result = await invoke(updateServerChannel, req, { body: { overwrites: (channel.overwrites || []).filter(entry => String(entry.targetId) !== String(req.params.targetId)) } })
    if (result.status >= 400) return forward(res, result)
    res.status(204).end()
  }))

  // ---- Mesajlar: tek mesaj, tepki listesi, tüm tepkileri silme
  const messageRoute = prefix => {
    app.get(`${prefix}/servers/:serverId/channels/:channelId/messages/:messageId`, prefix === V1 ? bot : authenticate, (req, res) => {
      const channel = validateChannel(req, res)
      if (!channel) return
      if (!channel.permissions.has('readMessageHistory')) return fail(res, 403, 'Bu kanalın mesaj geçmişini okuma iznin yok.', 'MISSING_PERMISSIONS')
      const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
      if (!message) return fail(res, 404, 'Mesaj bulunamadı.', 'UNKNOWN_MESSAGE')
      res.json({ message })
    })
    app.get(`${prefix}/servers/:serverId/channels/:channelId/messages/:messageId/reactions/:emoji`, prefix === V1 ? bot : authenticate, (req, res) => {
      const channel = validateChannel(req, res)
      if (!channel) return
      const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
      if (!message) return fail(res, 404, 'Mesaj bulunamadı.', 'UNKNOWN_MESSAGE')
      const reaction = (message.reactions || []).find(item => item.emoji === String(req.params.emoji))
      const ids = [...(reaction?.userIds || [])].map(String).sort()
      const start = req.query.after ? ids.findIndex(id => id > String(req.query.after)) : 0
      const limit = clamp(req.query.limit, 1, 100, 25)
      res.json({ users: (start < 0 ? [] : ids.slice(start, start + limit)).map(publicUser).filter(Boolean), count: ids.length })
    })
  }
  messageRoute(V1)
  messageRoute('/api')
  const clearReactions = (req, res, emoji) => {
    const channel = validateChannel(req, res)
    if (!channel) return
    if (!can(channel.server, req.authUser.id, 'manageMessages', 'manageServer')) return fail(res, 403, 'Tepkileri temizlemek için mesaj yönetme izni gerekir.', 'MISSING_PERMISSIONS')
    const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
    if (!message) return fail(res, 404, 'Mesaj bulunamadı.', 'UNKNOWN_MESSAGE')
    updateStoredMessage(channel.server, channel.channel, message, { reactions: emoji ? (message.reactions || []).filter(item => item.emoji !== emoji) : [] })
    broadcastChannelEvent(channel.server, channel.channel, emoji ? 'message:reaction:remove-emoji' : 'message:reaction:remove-all', { serverId: channel.serverId, channelId: channel.channelId, messageId: message.id, ...(emoji ? { emoji } : {}) })
    res.status(204).end()
  }
  app.delete(`${V1}/servers/:serverId/channels/:channelId/messages/:messageId/reactions`, bot, (req, res) => clearReactions(req, res, null))
  app.delete(`${V1}/servers/:serverId/channels/:channelId/messages/:messageId/reactions/:emoji/@all`, bot, (req, res) => clearReactions(req, res, String(req.params.emoji)))

  // ---- Duyuru kanalları: takip et (başka sunucunun kanalına webhook) ve yayınla (crosspost)
  app.post(`${V1}/servers/:serverId/channels/:channelId/followers`, bot, safe(async (req, res) => {
    const source = memberServer(req, res)
    if (!source) return
    const channel = source.channels?.find(item => String(item.id) === String(req.params.channelId) && (item.type === 'announcements' || item.announcement))
    if (!channel) return fail(res, 400, 'Yalnızca duyuru kanalları takip edilebilir. Kanalı duyuru kanalı yapmak için "announcement": true ver.', 'NOT_ANNOUNCEMENT_CHANNEL')
    const target = getSharedServerForMember(String(req.body?.targetServerId || ''), req.authUser.id)
    const targetChannel = target?.channels?.find(item => String(item.id) === String(req.body?.webhookChannelId || '') && item.type === 'text')
    if (!targetChannel) return fail(res, 404, 'Hedef metin kanalı bulunamadı (targetServerId ve webhookChannelId).', 'UNKNOWN_CHANNEL')
    if (!can(target, req.authUser.id, 'manageWebhooks', 'manageServer')) return fail(res, 403, 'Hedef sunucuda webhook yönetme iznin olmalı.', 'MISSING_PERMISSIONS')
    const webhook = { id: randomUUID(), name: `${source.name} #${channel.name}`, channelId: String(targetChannel.id), avatar: null, tokenHash: hash(randomBytes(32).toString('base64url')), createdBy: req.authUser.id, createdAt: Date.now(), type: 'channel_follower', sourceServerId: String(source.id), sourceChannelId: String(channel.id) }
    await mutateServer(target.id, draft => { draft.webhooks = [...(draft.webhooks || []), webhook] }, req.authUser, { action: `${source.name} #${channel.name} kanalı takip edildi`, type: 'webhook_create', targetId: webhook.id, targetType: 'webhook' })
    await mutateServer(source.id, draft => { draft.channels = draft.channels.map(item => String(item.id) === String(channel.id) ? { ...item, followers: [...(item.followers || []), { serverId: String(target.id), channelId: String(targetChannel.id), webhookId: webhook.id }] } : item) })
    res.json({ channelId: String(channel.id), webhookId: webhook.id })
  }))
  app.post(`${V1}/servers/:serverId/channels/:channelId/messages/:messageId/crosspost`, bot, safe(async (req, res) => {
    const channel = validateChannel(req, res)
    if (!channel) return
    if (!(channel.channel.type === 'announcements' || channel.channel.announcement)) return fail(res, 400, 'Yalnızca duyuru kanallarındaki mesajlar yayınlanabilir.', 'NOT_ANNOUNCEMENT_CHANNEL')
    const message = findStoredMessage(channel.serverId, channel.channelId, req.params.messageId)
    if (!message) return fail(res, 404, 'Mesaj bulunamadı.', 'UNKNOWN_MESSAGE')
    if (message.author?.id !== req.authUser.id && !can(channel.server, req.authUser.id, 'manageMessages')) return fail(res, 403, 'Başkasının mesajını yayınlamak için mesaj yönetme izni gerekir.', 'MISSING_PERMISSIONS')
    if (message.crossposted) return fail(res, 400, 'Bu mesaj zaten yayınlandı.', 'ALREADY_CROSSPOSTED')
    let delivered = 0
    for (const follower of channel.channel.followers || []) {
      const target = getCanonicalServer(follower.serverId)
      const targetChannel = target?.channels?.find(item => String(item.id) === follower.channelId)
      if (!targetChannel || !(target.webhooks || []).some(item => item.id === follower.webhookId)) continue
      storeAndBroadcast(target, targetChannel, { id: randomUUID(), webhookId: follower.webhookId, author: { id: `webhook:${follower.webhookId}`, isBot: true, webhook: true, username: channel.server.name, displayName: `${channel.server.name} #${channel.channel.name}`, avatar: channel.server.icon || null, avatarColor: '#5865f2' }, content: message.content, embeds: message.embeds || [], attachments: [], mentionIds: [], reactions: [], pinned: false, crosspostedFrom: { serverId: channel.serverId, channelId: channel.channelId, messageId: message.id }, timestamp: new Date().toISOString() })
      delivered += 1
    }
    res.json({ message: updateStoredMessage(channel.server, channel.channel, message, { crossposted: true, flags: [...new Set([...(message.flags || []), 'crossposted'])] }), delivered })
  }))

  // ---- Forum gönderileri: forum kanalında başlık + ilk mesaj
  app.get(`${V1}/servers/:serverId/channels/:channelId/posts`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const forum = server.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'forum')
    if (!forum || !canViewServerChannel(server, forum, req.authUser.id)) return fail(res, 404, 'Forum kanalı bulunamadı.', 'UNKNOWN_CHANNEL')
    res.json({ posts: (server.channels || []).filter(item => item.type === 'thread' && String(item.parentId) === String(forum.id) && (req.query.archived === 'true' || !item.archived)).map(post => ({ id: String(post.id), name: post.name, ownerId: post.threadOwnerId, appliedTags: post.appliedTags || [], archived: Boolean(post.archived), locked: Boolean(post.locked), messageCount: channelMessageList(server.id, post.id).length, createdAt: post.createdAt })), availableTags: forum.availableTags || [] })
  })
  app.post(`${V1}/servers/:serverId/channels/:channelId/posts`, bot, safe(async (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const forum = server.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'forum')
    if (!forum) return fail(res, 404, 'Forum kanalı bulunamadı.', 'UNKNOWN_CHANNEL')
    const permissions = getServerChannelPermissions(server, forum, req.authUser.id)
    if (!permissions.has('viewChannels') || !permissions.has('sendMessages')) return fail(res, 403, 'Bu forumda gönderi açma iznin yok.', 'MISSING_PERMISSIONS')
    const name = text(req.body?.name, 100)
    if (!name) return fail(res, 400, 'Gönderi başlığı (name) zorunlu.')
    let parts
    try { parts = cleanMessageParts(req.body?.message || {}) } catch (error) { return fail(res, 400, error.message) }
    const lengthError = messageLengthError(parts.content)
    if (lengthError) return fail(res, 400, lengthError)
    const tags = (Array.isArray(req.body?.appliedTags) ? req.body.appliedTags : []).map(String).filter(id => (forum.availableTags || []).some(tag => tag.id === id)).slice(0, 5)
    if (forum.requireTag && !tags.length) return fail(res, 400, 'Bu forumda en az bir etiket seçmelisin.')
    const thread = { id: randomUUID(), name, type: 'thread', parentId: String(forum.id), categoryId: forum.categoryId || '', archived: false, threadOwnerId: String(req.authUser.id), appliedTags: tags, forumPost: true, memberIds: [String(req.authUser.id)], autoArchiveDuration: clamp(req.body?.autoArchiveDuration, 60, 10080, 4320), createdAt: Date.now(), position: (server.channels || []).length }
    const next = await mutateServer(server.id, draft => { draft.channels = [...(draft.channels || []), thread] }, req.authUser, { action: `"${name}" forum gönderisi açıldı`, type: 'thread_create', targetId: thread.id, targetType: 'channel' })
    const stored = next.channels.find(item => item.id === thread.id)
    const message = storeAndBroadcast(next, stored, { id: randomUUID(), author: { id: req.authUser.id, isBot: true, username: req.authUser.username, displayName: req.authUser.displayName || req.authUser.username, avatar: req.authUser.avatar || null, avatarColor: req.authUser.avatarColor || '#5865f2' }, content: parts.content, attachments: [], mentionIds: [], reactions: [], pinned: false, ...(parts.embeds.length ? { embeds: parts.embeds } : {}), ...(parts.components.length ? { components: parts.components } : {}), ...(parts.flags.length ? { flags: parts.flags } : {}), timestamp: new Date().toISOString() })
    for (const member of next.members || []) if (canViewServerChannel(next, stored, member.id)) emitToMember(member.id, 'thread:create', { serverId: String(next.id), thread: { id: thread.id, name, parentId: thread.parentId, forumPost: true, appliedTags: tags } })
    res.status(201).json({ post: { id: thread.id, name, appliedTags: tags, parentId: thread.parentId }, message })
  }))
  app.put(`${V1}/servers/:serverId/channels/:channelId/tags`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageChannels', 'manageServer')
    if (!server) return
    const forum = server.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'forum')
    if (!forum) return fail(res, 404, 'Forum kanalı bulunamadı.', 'UNKNOWN_CHANNEL')
    const tags = (Array.isArray(req.body?.tags) ? req.body.tags : []).slice(0, 20).map(tag => ({ id: /^[\w-]{1,40}$/.test(String(tag?.id || '')) ? String(tag.id) : randomUUID(), name: text(tag?.name, 20), emoji: text(tag?.emoji, 32) || null, moderated: Boolean(tag?.moderated) })).filter(tag => tag.name)
    const next = await mutateServer(server.id, draft => { draft.channels = draft.channels.map(item => String(item.id) === String(forum.id) ? { ...item, availableTags: tags, requireTag: Boolean(req.body?.requireTag) } : item) }, req.authUser, { action: `#${forum.name} forum etiketleri güncellendi`, type: 'channel_update', targetId: forum.id, targetType: 'channel' })
    res.json({ availableTags: next.channels.find(item => String(item.id) === String(forum.id)).availableTags })
  }))

  // ---- Alt başlık üyeleri ve özel alt başlıklar
  const threadOf = (req, res) => {
    const server = memberServer(req, res)
    if (!server) return null
    const thread = server.channels?.find(item => String(item.id) === String(req.params.threadId) && item.type === 'thread')
    if (!thread || !canViewServerChannel(server, thread, req.authUser.id)) { fail(res, 404, 'Alt başlık bulunamadı.', 'UNKNOWN_CHANNEL'); return null }
    return { server, thread }
  }
  const setThreadMember = async (req, res, userId, join) => {
    const found = threadOf(req, res)
    if (!found) return
    const { server, thread } = found
    const self = String(userId) === String(req.authUser.id)
    if (!server.members?.some(member => String(member.id) === String(userId))) return fail(res, 404, 'Üye bulunamadı.', 'UNKNOWN_MEMBER')
    const manager = can(server, req.authUser.id, 'manageThreads')
    if (!self && !manager && !(join && thread.private && thread.invitable !== false && (thread.memberIds || []).includes(String(req.authUser.id))) && !(join && !thread.private)) return fail(res, 403, 'Bu alt başlığa üye ekleyip çıkarma iznin yok.', 'MISSING_PERMISSIONS')
    if (thread.archived && !manager) return fail(res, 403, 'Arşivlenmiş alt başlığın üyeleri değiştirilemez.', 'THREAD_ARCHIVED')
    await mutateServer(server.id, draft => {
      draft.channels = draft.channels.map(item => String(item.id) !== String(thread.id) ? item : { ...item, memberIds: join ? [...new Set([...(item.memberIds || []).map(String), String(userId)])] : (item.memberIds || []).map(String).filter(id => id !== String(userId)) })
    })
    res.status(204).end()
  }
  for (const prefix of [V1, '/api']) {
    const auth = prefix === V1 ? bot : authenticate
    app.get(`${prefix}/servers/:serverId/threads/:threadId/members`, auth, (req, res) => {
      const found = threadOf(req, res)
      if (!found) return
      res.json({ members: (found.thread.memberIds || []).map(id => ({ userId: String(id), threadId: String(found.thread.id), user: publicUser(id) })) })
    })
    app.put(`${prefix}/servers/:serverId/threads/:threadId/members/:userId`, auth, safe((req, res) => setThreadMember(req, res, req.params.userId === '@me' ? req.authUser.id : req.params.userId, true)))
    app.delete(`${prefix}/servers/:serverId/threads/:threadId/members/:userId`, auth, safe((req, res) => setThreadMember(req, res, req.params.userId === '@me' ? req.authUser.id : req.params.userId, false)))
  }

  // ---- Sahne oturumları (stage instance)
  const stageView = instance => ({ id: instance.id, channelId: instance.channelId, serverId: instance.serverId, topic: instance.topic, privacyLevel: instance.privacyLevel, scheduledEventId: instance.scheduledEventId || null, createdAt: new Date(instance.createdAt).toISOString() })
  app.get(`${V1}/servers/:serverId/stage-instances`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (server) res.json({ stageInstances: (server.stageInstances || []).map(stageView) })
  })
  app.post(`${V1}/servers/:serverId/stage-instances`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageChannels', 'manageEvents', 'muteMembers')
    if (!server) return
    const channel = server.channels?.find(item => String(item.id) === String(req.body?.channelId || '') && ['stage', 'voice'].includes(item.type))
    if (!channel) return fail(res, 404, 'Sahne olarak kullanılacak ses veya sahne kanalı bulunamadı.', 'UNKNOWN_CHANNEL')
    if ((server.stageInstances || []).some(item => item.channelId === String(channel.id))) return fail(res, 409, 'Bu kanalda zaten bir sahne oturumu var.')
    const topic = text(req.body?.topic, 120)
    if (!topic) return fail(res, 400, 'topic zorunlu (en çok 120 karakter).')
    const instance = { id: randomUUID(), serverId: String(server.id), channelId: String(channel.id), topic, privacyLevel: req.body?.privacyLevel === 'public' ? 'public' : 'server_only', scheduledEventId: req.body?.scheduledEventId ? String(req.body.scheduledEventId) : null, createdAt: Date.now(), createdBy: String(req.authUser.id) }
    await mutateServer(server.id, draft => { draft.stageInstances = [...(draft.stageInstances || []), instance] }, req.authUser, { action: `#${channel.name} sahnesi başladı: ${topic}`, type: 'stage_instance_create', targetId: instance.id, targetType: 'stage' })
    res.status(201).json({ stageInstance: stageView(instance) })
  }))
  app.get(`${V1}/servers/:serverId/stage-instances/:channelId`, bot, (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const instance = (server.stageInstances || []).find(item => item.channelId === String(req.params.channelId))
    if (!instance) return fail(res, 404, 'Sahne oturumu bulunamadı.', 'UNKNOWN_STAGE_INSTANCE')
    res.json({ stageInstance: stageView(instance) })
  })
  app.patch(`${V1}/servers/:serverId/stage-instances/:channelId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageChannels', 'manageEvents', 'muteMembers')
    if (!server) return
    if (!(server.stageInstances || []).some(item => item.channelId === String(req.params.channelId))) return fail(res, 404, 'Sahne oturumu bulunamadı.', 'UNKNOWN_STAGE_INSTANCE')
    const next = await mutateServer(server.id, draft => { draft.stageInstances = draft.stageInstances.map(item => item.channelId !== String(req.params.channelId) ? item : { ...item, ...(req.body?.topic !== undefined ? { topic: text(req.body.topic, 120) || item.topic } : {}), ...(req.body?.privacyLevel !== undefined ? { privacyLevel: req.body.privacyLevel === 'public' ? 'public' : 'server_only' } : {}) }) }, req.authUser, { action: 'Sahne oturumu güncellendi', type: 'stage_instance_update', targetType: 'stage' })
    res.json({ stageInstance: stageView(next.stageInstances.find(item => item.channelId === String(req.params.channelId))) })
  }))
  app.delete(`${V1}/servers/:serverId/stage-instances/:channelId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageChannels', 'manageEvents', 'muteMembers')
    if (!server) return
    if (!(server.stageInstances || []).some(item => item.channelId === String(req.params.channelId))) return fail(res, 404, 'Sahne oturumu bulunamadı.', 'UNKNOWN_STAGE_INSTANCE')
    await mutateServer(server.id, draft => { draft.stageInstances = draft.stageInstances.filter(item => item.channelId !== String(req.params.channelId)) }, req.authUser, { action: 'Sahne oturumu bitti', type: 'stage_instance_delete', targetType: 'stage' })
    res.status(204).end()
  }))

  // ---- AutoMod kuralları
  const ruleView = rule => ({ ...rule, serverId: undefined })
  app.get(`${V1}/servers/:serverId/automod/rules`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (server) res.json({ rules: (server.automodRules || []).map(ruleView) })
  })
  app.get(`${V1}/servers/:serverId/automod/rules/:ruleId`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const rule = (server.automodRules || []).find(item => item.id === req.params.ruleId)
    if (!rule) return fail(res, 404, 'Kural bulunamadı.', 'UNKNOWN_AUTOMOD_RULE')
    res.json({ rule: ruleView(rule) })
  })
  app.post(`${V1}/servers/:serverId/automod/rules`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    let rule
    try { rule = cleanRule(req.body || {}, server) } catch (error) { return fail(res, 400, error.message) }
    const sameType = (server.automodRules || []).filter(item => item.triggerType === rule.triggerType).length
    if (sameType >= AUTOMOD_TRIGGERS[rule.triggerType]) return fail(res, 400, `Bu sunucuda en çok ${AUTOMOD_TRIGGERS[rule.triggerType]} adet ${rule.triggerType} kuralı olabilir.`, 'AUTOMOD_RULE_LIMIT')
    const record = { id: randomUUID(), creatorId: String(req.authUser.id), ...rule }
    await mutateServer(server.id, draft => { draft.automodRules = [...(draft.automodRules || []), record] }, req.authUser, { action: `AutoMod kuralı oluşturuldu: ${rule.name}`, type: 'automod_rule_create', targetId: record.id, targetType: 'automod_rule' })
    res.status(201).json({ rule: ruleView(record) })
  }))
  app.patch(`${V1}/servers/:serverId/automod/rules/:ruleId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const previous = (server.automodRules || []).find(item => item.id === req.params.ruleId)
    if (!previous) return fail(res, 404, 'Kural bulunamadı.', 'UNKNOWN_AUTOMOD_RULE')
    let rule
    try { rule = { ...previous, ...cleanRule(req.body || {}, server, previous) } } catch (error) { return fail(res, 400, error.message) }
    await mutateServer(server.id, draft => { draft.automodRules = draft.automodRules.map(item => item.id === rule.id ? rule : item) }, req.authUser, { action: `AutoMod kuralı güncellendi: ${rule.name}`, type: 'automod_rule_update', targetId: rule.id, targetType: 'automod_rule' })
    res.json({ rule: ruleView(rule) })
  }))
  app.delete(`${V1}/servers/:serverId/automod/rules/:ruleId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const rule = (server.automodRules || []).find(item => item.id === req.params.ruleId)
    if (!rule) return fail(res, 404, 'Kural bulunamadı.', 'UNKNOWN_AUTOMOD_RULE')
    await mutateServer(server.id, draft => { draft.automodRules = draft.automodRules.filter(item => item.id !== rule.id) }, req.authUser, { action: `AutoMod kuralı silindi: ${rule.name}`, type: 'automod_rule_delete', targetId: rule.id, targetType: 'automod_rule' })
    res.status(204).end()
  }))

  // ---- Davetler: liste, kanal için oluştur, getir, sil
  app.get(`${V1}/servers/:serverId/invites`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageServer', 'createInvites')
    if (server) res.json({ invites: (server.invites || []).map(invite => inviteView(server, invite)) })
  })
  app.get(`${V1}/servers/:serverId/channels/:channelId/invites`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageChannels', 'manageServer')
    if (server) res.json({ invites: (server.invites || []).filter(invite => String(invite.channelId) === String(req.params.channelId)).map(invite => inviteView(server, invite)) })
  })
  app.post(`${V1}/servers/:serverId/channels/:channelId/invites`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'createInvites')
    if (!server) return
    const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId))
    if (!channel || !canViewServerChannel(server, channel, req.authUser.id)) return fail(res, 404, 'Kanal bulunamadı.', 'UNKNOWN_CHANNEL')
    const maxAge = clamp(req.body?.maxAge, 0, 604800, 86400)
    const maxUses = clamp(req.body?.maxUses, 0, 100, 0)
    const temporary = Boolean(req.body?.temporary)
    // unique: false ise aynı ayarlarla açılmış geçerli bir davet varsa o döner
    if (req.body?.unique !== true) {
      const same = (server.invites || []).find(invite => String(invite.channelId) === String(channel.id) && (invite.maxUses || 0) === maxUses && Boolean(invite.temporary) === temporary && (invite.maxAge ?? null) === maxAge && (!invite.expiresAt || invite.expiresAt > Date.now()) && String(invite.createdBy) === String(req.authUser.id))
      if (same) return res.json({ invite: inviteView(server, same) })
    }
    let code = newCode(8)
    while ((server.invites || []).some(invite => invite.code === code)) code = newCode(8)
    const invite = { code, channelId: String(channel.id), createdAt: Date.now(), createdBy: String(req.authUser.id), expiresAt: maxAge ? Date.now() + maxAge * 1000 : null, maxUses: maxUses || null, maxAge, temporary, uses: 0 }
    const result = await invoke(updateServerRecord, req, { body: { invites: [...(server.invites || []), invite], action: { action: `Davet bağlantısı oluşturuldu (${code})`, type: 'invite_create', targetId: code, targetType: 'invite' } } })
    if (result.status >= 400) return forward(res, result)
    const next = getCanonicalServer(server.id)
    res.status(201).json({ invite: inviteView(next, next.invites.find(item => item.code === code) || invite) })
  }))
  app.get(`${V1}/invites/:code`, bot, (req, res) => {
    for (const serverId of getSharedServerIdsForMember(req.authUser.id)) {
      const server = getCanonicalServer(serverId)
      const invite = (server?.invites || []).find(item => item.code === String(req.params.code).toLowerCase())
      if (invite) return res.json({ invite: inviteView(server, invite, req.query.withCounts === 'true') })
    }
    fail(res, 404, 'Davet bulunamadı.', 'UNKNOWN_INVITE')
  })
  app.delete(`${V1}/servers/:serverId/invites/:code`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer', 'manageChannels')
    if (!server) return
    const code = String(req.params.code).toLowerCase()
    if (!(server.invites || []).some(invite => invite.code === code)) return fail(res, 404, 'Davet bulunamadı.', 'UNKNOWN_INVITE')
    const result = await invoke(updateServerRecord, req, { body: { invites: server.invites.filter(invite => invite.code !== code), action: { action: `Davet bağlantısı silindi (${code})`, type: 'invite_delete', targetId: code, targetType: 'invite' } } })
    if (result.status >= 400) return forward(res, result)
    res.status(204).end()
  }))
  // Özel davet bağlantısı (vanity URL)
  app.get(`${V1}/servers/:serverId/vanity-url`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const invite = (server.invites || []).find(item => item.code === server.customInviteCode)
    res.json({ code: server.customInviteCode || null, uses: invite?.uses || 0 })
  })
  app.patch(`${V1}/servers/:serverId/vanity-url`, bot, safe(async (req, res) => {
    const result = await invoke(updateServerRecord, req, { body: { customInviteCode: String(req.body?.code || ''), action: { action: 'Özel davet bağlantısı değişti', type: 'vanity_url_update' } } })
    if (result.status >= 400) return forward(res, result)
    res.json({ code: getCanonicalServer(req.params.serverId)?.customInviteCode || null })
  }))

  // ---- Hoş geldin ekranı ve katılım akışı (onboarding)
  const welcomeView = server => ({ enabled: Boolean(server.welcomeScreen?.enabled), description: server.welcomeScreen?.description || '', welcomeChannels: server.welcomeScreen?.welcomeChannels || [] })
  app.get(`${V1}/servers/:serverId/welcome-screen`, bot, (req, res) => { const server = memberServer(req, res); if (server) res.json({ welcomeScreen: welcomeView(server) }) })
  app.patch(`${V1}/servers/:serverId/welcome-screen`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const current = welcomeView(server)
    const welcomeChannels = req.body?.welcomeChannels === undefined ? current.welcomeChannels : (Array.isArray(req.body.welcomeChannels) ? req.body.welcomeChannels : []).slice(0, 5).map(item => ({ channelId: String(item?.channelId || ''), description: text(item?.description, 50), emoji: text(item?.emoji, 32) || null })).filter(item => server.channels?.some(channel => String(channel.id) === item.channelId))
    const welcomeScreen = { enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : current.enabled, description: req.body?.description !== undefined ? text(req.body.description, 140) : current.description, welcomeChannels }
    const result = await invoke(updateServerRecord, req, { body: { welcomeScreen, action: { action: 'Hoş geldin ekranı güncellendi', type: 'server_update' } } })
    if (result.status >= 400) return forward(res, result)
    res.json({ welcomeScreen })
  }))
  const onboardingView = server => ({ serverId: String(server.id), enabled: Boolean(server.onboarding?.enabled), mode: server.onboarding?.mode || 'default', defaultChannelIds: server.onboarding?.defaultChannelIds || [], prompts: server.onboarding?.prompts || [] })
  app.get(`${V1}/servers/:serverId/onboarding`, bot, (req, res) => { const server = memberServer(req, res); if (server) res.json({ onboarding: onboardingView(server) }) })
  app.get('/api/servers/:serverId/onboarding', authenticate, (req, res) => { const server = memberServer(req, res); if (server) res.json({ onboarding: onboardingView(server), responses: server.onboardingResponses?.[String(req.authUser.id)] || [] }) })
  app.put(`${V1}/servers/:serverId/onboarding`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer', 'manageRoles')
    if (!server) return
    const channelIds = value => (Array.isArray(value) ? value : []).map(String).filter(id => server.channels?.some(channel => String(channel.id) === id))
    const roleIds = value => (Array.isArray(value) ? value : []).map(String).filter(id => server.roles?.some(role => String(role.id) === id && role.name !== '@everyone' && !role.managed && Number(role.position ?? 999) > highestRolePosition(server, req.authUser.id)))
    const prompts = (Array.isArray(req.body?.prompts) ? req.body.prompts : []).slice(0, 15).map(prompt => ({
      id: /^[\w-]{1,40}$/.test(String(prompt?.id || '')) ? String(prompt.id) : randomUUID(), type: prompt?.type === 'dropdown' ? 'dropdown' : 'multiple_choice', title: text(prompt?.title, 100) || 'Soru',
      singleSelect: Boolean(prompt?.singleSelect), required: Boolean(prompt?.required), inOnboarding: prompt?.inOnboarding !== false,
      options: (Array.isArray(prompt?.options) ? prompt.options : []).slice(0, 50).map(option => ({ id: /^[\w-]{1,40}$/.test(String(option?.id || '')) ? String(option.id) : randomUUID(), title: text(option?.title, 50) || 'Seçenek', description: text(option?.description, 100), emoji: text(option?.emoji, 32) || null, channelIds: channelIds(option?.channelIds), roleIds: roleIds(option?.roleIds) })),
    }))
    const onboarding = { enabled: Boolean(req.body?.enabled), mode: req.body?.mode === 'advanced' ? 'advanced' : 'default', defaultChannelIds: channelIds(req.body?.defaultChannelIds), prompts }
    if (onboarding.enabled && onboarding.defaultChannelIds.length < 1) return fail(res, 400, 'Katılım akışını açmak için en az bir varsayılan kanal (defaultChannelIds) gerekli.')
    const result = await invoke(updateServerRecord, req, { body: { onboarding, action: { action: 'Katılım akışı güncellendi', type: 'onboarding_update' } } })
    if (result.status >= 400) return forward(res, result)
    res.json({ onboarding: onboardingView(getCanonicalServer(server.id)) })
  }))
  // Kullanıcı yanıtları: seçilen seçeneklerin rolleri verilir
  app.put('/api/servers/:serverId/onboarding/responses', authenticate, safe(async (req, res) => {
    const server = memberServer(req, res)
    if (!server?.onboarding?.enabled) return server && fail(res, 400, 'Bu sunucuda katılım akışı kapalı.')
    const options = server.onboarding.prompts.flatMap(prompt => prompt.options)
    const picked = (Array.isArray(req.body?.optionIds) ? req.body.optionIds : []).map(String).filter(id => options.some(option => option.id === id))
    for (const prompt of server.onboarding.prompts) if (prompt.required && !prompt.options.some(option => picked.includes(option.id))) return fail(res, 400, `"${prompt.title}" sorusu zorunlu.`)
    const grant = new Set(options.filter(option => picked.includes(option.id)).flatMap(option => option.roleIds))
    const all = new Set(options.flatMap(option => option.roleIds))
    await mutateServer(server.id, draft => {
      draft.onboardingResponses = { ...(draft.onboardingResponses || {}), [String(req.authUser.id)]: picked }
      draft.members = draft.members.map(member => String(member.id) !== String(req.authUser.id) ? member : { ...member, pending: false, roleIds: [...new Set([...(member.roleIds || []).map(String).filter(id => !all.has(id)), ...grant])] })
    })
    res.json({ optionIds: picked, roleIds: [...grant] })
  }))

  // ---- Widget: sunucunun herkese açık özeti (çevrimiçi üyeler, davet)
  app.get(`${V1}/servers/:serverId/widget`, bot, (req, res) => { const server = requirePermission(req, res, 'manageServer'); if (server) res.json({ enabled: Boolean(server.widget?.enabled), channelId: server.widget?.channelId || null }) })
  app.patch(`${V1}/servers/:serverId/widget`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const channelId = req.body?.channelId && server.channels?.some(channel => String(channel.id) === String(req.body.channelId)) ? String(req.body.channelId) : null
    await mutateServer(server.id, draft => { draft.widget = { enabled: Boolean(req.body?.enabled), channelId } }, req.authUser, { action: 'Sunucu widget ayarları değişti', type: 'server_update' })
    res.json({ enabled: Boolean(req.body?.enabled), channelId })
  }))
  app.get('/api/servers/:serverId/widget.json', (req, res) => {
    const server = getCanonicalServer(String(req.params.serverId))
    if (!server?.widget?.enabled) return fail(res, 404, 'Bu sunucunun widget\'ı kapalı.', 'WIDGET_DISABLED')
    const online = (server.members || []).filter(member => isAccountOnline(String(member.id))).slice(0, 100)
    const invite = server.widget.channelId ? (server.invites || []).find(item => String(item.channelId) === server.widget.channelId && (!item.expiresAt || item.expiresAt > Date.now())) : null
    res.set('Cache-Control', 'public, max-age=60').json({
      id: String(server.id), name: server.name, instantInvite: invite || server.customInviteCode ? `${String(process.env.PUBLIC_ORIGIN || 'https://duckie.com.tr').replace(/\/+$/, '')}/${invite?.code || server.customInviteCode}` : null,
      presenceCount: online.length, channels: (server.channels || []).filter(channel => channel.type === 'voice' && channel.everyoneCanView !== false).map(channel => ({ id: String(channel.id), name: channel.name, position: channel.position ?? 0 })),
      members: online.map(member => { const profile = getPublicUserById(member.id); return { id: String(member.id), username: profile?.displayName || profile?.username || member.username, status: profile?.status || 'online', avatarUrl: profile?.avatar || null, activity: profile?.activity?.name ? { name: profile.activity.name } : null } }),
    })
  })

  // ---- Sunucu şablonları
  app.get(`${V1}/servers/:serverId/templates`, bot, (req, res) => { const server = requirePermission(req, res, 'manageServer'); if (server) res.json({ templates: (server.templates || []).map(template => templateView(template, server)) }) })
  app.post(`${V1}/servers/:serverId/templates`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    if ((server.templates || []).length >= 1) return fail(res, 400, 'Bir sunucunun yalnızca bir şablonu olabilir. Mevcut şablonu eşitle veya sil.')
    const name = text(req.body?.name, 100)
    if (!name) return fail(res, 400, 'Şablon adı zorunlu.')
    const template = { code: newCode(12), name, description: text(req.body?.description, 120), creatorId: String(req.authUser.id), createdAt: Date.now(), updatedAt: Date.now(), usageCount: 0, snapshot: templateSnapshot(server) }
    const next = await mutateServer(server.id, draft => { draft.templates = [template] }, req.authUser, { action: `Sunucu şablonu oluşturuldu: ${name}`, type: 'template_create', targetId: template.code, targetType: 'template' })
    res.status(201).json({ template: templateView(template, next) })
  }))
  app.put(`${V1}/servers/:serverId/templates/:code`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    if (!(server.templates || []).some(item => item.code === req.params.code)) return fail(res, 404, 'Şablon bulunamadı.', 'UNKNOWN_TEMPLATE')
    const next = await mutateServer(server.id, draft => { draft.templates = draft.templates.map(item => item.code === req.params.code ? { ...item, snapshot: templateSnapshot(draft), updatedAt: Date.now() } : item) }, req.authUser, { action: 'Sunucu şablonu eşitlendi', type: 'template_update', targetId: req.params.code, targetType: 'template' })
    res.json({ template: templateView(next.templates.find(item => item.code === req.params.code), next) })
  }))
  app.patch(`${V1}/servers/:serverId/templates/:code`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    if (!(server.templates || []).some(item => item.code === req.params.code)) return fail(res, 404, 'Şablon bulunamadı.', 'UNKNOWN_TEMPLATE')
    const next = await mutateServer(server.id, draft => { draft.templates = draft.templates.map(item => item.code === req.params.code ? { ...item, ...(req.body?.name ? { name: text(req.body.name, 100) } : {}), ...(req.body?.description !== undefined ? { description: text(req.body.description, 120) } : {}) } : item) }, req.authUser, { action: 'Sunucu şablonu düzenlendi', type: 'template_update', targetId: req.params.code, targetType: 'template' })
    res.json({ template: templateView(next.templates.find(item => item.code === req.params.code), next) })
  }))
  app.delete(`${V1}/servers/:serverId/templates/:code`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    if (!(server.templates || []).some(item => item.code === req.params.code)) return fail(res, 404, 'Şablon bulunamadı.', 'UNKNOWN_TEMPLATE')
    await mutateServer(server.id, draft => { draft.templates = draft.templates.filter(item => item.code !== req.params.code) }, req.authUser, { action: 'Sunucu şablonu silindi', type: 'template_delete', targetId: req.params.code, targetType: 'template' })
    res.status(204).end()
  }))
  for (const prefix of [V1, '/api']) app.get(`${prefix}/templates/:code`, prefix === V1 ? bot : authenticate, (req, res) => {
    const found = findTemplate(req.params.code)
    if (!found) return fail(res, 404, 'Şablon bulunamadı.', 'UNKNOWN_TEMPLATE')
    res.json({ template: templateView(found.template, found.server) })
  })
  // Şablondan yeni sunucu (kullanıcı hesabıyla)
  app.post('/api/templates/:code', authenticate, withContext, safe(async (req, res) => {
    const found = findTemplate(req.params.code)
    if (!found) return fail(res, 404, 'Şablon bulunamadı.', 'UNKNOWN_TEMPLATE')
    const snapshot = found.template.snapshot
    const created = await invoke(createServerRecord, req, { body: { name: text(req.body?.name, 100) || snapshot.name, icon: req.body?.icon || undefined } })
    if (created.status >= 400) return forward(res, created)
    const serverId = String(created.body?.server?.id || '')
    const fresh = getCanonicalServer(serverId)
    const everyoneId = String((fresh.roles || []).find(role => role.name === '@everyone')?.id)
    const structure = remapStructure(snapshot, everyoneId)
    const result = await invoke(updateServerRecord, req, { params: { serverId }, body: { ...structure, description: snapshot.description, settings: snapshot.settings, action: `"${found.template.name}" şablonundan kuruldu` } })
    if (result.status >= 400) return forward(res, result)
    await mutateServer(found.server.id, draft => { draft.templates = (draft.templates || []).map(item => item.code === found.template.code ? { ...item, usageCount: (item.usageCount || 0) + 1 } : item) })
    res.status(201).json(result.body)
  }))

  // ---- Entegrasyonlar: sunucuya kurulu uygulamalar ve webhook'lar
  app.get(`${V1}/servers/:serverId/integrations`, bot, (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const bots = (server.members || []).filter(member => member.isBot).map(member => {
      const record = getBotRecord(member.id)
      const added = (server.auditLog || []).find(entry => entry.actionType === 'bot_add' && entry.targetId === String(member.id))
      return { id: String(member.id), type: 'bot', name: record?.displayName || member.displayName, enabled: true, account: { id: String(member.id), name: member.username }, application: record ? { id: record.id, name: record.displayName, description: record.bio || '', icon: record.avatar || null } : null, scopes: ['bot', 'applications.commands'], user: added ? { id: added.actorId, displayName: added.actor } : null, roleId: (server.roles || []).find(role => role.managed && String(role.tags?.botId) === String(member.id))?.id || null, joinedAt: member.joinedAt ? new Date(member.joinedAt).toISOString() : null }
    })
    const hooks = (server.webhooks || []).map(hook => ({ id: hook.id, type: hook.type === 'channel_follower' ? 'channel_follower' : 'webhook', name: hook.name, enabled: true, channelId: hook.channelId, user: hook.createdBy ? publicUser(hook.createdBy) : null }))
    res.json({ integrations: [...bots, ...hooks] })
  })
  app.delete(`${V1}/servers/:serverId/integrations/:integrationId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageServer')
    if (!server) return
    const id = String(req.params.integrationId)
    if (server.members?.some(member => member.isBot && String(member.id) === id)) {
      const result = await invoke(updateServerMember, req, { params: { userId: id }, body: { operation: 'kick', reason: req.body?.reason } })
      return result.status >= 400 ? forward(res, result) : res.status(204).end()
    }
    if ((server.webhooks || []).some(hook => hook.id === id)) {
      await mutateServer(server.id, draft => { draft.webhooks = draft.webhooks.filter(hook => hook.id !== id) }, req.authUser, { action: 'Entegrasyon kaldırıldı', type: 'integration_delete', targetId: id, targetType: 'integration' })
      return res.status(204).end()
    }
    fail(res, 404, 'Entegrasyon bulunamadı.', 'UNKNOWN_INTEGRATION')
  }))

  // ---- Ses efektleri (soundboard): sunucunun "Ses Paneli" sesleri
  const soundView = sound => ({ id: String(sound.id), name: sound.name, emoji: sound.emoji || null, volume: sound.volume ?? 1, type: sound.type || 'audio/mpeg', available: sound.available !== false, createdBy: sound.createdBy || null, url: `/api/soundboard/${encodeURIComponent(sound.id)}` })
  for (const prefix of [V1, '/api']) {
    const auth = prefix === V1 ? bot : authenticate
    app.get(`${prefix}/servers/:serverId/soundboard-sounds`, auth, (req, res) => { const server = memberServer(req, res); if (server) res.json({ sounds: (server.voiceSounds || []).map(soundView) }) })
    // Ses kanalındaki herkese sesi çal (kullanıcı veya bot o kanalda olmalı)
    app.post(`${prefix}/servers/:serverId/channels/:channelId/soundboard`, auth, safe(async (req, res) => {
      const server = memberServer(req, res)
      if (!server) return
      const channel = server.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'voice')
      if (!channel) return fail(res, 404, 'Ses kanalı bulunamadı.', 'UNKNOWN_CHANNEL')
      const members = voiceMembers(server.id, channel.id)
      if (!members.includes(String(req.authUser.id))) return fail(res, 403, 'Ses efekti çalmak için bu ses kanalında olmalısın.', 'NOT_IN_VOICE')
      const permissions = getServerChannelPermissions(server, channel, req.authUser.id)
      if (!permissions.has('useSoundboard') || !permissions.has('speak')) return fail(res, 403, 'Bu kanalda ses efekti kullanma iznin yok.', 'MISSING_PERMISSIONS')
      const sound = (server.voiceSounds || []).find(item => String(item.id) === String(req.body?.soundId || ''))
      if (!sound) return fail(res, 404, 'Ses efekti bulunamadı.', 'UNKNOWN_SOUND')
      for (const id of members) emitToMember(id, 'soundboard:play', { serverId: String(server.id), channelId: String(channel.id), userId: String(req.authUser.id), sound: soundView(sound) })
      res.status(204).end()
    }))
  }
  app.post(`${V1}/servers/:serverId/soundboard-sounds`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageExpressions', 'manageServer')
    if (!server) return
    const name = text(req.body?.name, 32)
    const sound = String(req.body?.sound || '')
    if (name.length < 2) return fail(res, 400, 'Ses adı 2–32 karakter olmalı.')
    if (!/^data:audio\/(mpeg|ogg|wav|webm|mp4);base64,[A-Za-z0-9+/=]+$/.test(sound) || sound.length > 720_000) return fail(res, 400, 'sound, en çok 512 KB MP3, OGG, WAV, WebM veya M4A data URL olmalı.')
    if ((server.voiceSounds || []).length >= 48) return fail(res, 400, 'Bir sunucuda en çok 48 ses efekti olabilir.')
    const item = { id: randomUUID(), name, type: sound.slice(5, sound.indexOf(';')), data: sound, emoji: text(req.body?.emoji, 32) || null, volume: clamp(req.body?.volume, 0, 1, 1), createdBy: String(req.authUser.id), createdAt: Date.now() }
    await mutateServer(server.id, draft => { draft.voiceSounds = [...(draft.voiceSounds || []), item] }, req.authUser, { action: `Ses efekti eklendi: ${name}`, type: 'soundboard_sound_create', targetId: item.id, targetType: 'sound' })
    res.status(201).json({ sound: soundView(item) })
  }))
  app.patch(`${V1}/servers/:serverId/soundboard-sounds/:soundId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageExpressions', 'manageServer')
    if (!server) return
    if (!(server.voiceSounds || []).some(item => String(item.id) === req.params.soundId)) return fail(res, 404, 'Ses efekti bulunamadı.', 'UNKNOWN_SOUND')
    const next = await mutateServer(server.id, draft => { draft.voiceSounds = draft.voiceSounds.map(item => String(item.id) !== req.params.soundId ? item : { ...item, ...(req.body?.name ? { name: text(req.body.name, 32) } : {}), ...(req.body?.emoji !== undefined ? { emoji: text(req.body.emoji, 32) || null } : {}), ...(req.body?.volume !== undefined ? { volume: clamp(req.body.volume, 0, 1, 1) } : {}) }) }, req.authUser, { action: 'Ses efekti düzenlendi', type: 'soundboard_sound_update', targetId: req.params.soundId, targetType: 'sound' })
    res.json({ sound: soundView(next.voiceSounds.find(item => String(item.id) === req.params.soundId)) })
  }))
  app.delete(`${V1}/servers/:serverId/soundboard-sounds/:soundId`, bot, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageExpressions', 'manageServer')
    if (!server) return
    if (!(server.voiceSounds || []).some(item => String(item.id) === req.params.soundId)) return fail(res, 404, 'Ses efekti bulunamadı.', 'UNKNOWN_SOUND')
    await mutateServer(server.id, draft => { draft.voiceSounds = draft.voiceSounds.filter(item => String(item.id) !== req.params.soundId) }, req.authUser, { action: 'Ses efekti silindi', type: 'soundboard_sound_delete', targetId: req.params.soundId, targetType: 'sound' })
    res.status(204).end()
  }))
  // Ses dosyası: yalnızca sunucu üyeleri (kullanıcı oturumuyla veya bot anahtarıyla)
  app.get('/api/soundboard/:soundId', authenticate, (req, res) => {
    for (const serverId of getSharedServerIdsForMember(req.authUser.id)) {
      const sound = (getCanonicalServer(serverId)?.voiceSounds || []).find(item => String(item.id) === req.params.soundId)
      if (!sound) continue
      const [, type, data] = /^data:([^;]+);base64,(.+)$/.exec(sound.data || '') || []
      if (!data) break
      return res.set('Cache-Control', 'private, max-age=3600').type(type).send(Buffer.from(data, 'base64'))
    }
    res.status(404).end()
  })

  // ---- Kullanıcıya kurulan uygulamalar: kullanıcı hesabına uygulama ekler (sunucuya değil)
  app.get('/users/@me/applications', authenticate, (req, res) => res.json({ applications: (req.authUser.installedApps || []).map(getBotRecord).filter(Boolean).map(publicBotView) }))
  app.put('/users/@me/applications/:appId', authenticate, safe(async (req, res) => {
    const application = getBotRecord(req.params.appId)
    if (!application || (!application.botPublic && application.botOwnerId !== req.authUser.id)) return fail(res, 404, 'Uygulama bulunamadı veya herkese açık değil.', 'UNKNOWN_APPLICATION')
    if (application.botIntegrationTypes?.user !== true) return fail(res, 400, 'Bu uygulama kullanıcı hesabına kurulmayı desteklemiyor (integrationTypesConfig.user kapalı).', 'USER_INSTALL_DISABLED')
    req.authUser.installedApps = [...new Set([...(req.authUser.installedApps || []), application.id])].slice(0, 100)
    await persistAccounts()
    emitToMember(application.id, 'application:authorized', { userId: String(req.authUser.id), integrationType: 'user', scopes: ['applications.commands'] })
    res.json({ application: publicBotView(application) })
  }))
  app.delete('/users/@me/applications/:appId', authenticate, safe(async (req, res) => {
    req.authUser.installedApps = (req.authUser.installedApps || []).filter(id => id !== req.params.appId)
    await persistAccounts()
    emitToMember(req.params.appId, 'application:deauthorized', { userId: String(req.authUser.id), integrationType: 'user' })
    res.status(204).end()
  }))

  // ---- Bağlantılı roller (linked roles): uygulamanın tanımladığı ölçütler ve kullanıcı verisi
  const METADATA_TYPES = ['integer_lte', 'integer_gte', 'integer_eq', 'integer_neq', 'datetime_lte', 'datetime_gte', 'boolean_eq', 'boolean_neq']
  app.get(`${V1}/applications/@me/role-connections/metadata`, bot, (req, res) => res.json({ metadata: req.authUser.botRoleMetadata || [] }))
  app.put(`${V1}/applications/@me/role-connections/metadata`, bot, safe(async (req, res) => {
    const list = Array.isArray(req.body) ? req.body : []
    if (list.length > 5) return fail(res, 400, 'En çok 5 ölçüt tanımlanabilir.')
    const metadata = []
    for (const [index, item] of list.entries()) {
      if (!/^[a-z0-9_]{1,50}$/.test(String(item?.key || ''))) return fail(res, 400, `[${index}].key 1–50 karakter, küçük harf, rakam ve _ olmalı.`)
      if (!METADATA_TYPES.includes(item?.type)) return fail(res, 400, `[${index}].type şunlardan biri olmalı: ${METADATA_TYPES.join(', ')}.`)
      metadata.push({ key: item.key, type: item.type, name: text(item.name, 100) || item.key, description: text(item.description, 200) })
    }
    req.authUser.botRoleMetadata = metadata
    await persistAccounts()
    res.json({ metadata })
  }))
  // Rol gereksinimi: role.connectionRequirements = [{ applicationId, key, value }] (sunucu yöneticisi tanımlar)
  app.put('/api/servers/:serverId/roles/:roleId/connection-requirements', authenticate, safe(async (req, res) => {
    const server = requirePermission(req, res, 'manageRoles', 'manageServer')
    if (!server) return
    const role = server.roles?.find(item => String(item.id) === String(req.params.roleId))
    if (!role || role.name === '@everyone') return fail(res, 404, 'Rol bulunamadı.', 'UNKNOWN_ROLE')
    const requirements = (Array.isArray(req.body?.requirements) ? req.body.requirements : []).slice(0, 10).map(item => ({ applicationId: String(item?.applicationId || ''), key: String(item?.key || ''), value: item?.value })).filter(item => getBotRecord(item.applicationId)?.botRoleMetadata?.some(meta => meta.key === item.key))
    await mutateServer(server.id, draft => { draft.roles = draft.roles.map(item => String(item.id) === String(role.id) ? { ...item, connectionRequirements: requirements } : item) }, req.authUser, { action: `${role.name} rolüne bağlantı gereksinimi eklendi`, type: 'role_update', targetId: role.id, targetType: 'role' })
    res.json({ requirements })
  }))
  // Üye, gereksinimleri karşılıyorsa bağlantılı rolü alır
  app.post('/api/servers/:serverId/roles/:roleId/claim', authenticate, safe(async (req, res) => {
    const server = memberServer(req, res)
    if (!server) return
    const role = server.roles?.find(item => String(item.id) === String(req.params.roleId))
    if (!role?.connectionRequirements?.length) return fail(res, 404, 'Bu rol bağlantılı bir rol değil.', 'UNKNOWN_ROLE')
    const passes = role.connectionRequirements.every(requirement => {
      const meta = getBotRecord(requirement.applicationId)?.botRoleMetadata?.find(item => item.key === requirement.key)
      const value = req.authUser.roleConnections?.[requirement.applicationId]?.metadata?.[requirement.key]
      if (!meta || value === undefined) return false
      const [kind, op] = meta.type.split('_')
      const left = kind === 'datetime' ? Date.parse(value) : kind === 'boolean' ? Boolean(Number(value)) : Number(value)
      const right = kind === 'datetime' ? Date.now() - Number(requirement.value) * 86400_000 : kind === 'boolean' ? Boolean(Number(requirement.value)) : Number(requirement.value)
      return { lte: left <= right, gte: left >= right, eq: left === right, neq: left !== right }[op]
    })
    if (!passes) return fail(res, 403, 'Bu rolün bağlantı gereksinimlerini karşılamıyorsun.', 'ROLE_REQUIREMENTS_NOT_MET')
    await mutateServer(server.id, draft => { draft.members = draft.members.map(member => String(member.id) === String(req.authUser.id) ? { ...member, roleIds: [...new Set([...(member.roleIds || []), String(role.id)])] } : member) }, req.authUser, { action: `${role.name} bağlantılı rolü alındı`, type: 'member_role_update', targetId: req.authUser.id, targetType: 'user' })
    res.json({ ok: true })
  }))

  // ---- Alt başlıkların otomatik arşivlenmesi (autoArchiveDuration dakika boyunca mesaj yoksa)
  setInterval(async () => {
    for (const serverId of listServerIds()) {
      const server = getCanonicalServer(serverId)
      const stale = (server?.channels || []).filter(channel => channel.type === 'thread' && !channel.archived && channel.autoArchiveDuration).filter(channel => {
        const last = channelMessageList(server.id, channel.id).at(-1)
        const at = Date.parse(last?.timestamp) || Number(channel.createdAt) || 0
        return Date.now() - at > channel.autoArchiveDuration * 60_000
      }).map(channel => String(channel.id))
      if (stale.length) await mutateServer(server.id, draft => { draft.channels = draft.channels.map(channel => stale.includes(String(channel.id)) ? { ...channel, archived: true, archivedAt: Date.now() } : channel) }).catch(() => {})
    }
  }, 5 * 60_000).unref?.()
}

