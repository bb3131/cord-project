import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'
import { getAccountRecord, getPublicUserById, persistAccounts } from './auth.js'
import { canViewServerChannel, getServerChannelPermissions, getSharedServerForMember, serverPermissionsFor } from './invites.js'
import { channelMessageList, findStoredMessage, storeAndBroadcast, updateStoredMessage } from './channelMessages.js'
import { emitToMember } from './botGateway.js'

// "Duckie Next Generation" özellikleri:
//   Konuşma haritası · Mesaj oynatma (geçmiş API'si) · Sohbet dalları (platformFeatures alt başlıkları, branch bayrağı)
//   Konuşma aktarımı (topluluklar arası, onaylı) · Yaşayan bilgi kütüphanesi · Karar odaları · Zaman kapsülü
//   Profil alanları · Akıllı mesaj kartları · Konuşma devri
// İstemci: client/src/components/NextGen/
const storePath = dataFile('next-gen.json')
let store = { servers: {} }
try {
  const saved = JSON.parse(readFileSync(storePath, 'utf8'))
  if (saved && typeof saved.servers === 'object') store = { servers: saved.servers }
} catch (error) { if (error.code !== 'ENOENT') throw error }
let writeQueue = Promise.resolve()
const persist = () => {
  const snapshot = JSON.stringify(store)
  writeQueue = writeQueue.catch(() => {}).then(() => replaceFileAtomically(storePath, snapshot, 'utf8'))
  return writeQueue
}

const fail = (res, status, message) => { res.status(status).json({ message }); return null }
const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : ''
const bucket = (serverId, key) => { const data = (store.servers[String(serverId)] ||= {}); return (data[key] ||= []) }
const userView = id => { const user = getPublicUserById(id); return user ? { id: user.id, username: user.username, displayName: user.displayName || user.username, avatarColor: user.avatarColor || '#5865f2' } : { id, username: 'bilinmeyen', displayName: 'Bilinmeyen' } }
const notifyMembers = (server, event, payload, filter = () => true) => { for (const member of server.members || []) if (filter(member)) emitToMember(member.id, event, payload) }
const isManager = (server, userId) => String(server.ownerId) === String(userId) || ['manageServer', 'administrator', 'manageMessages'].some(permission => serverPermissionsFor(server, userId).has(permission))

function memberServer(req, res, serverId = req.params.serverId) {
  const server = getSharedServerForMember(String(serverId || ''), req.authUser.id)
  return server || fail(res, 403, 'Bu sunucunun üyesi değilsin.')
}
// Metin kanalı + görme/okuma (ve gerekirse yazma) izni
function textChannel(server, channelId, userId, res, { send = false } = {}) {
  const channel = (server.channels || []).find(item => String(item.id) === String(channelId) && ['text', 'thread', 'announcements'].includes(item.type))
  if (!channel || !canViewServerChannel(server, channel, userId)) return fail(res, 404, 'Metin kanalı bulunamadı.')
  const permissions = getServerChannelPermissions(server, channel, userId)
  if (!permissions.has('readMessageHistory') && String(server.ownerId) !== String(userId)) return fail(res, 403, 'Bu kanalın geçmişini okuma iznin yok.')
  if (send && !permissions.has('sendMessages') && !isManager(server, userId)) return fail(res, 403, 'Bu kanala mesaj gönderme iznin yok.')
  return channel
}
// Sistem tarafından oluşturulan kanal mesajı (kapsül açılışı, karar sonucu, aktarım, devir, kart)
function postMessage(server, channel, userId, content, extra = {}) {
  const user = getAccountRecord(userId) || {}
  return storeAndBroadcast(server, channel, {
    id: randomUUID(),
    author: { id: String(userId), username: user.username || 'duckie', displayName: user.displayName || user.username || 'Duckie', avatar: user.avatar || null, avatarMediaKey: user.avatarMediaKey || null, avatarMediaType: user.avatarMediaType || '', avatarColor: user.avatarColor || '#5865f2' },
    content: text(content, 4000), attachments: [], mentionIds: extra.mentionIds || [], reactions: [], pinned: false, timestamp: new Date().toISOString(), nextGen: true, ...extra,
  })
}

