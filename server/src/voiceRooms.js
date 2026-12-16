import { createHmac, randomBytes } from 'node:crypto'

// Duckie ses sistemi: oda üyeliği, sinyal doğrulama ve bire bir arama mantığı.
// Medya tarayıcılar arasında doğrudan RTCPeerConnection ile akar; sunucu yalnızca
// SDP/ICE sinyallerini karşı tarafa iletir ve kimin hangi odada olduğunu tutar.

export const VOICE_STALE_MS = 45_000
// Bağlantısı açık olsa da bu süre boyunca hiç kalp atışı gelmeyen üye odadan çıkarılır.
export const VOICE_GHOST_MS = 150_000
export const DM_CALL_RING_MS = 45_000

const rtcList = value => String(value || '').split(',').map(item => item.trim()).filter(Boolean)
const TURN_URLS = rtcList(process.env.TURN_URLS || process.env.TURN_URL)
const TURN_SECRET = String(process.env.TURN_SECRET || process.env.TURN_SHARED_SECRET || '')
const TURN_STATIC = Boolean(process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL)
export const turnAvailable = TURN_URLS.length > 0 && (Boolean(TURN_SECRET) || TURN_STATIC)
if (!turnAvailable) console.warn('UYARI: TURN sunucusu ayarlı değil. Farklı ağlardaki (NAT / mobil) kullanıcılar arasında ses aktarılamayabilir. .env içine TURN_URLS ve TURN_SECRET (veya TURN_USERNAME + TURN_CREDENTIAL) ekleyin.')

export class VoiceError extends Error {
	constructor(status, message, code = 'VOICE_ERROR') {
		super(message)
		this.status = status
		this.code = code
	}
}
const bad = message => new VoiceError(400, message, 'VOICE_BAD_REQUEST')

export function rtcConfig(userId) {
	const iceServers = rtcList(process.env.STUN_SERVERS || 'stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478,stun:stun1.l.google.com:19302').map(urls => ({ urls }))
	if (TURN_URLS.length) {
		if (TURN_SECRET) { // coturn "use-auth-secret": 6 saat geçerli, kullanıcıya özel geçici kimlik bilgisi
			const username = `${Math.floor(Date.now() / 1000) + 6 * 3600}:${userId}`
			iceServers.push({ urls: TURN_URLS, username, credential: createHmac('sha1', TURN_SECRET).update(username).digest('base64') })
		} else if (TURN_STATIC) iceServers.push({ urls: TURN_URLS, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL })
	}
	return { iceServers, turnAvailable }
}

// SDP içinde bu kullanıcı ses GÖNDERİYOR mu? (oturum seviyesi yönü ve reddedilmiş m-line'ları da hesaba katar)
export const sdpSendsAudio = sdp => {
	const parts = sdp.split(/^m=/m)
	const sessionDir = parts[0].match(/^a=(inactive|recvonly|sendonly|sendrecv)\s*$/m)?.[1] || 'sendrecv'
	return parts.slice(1).some(section => {
		if (!section.startsWith('audio ') || /^audio 0 /.test(section)) return false
		const dir = section.match(/^a=(inactive|recvonly|sendonly|sendrecv)\s*$/m)?.[1] || sessionDir
		return dir === 'sendonly' || dir === 'sendrecv'
	})
}

