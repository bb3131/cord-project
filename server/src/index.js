import { createShield, hardenHttpServer } from './shield.js'
import './loadEnv.js'
import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { existsSync, watchFile } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import { createHmac, randomUUID } from 'node:crypto'
import {
	authenticate,
	authenticateSocketToken,
	areFriends,
	acceptFriendRequest,
	blockUser,
	cancelFriendRequest,
	completeLogin,
	createFriendRequest,
	declineFriendRequest,
	disableTotp,
	enableTotp,
	getMe,
	getContactSettings,
	updateContactSettings,
	getPublicUserById,
	getFederatedProfile,
	getRelationships,
	getFriendIds,
	isBlocked,
	setAccountOnline,
	login,
	adminLogin,
	createAdminAccount,
	getAdminOverview,
	setAdminUserState,
	getBadgeCatalog,
	createAdminBadge,
	deleteAdminBadge,
	setAdminUserBadges,
	requireAdmin,
	logout,
	register, resendVerificationCode,
	removeFriend,
	unblockUser,
	searchUsers,
	startTotpSetup,
	updateMe,
	verifyEmail,
	warnAdminUser,
	getProfileSummary,
	saveOnboardingChoices,
	findUserForSupport,
	getSupportProfile,
	getAdminUserInfo,
	getEmailRecipients,
	SITE_WARN_CATEGORIES,
} from './auth.js'
import { createSupportHandlers } from './support.js'
import { COINS_PER_MINUTE, WORLD_MAPS, WorldRooms } from './world3d.js'
import { adminGrantCoins, buyWardrobeItem, claimQuest, credit, economySnapshot, equipWardrobeItem, getEconomy, publicOutfit, setBodyColor, setUnlimitedCoinsCheck } from './economy.js'
setUnlimitedCoinsCheck(userId => Boolean(getPublicUserById(userId)?.badges?.includes('duckie-admin')))
import { createEmailCampaignHandler, createOperationsHandler, listEmailCampaigns } from './adminTools.js'
import { createServerChannel, createServerRecord, deleteServerChannel, getServerBans, getServerRecord, getServerTagPreview, removeServerBan, searchServers, setServerChangeListener, setServerDiscoverable, updateServerChannel, updateServerRecord } from './invites.js'
import { canViewServerChannel, getCanonicalServer, getServerChannelPermissions, createAdminServer, deleteInvite, deleteServer, ensureOfficialServer, getAdminOfficialServer, getAdminServers, getDiscoverableServers, getInvite, getJoinedServers, getSharedServerForMember, getSharedServerIdsForMember, getServerMemberIds, joinDiscoverableServer, joinInvite, registerInvite, updateAdminOfficialServer, updateAdminServerVerification, updateServerMember } from './invites.js'
import { sendSystemDirectMessage } from './directMessages.js'
import { markDirectMessagesRead, decideDirectMessageRequest, deleteDirectMessage, editDirectMessage, getDirectMessageInbox, getDirectMessageRequests, getDirectMessages, notifyE2eeKeysReady, resealDirectMessage, sendDirectMessage, sendDirectMessageRequest } from './directMessages.js'
import { endPoll, votePoll, addMessageReaction, bulkDeleteChannelMessages, deleteChannelMessage, editChannelMessage, getChannelMessages, getPinnedMessages, removeMessageReaction, searchChannelMessages, sendChannelMessage, setMessagePinned, setMessageRealtime } from './channelMessages.js'
import { createFollowup, createInteraction, createWebhook, deleteCommand, deleteOriginalResponse, deleteWebhook, editOriginalResponse, emitServerDiff, executeWebhook, getApplicationDirectory, getAuditLog, getChannelCommands, listCommands, listWebhooks, overwriteCommands, respondToInteraction, setPlatformRealtime, setWebhookLookup, updateWebhook, upsertCommand } from './botPlatform.js'
import { createStaffAccount, deleteStaffAccount, getAdminMe, listStaffAccounts, updateStaffScopes } from './auth.js'
import { createCosmetic, deleteCosmetic, updateCosmetic, listCosmetics, serveCosmeticMedia, uploadCosmeticMedia } from './cosmeticCatalog.js'
import * as nextGen from './nextGen.js'
import { deletePasskey, getSecurityOverview, passkeyLogin, passkeyLoginOptions, passkeyRegistrationOptions, regenerateRecoveryCodes, registerPasskey, updateSecuritySettings } from './auth.js'
import { listAccountRecords, exportMyData, getPrivacySettings, setAdminBotDisabled, revokeSessions, updatePrivacySettings } from './auth.js'
import { authenticateBot, authenticateBotSocketToken, createDeveloperBot, deleteDeveloperBot, getBotForInstall, verifyUserTotp, getBotSelf, getPublicBotInfo, requireOwnedBot, listDeveloperBots, resetDeveloperBotToken, updateDeveloperBot } from './auth.js'
import { getGifFavorites, getGifProviders, searchGifs, setGifFavorites } from './gifs.js'
import { activityAuthorize, approveAuthorization, authenticateAppUser, cancelSubscription, consumeEntitlement, createExpression, createScheduledEvent, createThread, deleteExpression, deleteScheduledEvent, deleteThread, describeAuthorization, exchangeAppToken, getAppSettings, getAppStore, listActivityApps, listAuthorizedApps, listEntitlements, listExpressions, listScheduledEvents, listThreads, oauthConnections, oauthGuilds, oauthMe, purchaseSku, resetClientSecret, revokeAppToken, revokeAuthorizedApp, setEventInterest, setUserScanner, setVoiceMemberLookup, startActivity, stopActivity, updateAppSettings, updateExpression, updateScheduledEvent, updateThread } from './platformFeatures.js'
import { attachBotSocket, deliverToBot, emitToMember, setGatewayRealtime } from './botGateway.js'
import { findWebhook, installBotToServer, removeMemberFromAllServers } from './invites.js'
import { deleteConnection, finishConnection, getMyConnections, getUserConnections, joinUserGame, startConnection, updateConnection } from './connections.js'
import { getProfileMedia, migrateLegacyProfileMedia, uploadAdminProfileMedia, uploadBotProfileMedia, uploadProfileMedia } from './profileMedia.js'
import { OPAQUE_MEDIA_TYPE, getMessageMedia, uploadMessageMedia } from './messageMedia.js'
import { changePassword, getOwnKeys, getPublicKeys, putOwnKeys } from './e2ee.js'
import { authenticateDuckieOAuth, beginDuckieAuthorization, completeDuckieAuthorization, exchangeDuckieToken, getDuckieApiInfo, getDuckieAuthorizationRequest, getDuckieDmMessages, getDuckieDms, getDuckieFriends, getDuckieProfile, getDuckieServers, revokeDuckieToken, sendDuckieDmMessage } from './oauthProvider.js'
import { createAnnouncement, createChangelog, decideSuggestion, deleteAnnouncement, getAdminBotSettings, getAnnouncements, getChangelogs, getMySuggestions, listAdminAnnouncements, listAdminChangelogs, listAdminSuggestions, sendNewAccountWelcome, submitSuggestion, updateAdminBotSettings } from './communityAdmin.js'
import { createNameplate, deleteNameplate, updateNameplate, listNameplates, serveNameplateVideo, uploadNameplateVideo, NAMEPLATE_UPLOAD_TYPES } from './nameplateCatalog.js'
import { serveBadgeMedia } from './badgeCatalog.js'
import { getGameArt, getGameMetadata } from './gameCatalog.js'
import { loadGameArtCache } from './gameArt.js'
import { VoiceError, VoiceRooms, isDmRoomKey, rtcConfig, serverRoomKey, turnAvailable } from './voiceRooms.js'
import { createRateLimiter } from './rateLimiter.js'
// Bot API'sinin Discord ile eşitlenen ek parçaları
import { applyBotPresence, registerBotExtensions } from './botExtensions.js'
import { createBotRateLimiter, normalizeBotErrors } from './botApiGuard.js'
import { auditContext } from './invites.js'
import { deleteFollowup, editFollowup, getDmCommands, getOriginalResponse, getWebhookMessage, editWebhookMessage, deleteWebhookMessage, getWebhookWithToken } from './botPlatform.js'
import { deleteBotDirectMessageRoute, editBotDirectMessage, getBotDirectMessage, getBotDirectMessages, openBotDirectMessage, sendBotDirectMessage } from './directMessages.js'
import { broadcastActivityEvent, createTestEntitlement, currentActivity, deleteTestEntitlement, getEntitlement, getRoleConnection, listActivityParticipants, listSkus, oauthGuildMember, putRoleConnection } from './platformFeatures.js'
import { gatewayIntentsOf } from './botGateway.js'
import { getBotRecord, isAccountOnline, saveAccounts } from './auth.js'
import { mutateServer, syncMemberProfile } from './invites.js'

process.on('unhandledRejection', reason => console.error('[server] unhandledRejection:', reason))
process.on('uncaughtException', error => console.error('[server] uncaughtException:', error))

const app = express()
// Kaç proxy'ye güvenileceği (nginx = 1, Cloudflare + nginx = 2). Sunucu doğrudan internete açıksa 0 olmalı;
// aksi halde saldırgan X-Forwarded-For başlığıyla IP'sini değiştirip hız sınırlarını atlatabilir.
app.set('trust proxy', Number.isInteger(Number(process.env.TRUST_PROXY)) ? Number(process.env.TRUST_PROXY) : 1)
const httpServer = hardenHttpServer(createServer(app))
// DoS / DDoS kalkanı (server/src/shield.js): tüm isteklerden ve soketlerden önce çalışır
const shield = createShield()
app.use(shield.http)
const port = Number(process.env.PORT || 3001)
const safe = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next)
const voiceProtocolVersion = 4
const configuredOrigins = new Set([
	...(process.env.CLIENT_ORIGIN || '').split(','),
	process.env.APP_ORIGIN || '',
	process.env.DOMAIN ? `https://${process.env.DOMAIN.replace(/^https?:\/\//i, '').replace(/\/$/, '')}` : '',
	...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5173']),
].map(value => value.trim().replace(/\/$/, '')).filter(Boolean))
// Tauri v2 production WebViews use http://tauri.localhost on Windows and
// tauri://localhost on macOS/Linux. Allow these exact app origins so desktop
// requests work without weakening CORS for arbitrary origins.
const tauriOrigins = ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']
const allowedOrigins = new Set([...configuredOrigins, ...tauriOrigins])
const corsOrigin = (origin, callback) => callback(null, !origin || allowedOrigins.has(origin))
app.use(cors({ origin: corsOrigin }))
// Büyük JSON gövdesi (görsel içeren sunucu/profil ayarları) yalnızca gereken yerlerde kabul edilir;
// diğer her istek 1 MB ile sınırlı, böylece büyük gövdelerle bellek doldurma saldırısı yapılamaz.
const largeJson = express.json({ limit: '10mb' }), smallJson = express.json({ limit: '1mb' })
const LARGE_JSON_PATHS = /^\/(api\/servers|api\/bot\/v1\/servers|api\/admin|api\/developer|users\/@me$)/
app.use((req, res, next) => (LARGE_JSON_PATHS.test(req.path) ? largeJson : smallJson)(req, res, next))
// X-Audit-Log-Reason: denetim kaydına yazılacak sebep (URL kodlu, en çok 512 karakter)
app.use((req, _res, next) => {
	const raw = req.get('X-Audit-Log-Reason')
	if (!raw) return next()
	let reason = raw
	try { reason = decodeURIComponent(raw) } catch {}
	auditContext.run({ reason: reason.slice(0, 512) }, next)
})
// Bot API hata biçimi: { message, code, errorCode, status, errors? }
app.use(['/api/bot/v1', '/api/webhooks', '/api/oauth2'], normalizeBotErrors)