// ================================================================ Konuşma haritası
// Kişiler düğüm, yanıtlar/bahsetmeler/art arda konuşmalar kenar; sık geçen kelimeler konu olarak döner.
const STOP_WORDS = new Set('ve ile bir bu şu o da de mi mı mu mü ama için gibi çok daha en ne var yok ben sen biz siz onlar evet hayır tamam olur ki ya the and for you that this'.split(' '))
export function buildConversationMap(messages) {
  const nodes = new Map(), edges = new Map(), words = new Map()
  const hours = Array(24).fill(0), days = new Map()
  const edge = (from, to, kind) => {
    if (!from || !to || from === to) return
    const key = [from, to].sort().join('|')
    const item = edges.get(key) || { source: [from, to].sort()[0], target: [from, to].sort()[1], weight: 0, replies: 0, mentions: 0, turns: 0 }
    item.weight += kind === 'turns' ? 1 : 2
    item[kind] += 1
    edges.set(key, item)
  }
  const nodeOf = (id, author, at) => {
    if (!nodes.has(id)) nodes.set(id, { id, name: author?.displayName || author?.username || 'Bilinmeyen', isBot: Boolean(author?.isBot || author?.bot), messages: 0, words: 0, repliesSent: 0, repliesReceived: 0, mentionsSent: 0, mentionsReceived: 0, hours: Array(24).fill(0), firstAt: at, lastAt: at })
    return nodes.get(id)
  }
  let previous = null
  for (const message of messages) {
    const authorId = String(message.author?.id || '')
    if (!authorId) continue
    const at = new Date(message.timestamp)
    const node = nodeOf(authorId, message.author, message.timestamp)
    node.messages += 1
    node.lastAt = message.timestamp
    if (!Number.isNaN(at.getTime())) {
      // Türkiye saati: sunucunun saat dilimi ne olursa olsun aynı dağılım
      const hour = (at.getUTCHours() + 3) % 24
      node.hours[hour] += 1
      hours[hour] += 1
      const day = new Date(at.getTime() + 3 * 3600_000).toISOString().slice(0, 10)
      days.set(day, (days.get(day) || 0) + 1)
    }
    const replyTo = message.replyTo?.authorId ? String(message.replyTo.authorId) : ''
    if (replyTo && replyTo !== authorId) { node.repliesSent += 1; if (nodes.has(replyTo)) nodes.get(replyTo).repliesReceived += 1; edge(authorId, replyTo, 'replies') }
    for (const id of message.mentionIds || []) if (String(id) !== authorId) { node.mentionsSent += 1; if (nodes.has(String(id))) nodes.get(String(id)).mentionsReceived += 1; edge(authorId, String(id), 'mentions') }
    if (previous && previous !== authorId) edge(authorId, previous, 'turns')
    previous = authorId
    const found = String(message.content || '').replace(/<@!?\d+>|https?:\/\/\S+/g, ' ').toLocaleLowerCase('tr-TR').match(/[\p{L}\p{N}]{4,}/gu) || []
    node.words += found.length
    // Yalnızca rakamdan oluşan kimlikler ve bağlantı parçaları konu sayılmaz
    for (const word of found) if (!STOP_WORDS.has(word) && !/\d{5,}/.test(word) && /\p{L}/u.test(word)) words.set(word, (words.get(word) || 0) + 1)
  }
  return {
    nodes: [...nodes.values()].sort((left, right) => right.messages - left.messages).slice(0, 40),
    edges: [...edges.values()].sort((left, right) => right.weight - left.weight).slice(0, 120),
    topics: [...words].filter(([, count]) => count > 1).sort((left, right) => right[1] - left[1]).slice(0, 16).map(([word, count]) => ({ word, count })),
    hours,
    days: [...days].sort(([left], [right]) => left.localeCompare(right)).slice(-14).map(([day, count]) => ({ day, count })),
    messageCount: messages.length,
    firstAt: messages[0]?.timestamp || null,
    lastAt: messages.at(-1)?.timestamp || null,
  }
}
// Haritadaki kişiler profil resmi, durum ve süsleriyle gösterilir
const mapProfile = id => {
  const user = getPublicUserById(id)
  return user ? { id: user.id, username: user.username, displayName: user.displayName || user.username, avatar: user.avatar, avatarColor: user.avatarColor, avatarDecoration: user.avatarDecoration, status: user.status, bannerColor: user.bannerColor, isBot: Boolean(user.isBot), customStatus: user.customStatus } : null
}
export function getConversationMap(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.params.channelId, req.authUser.id, res); if (!channel) return
  const limit = Math.max(20, Math.min(2000, Number(req.query.limit) || 500))
  const map = buildConversationMap(channelMessageList(server.id, channel.id).slice(-limit))
  map.nodes = map.nodes.map(node => ({ ...node, user: mapProfile(node.id) }))
  res.json(map)
}