// Teklif/cevaba eklenen imza (istemci: client/src/utils/e2ee/rtcAuth.js). Sunucu imzayı doğrulamaz, yalnızca
// biçim ve boyut sınırlarını uygular ve alanları olduğu gibi iletir; doğrulama alıcı istemcidedir.
const B64URL = /^[A-Za-z0-9_-]+$/
const cleanRtcAuth = auth => {
	if (auth == null) return null
	const fp = auth.fp
	if (typeof auth !== 'object' || auth.v !== 1 || !Array.isArray(fp) || !fp.length || fp.length > 8 ||
		fp.some(item => typeof item !== 'string' || item.length > 200 || !/^[a-z0-9-]+ [0-9a-f:]+$/.test(item)) ||
		typeof auth.sig !== 'string' || auth.sig.length > 200 || !B64URL.test(auth.sig) ||
		typeof auth.nonce !== 'string' || auth.nonce.length > 64 || !B64URL.test(auth.nonce) ||
		!Number.isSafeInteger(auth.ts) || auth.ts < 0 || !Number.isSafeInteger(auth.kv) || auth.kv < 1 || auth.kv > 1_000_000 ||
		typeof auth.fe !== 'boolean') throw bad('Geçersiz bağlantı imzası.')
	return { v: 1, fp: [...fp], ts: auth.ts, nonce: auth.nonce, fe: auth.fe, kv: auth.kv, sig: auth.sig }
}
// Mühürlü medya anahtarı zarfı (sealFor). İçeriği alıcıdan başkası açamaz; yalnızca boyut ve şekil denetlenir.
const MEDIA_KEY_MAX = 16_384
const cleanMediaKey = envelope => {
	let size = 0
	try { size = JSON.stringify(envelope).length } catch { size = Infinity }
	if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || envelope.v !== 1 || typeof envelope.sender !== 'string' ||
		!Array.isArray(envelope.keys) || envelope.keys.length > 8 || size > MEDIA_KEY_MAX) throw bad('Geçersiz medya anahtarı.')
	return JSON.parse(JSON.stringify(envelope))
}

// Sesli kanal ve DM araması için ortak sinyal doğrulama. Boş aday ("aday listesi bitti") hata değil, yok sayılır.
export const cleanRtcSignal = body => {
	const d = body?.description, cnd = body?.candidate
	if (d && cnd) throw bad('Geçersiz sinyal.')
	// Yayın izleme bildirimi: izleyen tam kaliteyi, izlemeyen düşük çözünürlüklü önizlemeyi alır
	if (!d && !cnd && typeof body?.watch === 'boolean') return { watch: body.watch }
	// Uçtan uca medya: göndericinin kare şifreleme anahtarı, alıcının hesap anahtarına mühürlü
	if (!d && !cnd && body?.mediaKey != null) return { mediaKey: cleanMediaKey(body.mediaKey) }
	if (d) {
		if (!['offer', 'answer'].includes(d.type) || typeof d.sdp !== 'string' || !d.sdp || d.sdp.length > 100000) throw bad('Geçersiz bağlantı açıklaması.')
		const auth = cleanRtcAuth(body.auth)
		return auth ? { description: { type: d.type, sdp: d.sdp }, auth } : { description: { type: d.type, sdp: d.sdp } }
	}
	if (!cnd || typeof cnd.candidate !== 'string' || !cnd.candidate) return null
	if (cnd.candidate.length > 4096 ||
		(cnd.sdpMid != null && (typeof cnd.sdpMid !== 'string' || cnd.sdpMid.length > 256)) ||
		(cnd.sdpMLineIndex != null && (!Number.isSafeInteger(cnd.sdpMLineIndex) || cnd.sdpMLineIndex < 0)) ||
		(cnd.usernameFragment != null && (typeof cnd.usernameFragment !== 'string' || cnd.usernameFragment.length > 256))) throw bad('Geçersiz ağ adayı.')
	return { candidate: { candidate: cnd.candidate, sdpMid: cnd.sdpMid ?? null, sdpMLineIndex: cnd.sdpMLineIndex ?? null, usernameFragment: cnd.usernameFragment ?? null } }
}

const STATE_FLAGS = ['speaking', 'streaming', 'muted', 'deafened', 'cameraOn', 'streamPreviewEnabled']

export const serverRoomKey = (serverId, channelId) => `voice:${serverId}:${channelId}`
export const dmPairKey = (a, b) => [String(a), String(b)].sort().join('-')
// Kullanıcı aynı anda bir sunucu ses kanalında ve bir DM aramasında olabilir; her türden yalnızca bir odada
export const isDmRoomKey = key => String(key).startsWith('voice:dm:')