const io = new Server(httpServer, {
	cors: { origin: corsOrigin },
	pingInterval: 20_000,
	// Leave enough time for throttled desktop WebViews and transient proxy
	// stalls to answer the Engine.IO heartbeat before dropping membership.
	pingTimeout: 120_000,
	connectTimeout: 20_000,
	// Tek sokete gelen paket en çok 1 MB (büyük paketle bellek doldurma engeli)
	maxHttpBufferSize: 1_000_000,
	transports: ['websocket', 'polling'],
})
// Yeni masaüstü sürümü yayımlanınca (updates/delta/latest.json değişince) açık uygulamalar hemen haberdar
// olur; eskiden yalnızca uygulamanın kendi aralıklı kontrolünü bekliyorlardı (30 dk'ya kadar gecikme).
const updateManifest = process.env.DUCKIE_UPDATE_MANIFEST || new URL('../../updates/delta/latest.json', import.meta.url)
watchFile(updateManifest, { interval: 5000 }, (current, previous) => {
	if (current.mtimeMs && current.mtimeMs !== previous.mtimeMs) io.emit('desktop:update-available')
})
const directMessageSockets = new Map()
let voicePresenceRevision = 0
// Revisions restart with the server process. The epoch lets clients distinguish
// a fresh authoritative timeline from delayed events created before restart.
const voicePresenceEpoch = randomUUID()
const allowSocketEvent = createRateLimiter()
// Botlara giden olaylar Gateway'den (intent, sıra no, resume), kullanıcılara user:<id> odasından gider
const pushToUser = (userId, event, data) => emitToMember(userId, event, data)
const emitVoicePresence = (event, userId, presence) => {
	const revision = ++voicePresenceRevision
	const versionedPresence = presence?.voice
		? { ...presence, voice: { ...presence.voice, presenceRevision: revision, presenceEpoch: voicePresenceEpoch } }
		: { ...presence, presenceRevision: revision, presenceEpoch: voicePresenceEpoch }
	// Sunucu kanalı üyeliği voice:server-state ile gider; burada yalnızca
	// kullanıcının kendisi ve arkadaşları bilgilendirilir.
	const rooms = new Set([`user:${userId}`, ...getFriendIds(userId).map(friendId => `user:${friendId}`)])
	for (const room of rooms) io.to(room).emit(event, versionedPresence)
}
const emitServerVoiceState = (serverId, snapshot) => {
	if (!serverId || serverId === 'dm' || !snapshot) return
	const normalizedServerId = String(serverId)
	const presenceRevision = ++voicePresenceRevision
	const payload = {
		serverId: normalizedServerId,
		room: snapshot.room,
		revision: snapshot.revision,
		presenceRevision,
		presenceEpoch: voicePresenceEpoch,
		members: snapshot.members.map(member => ({
			...member,
			user: member.user ? { ...member.user, voice: { ...(member.user.voice || {}), presenceRevision, presenceEpoch: voicePresenceEpoch } } : member.user,
		})),
	}
	const roomName = `server:${normalizedServerId}`
	const delivered = new Set(io.sockets.adapter.rooms.get(roomName) || [])
	io.to(roomName).emit('voice:server-state', payload)
	// Odada olmayan üyelere de gider; eskiden her ses değişiminde bağlı TÜM soketler gezilip her biri için
	// sunucu araması yapılıyordu (soket x davet). Artık yalnızca bu sunucunun üyelerinin soketleri gezilir.
	for (const memberId of getServerMemberIds(normalizedServerId)) {
		for (const socketId of directMessageSockets.get(memberId) || []) {
			if (delivered.has(socketId)) continue
			io.sockets.sockets.get(socketId)?.emit('voice:server-state', payload)
		}
	}
}
const voiceRooms = new VoiceRooms({
	push: pushToUser,
	isConnected: userId => Boolean(directMessageSockets.get(String(userId))?.size),
	onRoomChanged: (key, change) => {
		const [, serverId] = String(key).split(':')
		const snapshot = voiceRooms.snapshot(key)
		if (serverId !== 'dm') emitServerVoiceState(serverId, snapshot)
		// Görünen ses durumu kişi başına tektir: hem sunucu ses kanalında hem DM aramasındaki kişi sunucu kanalında görünür
		const shadowedByServerRoom = member => member && isDmRoomKey(key) && voiceRooms.roomOf(member.id)
		if (change.joined && !shadowedByServerRoom(change.joined)) emitVoicePresence('voice:presence:joined', change.joined.id, change.joined)
		if (change.updated && !shadowedByServerRoom(change.updated)) emitVoicePresence('voice:presence:updated', change.updated.id, change.updated)
		if (change.left) emitVoicePresence('voice:presence:left', change.left.id, { userId: change.left.id, voiceSessionId: change.left.voiceSessionId, revision: snapshot.revision })
		// Sunucu kanalından çıkan kişi DM aramasında sürüyorsa arama durumu yeniden görünür
		const dmKey = change.left && !isDmRoomKey(key) && voiceRooms.roomOf(change.left.id, { dm: true })
		if (dmKey) emitVoicePresence('voice:presence:joined', change.left.id, voiceRooms.publicParticipant(dmKey, voiceRooms.participant(dmKey, change.left.id)))
		// Botlara ses durumu olayı (voice intent'i): katılma, ayrılma, susturma, yayın, kamera
		if (serverId !== 'dm') {
			const [, , channelId] = String(key).split(':')
			const bots = (getCanonicalServer(serverId)?.members || []).filter(member => member.isBot)
			for (const [kind, member] of [['join', change.joined], ['update', change.updated], ['leave', change.left]]) {
				if (!member) continue
				const voice = member.voice || {}
				const state = { serverId: String(serverId), channelId: kind === 'leave' ? null : String(channelId), previousChannelId: kind === 'leave' ? String(channelId) : undefined, userId: String(member.id), sessionId: member.voiceSessionId || voice.voiceSessionId || null, muted: Boolean(voice.muted), deafened: Boolean(voice.deafened), streaming: Boolean(voice.streaming), camera: Boolean(voice.cameraOn), kind }
				for (const bot of bots) if (String(bot.id) !== String(member.id)) deliverToBot(bot.id, 'voice:state:update', state)
				// Gömülü etkinlik katılımcı listesi değişti
				if (kind !== 'update' && currentActivity(serverId, channelId)) broadcastActivityEvent(serverId, channelId, 'activity:participants', { userId: String(member.id), kind })
			}
		}
	},
})
setInterval(() => voiceRooms.sweep(), 15_000).unref()
const worldRooms = new WorldRooms()
// 3D dünyada aktif geçirilen her dakika DuckCoin kazandırır.
setInterval(() => {
	for (const { player } of worldRooms.activePlayers()) {
		const coins = credit(player.id, COINS_PER_MINUTE, 'minute')
		io.to(`user:${player.id}`).emit('world:coins', { coins, gained: COINS_PER_MINUTE })
	}
}, 60_000).unref()
setInterval(() => {
	for (const event of worldRooms.sweep()) {
		if (event.type === 'left' && event.result) {
			io.to(event.result.key).emit('world:player-left', { id: event.userId })
			for (const item of event.result.dropped) io.to(event.result.key).emit('world:item', { item })
		} else if (event.type === 'item') io.to(event.world.key).emit('world:item', { item: event.item })
		else if (event.type === 'removed') io.to(event.world.key).emit('world:item:removed', { id: event.itemId })
	}
}, 10_000).unref()

const activeUserIds = () => new Set(directMessageSockets.keys())
const broadcastPresence = (userId, departedServerIds = []) => {
	const presence = getFederatedProfile(userId)
	const rooms = new Set((departedServerIds || []).map(serverId => `server:${serverId}`))
	for (const friendId of getFriendIds(userId)) {
		rooms.add(`user:${friendId}`)
		io.to(`user:${friendId}`).emit('relationships:updated')
	}
	for (const serverId of getSharedServerIdsForMember(String(userId))) rooms.add(`server:${serverId}`)
	for (const socketId of directMessageSockets.get(String(userId)) || []) {
		const userSocket = io.sockets.sockets.get(socketId)
		for (const serverId of userSocket?.data.messageServers || []) rooms.add(`server:${serverId}`)
	}
	if (presence) for (const room of rooms) io.to(room).emit('presence:updated', presence)
	// Botlar sunucu odalarına katılmaz; ortak sunucudaki botlara Gateway üzerinden iletilir
	if (presence) {
		const sent = new Set()
		for (const serverId of getSharedServerIdsForMember(String(userId))) for (const member of getSharedServerForMember(serverId, String(userId))?.members || []) {
			if (member.isBot && !sent.has(member.id) && String(member.id) !== String(userId)) { sent.add(member.id); deliverToBot(member.id, 'presence:updated', { ...presence, serverId }) }
		}
	}
	const profile = getPublicUserById(userId)
	if (profile) {
		const accountUpdate = Object.fromEntries([
			'id', 'username', 'displayName', 'avatarColor', 'avatar', 'avatarMediaKey', 'avatarMediaType', 'avatarDecoration', 'nameplate',
			'banner', 'bannerMediaKey', 'bannerMediaType', 'bio', 'pronouns', 'bannerColor', 'customStatus', 'profileTheme',
			'nameStyle', 'nameEffect', 'nameColor', 'profileEffect', 'status', 'statusUntil', 'uiTheme', 'uiThemeColors', 'badges',
		].map(key => [key, profile[key]]))
		io.to(`user:${userId}`).emit('account:updated', accountUpdate)
	}
}
io.use(shield.socketMiddleware)
io.use((socket, next) => {
	const auth = socket.handshake.auth || {}
	// Botlar oturum yerine bot anahtarıyla bağlanır
	const user = auth.botToken ? authenticateBotSocketToken(auth.botToken) : authenticateSocketToken(auth.token, { time: auth.proofTime, nonce: auth.proofNonce, signature: auth.proof })
	if (!user?.id) return next(new Error('Duckie hesabı için oturum açman gerekiyor.'))
	socket.data.authUser = user
	next()
})
const logoutAndDisconnect = async (req, res) => {
	await logout(req, res)
	finishActiveCall(req.authUser.id)
	voiceRooms.removeUser(req.authUser.id)
	for (const socketId of directMessageSockets.get(req.authUser.id) || []) io.sockets.sockets.get(socketId)?.disconnect(true)
}

