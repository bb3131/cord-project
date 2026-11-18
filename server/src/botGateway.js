import { randomUUID } from 'node:crypto'
import { getBotRecord } from './auth.js'

// Bot Gateway: botlara giden tüm canlı olaylar buradan geçer.
//  - ready:     bağlanınca { sessionId, user, serverIds, shard, intents }
//  - sıra no:   her olaya ikinci argüman olarak { seq } eklenir
//  - resume:    kopan bağlantı { sessionId, seq } ile yeniden bağlanırsa kaçan olaylar tekrar gönderilir
//  - intent:    bot yalnızca istediği olay gruplarını alır
//  - sharding:  shard: [id, sayı] ile sunucular bağlantılar arasında bölünür
// Kullanıcı istemcileri bu yoldan geçmez; onlara olaylar her zamanki gibi user:<id> odasına gider.

export const INTENTS = ['servers', 'members', 'messages', 'messageContent', 'reactions', 'typing', 'presence', 'voice', 'scheduledEvents', 'directMessages', 'directMessageReactions', 'invites', 'webhooks', 'auditLog', 'autoModerationConfiguration', 'autoModerationExecution', 'integrations', 'expressions']
const EVENT_INTENT = [
  [/^invite:/, 'invites'],
  [/^webhook:/, 'webhooks'],
  [/^audit-log:/, 'auditLog'],
  [/^automod:rule:/, 'autoModerationConfiguration'],
  [/^automod:action/, 'autoModerationExecution'],
  [/^integration:/, 'integrations'],
  [/^soundboard:/, 'expressions'],
  [/^message:reaction:/, 'reactions'],
  [/^message:|^poll:/, 'messages'],
  [/^channel:typing$/, 'typing'],
  [/^presence:/, 'presence'],
  [/^member:|^ban:/, 'members'],
  [/^voice[:-]|^voice$/, 'voice'],
  [/^scheduled-event:/, 'scheduledEvents'],
  [/^channel:|^role:|^server:|^servers:|^thread:|^emoji:|^sticker:/, 'servers'],
]
// DM olayları kendi intent'iyle gelir: message:* (kind: dm) → directMessages, tepkiler → directMessageReactions
const intentOf = (event, payload) => {
  if (payload?.kind === 'dm' && /^message:/.test(event)) return /^message:reaction:/.test(event) ? 'directMessageReactions' : 'directMessages'
  return EVENT_INTENT.find(([pattern]) => pattern.test(event))?.[1] || null
}

let io = null
const botSockets = new Map() // botId -> Set<socket>
const sessions = new Map() // sessionId -> { botId, seq, buffer: [], closedAt }
const BUFFER_SIZE = 1000
const RESUME_WINDOW = 3 * 60 * 1000
setInterval(() => { const now = Date.now(); for (const [id, session] of sessions) if (session.closedAt && now - session.closedAt > RESUME_WINDOW) sessions.delete(id) }, 30_000).unref?.()

export function setGatewayRealtime(realtime) { io = realtime }
export const isBotUser = userId => botSockets.has(String(userId)) || Boolean(getBotRecord(userId))