/**
 * Bellek içi ses odaları. Her oda: kullanıcı kimliği -> katılımcı durumu.
 * Kullanıcı aynı anda en çok bir sunucu ses kanalında ve bir DM aramasında bulunabilir. Kalp atışı 45 saniye
 * gelmezse katılımcı odadan düşürülür.
 */
export class VoiceRooms {
	constructor({ push, onRoomChanged = () => {}, isConnected = () => false, now = Date.now } = {}) {
		this.push = push
		this.isConnected = isConnected
		this.onRoomChanged = onRoomChanged
		this.now = now
		this.rooms = new Map()
		this.revisions = new Map()
		this.calls = new Map()
		this.callUsers = new Map()
	}

	room(key) {
		if (!this.rooms.has(key)) this.rooms.set(key, new Map())
		return this.rooms.get(key)
	}

	bump(key) {
		const revision = (this.revisions.get(key) || 0) + 1
		this.revisions.set(key, revision)
		return revision
	}

	roomOf(userId, { dm = false } = {}) {
		const id = String(userId)
		for (const [key, room] of this.rooms) if (room.has(id) && isDmRoomKey(key) === dm) return key
		return null
	}

	participant(key, userId) {
		return this.rooms.get(key)?.get(String(userId)) || null
	}

	publicParticipant(key, state) {
		if (!state) return null
		const user = state.user || {}
		const voice = {
			muted: !!state.muted,
			deafened: !!state.deafened,
			cameraOn: !!state.cameraOn,
			streaming: !!state.streaming,
			isSpeaking: !!state.speaking,
			streamPreviewEnabled: state.streamPreviewEnabled !== false,
			streamId: state.streamingStreamId || null,
			voiceSessionId: state.sessionId,
			revision: this.revisions.get(key) || 0,
			serverId: state.serverId,
			channelId: state.channelId,
			channelName: state.channelName,
			connectionState: 'joined',
			transportState: 'connected',
			joinedAt: state.joinedAt,
		}
		return {
			id: String(state.userId),
			username: user.username || '',
			displayName: user.displayName || user.username || '',
			avatar: typeof user.avatar === 'string' && user.avatar.length <= 8_192 ? user.avatar : null,
			avatarColor: user.avatarColor || '#5865f2',
			avatarMediaKey: user.avatarMediaKey || null,
			avatarMediaType: user.avatarMediaType || '',
			avatarDecoration: user.avatarDecoration || '',
			nameplate: user.nameplate || '',
			nameStyle: user.nameStyle || 'classic',
			nameEffect: user.nameEffect || 'static',
			nameColor: user.nameColor || '#f2f3f5',
			profileEffect: user.profileEffect || '',
			guildTag: user.guildTag || null,
			status: user.status || 'online',
			customStatus: user.customStatus || '',
			voice,
		}
	}

	members(key) {
		return [...(this.rooms.get(key)?.values() || [])].map(state => this.publicParticipant(key, state)).filter(Boolean)
	}

	snapshot(key) {
		return {
			room: key,
			revision: this.revisions.get(key) || 0,
			members: [...(this.rooms.get(key)?.values() || [])].map(state => ({
				userId: String(state.userId),
				socketId: null,
				voiceSessionId: state.sessionId,
				room: key,
				state: 'joined',
				user: this.publicParticipant(key, state),
			})),
		}
	}

	broadcast(key, event, value, exceptUserId = null) {
		for (const userId of this.rooms.get(key)?.keys() || []) if (userId !== exceptUserId) this.push(userId, event, value)
	}