// ================================================================ Yaşayan bilgi kütüphanesi
const knowledgeView = entry => ({ ...entry, author: userView(entry.authorId), editor: userView(entry.updatedBy || entry.authorId), revisionCount: (entry.revisions || []).length, revisions: undefined })
export function listKnowledge(req, res) {
  const server = memberServer(req, res); if (!server) return
  const query = text(String(req.query.q || ''), 80).toLocaleLowerCase('tr-TR')
  const entries = bucket(server.id, 'knowledge').filter(entry => !query || `${entry.title} ${entry.body} ${(entry.tags || []).join(' ')}`.toLocaleLowerCase('tr-TR').includes(query))
  // Öneriler: sabitlenmiş ya da çok tepki almış, henüz kütüphanede olmayan mesajlar
  const used = new Set(bucket(server.id, 'knowledge').flatMap(entry => (entry.sources || []).map(source => source.messageId)))
  const suggestions = (server.channels || []).filter(channel => channel.type === 'text' && canViewServerChannel(server, channel, req.authUser.id)).flatMap(channel => channelMessageList(server.id, channel.id)
    .filter(message => !used.has(message.id) && String(message.content || '').length >= 30 && (message.pinned || (message.reactions || []).reduce((sum, reaction) => sum + (reaction.userIds || []).length, 0) >= 3))
    .slice(-5).map(message => ({ channelId: String(channel.id), channelName: channel.name, messageId: message.id, content: String(message.content).slice(0, 280), author: message.author?.displayName || message.author?.username || '' })))
  res.json({ entries: entries.sort((left, right) => right.updatedAt - left.updatedAt).map(knowledgeView), suggestions: suggestions.slice(0, 10) })
}
export async function saveKnowledge(req, res) {
  const server = memberServer(req, res); if (!server) return
  const title = text(req.body?.title, 120), body = text(req.body?.body, 8000)
  if (!title || !body) return fail(res, 400, 'Başlık ve içerik zorunlu.')
  const tags = (Array.isArray(req.body?.tags) ? req.body.tags : []).map(tag => text(String(tag), 24).toLocaleLowerCase('tr-TR')).filter(Boolean).slice(0, 8)
  const sources = []
  const source = req.body?.source
  if (source?.channelId && source?.messageId) {
    const channel = textChannel(server, source.channelId, req.authUser.id, res); if (!channel) return
    if (!findStoredMessage(server.id, channel.id, source.messageId)) return fail(res, 404, 'Kaynak mesaj bulunamadı.')
    sources.push({ channelId: String(channel.id), messageId: String(source.messageId) })
  }
  const entries = bucket(server.id, 'knowledge')
  const now = Date.now()
  let entry = req.params.entryId ? entries.find(item => item.id === req.params.entryId) : null
  if (req.params.entryId && !entry) return fail(res, 404, 'Kayıt bulunamadı.')
  if (entry) {
    // Her düzenleme önceki sürümü saklar: kütüphane sohbetle birlikte büyür ve geçmişi kaybolmaz
    entry.revisions = [...(entry.revisions || []), { title: entry.title, body: entry.body, updatedAt: entry.updatedAt, updatedBy: entry.updatedBy || entry.authorId }].slice(-20)
    Object.assign(entry, { title, body, tags, updatedAt: now, updatedBy: req.authUser.id, sources: [...(entry.sources || []), ...sources].slice(-20) })
  } else {
    if (entries.length >= 500) return fail(res, 400, 'Bilgi kütüphanesi dolu (en çok 500 kayıt).')
    entry = { id: randomUUID(), title, body, tags, sources, authorId: req.authUser.id, createdAt: now, updatedAt: now, updatedBy: req.authUser.id, revisions: [] }
    entries.push(entry)
  }
  await persist()
  res.status(req.params.entryId ? 200 : 201).json({ entry: knowledgeView(entry) })
}
export function getKnowledgeHistory(req, res) {
  const server = memberServer(req, res); if (!server) return
  const entry = bucket(server.id, 'knowledge').find(item => item.id === req.params.entryId)
  if (!entry) return fail(res, 404, 'Kayıt bulunamadı.')
  res.json({ revisions: (entry.revisions || []).map(revision => ({ ...revision, editor: userView(revision.updatedBy) })).reverse() })
}
export async function deleteKnowledge(req, res) {
  const server = memberServer(req, res); if (!server) return
  const entries = bucket(server.id, 'knowledge')
  const entry = entries.find(item => item.id === req.params.entryId)
  if (!entry) return fail(res, 404, 'Kayıt bulunamadı.')
  if (entry.authorId !== req.authUser.id && !isManager(server, req.authUser.id)) return fail(res, 403, 'Bu kaydı yalnızca yazarı veya yöneticiler silebilir.')
  entries.splice(entries.indexOf(entry), 1)
  await persist()
  res.status(204).end()
}