const shardOf = (serverId, count) => {
  let hash = 0
  for (const char of String(serverId)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash % count
}

// Bot bağlantısı açılınca çağrılır (index.js)
export function attachBotSocket(socket, user, auth = {}, serverIds = []) {
  const botId = String(user.id)
  const requested = Array.isArray(auth.intents) ? auth.intents.filter(intent => INTENTS.includes(intent)) : INTENTS
  // Mesaj içeriği izni portalda kapatıldıysa istense bile verilmez
  const contentAllowed = getBotRecord(botId)?.botMessageContent !== false
  const shard = Array.isArray(auth.shard) && auth.shard.length === 2 && Number.isInteger(auth.shard[0]) && Number.isInteger(auth.shard[1]) && auth.shard[1] > 0 && auth.shard[1] <= 64 && auth.shard[0] >= 0 && auth.shard[0] < auth.shard[1] ? auth.shard : [0, 1]
  socket.data.botGateway = { intents: new Set(requested.filter(intent => intent !== 'messageContent' || contentAllowed)), shard }
  let session = auth.sessionId ? sessions.get(String(auth.sessionId)) : null
  const resumable = session && session.botId === botId && Number.isInteger(auth.seq)
  if (!resumable) {
    session = { botId, seq: 0, buffer: [], closedAt: null }
    const sessionId = randomUUID()
    sessions.set(sessionId, session)
    socket.data.botGateway.sessionId = sessionId
  } else socket.data.botGateway.sessionId = String(auth.sessionId)
  session.closedAt = null
  socket.data.botGateway.session = session
  const set = botSockets.get(botId) || new Set()
  set.add(socket)
  botSockets.set(botId, set)
  socket.on('disconnect', () => {
    set.delete(socket)
    if (!set.size) botSockets.delete(botId)
    session.closedAt = Date.now()
  })
  if (resumable) {
    const missed = session.buffer.filter(item => item.seq > auth.seq)
    const complete = !session.buffer.length || session.buffer[0].seq <= auth.seq + 1
    if (!complete) { socket.emit('invalid_session', { resumable: false, message: 'Kaçan olaylar artık tutulmuyor; durumu REST ile tazele.' }); return }
    for (const item of missed) if (allowed(socket, item.event, item.payload)) socket.emit(item.event, shape(socket, item.event, item.payload, user.id), { seq: item.seq })
    socket.emit('resumed', { sessionId: socket.data.botGateway.sessionId, replayed: missed.length, seq: session.seq })
    return
  }
  socket.emit('ready', {
    version: 2, heartbeatIntervalMs: 25000, sessionId: socket.data.botGateway.sessionId, seq: session.seq, shard, intents: [...socket.data.botGateway.intents],
    user: { id: botId, username: user.username, displayName: user.displayName, isBot: true },
    serverIds: serverIds.filter(id => shardOf(id, shard[1]) === shard[0]).map(String),
  })
}

function allowed(socket, event, payload) {
  const gateway = socket.data.botGateway
  if (!gateway) return true
  const intent = intentOf(event, payload)
  if (intent && !gateway.intents.has(intent)) return false
  const [id, count] = gateway.shard
  if (count > 1) {
    const serverId = payload?.serverId
    if (serverId ? shardOf(serverId, count) !== id : id !== 0) return false
  }
  return true
}

// messageContent izni yoksa: botun bahsedilmediği ve botun yazmadığı mesajlarda içerik gizlenir
function shape(socket, event, payload, botId) {
  if (!/^message:(new|update)$/.test(event) || socket.data.botGateway?.intents.has('messageContent')) return payload
  const message = payload?.message
  if (!message || message.author?.id === String(botId) || (message.mentionIds || []).includes(String(botId))) return payload
  return { ...payload, message: { ...message, content: '', embeds: [], attachments: [], components: [], poll: message.poll ? { ...message.poll } : undefined } }
}

// Tek giriş noktası: üye bot ise Gateway üzerinden, değilse kullanıcı odasına gönderilir
export function emitToMember(userId, event, payload) {
  const id = String(userId)
  const sockets = botSockets.get(id)
  if (!sockets && !getBotRecord(id)) { io?.to(`user:${id}`).emit(event, payload); return }
  deliverToBot(id, event, payload)
}

export function deliverToBot(botId, event, payload) {
  const id = String(botId)
  // Olay, botun açık ve yakın zamanda kopmuş (resume penceresindeki) tüm oturumlarının arabelleğine yazılır;
  // böylece bağlantı koptuğu sırada gelen olaylar yeniden bağlanınca gönderilebilir.
  const seqBySession = new Map()
  for (const session of sessions.values()) {
    if (session.botId !== id) continue
    session.seq += 1
    session.buffer.push({ seq: session.seq, event, payload })
    if (session.buffer.length > BUFFER_SIZE) session.buffer.shift()
    seqBySession.set(session, session.seq)
  }
  for (const socket of botSockets.get(id) || []) {
    const session = socket.data.botGateway?.session
    if (session && allowed(socket, event, payload)) socket.emit(event, shape(socket, event, payload, id), { seq: seqBySession.get(session) })
  }
}

export const botIsConnected = botId => (botSockets.get(String(botId))?.size || 0) > 0

// Bağlı bot oturumları (members:request ve presence için)
export const botSocketsOf = botId => [...(botSockets.get(String(botId)) || [])]
export const gatewayIntentsOf = socket => socket.data.botGateway?.intents || new Set()