	join({ key, user, serverId, channelId, channelName, canSpeak, state = {} }) {
		const userId = String(user.id)
		// Kullanıcı aynı türden başka bir odada kaldıysa oradan çıkar; eski bağlantılar sesi karıştırmasın.
		// DM araması sunucu ses kanalını (ya da tersi) kapatmaz.
		for (const otherKey of [...this.rooms.keys()]) if (otherKey !== key && isDmRoomKey(otherKey) === isDmRoomKey(key) && this.rooms.get(otherKey).has(userId)) this.remove(otherKey, userId)
		const room = this.room(key)
		// Yeniden katılımda (sayfa yenileme / kopma) diğerlerindeki eski RTCPeerConnection temizlensin
		if (room.has(userId)) room.forEach((_, id) => { if (id !== userId) this.push(id, 'voice-leave', { channelId: key, userId, rejoin: true }) })
		const now = this.now()
		const participant = {
			userId, user, serverId: String(serverId), channelId: String(channelId), channelName: String(channelName || ''),
			sessionId: randomBytes(12).toString('hex'), joinedAt: now, lastSeen: now, canSpeak: !!canSpeak,
			speaking: false, streaming: false, streamingStreamId: null,
			muted: !!state.muted, deafened: !!state.deafened, cameraOn: false, streamPreviewEnabled: state.streamPreviewEnabled !== false,
		}
		room.set(userId, participant)
		this.bump(key)
		const publicSelf = this.publicParticipant(key, participant)
		const peers = [...room.entries()].filter(([id]) => id !== userId).map(([, peerState]) => this.publicParticipant(key, peerState)).filter(Boolean)
		peers.forEach(peer => this.push(peer.id, 'voice-join', { channelId: key, participant: publicSelf }))
		this.onRoomChanged(key, { joined: publicSelf })
		return { channelId: key, sessionId: participant.sessionId, canSpeak: !!canSpeak, peers, self: publicSelf }
	}

	heartbeat(key, userId) {
		const participant = this.participant(key, userId)
		if (!participant) throw new VoiceError(409, 'Ses kanalına yeniden bağlanman gerekiyor.', 'VOICE_MEMBERSHIP_REQUIRED')
		participant.lastSeen = this.now()
		return { ok: true }
	}

	setState(key, userId, body) {
		if (typeof body?.speaking !== 'boolean' || typeof body?.streaming !== 'boolean' ||
			(body.streamId != null && (typeof body.streamId !== 'string' || body.streamId.length > 128)) ||
			(body.streaming && typeof body.streamId !== 'string')) throw bad('Geçersiz ses durumu.')
		const participant = this.participant(key, userId)
		if (!participant) throw new VoiceError(409, 'Ses kanalına yeniden bağlanman gerekiyor.', 'VOICE_MEMBERSHIP_REQUIRED')
		if (body.speaking && !participant.canSpeak) throw new VoiceError(403, 'Bu kanalda konuşma iznin yok.', 'VOICE_PERMISSION_DENIED')
		participant.lastSeen = this.now()
		participant.speaking = body.speaking
		participant.streaming = body.streaming
		participant.streamingStreamId = body.streaming ? body.streamId : null
		for (const flag of ['muted', 'deafened', 'cameraOn', 'streamPreviewEnabled']) if (typeof body[flag] === 'boolean') participant[flag] = body[flag]
		this.bump(key)
		const payload = { channelId: key, userId: participant.userId, speaking: participant.speaking, streaming: participant.streaming, streamId: participant.streamingStreamId,
			muted: participant.muted, deafened: participant.deafened, cameraOn: participant.cameraOn, streamPreviewEnabled: participant.streamPreviewEnabled }
		this.broadcast(key, 'voice-state', payload)
		this.onRoomChanged(key, { updated: this.publicParticipant(key, participant) })
		return { ok: true }
	}