// ================================================================ Karar odaları
function decisionView(decision, userId) {
  const counts = decision.options.map((_, index) => Object.values(decision.votes || {}).filter(vote => vote === index).length)
  return { ...decision, votes: undefined, counts, totalVotes: Object.keys(decision.votes || {}).length, myVote: decision.votes?.[userId] ?? null, author: userView(decision.authorId) }
}
export function listDecisions(req, res) {
  const server = memberServer(req, res); if (!server) return
  closeExpiredDecisions(server)
  res.json({ decisions: bucket(server.id, 'decisions').slice().sort((left, right) => right.createdAt - left.createdAt).map(decision => decisionView(decision, req.authUser.id)) })
}
export async function createDecision(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.body?.channelId, req.authUser.id, res, { send: true }); if (!channel) return
  const title = text(req.body?.title, 120)
  const options = (Array.isArray(req.body?.options) ? req.body.options : []).map(option => text(String(option), 80)).filter(Boolean).slice(0, 8)
  if (!title) return fail(res, 400, 'Karar başlığı zorunlu.')
  if (options.length < 2) return fail(res, 400, 'En az iki seçenek gerekli.')
  const hours = Math.max(1, Math.min(24 * 30, Number(req.body?.hours) || 24))
  const quorum = Math.max(1, Math.min((server.members || []).length || 1, Number(req.body?.quorum) || 1))
  const decision = { id: randomUUID(), channelId: String(channel.id), title, context: text(req.body?.context, 2000), options, quorum, deadline: Date.now() + hours * 3_600_000, status: 'open', votes: {}, authorId: req.authUser.id, createdAt: Date.now(), log: [{ at: Date.now(), userId: req.authUser.id, action: 'açtı' }] }
  bucket(server.id, 'decisions').push(decision)
  await persist()
  postMessage(server, channel, req.authUser.id, `Karar odası açıldı: "${title}"\nSeçenekler: ${options.join(' · ')}\nSon tarih: ${new Date(decision.deadline).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })} · Yeter sayı: ${quorum}`, { decisionRef: { id: decision.id, title } })
  res.status(201).json({ decision: decisionView(decision, req.authUser.id) })
}
export async function voteDecision(req, res) {
  const server = memberServer(req, res); if (!server) return
  closeExpiredDecisions(server)
  const decision = bucket(server.id, 'decisions').find(item => item.id === req.params.decisionId)
  if (!decision) return fail(res, 404, 'Karar bulunamadı.')
  if (decision.status !== 'open') return fail(res, 400, 'Bu karar kapandı.')
  const option = Number(req.body?.option)
  if (!Number.isInteger(option) || option < 0 || option >= decision.options.length) return fail(res, 400, 'Geçersiz seçenek.')
  decision.votes[req.authUser.id] = option
  decision.log.push({ at: Date.now(), userId: req.authUser.id, action: 'oy verdi' })
  decision.log = decision.log.slice(-200)
  await persist()
  notifyMembers(server, 'nextgen:decision', { serverId: String(server.id), decisionId: decision.id })
  res.json({ decision: decisionView(decision, req.authUser.id) })
}
function finishDecision(server, decision, closedBy) {
  const counts = decision.options.map((_, index) => Object.values(decision.votes).filter(vote => vote === index).length)
  const total = Object.keys(decision.votes).length
  const best = Math.max(0, ...counts)
  const winners = counts.flatMap((count, index) => count === best && best > 0 ? [index] : [])
  decision.status = 'closed'
  decision.closedAt = Date.now()
  decision.outcome = total < decision.quorum ? { result: 'no-quorum', label: `Yeter sayıya ulaşılmadı (${total}/${decision.quorum})` } : winners.length > 1 ? { result: 'tie', label: `Eşitlik: ${winners.map(index => decision.options[index]).join(', ')}` } : { result: 'decided', option: winners[0], label: decision.options[winners[0]] }
  decision.log.push({ at: Date.now(), userId: closedBy, action: 'kapattı' })
  const channel = (server.channels || []).find(item => String(item.id) === decision.channelId)
  if (channel) postMessage(server, channel, closedBy || decision.authorId, `Karar sonuçlandı: "${decision.title}"\nSonuç: ${decision.outcome.label}\n${decision.options.map((option, index) => `${option}: ${counts[index]}`).join(' · ')} (toplam ${total} oy)`, { decisionRef: { id: decision.id, title: decision.title } })
}
function closeExpiredDecisions(server) {
  let changed = false
  for (const decision of bucket(server.id, 'decisions')) if (decision.status === 'open' && decision.deadline <= Date.now()) { finishDecision(server, decision, decision.authorId); changed = true }
  if (changed) void persist().catch(() => {})
}
export async function closeDecision(req, res) {
  const server = memberServer(req, res); if (!server) return
  const decision = bucket(server.id, 'decisions').find(item => item.id === req.params.decisionId)
  if (!decision) return fail(res, 404, 'Karar bulunamadı.')
  if (decision.authorId !== req.authUser.id && !isManager(server, req.authUser.id)) return fail(res, 403, 'Kararı yalnızca açan kişi veya yöneticiler kapatabilir.')
  if (decision.status !== 'open') return fail(res, 400, 'Bu karar zaten kapandı.')
  finishDecision(server, decision, req.authUser.id)
  await persist()
  res.json({ decision: decisionView(decision, req.authUser.id) })
}

