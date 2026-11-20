import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'
import { decodeChatSnapshot, encodeChatSnapshot } from './secureChatStore.js'
import { areFriends, directMessageAllowed, getPublicUserById, isBlocked } from './auth.js'

const filePath = dataFile('dm-requests.json')
let records = []
let writeQueue = Promise.resolve()
try {
  const snapshot = decodeChatSnapshot(await readFile(filePath))
  records = Array.isArray(snapshot.data) ? snapshot.data : []
} catch (error) { if (error.code !== 'ENOENT') throw error }

function persist() {
  const serialized = encodeChatSnapshot(records)
  const write = writeQueue.catch(() => {}).then(async () => replaceFileAtomically(filePath, await serialized))
  writeQueue = write.catch(() => {})
  return write
}

const invalid = (status, message) => Object.assign(new Error(message), { status })
const pairKey = (a, b) => [String(a), String(b)].sort().join(':')

export function hasAcceptedDmRequest(a, b) {
  const key = pairKey(a, b)
  return records.some(item => item.pairKey === key && item.status === 'accepted')
}

export function listDmRequests(userId) {
  return records.filter(item => item.recipientId === String(userId) && item.status === 'pending')
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(item => ({ id: item.id, body: item.body, ...(item.e2ee ? { e2ee: item.e2ee } : {}), createdAt: item.createdAt, sender: getPublicUserById(item.senderId) }))
    .filter(item => item.sender)
}

// e2ee: directMessages.js'de doğrulanmış şifreli zarf; varsa body boş kalır ve sunucu metni hiç görmez
export async function createDmRequest(senderId, recipientId, input, e2ee = null) {
  senderId = String(senderId || '')
  recipientId = String(recipientId || '')
  const body = e2ee ? '' : String(input || '').trim()
  if (!senderId || !recipientId || senderId === recipientId) throw invalid(400, 'Geçerli bir kullanıcı seç.')
  if (!e2ee && (!body || body.length > 2000)) throw invalid(400, 'İlk mesaj 1–2000 karakter olmalı.')
  if (!getPublicUserById(recipientId)) throw invalid(404, 'Kullanıcı bulunamadı.')
  if (isBlocked(senderId, recipientId) || isBlocked(recipientId, senderId)) throw invalid(403, 'Bu kullanıcıya mesaj isteği gönderemezsin.')
  if (areFriends(senderId, recipientId) || hasAcceptedDmRequest(senderId, recipientId)) throw invalid(409, 'Bu kişiyle zaten mesajlaşabilirsin.')
  if (!directMessageAllowed(senderId, recipientId)) throw invalid(403, 'Bu kullanıcı arkadaşı olmayanlardan mesaj kabul etmiyor.')
  const pair = pairKey(senderId, recipientId)
  const existing = records.find(item => item.senderId === senderId && item.recipientId === recipientId && item.status === 'pending')
  if (existing) return { request: existing, duplicate: true }
  const recentCount = records.filter(item => item.senderId === senderId && item.createdAt > Date.now() - 60_000).length
  if (recentCount >= 8) throw invalid(429, 'Çok sık mesaj isteği gönderiyorsun. Biraz sonra tekrar dene.')
  const request = { id: randomUUID(), pairKey: pair, senderId, recipientId, body, ...(e2ee ? { e2ee } : {}), status: 'pending', createdAt: Date.now() }
  records.push(request)
  try { await persist() } catch (error) { records = records.filter(item => item.id !== request.id); throw error }
  return { request, duplicate: false }
}

export async function decideDmRequest(requestId, recipientId, action) {
  const request = records.find(item => item.id === String(requestId) && item.recipientId === String(recipientId) && item.status === 'pending')
  if (!request || isBlocked(request.senderId, request.recipientId) || isBlocked(request.recipientId, request.senderId)) throw invalid(404, 'Mesaj isteği bulunamadı.')
  const previous = { status: request.status, body: request.body, e2ee: request.e2ee, decidedAt: request.decidedAt }
  request.status = action === 'accept' ? 'accepted' : 'declined'
  request.decidedAt = Date.now()
  if (action !== 'accept') { request.body = ''; delete request.e2ee }
  try { await persist() } catch (error) { Object.assign(request, previous); throw error }
  return { ...request }
}