	signal(key, userId, body, { requireSpeak = null } = {}) {
		const room = this.rooms.get(key), targetId = String(body?.targetId ?? '')
		const id = String(userId)
		if (!room?.has(id) || !targetId || !room.has(targetId) || targetId === id) throw new VoiceError(403, 'Ses bağlantısı için katılımcı bulunamadı.', 'VOICE_PEER_NOT_FOUND')
		const signal = cleanRtcSignal(body)
		if (!signal) return { ok: true }
		if (signal.description && sdpSendsAudio(signal.description.sdp) && !room.get(id).canSpeak) {
			if (requireSpeak) requireSpeak()
			else throw new VoiceError(403, 'Bu kanalda konuşma iznin yok.', 'VOICE_PERMISSION_DENIED')
		}
		const sender = room.get(id)
		if (sender) sender.lastSeen = this.now() // karşı tarafın lastSeen'ini yenilemiyoruz: kopmuş biri başkalarının sinyaliyle hayatta tutulmasın
		this.push(targetId, 'voice-signal', { channelId: key, fromId: id, signal })
		return { ok: true }
	}

	remove(key, userId, { reason = 'left', sessionId = null } = {}) {
		const room = this.rooms.get(key), id = String(userId), participant = room?.get(id)
		if (!participant) return null
		// Gecikmiş bir ayrılma isteği, kullanıcının daha yeni oturumunu kapatmasın.
		if (sessionId && participant.sessionId !== String(sessionId)) return null
		room.delete(id)
		this.bump(key)
		this.broadcast(key, 'voice-leave', { channelId: key, userId: id })
		this.push(id, 'voice-leave', { channelId: key, userId: id, self: true, reason, sessionId: participant.sessionId })
		if (!room.size) this.rooms.delete(key)
		this.onRoomChanged(key, { left: { id, voiceSessionId: participant.sessionId, serverId: participant.serverId, channelId: participant.channelId } })
		return participant
	}

	// Kullanıcıyı tüm odalardan çıkarır (sunucu ses kanalı ve DM araması); ilk kaldırılan katılımcıyı döndürür
	removeUser(userId, options) {
		let removed = null
		for (const key of [...this.rooms.keys()]) {
			if (!this.rooms.get(key)?.has(String(userId))) continue
			const participant = this.remove(key, userId, options)
			removed ||= participant
		}
		return removed
	}

	closeRoom(key) {
		const room = this.rooms.get(key)
		if (!room) return
		for (const userId of [...room.keys()]) {
			this.push(userId, 'voice-leave', { channelId: key, userId, closed: true })
			this.remove(key, userId, { reason: 'closed' })
		}
	}

	sweep() {
		const staleBefore = this.now() - VOICE_STALE_MS
		for (const [key, room] of [...this.rooms]) for (const [userId, participant] of [...room]) {
			// Gerçek zamanlı bağlantısı açık kullanıcı, arka plan sekmesinde kalp atışı
			// gecikse bile odada kalır; yalnızca bağlantısı gerçekten kopanlar düşer.
			// Soketi açık ama ses motoru ölmüş (kalp atışı/sinyal göndermeyen) "hayalet" üyeler de
			// düşsün; arka plan sekmelerinde zamanlayıcılar dakikada bire indiği için süre uzun tutulur.
			if (this.isConnected(userId)) {
				if (participant.lastSeen < this.now() - VOICE_GHOST_MS) this.remove(key, userId, { reason: 'connection-lost' })
				continue
			}
			if (participant.lastSeen < staleBefore) this.remove(key, userId, { reason: 'connection-lost' })
		}
		const now = this.now()
		for (const call of [...this.calls.values()]) {
			if (call.state === 'ringing' && now - call.createdAt > DM_CALL_RING_MS) this.finishCall(call, 'missed')
			else if (call.state === 'active' && [...call.lastSeen.values()].some(lastSeen => now - lastSeen > VOICE_STALE_MS)) this.finishCall(call, 'connection-lost')
		}
	}

	// ---- Bire bir (DM) aramalar ----
	callPeerId(call, userId) {
		return String(userId) === call.callerId ? call.recipientId : call.callerId
	}