// ================================================================ Zaman kapsülü
const capsuleView = (capsule, userId) => ({ id: capsule.id, channelId: capsule.channelId, openAt: capsule.openAt, createdAt: capsule.createdAt, opened: Boolean(capsule.openedAt), author: userView(capsule.authorId), content: capsule.openedAt || capsule.authorId === userId ? capsule.content : null })
export function listCapsules(req, res) {
  const server = memberServer(req, res); if (!server) return
  res.json({ capsules: bucket(server.id, 'capsules').filter(capsule => { const channel = server.channels?.find(item => String(item.id) === capsule.channelId); return channel && canViewServerChannel(server, channel, req.authUser.id) }).sort((left, right) => left.openAt - right.openAt).map(capsule => capsuleView(capsule, req.authUser.id)) })
}
export async function createCapsule(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.body?.channelId, req.authUser.id, res, { send: true }); if (!channel) return
  const content = text(req.body?.content, 2000)
  const openAt = new Date(req.body?.openAt).getTime()
  if (!content) return fail(res, 400, 'Kapsül mesajı boş olamaz.')
  if (!Number.isFinite(openAt) || openAt < Date.now() + 60_000) return fail(res, 400, 'Açılış zamanı en az 1 dakika sonrası olmalı.')
  if (openAt > Date.now() + 5 * 365 * 86_400_000) return fail(res, 400, 'Açılış zamanı en çok 5 yıl sonrası olabilir.')
  if (bucket(server.id, 'capsules').filter(capsule => capsule.authorId === req.authUser.id && !capsule.openedAt).length >= 20) return fail(res, 400, 'Açılmamış en çok 20 kapsülün olabilir.')
  const capsule = { id: randomUUID(), channelId: String(channel.id), authorId: req.authUser.id, content, openAt, createdAt: Date.now(), openedAt: null }
  bucket(server.id, 'capsules').push(capsule)
  await persist()
  res.status(201).json({ capsule: capsuleView(capsule, req.authUser.id) })
}
// Zamanı gelen kapsüller kanala mesaj olarak düşer (sunucu açık değilken gelenler açılışta açılır)
export async function openDueCapsules(now = Date.now()) {
  let due = 0
  for (const [serverId, data] of Object.entries(store.servers)) {
    for (const capsule of (data.capsules || []).filter(item => !item.openedAt && item.openAt <= now)) {
      due += 1
      capsule.openedAt = now
      // Yazar sunucudan ayrıldıysa kapsül sessizce açılmış sayılır
      const server = getSharedServerForMember(serverId, capsule.authorId)
      const channel = server?.channels?.find(item => String(item.id) === capsule.channelId)
      if (channel) postMessage(server, channel, capsule.authorId, `Zaman kapsülü açıldı (${new Date(capsule.createdAt).toLocaleDateString('tr-TR')} tarihinde mühürlendi):\n${capsule.content}`, { capsule: { id: capsule.id, sealedAt: capsule.createdAt } })
    }
  }
  if (due) await persist()
  return due
}
let capsuleTimer = null
export function startCapsuleTimer() {
  if (capsuleTimer) return
  capsuleTimer = setInterval(() => { void openDueCapsules().catch(error => console.error('[next-gen] capsule open failed:', error?.message || error)) }, 30_000)
  capsuleTimer.unref?.()
  void openDueCapsules().catch(() => {})
}