// ---- Duckie ses sistemi (WebRTC; sunucu yalnızca sinyal ve üyelik tutar) ----
const voiceRoute = handler => safe(async (req, res) => {
	try {
		const result = await handler(req)
		res.set('Cache-Control', 'no-store').json(result ?? { ok: true })
	} catch (error) {
		if (error instanceof VoiceError) return res.status(error.status).set('Cache-Control', 'no-store').json({ code: error.code, message: error.message })
		throw error
	}
})
const voiceProfile = userId => {
	const profile = getFederatedProfile(userId) || getPublicUserById(userId)
	if (!profile) throw new VoiceError(404, 'Hesap bulunamadı veya kullanılamıyor.', 'VOICE_NOT_AUTHENTICATED')
	return profile
}
const resolveServerVoiceChannel = (userId, serverId, channelId) => {
	const server = getSharedServerForMember(String(serverId), userId)
	const member = server?.members?.find(item => String(item.id) === userId)
	const channel = server?.channels?.find(item => String(item.id) === String(channelId) && item.type === 'voice')
	if (!server || !member || !channel) throw new VoiceError(404, 'Ses kanalı bulunamadı.', 'VOICE_CHANNEL_NOT_FOUND')
	if (!canViewServerChannel(server, channel, userId)) throw new VoiceError(403, 'Bu ses kanalını görüntüleme iznin yok.', 'VOICE_PERMISSION_DENIED')
	const permissions = getServerChannelPermissions(server, channel, userId)
	const owner = userId === String(server.ownerId || '')
	if (!owner && !permissions.has('connect')) throw new VoiceError(403, 'Bu ses kanalına bağlanma iznin yok.', 'VOICE_PERMISSION_DENIED')
	// Zaman aşımındaki üye sesi dinleyebilir ama konuşamaz
	const timedOut = !owner && Number(member.timeoutUntil) > Date.now()
	return { server, channel, canSpeak: !timedOut && (owner || permissions.has('speak')), key: serverRoomKey(server.id, channel.id) }
}
const finishActiveCall = userId => {
	const callId = voiceRooms.callUsers.get(String(userId))
	if (callId) voiceRooms.finishCall(voiceRooms.calls.get(callId), 'ended', String(userId))
}
app.get('/api/rtc-config', authenticate, (req, res) => res.set('Cache-Control', 'no-store').json(rtcConfig(String(req.authUser.id))))
// Ses uç noktaları kullanıcı oturumu veya bot anahtarı (Authorization: Bot ...) kabul eder; botlar
// sese WebRTC istemcisiyle (ör. werift) aynı sinyal akışından bağlanır
const authenticateUserOrBot = (req, res, next) => /^Bot\s/i.test(req.headers.authorization || '') ? authenticateBot(req, res, next) : authenticate(req, res, next)
app.get('/api/voice/ice-servers', authenticateUserOrBot, (req, res) => res.set('Cache-Control', 'no-store').json(rtcConfig(String(req.authUser.id))))
app.get('/api/voice/servers/:serverId/channels/:channelId/members', authenticateUserOrBot, voiceRoute(req => {
	const { key } = resolveServerVoiceChannel(String(req.authUser.id), req.params.serverId, req.params.channelId)
	return voiceRooms.members(key)
}))
app.post('/api/voice/servers/:serverId/channels/:channelId/join', authenticateUserOrBot, voiceRoute(req => {
	const userId = String(req.authUser.id)
	const { server, channel, canSpeak, key } = resolveServerVoiceChannel(userId, req.params.serverId, req.params.channelId)
	// Sunucu ses kanalına katılmak süren DM aramasını kapatmaz (ikisi aynı anda sürebilir)
	const body = req.body || {}
	return voiceRooms.join({ key, user: voiceProfile(userId), serverId: server.id, channelId: channel.id, channelName: channel.name, canSpeak,
		state: { muted: body.muted === true, deafened: body.deafened === true, streamPreviewEnabled: body.streamPreviewEnabled !== false } })
}))
app.post('/api/voice/servers/:serverId/channels/:channelId/heartbeat', authenticateUserOrBot, voiceRoute(req => {
	const { key } = resolveServerVoiceChannel(String(req.authUser.id), req.params.serverId, req.params.channelId)
	return voiceRooms.heartbeat(key, req.authUser.id)
}))
app.post('/api/voice/servers/:serverId/channels/:channelId/state', authenticateUserOrBot, voiceRoute(req => {
	const { key } = resolveServerVoiceChannel(String(req.authUser.id), req.params.serverId, req.params.channelId)
	return voiceRooms.setState(key, req.authUser.id, req.body)
}))
app.post('/api/voice/servers/:serverId/channels/:channelId/signal', authenticateUserOrBot, voiceRoute(req => {
	const { key } = resolveServerVoiceChannel(String(req.authUser.id), req.params.serverId, req.params.channelId)
	return voiceRooms.signal(key, req.authUser.id, req.body)
}))
app.post('/api/voice/servers/:serverId/channels/:channelId/leave', authenticateUserOrBot, voiceRoute(req => {
	voiceRooms.remove(serverRoomKey(String(req.params.serverId), String(req.params.channelId)), req.authUser.id, { sessionId: req.body?.sessionId || null })
	return { ok: true }
}))
app.post('/api/voice/leave', authenticateUserOrBot, voiceRoute(req => {
	finishActiveCall(req.authUser.id)
	voiceRooms.removeUser(req.authUser.id)
	return { ok: true }
}))
app.post('/api/dm-calls', authenticate, voiceRoute(req => {
	const userId = String(req.authUser.id), targetId = String(req.body?.targetId ?? '')
	const target = targetId && targetId !== userId ? getPublicUserById(targetId) : null
	if (!target || target.bot || isBlocked(userId, targetId) || isBlocked(targetId, userId)) throw new VoiceError(404, 'Aranacak kullanıcı bulunamadı.', 'DM_CALL_TARGET_NOT_FOUND')
	if (!areFriends(userId, targetId)) throw new VoiceError(403, 'DM araması yalnızca arkadaşlarınla yapılabilir.', 'DM_CALL_NOT_FRIENDS')
	if (!directMessageSockets.get(targetId)?.size) throw new VoiceError(409, 'Bu kullanıcı şu anda çevrim dışı.', 'DM_CALL_OFFLINE')
	const call = voiceRooms.startCall({ caller: voiceProfile(userId), recipient: voiceProfile(targetId) })
	return { callId: call.id, channelId: call.pair, peer: call.recipient }
}))
app.post('/api/dm-calls/:id/accept', authenticate, voiceRoute(req => {
	const userId = String(req.authUser.id)
	const call = voiceRooms.acceptCall(req.params.id, voiceProfile(userId), active => {
		for (const id of [active.callerId, active.recipientId]) {
			voiceRooms.join({ key: `voice:dm:${active.pair}`, user: voiceProfile(id), serverId: 'dm', channelId: active.pair, channelName: 'Direkt arama', canSpeak: true })
		}
	})
	return { ok: true, callId: call.id, channelId: call.pair, peer: call.caller }
}))
app.post('/api/dm-calls/:id/reject', authenticate, voiceRoute(req => {
	const userId = String(req.authUser.id)
	const call = voiceRooms.calls.get(String(req.params.id))
	if (!call || call.recipientId !== userId || call.state !== 'ringing') throw new VoiceError(404, 'Gelen arama artık geçerli değil.', 'DM_CALL_NOT_FOUND')
	voiceRooms.finishCall(call, req.body?.missed ? 'missed' : 'rejected', userId)
	return { ok: true }
}))
app.post('/api/dm-calls/:id/end', authenticate, voiceRoute(req => {
	voiceRooms.finishCall(voiceRooms.getCall(req.params.id, req.authUser.id), 'ended', req.authUser.id)
	return { ok: true }
}))
app.post('/api/dm-calls/:id/heartbeat', authenticate, voiceRoute(req => voiceRooms.callHeartbeat(req.params.id, req.authUser.id)))
app.post('/api/dm-calls/:id/state', authenticate, voiceRoute(req => voiceRooms.callState(req.params.id, req.authUser.id, req.body)))
app.post('/api/dm-calls/:id/signal', authenticate, voiceRoute(req => voiceRooms.callSignal(req.params.id, req.authUser.id, req.body)))