	startCall({ caller, recipient }) {
		const callerId = String(caller.id), recipientId = String(recipient.id)
		if (this.callUsers.has(callerId) || this.callUsers.has(recipientId)) throw new VoiceError(409, 'Kullanıcılardan biri başka bir aramada.', 'DM_CALL_BUSY')
		const id = randomBytes(16).toString('hex'), now = this.now()
		const call = { id, callerId, recipientId, caller, recipient, pair: dmPairKey(callerId, recipientId), state: 'ringing', createdAt: now,
			lastSeen: new Map([[callerId, now], [recipientId, now]]) }
		this.calls.set(id, call)
		this.callUsers.set(callerId, id)
		this.callUsers.set(recipientId, id)
		this.push(recipientId, 'dm-call-incoming', { callId: id, channelId: call.pair, from: caller })
		return call
	}

	getCall(id, userId) {
		const call = this.calls.get(String(id))
		if (!call || (call.callerId !== String(userId) && call.recipientId !== String(userId))) throw new VoiceError(404, 'Arama bulunamadı.', 'DM_CALL_NOT_FOUND')
		return call
	}

	acceptCall(id, user, roomJoin) {
		const call = this.calls.get(String(id))
		if (!call || call.recipientId !== String(user.id) || call.state !== 'ringing') throw new VoiceError(404, 'Gelen arama artık geçerli değil.', 'DM_CALL_NOT_FOUND')
		call.state = 'active'
		call.acceptedAt = this.now()
		call.lastSeen.set(call.recipientId, call.acceptedAt)
		call.lastSeen.set(call.callerId, call.acceptedAt)
		roomJoin(call)
		this.push(call.callerId, 'dm-call-accepted', { callId: call.id, channelId: call.pair, peer: user })
		return call
	}

	finishCall(call, reason, actorId = null) {
		if (!call || !this.calls.has(call.id)) return
		this.calls.delete(call.id)
		for (const id of [call.callerId, call.recipientId]) if (this.callUsers.get(id) === call.id) this.callUsers.delete(id)
		const key = `voice:dm:${call.pair}`
		for (const id of [call.callerId, call.recipientId]) if (this.participant(key, id)) this.remove(key, id, { reason })
		const event = reason === 'rejected' ? 'dm-call-rejected' : 'dm-call-ended'
		const payload = { callId: call.id, channelId: call.pair, reason, by: actorId == null ? null : String(actorId) }
		for (const id of [call.callerId, call.recipientId]) if (id !== String(actorId)) this.push(id, event, payload)
		return call
	}

	callHeartbeat(id, userId) {
		const call = this.getCall(id, userId)
		call.lastSeen.set(String(userId), this.now())
		const participant = this.participant(`voice:dm:${call.pair}`, userId)
		if (participant) participant.lastSeen = this.now()
		return { ok: true, state: call.state }
	}

	callSignal(id, userId, body) {
		const call = this.calls.get(String(id))
		if (!call || call.state !== 'active' || (call.callerId !== String(userId) && call.recipientId !== String(userId))) throw new VoiceError(404, 'Arama bağlantısı kapandı.', 'DM_CALL_CLOSED')
		const signal = cleanRtcSignal(body)
		if (!signal) return { ok: true }
		call.lastSeen.set(String(userId), this.now())
		this.push(this.callPeerId(call, userId), 'dm-call-signal', { callId: call.id, fromId: String(userId), signal })
		return { ok: true }
	}

	callState(id, userId, body) {
		const call = this.calls.get(String(id))
		if (!call || call.state !== 'active' || (call.callerId !== String(userId) && call.recipientId !== String(userId))) throw new VoiceError(404, 'Arama bulunamadı.', 'DM_CALL_NOT_FOUND')
		call.lastSeen.set(String(userId), this.now())
		const result = this.setState(`voice:dm:${call.pair}`, userId, body)
		const participant = this.participant(`voice:dm:${call.pair}`, userId)
		this.push(this.callPeerId(call, userId), 'dm-call-state', { callId: call.id, userId: String(userId), speaking: participant.speaking, streaming: participant.streaming, streamId: participant.streamingStreamId, cameraOn: participant.cameraOn, muted: participant.muted, deafened: participant.deafened })
		return result
	}
}

export const voiceStateFlags = STATE_FLAGS