// ================================================================ Konuşma aktarımı (topluluklar arası, onaylı)
const relayView = relay => ({ ...relay, requester: userView(relay.requesterId), reviewer: relay.reviewerId ? userView(relay.reviewerId) : null })
export async function createRelay(req, res) {
  const source = memberServer(req, res); if (!source) return
  const sourceChannel = textChannel(source, req.params.channelId, req.authUser.id, res); if (!sourceChannel) return
  const target = getSharedServerForMember(String(req.body?.targetServerId || ''), req.authUser.id)
  if (!target) return fail(res, 403, 'Hedef topluluğun üyesi değilsin.')
  if (String(target.id) === String(source.id)) return fail(res, 400, 'Aktarım başka bir topluluğa yapılır.')
  const targetChannel = textChannel(target, req.body?.targetChannelId, req.authUser.id, res, { send: true }); if (!targetChannel) return
  const ids = (Array.isArray(req.body?.messageIds) ? req.body.messageIds : []).map(String).slice(0, 25)
  const messages = ids.map(id => findStoredMessage(source.id, sourceChannel.id, id)).filter(Boolean)
  if (!messages.length) return fail(res, 400, 'Aktarılacak en az bir mesaj seç.')
  const relay = {
    id: randomUUID(), status: 'pending', createdAt: Date.now(), requesterId: req.authUser.id, note: text(req.body?.note, 500),
    from: { serverId: String(source.id), serverName: source.name, channelId: String(sourceChannel.id), channelName: sourceChannel.name },
    to: { serverId: String(target.id), serverName: target.name, channelId: String(targetChannel.id), channelName: targetChannel.name },
    excerpt: messages.map(message => ({ id: message.id, author: message.author?.displayName || message.author?.username || '', content: String(message.content || '').slice(0, 1000), timestamp: message.timestamp })),
  }
  bucket(target.id, 'relays').push(relay)
  await persist()
  // Hedef topluluğun yöneticilerine onay bildirimi
  notifyMembers(target, 'nextgen:relay', { serverId: String(target.id), relayId: relay.id }, member => isManager(target, member.id))
  res.status(201).json({ relay: relayView(relay) })
}
export function listRelays(req, res) {
  const server = memberServer(req, res); if (!server) return
  const manager = isManager(server, req.authUser.id)
  res.json({ canReview: manager, relays: bucket(server.id, 'relays').filter(relay => manager || relay.requesterId === req.authUser.id).sort((left, right) => right.createdAt - left.createdAt).slice(0, 100).map(relayView) })
}
export async function reviewRelay(req, res) {
  const server = memberServer(req, res); if (!server) return
  if (!isManager(server, req.authUser.id)) return fail(res, 403, 'Aktarımları yalnızca bu topluluğun yöneticileri onaylar.')
  const relay = bucket(server.id, 'relays').find(item => item.id === req.params.relayId)
  if (!relay) return fail(res, 404, 'Aktarım bulunamadı.')
  if (relay.status !== 'pending') return fail(res, 400, 'Bu aktarım zaten değerlendirildi.')
  const approve = req.params.action === 'approve'
  Object.assign(relay, { status: approve ? 'approved' : 'rejected', reviewerId: req.authUser.id, reviewedAt: Date.now() })
  if (approve) {
    const channel = (server.channels || []).find(item => String(item.id) === relay.to.channelId)
    if (!channel) return fail(res, 404, 'Hedef kanal artık yok.')
    const body = relay.excerpt.map(item => `> ${item.author}: ${item.content.replace(/\n/g, '\n> ')}`).join('\n')
    postMessage(server, channel, relay.requesterId, `Aktarılan tartışma: ${relay.from.serverName} / #${relay.from.channelName}${relay.note ? `\nNot: ${relay.note}` : ''}\n${body}`, { relay: { id: relay.id, from: relay.from, approvedBy: req.authUser.id } })
  }
  await persist()
  emitToMember(relay.requesterId, 'nextgen:relay', { serverId: String(server.id), relayId: relay.id, status: relay.status })
  res.json({ relay: relayView(relay) })
}