io.on('connection', socket => {
	const authenticatedUser = socket.data.authUser
	const syncVoicePresence = () => {
		const userId = String(socket.data.authUser?.id || '')
		if (!userId) return
		const friendIds = new Set(getFriendIds(userId).map(String))
		const serverIds = new Set(getSharedServerIdsForMember(userId).map(String))
		const revision = voicePresenceRevision
		const users = []
		for (const [key] of voiceRooms.rooms) {
			for (const member of voiceRooms.members(key)) {
				// Hem sunucu kanalında hem DM aramasında olan kişi sunucu kanalıyla görünür (canlı olaylarla aynı)
				if (isDmRoomKey(key) && voiceRooms.roomOf(member.id)) continue
				const visible = member.id === userId || friendIds.has(member.id) || serverIds.has(String(member.voice?.serverId))
				if (visible) users.push({ ...member, voice: { ...member.voice, presenceRevision: revision, presenceEpoch: voicePresenceEpoch } })
			}
		}
		socket.emit('voice:presence:sync', { epoch: voicePresenceEpoch, revision, users })
	}
	socket.on('dm:register', () => {
		const user = socket.data.authUser
		if (!user?.id) return
		socket.data.dmUser = user
		// Botlar kullanıcı odasına katılmaz; olayları Gateway (ready, intent, resume) üzerinden alır
		if (user.isBot) attachBotSocket(socket, user, socket.handshake.auth || {}, getSharedServerIdsForMember(String(user.id)))
		else socket.join(`user:${user.id}`)
		const sockets = directMessageSockets.get(user.id) || new Set()
		const wasOffline = sockets.size === 0
		sockets.add(socket.id)
		directMessageSockets.set(user.id, sockets)
		if (wasOffline) {
			setAccountOnline(user.id, true)
			broadcastPresence(user.id)
		}
	})
	// Bot durumu: { status: 'online'|'idle'|'dnd'|'invisible', activities: [{ type, name, state, url }] }
	socket.on('presence:update', async (presence = {}, acknowledge) => {
		const user = socket.data.authUser
		if (!user?.isBot || !allowSocketEvent(socket, 'presence:update', { max: 5, windowMs: 20_000 })) return typeof acknowledge === 'function' && acknowledge({ ok: false, message: 'Çok sık durum güncellemesi (20 saniyede en çok 5).' })
		const record = getBotRecord(user.id)
		try {
			const result = await applyBotPresence(record, presence, broadcastPresence)
			if (typeof acknowledge === 'function') acknowledge({ ok: true, presence: result })
		} catch (error) { if (typeof acknowledge === 'function') acknowledge({ ok: false, message: error.message }) }
	})
	// Üye isteme (Discord "Request Guild Members"): { serverId, query?, limit?, userIds?, presences?, nonce? }
	// Yanıt "members:chunk" olaylarıyla gelir (her parçada en çok 1000 üye). members intent'i gerekir.
	socket.on('members:request', (request = {}) => {
		const user = socket.data.authUser
		if (!user?.isBot || !allowSocketEvent(socket, 'members:request', { max: 20, windowMs: 60_000 })) return
		if (!gatewayIntentsOf(socket).has('members')) return socket.emit('members:chunk', { serverId: String(request.serverId || ''), members: [], chunkIndex: 0, chunkCount: 1, notFound: [], nonce: request.nonce, error: 'members intent\'i gerekli.' })
		const server = getSharedServerForMember(String(request.serverId || ''), user.id)
		if (!server) return socket.emit('members:chunk', { serverId: String(request.serverId || ''), members: [], chunkIndex: 0, chunkCount: 1, notFound: [], nonce: request.nonce, error: 'Bot bu sunucunun üyesi değil.' })
		const ids = Array.isArray(request.userIds) ? request.userIds.map(String).slice(0, 100) : null
		const query = String(request.query || '').toLocaleLowerCase('tr-TR')
		const limit = Math.max(0, Math.min(10_000, Number(request.limit) || 0))
		let members = (server.members || []).filter(member => ids ? ids.includes(String(member.id)) : !query || [member.username, member.displayName, member.serverNickname].some(value => String(value || '').toLocaleLowerCase('tr-TR').startsWith(query)))
		if (limit) members = members.slice(0, limit)
		const view = member => ({ user: { id: String(member.id), username: member.username, displayName: member.displayName, avatar: member.avatar || null, isBot: Boolean(member.isBot) }, nickname: member.serverNickname || null, roleIds: (member.roleIds || []).map(String), joinedAt: member.joinedAt ? new Date(member.joinedAt).toISOString() : null })
		const chunkCount = Math.max(1, Math.ceil(members.length / 1000))
		const notFound = ids ? ids.filter(id => !members.some(member => String(member.id) === id)) : []
		for (let index = 0; index < chunkCount; index++) {
			const part = members.slice(index * 1000, index * 1000 + 1000)
			socket.emit('members:chunk', { serverId: String(server.id), members: part.map(view), chunkIndex: index, chunkCount, notFound: index === 0 ? notFound : [], nonce: request.nonce, ...(request.presences ? { presences: part.map(member => { const profile = getPublicUserById(member.id); return { userId: String(member.id), status: isAccountOnline(String(member.id)) ? profile?.status || 'online' : 'offline', activity: profile?.activity || null } }) } : {}) })
		}
	})
	socket.on('messages:subscribe-servers', serverIds => {
		const userId = socket.data.authUser?.id
		if (!userId || !Array.isArray(serverIds)) return
		const wanted = new Set(serverIds
			.filter(id => (typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isSafeInteger(id)))
			.map(id => String(id).trim())
			.filter(Boolean)
			.slice(0, 200))
		for (const serverId of socket.data.messageServers || []) if (!wanted.has(serverId)) socket.leave(`server:${serverId}`)
		const joined = new Set()
		for (const serverId of wanted) if (getSharedServerForMember(serverId, userId)) {
			socket.join(`server:${serverId}`)
			joined.add(serverId)
		}
		const previous = socket.data.messageServers || new Set()
		const changed = joined.size !== previous.size || [...joined].some(id => !previous.has(id))
		socket.data.messageServers = joined
		// Aynı oda kümesine tekrar abone olmak yayın tetiklemez; aksi halde istemciyle
		// bir geri besleme döngüsü oluşup ses olayları kuyrukta gecikir.
		if (!changed && socket.data.serversSubscribed) return
		socket.data.serversSubscribed = true
		if (!allowSocketEvent(socket, 'messages:subscribe-servers', { max: 10, windowMs: 10_000 })) return
		// A user's server list can load after the socket connects; sync existing
		// voice members again once this socket has joined the corresponding rooms.
		syncVoicePresence()
		// A new session becomes visible in shared server member lists as soon as
		// it subscribes, even when it was already online in another session.
		if (socket.data.dmUser?.id) broadcastPresence(socket.data.dmUser.id)
	})
	socket.on('channel:typing', ({ serverId, channelId } = {}) => {
		const user = socket.data.dmUser || socket.data.authUser
		if (!user?.id || !serverId || !channelId || !allowSocketEvent(socket, 'channel:typing', { max: 2, windowMs: 1500 })) return
		const server = getSharedServerForMember(String(serverId), user.id)
		const channel = server?.channels?.find(item => String(item.id) === String(channelId) && item.type === 'text')
		if (!channel || !socket.data.messageServers?.has(String(serverId)) || !canViewServerChannel(server, channel, user.id)) return
		const now = Date.now()
		if (now - (socket.data.lastTypingAt || 0) < 900) return
		socket.data.lastTypingAt = now
		for (const member of server.members || []) {
			if (String(member.id) === String(user.id) || !canViewServerChannel(server, channel, member.id)) continue
			emitToMember(member.id, 'channel:typing', {
			serverId: String(serverId),
			channelId: String(channelId),
			user: { id: String(user.id), username: user.username || '', displayName: user.displayName || user.username || 'Kullanıcı' },
			expiresAt: now + 4500,
			})
		}
	})
	socket.on('dm:typing', ({ toUserId } = {}) => {
		const user = socket.data.dmUser
		const recipientId = String(toUserId || '')
		if (!user?.id || !recipientId || recipientId === String(user.id) || !areFriends(user.id, recipientId) || isBlocked(user.id, recipientId) || isBlocked(recipientId, user.id)) return
		if (!allowSocketEvent(socket, 'dm:typing', { max: 4, windowMs: 4000 })) return
		const now = Date.now()
		if (now - (socket.data.lastDmTypingAt || 0) < 800) return
		socket.data.lastDmTypingAt = now
		io.to(`user:${recipientId}`).emit('dm:typing', {
			fromUserId: String(user.id),
			user: { id: String(user.id), username: user.username || '', displayName: user.displayName || user.username || 'Kullanıcı' },
			expiresAt: now + 4500,
		})
	})
	socket.on('voice:presence:request', () => {
		syncVoicePresence()
	})
	// ---- 3D sohbet dünyası ----
	const worldReply = (acknowledge, payload) => { if (typeof acknowledge === 'function') acknowledge(payload) }
	const sendQuestProgress = (world, userId, progress) => {
		if (!progress) return
		let coins = null
		const rewarded = []
		for (const quest of progress.completed) {
			const claim = claimQuest(userId, quest.id, quest.reward)
			coins = claim.coins
			if (claim.ok) rewarded.push({ id: quest.id, title: quest.title, reward: quest.reward })
		}
		socket.emit('world:quests', { quests: progress.quests, rewarded, coins })
	}
	socket.on('world:join', (request = {}, acknowledge) => {
		if (!allowSocketEvent(socket, 'world:join', { max: 6, windowMs: 10_000 })) return worldReply(acknowledge, { ok: false, message: 'Çok sık deneme yapıldı.' })
		const user = socket.data.authUser
		const serverId = String(request.serverId || ''), channelId = String(request.channelId || ''), map = String(request.map || '')
		if (!user?.id || !WORLD_MAPS[map]) return worldReply(acknowledge, { ok: false, message: 'Harita bulunamadı.' })
		if (!voiceRooms.participant(serverRoomKey(serverId, channelId), user.id)) return worldReply(acknowledge, { ok: false, message: '3D odaya girmek için önce bu ses kanalına katıl.' })
		const profile = getFederatedProfile(String(user.id)) || user
		const joined = worldRooms.join({ serverId, channelId, map, user: profile, outfit: publicOutfit(user.id), socketId: socket.id })
		if (joined.left) {
			socket.leave(joined.left.key)
			io.to(joined.left.key).emit('world:player-left', { id: String(user.id) })
			for (const item of joined.left.dropped) io.to(joined.left.key).emit('world:item', { item })
		}
		socket.join(joined.key)
		socket.data.worldKey = joined.key
		socket.to(joined.key).emit('world:player-joined', worldRooms.publicPlayer(joined.player))
		worldReply(acknowledge, { ok: true, selfId: String(user.id), ...worldRooms.snapshot(joined.world, user.id), economy: economySnapshot(user.id), coinsPerMinute: COINS_PER_MINUTE })
	})
	const leaveWorld = () => {
		const userId = socket.data.authUser?.id
		const found = userId && worldRooms.playerOf(userId)
		if (!found?.player || found.player.socketId !== socket.id) return
		const result = worldRooms.leave(userId)
		if (!result) return
		socket.leave(result.key)
		io.to(result.key).emit('world:player-left', { id: String(userId) })
		for (const item of result.dropped) io.to(result.key).emit('world:item', { item })
		socket.data.worldKey = null
	}
	socket.on('world:leave', leaveWorld)
	socket.on('world:move', body => {
		if (!allowSocketEvent(socket, 'world:move', { max: 40, windowMs: 2_000 })) return
		const moved = worldRooms.move(socket.data.authUser?.id, body)
		if (moved) socket.volatile.to(moved.world.key).emit('world:moved', moved.data)
	})
	socket.on('world:emote', ({ emote } = {}) => {
		if (!allowSocketEvent(socket, 'world:emote', { max: 6, windowMs: 5_000 })) return
		const result = worldRooms.emote(socket.data.authUser?.id, String(emote || ''))
		if (!result) return
		io.to(result.world.key).emit('world:emote', result.data)
		if (result.progress.completed.length || result.progress.quests.some(quest => quest.progress)) sendQuestProgress(result.world, socket.data.authUser.id, result.progress)
	})
	socket.on('world:item:pickup', ({ itemId } = {}, acknowledge) => {
		if (!allowSocketEvent(socket, 'world:item', { max: 20, windowMs: 5_000 })) return worldReply(acknowledge, { ok: false })
		const result = worldRooms.pickup(socket.data.authUser?.id, itemId)
		if (!result) return worldReply(acknowledge, { ok: false })
		io.to(result.world.key).emit('world:item', { item: result.item })
		sendQuestProgress(result.world, socket.data.authUser.id, result.progress)
		worldReply(acknowledge, { ok: true, item: result.item })
	})
	socket.on('world:item:throw', ({ itemId, p, v } = {}) => {
		if (!allowSocketEvent(socket, 'world:item', { max: 20, windowMs: 5_000 })) return
		const result = worldRooms.throwItem(socket.data.authUser?.id, itemId, { p, v })
		if (!result) return
		io.to(result.world.key).emit('world:item:thrown', result.data)
		sendQuestProgress(result.world, socket.data.authUser.id, result.progress)
	})
	socket.on('world:item:rest', ({ itemId, p } = {}) => {
		if (!allowSocketEvent(socket, 'world:item:rest', { max: 30, windowMs: 5_000 })) return
		const result = worldRooms.rest(socket.data.authUser?.id, itemId, { p })
		if (result?.removed) io.to(result.world.key).emit('world:item:removed', { id: result.removed })
		else if (result) io.to(result.world.key).emit('world:item', { item: result.item })
	})
	socket.on('world:act', ({ kind } = {}) => {
		if (!allowSocketEvent(socket, 'world:act', { max: 10, windowMs: 5_000 })) return
		const result = worldRooms.act(socket.data.authUser?.id, String(kind || ''))
		if (!result) return
		if (result.caught) io.to(result.world.key).emit('world:item', { item: result.caught })
		sendQuestProgress(result.world, socket.data.authUser.id, result.progress)
	})
	socket.on('disconnect', reason => {
		leaveWorld()
		const userId = socket.data.dmUser?.id
		if (!userId) return
		const departedServerIds = [...(socket.data.messageServers || [])]
		const sockets = directMessageSockets.get(userId)
		sockets?.delete(socket.id)
		if (!sockets?.size) {
			directMessageSockets.delete(userId)
			setAccountOnline(userId, false)
			broadcastPresence(userId, departedServerIds)
			// Geçici davetle gelen ve rol almamış üyeler çevrimdışı olunca sunucudan çıkar
			for (const serverId of getSharedServerIdsForMember(String(userId))) {
				const server = getCanonicalServer(serverId)
				const member = server?.members?.find(item => String(item.id) === String(userId))
				const everyoneId = String((server?.roles || []).find(role => role.name === '@everyone')?.id || '')
				if (member?.temporary && !(member.roleIds || []).some(id => String(id) !== everyoneId)) void mutateServer(serverId, draft => { draft.members = draft.members.filter(item => String(item.id) !== String(userId)) }).catch(() => {})
			}
		}
	})
})