// ================================================================ Konuşma devri
const handoffView = handoff => ({ ...handoff, from: userView(handoff.fromId), to: handoff.toUserId ? userView(handoff.toUserId) : null, acceptedBy: handoff.acceptedById ? userView(handoff.acceptedById) : null })
const handoffRecipients = (server, handoff) => handoff.toUserId ? [handoff.toUserId] : (server.members || []).filter(member => (member.roleIds || []).map(String).includes(handoff.toRoleId)).map(member => String(member.id))
export function listHandoffs(req, res) {
  const server = memberServer(req, res); if (!server) return
  const mine = new Set([req.authUser.id])
  res.json({ handoffs: bucket(server.id, 'handoffs').filter(handoff => mine.has(handoff.fromId) || handoffRecipients(server, handoff).includes(req.authUser.id) || isManager(server, req.authUser.id)).sort((left, right) => right.createdAt - left.createdAt).slice(0, 100).map(handoffView) })
}
export async function createHandoff(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.body?.channelId, req.authUser.id, res, { send: true }); if (!channel) return
  const toUserId = req.body?.toUserId ? String(req.body.toUserId) : ''
  const toRoleId = req.body?.toRoleId ? String(req.body.toRoleId) : ''
  const role = toRoleId ? (server.roles || []).find(item => String(item.id) === toRoleId && item.name !== '@everyone') : null
  if (!toUserId === !toRoleId) return fail(res, 400, 'Konuşmayı bir kişiye ya da bir ekibe (role) devret.')
  if (toUserId && (toUserId === req.authUser.id || !(server.members || []).some(member => String(member.id) === toUserId))) return fail(res, 400, 'Devralacak kişi bu sunucunun üyesi olmalı.')
  if (toRoleId && !role) return fail(res, 400, 'Ekip (rol) bulunamadı.')
  const summary = text(req.body?.summary, 1500)
  if (!summary) return fail(res, 400, 'Devralan kişinin bilmesi gerekenleri özetle.')
  const fromMessageId = req.body?.fromMessageId ? String(req.body.fromMessageId) : ''
  if (fromMessageId && !findStoredMessage(server.id, channel.id, fromMessageId)) return fail(res, 404, 'Başlangıç mesajı bulunamadı.')
  const handoff = { id: randomUUID(), channelId: String(channel.id), channelName: channel.name, fromId: req.authUser.id, toUserId: toUserId || null, toRoleId: toRoleId || null, toRoleName: role?.name || null, summary, fromMessageId: fromMessageId || null, status: 'pending', createdAt: Date.now() }
  bucket(server.id, 'handoffs').push(handoff)
  await persist()
  const recipients = handoffRecipients(server, handoff)
  postMessage(server, channel, req.authUser.id, `Konuşma devredildi: ${toUserId ? `<@${toUserId}>` : `@${role.name} ekibi`}\nÖzet: ${summary}`, { handoff: { id: handoff.id }, mentionIds: recipients.filter(id => id !== req.authUser.id) })
  for (const id of recipients) emitToMember(id, 'nextgen:handoff', { serverId: String(server.id), handoffId: handoff.id })
  res.status(201).json({ handoff: handoffView(handoff) })
}
export async function updateHandoff(req, res) {
  const server = memberServer(req, res); if (!server) return
  const handoff = bucket(server.id, 'handoffs').find(item => item.id === req.params.handoffId)
  if (!handoff) return fail(res, 404, 'Devir bulunamadı.')
  const action = String(req.body?.action || '')
  const recipient = handoffRecipients(server, handoff).includes(req.authUser.id)
  if (action === 'accept') {
    if (!recipient) return fail(res, 403, 'Bu devri yalnızca devralan kişi veya ekip üyeleri kabul eder.')
    if (handoff.status !== 'pending') return fail(res, 400, 'Bu devir zaten kabul edildi veya kapandı.')
    Object.assign(handoff, { status: 'accepted', acceptedById: req.authUser.id, acceptedAt: Date.now() })
  } else if (action === 'done') {
    if (handoff.acceptedById !== req.authUser.id && handoff.fromId !== req.authUser.id) return fail(res, 403, 'Devri yalnızca devralan veya devreden kapatır.')
    Object.assign(handoff, { status: 'done', doneAt: Date.now() })
  } else return fail(res, 400, 'Geçersiz işlem.')
  await persist()
  const channel = (server.channels || []).find(item => String(item.id) === handoff.channelId)
  if (channel) postMessage(server, channel, req.authUser.id, action === 'accept' ? 'Konuşmayı devraldım; buradan devam ediyorum.' : 'Devredilen konuşma tamamlandı.', { handoff: { id: handoff.id } })
  emitToMember(handoff.fromId, 'nextgen:handoff', { serverId: String(server.id), handoffId: handoff.id, status: handoff.status })
  res.json({ handoff: handoffView(handoff) })
}