app.get('/api/health', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true, service: 'duckie-server', voiceProtocolVersion, turnAvailable, voiceBackend: 'duckie-webrtc' }))
app.get('/.well-known/oauth-authorization-server', getDuckieApiInfo)
app.get('/oauth/authorize', beginDuckieAuthorization)
app.get('/oauth/authorize/request/:requestId', getDuckieAuthorizationRequest)
app.post('/oauth/authorize/consent', authenticate, safe(completeDuckieAuthorization))
app.post('/oauth/token', express.urlencoded({ extended: false, limit: '8kb' }), safe(exchangeDuckieToken))
app.post('/oauth/revoke', express.urlencoded({ extended: false, limit: '8kb' }), safe(revokeDuckieToken))
app.get('/userinfo', authenticateDuckieOAuth('read:profile'), getDuckieProfile)
app.get('/v1/me', authenticateDuckieOAuth('read:profile'), getDuckieProfile)
app.get('/v1/servers', authenticateDuckieOAuth('read:servers'), getDuckieServers)
app.get('/v1/friends', authenticateDuckieOAuth('read:friends'), getDuckieFriends)
app.get('/v1/dms', authenticateDuckieOAuth('read:dms'), getDuckieDms)
app.get('/v1/dms/:userId/messages', authenticateDuckieOAuth('read:messages'), getDuckieDmMessages)
app.post('/v1/dms/:userId/messages', authenticateDuckieOAuth('send:messages'), safe((req, res) => sendDuckieDmMessage(req, res, io)))
app.get('/api/games/metadata', authenticate, safe(getGameMetadata))
// Kullanıcı başına dakikada 30 istek: rastgele appid'lerle ortak Steam kuyruğunu doldurup herkesi bekletmesin
app.get('/api/game-art', authenticate, (req, res, next) => allowSocketEvent(req.authUser, 'http:game-art', { max: 30, windowMs: 60_000 }) ? next() : res.status(429).json({ message: 'Çok fazla istek; biraz sonra tekrar dene.' }), safe(getGameArt))
app.post('/api/invites', authenticate, safe(registerInvite))
// Invite previews are public so another account can resolve a shared code.
app.get('/api/invites/:code', safe(getInvite))
app.post('/api/invites/:code/join', authenticate, safe(joinInvite))
app.delete('/api/invites/:code', authenticate, safe(async (req, res) => {
	await deleteInvite(req, res)
	if (res.statusCode < 400) io.emit('servers:changed')
}))
app.post('/auth/register', safe(register))
app.post('/auth/resend-code', safe(resendVerificationCode))
app.post('/auth/verify-email', safe(async (req, res) => {
	let payload
	const sendJson = res.json.bind(res)
	res.json = body => { payload = body; return sendJson(body) }
	await verifyEmail(req, res)
	if (payload?.user?.id) await sendNewAccountWelcome(payload.user, io)
}))
app.post('/auth/login', safe(login))
app.post('/auth/admin/login', safe(adminLogin))
app.post('/auth/complete-login', safe(completeLogin))
app.post('/auth/logout', authenticate, (req, _res, next) => { req.notifyPresence = broadcastPresence; next() }, safe(logoutAndDisconnect))
app.get('/users/@me', authenticate, safe(getMe))
app.post('/users/@me/onboarding-choices', authenticate, (req, _res, next) => { req.notifyPresence = broadcastPresence; next() }, safe(async (req, res) => { await saveOnboardingChoices(req, res); if (res.statusCode < 400) broadcastPresence(req.authUser.id) }))
const addAdminPresence = (req, _res, next) => {
req.activeUserIds = activeUserIds()
	req.disconnectUser = userId => {
		for (const socketId of directMessageSockets.get(userId) || []) io.sockets.sockets.get(socketId)?.disconnect(true)
	}
	next()
}
app.get('/api/admin/overview', authenticate, requireAdmin(['genel', 'uyeler', 'botlar', 'rozetler', 'eposta']), addAdminPresence, safe(getAdminOverview))
app.get('/api/badges', safe(getBadgeCatalog))
app.get('/api/badges/media/:id', safe(serveBadgeMedia))
// Kalkan durumu ve elle yasak / yasak kaldırma (yönetici)
app.get('/api/admin/shield', authenticate, requireAdmin('kalkan'), (_req, res) => res.set('Cache-Control', 'no-store').json(shield.stats()))
app.post('/api/admin/shield/unban', authenticate, requireAdmin('kalkan'), (req, res) => res.json({ ok: shield.unban(String(req.body?.ip || '')) }))
app.post('/api/admin/shield/ban', authenticate, requireAdmin('kalkan'), (req, res) => {
	const ip = String(req.body?.ip || '').trim()
	if (!/^[0-9a-f:.]{3,45}$/i.test(ip)) return res.status(400).json({ message: 'Geçerli bir IP adresi gir.' })
	shield.ban(ip, Math.max(1, Math.min(10_080, Number(req.body?.minutes) || 60)))
	res.json({ ok: true })
})
app.patch('/api/admin/bots/:botId', authenticate, requireAdmin('botlar'), (req, _res, next) => { req.disconnectUser = userId => disconnectUserSockets(userId); next() }, safe(setAdminBotDisabled))
app.post('/api/admin/badges', authenticate, requireAdmin('rozetler'), express.raw({ type: ['image/png', 'image/webp'], limit: '2mb' }), safe(createAdminBadge))
app.delete('/api/admin/badges/:badgeId', authenticate, requireAdmin('rozetler'), safe(deleteAdminBadge))
app.get('/api/admin/servers', authenticate, requireAdmin(['sunucular', 'resmi_sunucu']), addAdminPresence, safe(getAdminServers))
app.patch('/api/admin/servers/:serverId/verified', authenticate, requireAdmin('sunucular'), safe(async (req, res) => {
	await updateAdminServerVerification(req, res)
	if (res.statusCode >= 400 || req.body?.verified !== true) return
	// Yalnızca sunucu sahibine bildirim gider; aynı sunucu için bir kez
	const server = getCanonicalServer(req.params.serverId)
	if (server?.ownerId && !server.isOfficial) await sendSystemDirectMessage(String(server.ownerId), `${server.name} sunucun Duckie tarafından doğrulandı. Doğrulanmış sunucu rozeti artık sunucu adının yanında görünüyor.`, io, `server-verified:${server.id}`).catch(error => console.error('[servers] verification DM failed:', error))
}))
app.get('/api/admin/servers/official', authenticate, requireAdmin('resmi_sunucu'), safe(getAdminOfficialServer))
const withServerContext = (req, _res, next) => { req.activeUserIds = activeUserIds(); req.profileForUser = getPublicUserById; next() }
app.get('/api/discover/servers', authenticate, withServerContext, safe(getDiscoverableServers))
app.post('/api/discover/servers/:serverId/join', authenticate, safe(joinDiscoverableServer))
app.post('/api/admin/servers', authenticate, requireAdmin('resmi_sunucu'), safe(createAdminServer))
app.patch('/api/admin/servers/official', authenticate, requireAdmin('resmi_sunucu'), safe(updateAdminOfficialServer))
app.get('/api/admin/announcements', authenticate, requireAdmin('duyurular'), safe(listAdminAnnouncements))
app.post('/api/admin/announcements', authenticate, requireAdmin('duyurular'), safe(createAnnouncement))
app.delete('/api/admin/announcements/:id', authenticate, requireAdmin('duyurular'), safe(deleteAnnouncement))
app.get('/api/admin/changelogs', authenticate, requireAdmin('yamalar'), safe(listAdminChangelogs))
app.post('/api/admin/changelogs', authenticate, requireAdmin('yamalar'), safe(createChangelog))
app.get('/api/admin/suggestions', authenticate, requireAdmin('oneriler'), safe(listAdminSuggestions))
app.patch('/api/admin/suggestions/:id', authenticate, requireAdmin('oneriler'), safe((req, res) => decideSuggestion(req, res, io)))
app.get('/api/admin/bot-settings', authenticate, requireAdmin('duckie_botu'), safe(getAdminBotSettings))
app.patch('/api/admin/bot-settings', authenticate, requireAdmin('duckie_botu'), safe(updateAdminBotSettings))
app.get('/api/nameplates', safe(listNameplates))
app.get('/api/nameplates/media/:filename', safe(serveNameplateVideo))
app.post('/api/admin/nameplates/media', authenticate, requireAdmin('kozmetik'), express.raw({ type: NAMEPLATE_UPLOAD_TYPES, limit: '25mb' }), safe(uploadNameplateVideo))
app.post('/api/admin/nameplates', authenticate, requireAdmin('kozmetik'), safe(createNameplate))
app.patch('/api/admin/nameplates/:id', authenticate, requireAdmin('kozmetik'), safe(updateNameplate))
app.delete('/api/admin/nameplates/:id', authenticate, requireAdmin('kozmetik'), safe(deleteNameplate))
// Avatar dekorasyonları ve profil efektleri (kısıtlı yönetici de ekleyebilir)
app.get('/api/cosmetics', safe(listCosmetics))
app.get('/api/cosmetics/media/:filename', safe(serveCosmeticMedia))
app.post('/api/admin/cosmetics/media', authenticate, requireAdmin('kozmetik'), express.raw({ type: ['image/png', 'image/gif', 'image/webp', 'video/webm', 'video/mp4'], limit: '10mb' }), safe(uploadCosmeticMedia))
app.post('/api/admin/cosmetics', authenticate, requireAdmin('kozmetik'), safe(createCosmetic))
app.patch('/api/admin/cosmetics/:id', authenticate, requireAdmin('kozmetik'), safe(updateCosmetic))
app.delete('/api/admin/cosmetics/:id', authenticate, requireAdmin('kozmetik'), safe(deleteCosmetic))
// Kısıtlı yönetici hesapları (yalnızca tam yönetici)
app.get('/api/admin/staff', authenticate, requireAdmin('yoneticiler'), safe(listStaffAccounts))
app.post('/api/admin/staff', authenticate, requireAdmin('yoneticiler'), safe(createStaffAccount))
app.patch('/api/admin/staff/:staffId', authenticate, requireAdmin('yoneticiler'), safe(updateStaffScopes))
app.get('/api/admin/me', authenticate, getAdminMe)
app.delete('/api/admin/staff/:staffId', authenticate, requireAdmin('yoneticiler'), safe(deleteStaffAccount))
app.get('/api/announcements', authenticate, safe(getAnnouncements))
app.get('/api/changelogs', authenticate, safe(getChangelogs))
app.post('/api/admin/create-account', safe(createAdminAccount))
app.patch('/api/admin/users/:userId', authenticate, requireAdmin('uyeler'), safe(setAdminUserState))
app.get('/api/admin/operations', authenticate, requireAdmin('genel'), createOperationsHandler({ voiceRooms, io, turnAvailable }))
app.get('/api/admin/warn-categories', authenticate, requireAdmin('uyeler'), (_req, res) => res.json({ categories: SITE_WARN_CATEGORIES }))
app.get('/api/admin/users/:userId/info', authenticate, requireAdmin('uyeler'), (req, _res, next) => { req.activeUserIds = activeUserIds(); req.serverIdsFor = getSharedServerIdsForMember; next() }, getAdminUserInfo)
app.post('/api/admin/users/:userId/warn', authenticate, requireAdmin('uyeler'), safe(async (req, res) => {
	await warnAdminUser(req, res)
	const issued = req.issuedWarning
	if (!issued) return
	const note = issued.warning.note ? `

Açıklama: ${issued.warning.note}` : ''
	await sendSystemDirectMessage(issued.userId, `Duckie yönetimi hesabına bir uyarı verdi.

Neden: ${issued.warning.category}${note}

Toplam uyarı sayın: ${issued.count}. Tekrarlanan ihlaller hesabının kapatılmasına yol açabilir.`, io, `warning:${issued.warning.id}`).catch(error => console.warn('[admin] warning DM failed:', error?.message || error))
}))
const support = createSupportHandlers({
	notifyUser: (userId, content, reference) => sendSystemDirectMessage(userId, content, io, reference),
	findUserByEmail: findUserForSupport,
	profileFor: getSupportProfile,
})
const announceOutfit = (req, res, next) => {
	if (res.statusCode >= 400 || !req.outfitChanged) return
	const found = worldRooms.playerOf(req.authUser.id)
	if (!found?.player) return
	found.player.outfit = publicOutfit(req.authUser.id)
	io.to(found.world.key).emit('world:outfit', { id: String(req.authUser.id), outfit: found.player.outfit })
}
const withOutfitBroadcast = handler => (req, res) => { handler(req, res); announceOutfit(req, res) }
app.get('/api/economy/me', authenticate, getEconomy)
app.post('/api/economy/buy', authenticate, withOutfitBroadcast(buyWardrobeItem))
app.post('/api/economy/equip', authenticate, withOutfitBroadcast(equipWardrobeItem))
app.post('/api/economy/body-color', authenticate, withOutfitBroadcast(setBodyColor))
app.get('/api/support/tickets', authenticate, support.listMine)
app.post('/api/support/tickets', authenticate, safe(support.create))
app.get('/api/support/tickets/:id', authenticate, support.getMine)
app.post('/api/support/appeal', safe(support.appeal))
app.get('/api/admin/support/tickets', authenticate, requireAdmin('destek'), support.adminList)
app.get('/api/admin/support/tickets/:id', authenticate, requireAdmin('destek'), support.adminGet)
app.post('/api/admin/support/tickets/:id/messages', authenticate, requireAdmin('destek'), safe(support.adminReply))
app.patch('/api/admin/support/tickets/:id', authenticate, requireAdmin('destek'), safe(support.adminSetStatus))
app.get('/api/admin/email-campaigns', authenticate, requireAdmin('eposta'), listEmailCampaigns)
app.post('/api/admin/email-campaigns', authenticate, requireAdmin('eposta'), safe(createEmailCampaignHandler({ getRecipients: getEmailRecipients })))
app.patch('/api/admin/users/:userId/badges', authenticate, requireAdmin('rozetler'), safe(async (req, res) => {
	await setAdminUserBadges(req, res)
	const changes = req.badgeChanges
	if (res.statusCode >= 400 || !changes) return
	// Rozet değişikliğini resmi Duckie botu kullanıcıya DM ile bildirir; profil her yerde yenilenir.
	for (const badge of changes.granted) await sendSystemDirectMessage(changes.userId, `${badge.name} rozeti yönetici tarafından hesabına verildi.`, io, `badge:${changes.userId}:${badge.id}:granted:${Date.now()}`).catch(error => console.warn('[badges] grant DM failed:', error?.message || error))
	for (const badge of changes.removed) await sendSystemDirectMessage(changes.userId, `${badge.name} rozeti yönetici tarafından hesabından kaldırıldı.`, io, `badge:${changes.userId}:${badge.id}:removed:${Date.now()}`).catch(error => console.warn('[badges] removal DM failed:', error?.message || error))
	if (changes.granted.length || changes.removed.length) { broadcastPresence(changes.userId); io.to(`user:${changes.userId}`).emit('economy:updated', economySnapshot(changes.userId)) }
}))
// Yönetici panelinden bir üyeye DuckCoin gönderme. Üyeye Duckie botu DM ile haber verir.
app.post('/api/admin/users/:userId/coins', authenticate, requireAdmin('uyeler'), safe(async (req, res) => {
	const target = getPublicUserById(req.params.userId)
	if (!target) return res.status(404).json({ message: 'Üye bulunamadı.' })
	const result = adminGrantCoins(target.id, req.body?.amount)
	if (!result.ok) return res.status(400).json({ message: result.message })
	const amount = Math.floor(Number(req.body.amount))
	io.to(`user:${target.id}`).emit('world:coins', { coins: result.coins, gained: amount })
	io.to(`user:${target.id}`).emit('economy:updated', economySnapshot(target.id))
	const note = String(req.body?.note || '').trim().slice(0, 200)
	await sendSystemDirectMessage(target.id, `Hesabına ${amount.toLocaleString('tr-TR')} DuckCoin gönderildi.${note ? ` Not: ${note}` : ''}`, io, `coins:${target.id}:${Date.now()}`).catch(error => console.warn('[coins] grant DM failed:', error?.message || error))
	res.json({ ok: true, userId: target.id, coins: result.coins })
}))
// Keep admin authentication under /api so production reverse proxies can route
// the complete admin flow through one explicit API location.
app.post('/api/admin/login', safe(adminLogin))
app.post('/api/admin/complete-login', safe(completeLogin))
app.post('/api/admin/logout', authenticate, (req, _res, next) => { req.notifyPresence = broadcastPresence; next() }, safe(logoutAndDisconnect))
app.put('/users/@me/media/:kind', authenticate, express.raw({ type: ['image/*', 'video/*'], limit: '8mb' }), safe(uploadProfileMedia))
// Bot profili Duckie botu, resmi sunucu simgesi resmi sunucu bölümüne aittir; başka sahipler kök yetki ister
const requireProfileMediaScope = (req, res, next) => requireAdmin(req.params.ownerId === 'duckie-system-bot' ? 'duckie_botu' : String(req.params.ownerId || '').startsWith('duckie-server-') ? 'resmi_sunucu' : '*')(req, res, next)
app.put('/api/admin/profile-media/:ownerId/:kind', authenticate, requireProfileMediaScope, express.raw({ type: ['image/*', 'video/*'], limit: '8mb' }), safe(uploadAdminProfileMedia))
app.get('/users/:userId/media/:kind/:filename', safe(getProfileMedia))
app.get('/users/:userId/profile-summary', authenticate, (req, _res, next) => { req.serverIdsFor = getSharedServerIdsForMember; req.serverFor = getSharedServerForMember; next() }, getProfileSummary)
app.post('/api/servers/:serverId/channels/:channelId/attachments', authenticate, express.raw({ type: ['image/*', 'video/*', 'audio/*'], limit: '40mb' }), safe(uploadMessageMedia))
app.post('/users/@me/dms/:userId/attachments', authenticate, express.raw({ type: ['image/*', 'video/*', 'audio/*', OPAQUE_MEDIA_TYPE], limit: '40mb' }), safe(uploadMessageMedia))
app.get('/api/message-media/:id', authenticate, safe(getMessageMedia))
app.get('/api/servers/:serverId/suggestions', authenticate, safe(getMySuggestions))
app.post('/api/servers/:serverId/suggestions', authenticate, safe(submitSuggestion))
app.get('/users/@me/relationships', authenticate, (req, _res, next) => { req.activeUserIds = activeUserIds(); next() }, safe(getRelationships))
app.get('/users/search', authenticate, safe(searchUsers))
const notifyRelationships = (req, _res, next) => {
	req.notifyRelationships = userId => io.to(`user:${userId}`).emit('relationships:updated')
	next()
}
app.patch('/users/@me', authenticate, (req, _res, next) => { req.notifyPresence = broadcastPresence; next() }, safe(updateMe))
app.post('/users/@me/friend-requests', authenticate, notifyRelationships, safe(createFriendRequest))
app.post('/users/@me/friend-requests/:userId/accept', authenticate, notifyRelationships, safe(acceptFriendRequest))
app.post('/users/@me/friend-requests/:userId/decline', authenticate, notifyRelationships, safe(declineFriendRequest))
app.delete('/users/@me/friend-requests/:userId', authenticate, notifyRelationships, safe(cancelFriendRequest))
app.delete('/users/@me/friends/:userId', authenticate, notifyRelationships, safe((req, res) => {
	const userId = String(req.params.userId || '')
	return removeFriend(req, res).then(() => {
		req.notifyRelationships?.(req.authUser.id)
		req.notifyRelationships?.(userId)
	})
}))
app.post('/users/@me/blocked/:userId', authenticate, safe(blockUser))
app.delete('/users/@me/blocked/:userId', authenticate, safe(unblockUser))
app.get('/users/@me/servers', authenticate, (req, _res, next) => { req.activeUserIds = activeUserIds(); req.profileForUser = getPublicUserById; next() }, safe(getJoinedServers))
app.patch('/api/servers/:serverId/members/:userId', authenticate, safe(updateServerMember))
app.delete('/api/servers/:serverId', authenticate, (req, _res, next) => { req.verifyTotp = verifyUserTotp; next() }, safe(deleteServer))
app.post('/api/servers', authenticate, withServerContext, safe(createServerRecord))
app.get('/api/servers/:serverId', authenticate, withServerContext, getServerRecord)
app.patch('/api/servers/:serverId', authenticate, withServerContext, safe(updateServerRecord))
app.post('/api/servers/:serverId/channels', authenticate, withServerContext, safe(createServerChannel))
app.patch('/api/servers/:serverId/channels/:channelId', authenticate, withServerContext, safe(updateServerChannel))
app.delete('/api/servers/:serverId/channels/:channelId', authenticate, withServerContext, safe(deleteServerChannel))
app.get('/api/servers/:serverId/bans', authenticate, withServerContext, getServerBans)
app.delete('/api/servers/:serverId/bans/:userId', authenticate, safe(removeServerBan))
app.put('/api/servers/:serverId/discover', authenticate, withServerContext, safe((req, res) => setServerDiscoverable(req, res, true)))
app.delete('/api/servers/:serverId/discover', authenticate, withServerContext, safe((req, res) => setServerDiscoverable(req, res, false)))
app.get('/api/server-search', authenticate, withServerContext, searchServers)
app.get('/api/server-tags/:serverId/preview', getServerTagPreview)
setMessageRealtime(io)
setUserScanner(() => listAccountRecords())
setVoiceMemberLookup((serverId, channelId) => voiceRooms.members(serverRoomKey(serverId, channelId)).map(item => String(item.id)))
setGatewayRealtime(io)
setPlatformRealtime(io)
setWebhookLookup(findWebhook)
setServerChangeListener(({ serverId, server, previous, memberIds }) => {
	emitServerDiff(previous, server)
	for (const memberId of memberIds) emitToMember(memberId, 'servers:changed', { serverId })
	// Üyeliği biten, atılan/yasaklanan kullanıcılar ve silinen ses kanalları ses odasından düşer.
	const members = new Set((server?.members || []).map(member => String(member.id)))
	// Atılan/çıkan üyenin açık soketleri sunucu odasından çıkar; yoksa yeniden bağlanana kadar o sunucunun
	// odaya giden yayınlarını (üye listesi, durum, ayar değişiklikleri) almaya devam ediyordu.
	for (const memberId of memberIds) {
		if (members.has(String(memberId))) continue
		for (const socketId of directMessageSockets.get(String(memberId)) || []) {
			const memberSocket = io.sockets.sockets.get(socketId)
			if (!memberSocket) continue
			memberSocket.leave(`server:${serverId}`)
			memberSocket.data.messageServers?.delete(String(serverId))
		}
	}
	const voiceChannels = new Set((server?.channels || []).filter(channel => channel.type === 'voice').map(channel => String(channel.id)))
	for (const key of [...voiceRooms.rooms.keys()]) {
		const [, roomServerId, roomChannelId] = key.split(':')
		if (roomServerId !== String(serverId)) continue
		if (!voiceChannels.has(roomChannelId)) { voiceRooms.closeRoom(key); continue }
		for (const userId of [...(voiceRooms.rooms.get(key)?.keys() || [])]) if (!members.has(userId)) voiceRooms.remove(key, userId, { reason: 'removed' })
	}
})
// ---- Gizlilik ve güvenlik
app.get('/users/@me/privacy', authenticate, safe(getPrivacySettings))
app.patch('/users/@me/privacy', authenticate, (req, _res, next) => { req.notifyPresence = broadcastPresence; next() }, safe(updatePrivacySettings))
app.delete('/users/@me/sessions/:sessionId', authenticate, (req, _res, next) => { req.disconnectSessions = disconnectUserSockets; next() }, safe(revokeSessions))
app.get('/users/@me/data-export', authenticate, safe(exportMyData))

// ---- Hesap bağlantıları ----
const withNotify = (req, _res, next) => { req.notifyUser = pushToUser; next() }
app.get('/api/connections', authenticate, safe(getMyConnections))
app.post('/api/connections/:provider/start', authenticate, safe(startConnection))
app.get('/api/connections/:provider/callback', safe(finishConnection))
app.patch('/api/connections/:provider', authenticate, safe(updateConnection))
app.delete('/api/connections/:provider', authenticate, safe(deleteConnection))
app.get('/api/users/:userId/connections', authenticate, safe(getUserConnections))
app.post('/api/users/:userId/connections/:provider/join', authenticate, withNotify, safe(joinUserGame))
// ---- Geliştirici Portalı ve Bot API'si ----
const disconnectUserSockets = async userId => { for (const item of await io.fetchSockets()) if (String(item.data.authUser?.id) === String(userId)) item.disconnect(true) }
const developerContext = (req, _res, next) => { req.disconnectUser = disconnectUserSockets; req.removeFromServers = removeMemberFromAllServers; req.botForInstall = getBotForInstall; next() }
app.get('/api/developer/bots', authenticate, safe(listDeveloperBots))
app.post('/api/developer/bots', authenticate, safe(createDeveloperBot))
app.patch('/api/developer/bots/:botId', authenticate, safe(updateDeveloperBot))
app.post('/api/developer/bots/:botId/token', authenticate, developerContext, safe(resetDeveloperBotToken))
app.delete('/api/developer/bots/:botId', authenticate, developerContext, safe(deleteDeveloperBot))
app.put('/api/developer/bots/:botId/media/:kind', authenticate, safe(requireOwnedBot), express.raw({ type: ['image/*'], limit: '8mb' }), safe(uploadBotProfileMedia))
app.get('/api/developer/bots/:botId/public', authenticate, safe(getPublicBotInfo))
app.post('/api/developer/bots/:botId/install', authenticate, developerContext, safe(installBotToServer))
// Rota kovalı hız sınırı (server/src/botApiGuard.js): bot başına genel 50 istek/sn ve uç nokta kovaları
const botRateLimit = createBotRateLimiter()
const bot = [authenticateBot, botRateLimit]
app.get('/api/bot/v1/me', bot, safe(getBotSelf))
app.get('/api/bot/v1/servers', bot, (req, _res, next) => { req.activeUserIds = activeUserIds(); req.profileForUser = getPublicUserById; next() }, safe(getJoinedServers))
app.get('/api/bot/v1/servers/:serverId/channels/:channelId/messages', bot, safe(getChannelMessages))
app.post('/api/bot/v1/servers/:serverId/channels/:channelId/messages', bot, safe((req, res) => sendChannelMessage(req, res, io)))
app.delete('/api/bot/v1/servers/:serverId/channels/:channelId/messages/:messageId', bot, safe(deleteChannelMessage))
// ---- Mesaj işlemleri (kullanıcılar ve botlar aynı kuralları kullanır)
const messageRoutes = (prefix, auth) => {
	const base = `${prefix}/servers/:serverId/channels/:channelId`
	app.get(`${base}/messages/search`, auth, safe(searchChannelMessages))
	app.patch(`${base}/messages/:messageId`, auth, safe(editChannelMessage))
	app.put(`${base}/messages/:messageId/reactions/:emoji/@me`, auth, safe(addMessageReaction))
	app.put(`${base}/messages/:messageId/reactions/:emoji`, auth, safe(addMessageReaction))
	app.delete(`${base}/messages/:messageId/reactions/:emoji/:userId`, auth, safe(removeMessageReaction))
	app.delete(`${base}/messages/:messageId/reactions/:emoji`, auth, safe(removeMessageReaction))
	app.get(`${base}/pins`, auth, safe(getPinnedMessages))
	app.put(`${base}/pins/:messageId`, auth, safe((req, res) => setMessagePinned(req, res, true)))
	app.delete(`${base}/pins/:messageId`, auth, safe((req, res) => setMessagePinned(req, res, false)))
	app.post(`${base}/messages/bulk-delete`, auth, safe(bulkDeleteChannelMessages))
	app.get(`${prefix}/servers/:serverId/webhooks`, auth, safe(listWebhooks))
	app.post(`${prefix}/servers/:serverId/webhooks`, auth, safe(createWebhook))
	app.patch(`${prefix}/servers/:serverId/webhooks/:webhookId`, auth, safe(updateWebhook))
	app.delete(`${prefix}/servers/:serverId/webhooks/:webhookId`, auth, safe(deleteWebhook))
	app.get(`${prefix}/servers/:serverId/audit-log`, auth, safe(getAuditLog))
}
messageRoutes('/api', authenticate)
messageRoutes('/api/bot/v1', bot)