// ================================================================ Akıllı mesaj kartları
// checklist: maddeler işaretlenir · rsvp: katılıyorum/belki/katılmıyorum · progress: adım adım ilerleme
const CARD_TYPES = new Set(['checklist', 'rsvp', 'progress'])
export async function createCard(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.params.channelId, req.authUser.id, res, { send: true }); if (!channel) return
  const type = String(req.body?.type || '')
  if (!CARD_TYPES.has(type)) return fail(res, 400, 'Geçersiz kart türü.')
  const title = text(req.body?.title, 120)
  if (!title) return fail(res, 400, 'Kart başlığı zorunlu.')
  const items = (Array.isArray(req.body?.items) ? req.body.items : []).map(item => text(String(item), 120)).filter(Boolean).slice(0, 20)
  if (type !== 'rsvp' && items.length < 1) return fail(res, 400, 'En az bir madde ekle.')
  const card = type === 'checklist' ? { type, title, items: items.map(label => ({ label, doneBy: null })) }
    : type === 'progress' ? { type, title, steps: items, current: 0 }
    : { type, title, when: text(req.body?.when, 80), responses: {} }
  const message = postMessage(server, channel, req.authUser.id, title, { card: { ...card, ownerId: req.authUser.id } })
  res.status(201).json({ message })
}
export async function actOnCard(req, res) {
  const server = memberServer(req, res); if (!server) return
  const channel = textChannel(server, req.params.channelId, req.authUser.id, res); if (!channel) return
  const message = findStoredMessage(server.id, channel.id, req.params.messageId)
  if (!message?.card) return fail(res, 404, 'Kart bulunamadı.')
  const card = structuredClone(message.card)
  const userId = req.authUser.id
  if (card.type === 'checklist') {
    const item = card.items[Number(req.body?.index)]
    if (!item) return fail(res, 400, 'Madde bulunamadı.')
    item.doneBy = item.doneBy ? null : userId
  } else if (card.type === 'rsvp') {
    const answer = String(req.body?.answer || '')
    if (!['yes', 'maybe', 'no'].includes(answer)) return fail(res, 400, 'Geçersiz yanıt.')
    if (card.responses[userId] === answer) delete card.responses[userId]
    else card.responses[userId] = answer
  } else if (card.type === 'progress') {
    if (card.ownerId !== userId && !isManager(server, userId)) return fail(res, 403, 'İlerlemeyi yalnızca kartı oluşturan güncelleyebilir.')
    card.current = Math.max(0, Math.min(card.steps.length, card.current + (req.body?.direction === 'back' ? -1 : 1)))
  }
  updateStoredMessage(server, channel, message, { card })
  res.json({ message })
}

// ================================================================ Profil alanları
const BLOCK_TYPES = new Set(['text', 'links', 'showcase', 'now'])
export function cleanProfileSpace(input) {
  const blocks = (Array.isArray(input?.blocks) ? input.blocks : []).slice(0, 8).map(block => {
    const type = BLOCK_TYPES.has(block?.type) ? block.type : 'text'
    const items = (Array.isArray(block?.items) ? block.items : []).slice(0, 8).map(item => ({ label: text(String(item?.label || ''), 60), url: /^https:\/\/[^\s"'<>]{3,300}$/.test(String(item?.url || '')) ? String(item.url) : '' })).filter(item => item.label)
    return { id: text(String(block?.id || ''), 40) || randomUUID(), type, title: text(block?.title, 60), body: text(block?.body, 1000), items }
  }).filter(block => block.title || block.body || block.items.length)
  return { accent: /^#[0-9a-f]{6}$/i.test(String(input?.accent || '')) ? input.accent : '#8ce3dc', layout: input?.layout === 'grid' ? 'grid' : 'stack', blocks, updatedAt: Date.now() }
}
export function getProfileSpace(req, res) {
  const user = getAccountRecord(String(req.params.userId === '@me' ? req.authUser.id : req.params.userId))
  if (!user || user.disabledAt) return fail(res, 404, 'Kullanıcı bulunamadı.')
  res.json({ space: user.profileSpace || { accent: '#8ce3dc', layout: 'stack', blocks: [] } })
}
export async function saveProfileSpace(req, res) {
  req.authUser.profileSpace = cleanProfileSpace(req.body)
  await persistAccounts()
  res.json({ space: req.authUser.profileSpace })
}