// ---- GIF'ler (anahtarlar yalnızca sunucuda)
app.get('/api/gifs/providers', authenticate, safe(getGifProviders))
app.get('/api/gifs/search', authenticate, safe(searchGifs))
app.get('/api/gifs/favorites', authenticate, safe(getGifFavorites))
app.put('/api/gifs/favorites', authenticate, safe(setGifFavorites))

// ---- Uygulama komutları ve etkileşimler
app.get('/api/servers/:serverId/channels/:channelId/commands', authenticate, safe(getChannelCommands))
app.post('/api/interactions', authenticate, safe(createInteraction))
app.get('/api/applications/directory', authenticate, safe(getApplicationDirectory))
app.get('/api/bot/v1/commands', bot, safe(listCommands))
app.put('/api/bot/v1/commands', bot, safe(overwriteCommands))
app.post('/api/bot/v1/commands', bot, safe(upsertCommand))
app.delete('/api/bot/v1/commands/:commandId', bot, safe(deleteCommand))
app.get('/api/bot/v1/servers/:serverId/commands', bot, safe(listCommands))
app.put('/api/bot/v1/servers/:serverId/commands', bot, safe(overwriteCommands))
app.post('/api/bot/v1/servers/:serverId/commands', bot, safe(upsertCommand))
app.delete('/api/bot/v1/servers/:serverId/commands/:commandId', bot, safe(deleteCommand))
// Etkileşim yanıtları hız sınırına takılmaz (3 saniye içinde yanıt zorunlu)
app.post('/api/bot/v1/interactions/:interactionId/:token/callback', authenticateBot, safe(respondToInteraction))
app.patch('/api/bot/v1/interactions/:interactionId/:token/messages/@original', authenticateBot, safe(editOriginalResponse))
app.delete('/api/bot/v1/interactions/:interactionId/:token/messages/@original', authenticateBot, safe(deleteOriginalResponse))
app.post('/api/bot/v1/interactions/:interactionId/:token/followups', authenticateBot, safe(createFollowup))
app.get('/api/bot/v1/interactions/:interactionId/:token/messages/@original', authenticateBot, safe(getOriginalResponse))
app.patch('/api/bot/v1/interactions/:interactionId/:token/followups/:messageId', authenticateBot, safe(editFollowup))
app.delete('/api/bot/v1/interactions/:interactionId/:token/followups/:messageId', authenticateBot, safe(deleteFollowup))
// Botla DM: komut listesi (kullanıcı), DM kanalı açma, geçmiş, gönderme, düzenleme, silme (bot)
app.get('/users/@me/dms/:userId/commands', authenticate, safe(getDmCommands))
app.post('/api/bot/v1/users/@me/channels', bot, safe(openBotDirectMessage))
app.get('/api/bot/v1/dms/:userId/messages', bot, safe(getBotDirectMessages))
app.post('/api/bot/v1/dms/:userId/messages', bot, safe(sendBotDirectMessage))
app.get('/api/bot/v1/dms/:userId/messages/:messageId', bot, safe(getBotDirectMessage))
app.patch('/api/bot/v1/dms/:userId/messages/:messageId', bot, safe(editBotDirectMessage))
app.delete('/api/bot/v1/dms/:userId/messages/:messageId', bot, safe(deleteBotDirectMessageRoute))
// Webhook ile mesaj gönderme (anahtar URL'de)
app.post('/api/webhooks/:webhookId/:token', safe(executeWebhook))
app.get('/api/webhooks/:webhookId/:token', safe(getWebhookWithToken))
app.get('/api/webhooks/:webhookId/:token/messages/:messageId', safe(getWebhookMessage))
app.patch('/api/webhooks/:webhookId/:token/messages/:messageId', safe(editWebhookMessage))
app.delete('/api/webhooks/:webhookId/:token/messages/:messageId', safe(deleteWebhookMessage))

// ---- Platform özellikleri: alt başlık, anket, etkinlik, ifade, mağaza, OAuth2, gömülü etkinlik
const featureRoutes = (prefix, auth) => {
	app.get(`${prefix}/servers/:serverId/channels/:channelId/threads`, auth, safe(listThreads))
	app.post(`${prefix}/servers/:serverId/channels/:channelId/threads`, auth, safe(createThread))
	app.patch(`${prefix}/servers/:serverId/threads/:threadId`, auth, safe(updateThread))
	app.delete(`${prefix}/servers/:serverId/threads/:threadId`, auth, safe(deleteThread))
	app.put(`${prefix}/servers/:serverId/channels/:channelId/messages/:messageId/poll`, auth, safe(votePoll))
	app.post(`${prefix}/servers/:serverId/channels/:channelId/messages/:messageId/poll/end`, auth, safe(endPoll))
	app.get(`${prefix}/servers/:serverId/scheduled-events`, auth, safe(listScheduledEvents))
	app.post(`${prefix}/servers/:serverId/scheduled-events`, auth, safe(createScheduledEvent))
	app.patch(`${prefix}/servers/:serverId/scheduled-events/:eventId`, auth, safe(updateScheduledEvent))
	app.delete(`${prefix}/servers/:serverId/scheduled-events/:eventId`, auth, safe(deleteScheduledEvent))
	for (const kind of ['emojis', 'stickers']) {
		app.get(`${prefix}/servers/:serverId/${kind}`, auth, safe(listExpressions(kind)))
		app.post(`${prefix}/servers/:serverId/${kind}`, auth, safe(createExpression(kind)))
		app.patch(`${prefix}/servers/:serverId/${kind}/:itemId`, auth, safe(updateExpression(kind)))
		app.delete(`${prefix}/servers/:serverId/${kind}/:itemId`, auth, safe(deleteExpression(kind)))
	}
}
featureRoutes('/api', authenticate)
featureRoutes('/api/bot/v1', bot)
app.put('/api/servers/:serverId/scheduled-events/:eventId/interested', authenticate, safe((req, res) => setEventInterest(req, res, true)))
app.delete('/api/servers/:serverId/scheduled-events/:eventId/interested', authenticate, safe((req, res) => setEventInterest(req, res, false)))
// Portal: uygulama ayarları
app.get('/api/developer/bots/:botId/settings', authenticate, safe(getAppSettings))
app.patch('/api/developer/bots/:botId/settings', authenticate, safe(updateAppSettings))
app.post('/api/developer/bots/:botId/client-secret', authenticate, safe(resetClientSecret))
// Kullanıcı OAuth2
app.get('/api/oauth2/authorize', authenticate, safe(describeAuthorization))
app.post('/api/oauth2/authorize', authenticate, safe(approveAuthorization))
app.post('/api/oauth2/token', express.urlencoded({ extended: false, limit: '8kb' }), safe(exchangeAppToken))
app.post('/api/oauth2/token/revoke', express.urlencoded({ extended: false, limit: '8kb' }), safe(revokeAppToken))
app.get('/api/oauth2/@me', authenticateAppUser, safe(oauthMe))
app.get('/api/oauth2/@me/guilds', authenticateAppUser, safe(oauthGuilds))
app.get('/api/oauth2/@me/connections', authenticateAppUser, safe(oauthConnections))
app.get('/api/oauth2/@me/guilds/:serverId/member', authenticateAppUser, safe(oauthGuildMember))
app.get('/api/oauth2/@me/role-connection', authenticateAppUser, safe(getRoleConnection))
app.put('/api/oauth2/@me/role-connection', authenticateAppUser, safe(putRoleConnection))
app.get('/users/@me/authorized-apps', authenticate, safe(listAuthorizedApps))
app.delete('/users/@me/authorized-apps/:appId', authenticate, safe(revokeAuthorizedApp))
// Mağaza
app.get('/api/applications/:appId/store', authenticate, safe(getAppStore))
app.post('/api/applications/:appId/skus/:skuId/purchase', authenticate, safe(purchaseSku))
app.delete('/users/@me/entitlements/:entitlementId', authenticate, safe(cancelSubscription))
app.get('/api/bot/v1/entitlements', bot, safe(listEntitlements))
app.post('/api/bot/v1/entitlements/:entitlementId/consume', bot, safe(consumeEntitlement))
app.get('/api/bot/v1/skus', bot, safe(listSkus))
app.get('/api/bot/v1/entitlements/:entitlementId', bot, safe(getEntitlement))
app.post('/api/bot/v1/entitlements', bot, safe(createTestEntitlement))
app.delete('/api/bot/v1/entitlements/:entitlementId', bot, safe(deleteTestEntitlement))
// Gömülü etkinlikler
app.get('/api/servers/:serverId/voice/:channelId/activities', authenticate, safe(listActivityApps))
app.post('/api/servers/:serverId/voice/:channelId/activities', authenticate, safe(startActivity))
app.delete('/api/servers/:serverId/voice/:channelId/activities', authenticate, safe(stopActivity))
app.post('/api/activities/authorize', authenticate, safe(activityAuthorize))
app.get('/api/servers/:serverId/voice/:channelId/activities/participants', authenticate, safe(listActivityParticipants))
// Gömülü etkinliğin kullanıcı durumunu ayarlaması (SDK setActivity): "X oynuyor · ayrıntı"
app.post('/api/activities/presence', authenticate, safe(async (req, res) => {
	const application = getBotRecord(req.body?.applicationId)
	if (!application) return res.status(404).json({ message: 'Uygulama bulunamadı.' })
	const clean = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 128) : ''
	const activity = req.body?.activity === null ? null : { type: 'playing', name: application.displayName, details: clean(req.body?.activity?.details), state: clean(req.body?.activity?.state), applicationId: application.id, source: 'activity', startedAt: Date.now() }
	req.authUser.activity = activity
	await saveAccounts()
	await syncMemberProfile(req.authUser)
	broadcastPresence(req.authUser.id)
	res.json({ activity })
}))

// ---- Sunucu yönetimi (botlar, kullanıcılarla aynı izin denetimlerinden geçer)
const botServerContext = (req, _res, next) => { req.activeUserIds = activeUserIds(); req.profileForUser = getPublicUserById; next() }
app.get('/api/bot/v1/servers/:serverId', bot, botServerContext, getServerRecord)
app.patch('/api/bot/v1/servers/:serverId', bot, botServerContext, safe(updateServerRecord))
app.post('/api/bot/v1/servers/:serverId/channels', bot, botServerContext, safe(createServerChannel))
app.patch('/api/bot/v1/servers/:serverId/channels/:channelId', bot, botServerContext, safe(updateServerChannel))
app.delete('/api/bot/v1/servers/:serverId/channels/:channelId', bot, botServerContext, safe(deleteServerChannel))
app.post('/api/bot/v1/servers/:serverId/channels/:channelId/attachments', bot, express.raw({ type: ['image/*', 'video/*', 'audio/*'], limit: '40mb' }), safe(uploadMessageMedia))
app.post('/api/bot/v1/dms/:userId/attachments', bot, express.raw({ type: ['image/*', 'video/*', 'audio/*'], limit: '40mb' }), safe(uploadMessageMedia))
// Bot profil görseli: PUT /api/bot/v1/me/media/avatar | banner (ham görsel gövdesi)
app.put('/api/bot/v1/me/media/:kind', bot, (req, _res, next) => { req.params.botId = req.authUser.id; next() }, express.raw({ type: ['image/*'], limit: '8mb' }), safe(uploadBotProfileMedia))
app.patch('/api/bot/v1/servers/:serverId/members/:userId', bot, safe(updateServerMember))
app.get('/api/bot/v1/servers/:serverId/bans', bot, botServerContext, getServerBans)
app.delete('/api/bot/v1/servers/:serverId/bans/:userId', bot, safe(removeServerBan))
app.get('/api/bot/v1/servers/:serverId/voice-states', bot, safe((req, res) => {
	const server = getSharedServerForMember(String(req.params.serverId), req.authUser.id)
	if (!server) return res.status(403).json({ message: 'Bot bu sunucunun üyesi değil.' })
	const states = (server.channels || []).filter(channel => channel.type === 'voice').flatMap(channel => voiceRooms.members(serverRoomKey(server.id, channel.id)).map(member => ({ channelId: String(channel.id), userId: String(member.id), muted: Boolean(member.voice?.muted), deafened: Boolean(member.voice?.deafened), streaming: Boolean(member.voice?.streaming), camera: Boolean(member.voice?.cameraOn) })))
	res.json({ voiceStates: states })
}))
app.post('/api/bot/v1/servers/:serverId/channels/:channelId/typing', bot, safe((req, res) => {
	const server = getSharedServerForMember(String(req.params.serverId), req.authUser.id)
	const channel = server?.channels?.find(item => String(item.id) === String(req.params.channelId) && item.type === 'text')
	if (!channel || !canViewServerChannel(server, channel, req.authUser.id)) return res.status(404).json({ message: 'Kanal bulunamadı.' })
	for (const member of server.members || []) if (String(member.id) !== String(req.authUser.id) && canViewServerChannel(server, channel, member.id)) emitToMember(member.id, 'channel:typing', { serverId: String(server.id), channelId: String(channel.id), user: { id: String(req.authUser.id), username: req.authUser.username, displayName: req.authUser.displayName }, expiresAt: Date.now() + 8000 })
	res.status(204).end()
}))
registerBotExtensions(app, { bot, authenticate, safe, broadcastPresence, activeUserIds, voiceMembers: (serverId, channelId) => voiceRooms.members(serverRoomKey(serverId, channelId)).map(item => String(item.id)) })
app.get('/api/servers/:serverId/channels/:channelId/messages', authenticate, safe(getChannelMessages))
app.post('/api/servers/:serverId/channels/:channelId/messages', authenticate, safe((req, res) => sendChannelMessage(req, res, io)))
app.delete('/api/servers/:serverId/channels/:channelId/messages/:messageId', authenticate, safe(deleteChannelMessage))
// Uçtan uca şifreli DM anahtar dizini (server/src/e2ee.js)
app.get('/users/@me/e2ee', authenticate, safe(getOwnKeys))
app.put('/users/@me/e2ee', authenticate, safe((req, res) => putOwnKeys(req, res, userId => notifyE2eeKeysReady(userId, io))))
app.post('/users/@me/password', authenticate, (req, _res, next) => { req.disconnectSessions = disconnectUserSockets; next() }, safe(changePassword))
app.get('/users/:userId/e2ee-keys', authenticate, safe(getPublicKeys))
app.get('/users/@me/dms', authenticate, safe(getDirectMessageInbox))
app.get('/users/@me/dm-requests', authenticate, safe(getDirectMessageRequests))
app.post('/users/@me/dm-requests/:requestId/:action', authenticate, safe((req, res) => decideDirectMessageRequest(req, res, io)))
app.get('/users/@me/contact-settings', authenticate, safe(getContactSettings))
app.patch('/users/@me/contact-settings/:userId', authenticate, safe(updateContactSettings))
app.get('/users/@me/dms/:userId', authenticate, safe(getDirectMessages))
app.post('/users/@me/dms/:userId/request', authenticate, safe((req, res) => sendDirectMessageRequest(req, res, io)))
app.post('/users/@me/dms/:userId', authenticate, safe((req, res) => sendDirectMessage(req, res, io)))
app.post('/users/@me/dms/:userId/read', authenticate, safe((req, res) => markDirectMessagesRead(req, res, io)))
app.delete('/users/@me/dms/:userId/messages/:messageId', authenticate, safe(deleteDirectMessage))
app.patch('/users/@me/dms/:userId/messages/:messageId', authenticate, safe(editDirectMessage))
app.post('/users/@me/dms/:userId/messages/:messageId/recipients', authenticate, safe((req, res) => resealDirectMessage(req, res, io)))
app.post('/auth/mfa/setup', authenticate, safe(startTotpSetup))
app.post('/auth/mfa/enable', authenticate, safe(enableTotp))
app.post('/auth/mfa/disable', authenticate, safe(disableTotp))
// ---- Duckie Next Generation (server/src/nextGen.js)
{
	const base = '/api/servers/:serverId'
	app.get(`${base}/channels/:channelId/conversation-map`, authenticate, safe(nextGen.getConversationMap))
	app.get(`${base}/knowledge`, authenticate, safe(nextGen.listKnowledge))
	app.post(`${base}/knowledge`, authenticate, safe(nextGen.saveKnowledge))
	app.put(`${base}/knowledge/:entryId`, authenticate, safe(nextGen.saveKnowledge))
	app.get(`${base}/knowledge/:entryId/history`, authenticate, safe(nextGen.getKnowledgeHistory))
	app.delete(`${base}/knowledge/:entryId`, authenticate, safe(nextGen.deleteKnowledge))
	app.get(`${base}/decisions`, authenticate, safe(nextGen.listDecisions))
	app.post(`${base}/decisions`, authenticate, safe(nextGen.createDecision))
	app.post(`${base}/decisions/:decisionId/vote`, authenticate, safe(nextGen.voteDecision))
	app.post(`${base}/decisions/:decisionId/close`, authenticate, safe(nextGen.closeDecision))
	app.get(`${base}/capsules`, authenticate, safe(nextGen.listCapsules))
	app.post(`${base}/capsules`, authenticate, safe(nextGen.createCapsule))
	app.get(`${base}/relays`, authenticate, safe(nextGen.listRelays))
	app.post(`${base}/channels/:channelId/relays`, authenticate, safe(nextGen.createRelay))
	app.post(`${base}/relays/:relayId/:action(approve|reject)`, authenticate, safe(nextGen.reviewRelay))
	app.get(`${base}/handoffs`, authenticate, safe(nextGen.listHandoffs))
	app.post(`${base}/handoffs`, authenticate, safe(nextGen.createHandoff))
	app.post(`${base}/handoffs/:handoffId`, authenticate, safe(nextGen.updateHandoff))
	app.post(`${base}/channels/:channelId/cards`, authenticate, safe(nextGen.createCard))
	app.post(`${base}/channels/:channelId/messages/:messageId/card`, authenticate, safe(nextGen.actOnCard))
	app.get('/users/:userId/space', authenticate, safe(nextGen.getProfileSpace))
	app.put('/users/@me/space', authenticate, safe(nextGen.saveProfileSpace))
	nextGen.startCapsuleTimer()
}
// ---- Gelişmiş hesap koruması: passkey, kurtarma kodları, giriş bildirimleri
app.post('/auth/mfa/recovery-codes', authenticate, safe(regenerateRecoveryCodes))
app.get('/users/@me/security', authenticate, safe(getSecurityOverview))
app.patch('/users/@me/security', authenticate, safe(updateSecuritySettings))
app.post('/auth/passkeys/register/options', authenticate, safe(passkeyRegistrationOptions))
app.post('/auth/passkeys/register', authenticate, safe(registerPasskey))
app.delete('/auth/passkeys/:passkeyId', authenticate, safe(deletePasskey))
app.post('/auth/passkeys/login/options', safe(passkeyLoginOptions))
app.post('/auth/passkeys/login', safe(passkeyLogin))

// nginx /servers/ önekini API'ye yönlendiriyor, ama /servers/<id> aynı zamanda arayüz rotası. Sayfa yenilenince
// veya bağlantı doğrudan açılınca "Cannot GET" yerine arayüz yüklensin: eşleşen API rotası olmayan, HTML isteyen
// GET istekleri index.html alır (API istekleri JSON ister, onlara dokunulmaz).
const clientIndex = fileURLToPath(new URL('../../client/dist/index.html', import.meta.url))
app.get(/^\/servers(\/|$)/, (req, res, next) => req.accepts(['json', 'html']) === 'html' && existsSync(clientIndex) ? res.sendFile(clientIndex) : next())
app.use((error, req, res, _next) => {
	const requestPath = req.originalUrl.split('?')[0]
	// Beklenen hatalar (izin yok, geçersiz istek) kendi durum koduyla döner; yalnızca gerçek hatalar 500'dür
	const status = Number(error?.status)
	if (status >= 400 && status < 500) { if (!res.headersSent) res.status(status).json({ message: error.message, ...(error.code ? { code: error.code } : {}) }); return }
	console.error('[server] request failed:', req.method, requestPath, error?.message || error)
	if (!res.headersSent) res.status(500).json({ message: 'Sunucu isteği işlerken bir hata oluştu.' })
})
// Oyun görseli önbelleği açılışta yüklenir; şema sürümü eskiyse kayıtlar silinir
void loadGameArtCache().catch(error => console.warn('[game-art] cache load failed:', error?.message || error))
void ensureOfficialServer()
	.catch(error => console.error('[community] official server initialization failed:', error?.message || error))
	.finally(() => httpServer.listen(port, '0.0.0.0', () => console.log(`Duckie server listening on http://localhost:${port}`)))
void migrateLegacyProfileMedia().then(migratedProfileMedia => {
	if (migratedProfileMedia.converted || migratedProfileMedia.failed) {
		console.log(`[ProfileMedia] Encrypted ${migratedProfileMedia.converted} existing file(s); ${migratedProfileMedia.failed} failed.`)
	}
}).catch(error => console.error('[ProfileMedia] Legacy media migration failed:', error?.message || error))
