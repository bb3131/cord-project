import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { areFriends } from './auth.js'

const dataPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/direct-messages.json')
let conversations = {}
try { conversations = JSON.parse(await readFile(dataPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }

const conversationKey = (leftId, rightId) => [leftId, rightId].sort().join(':')

async function persist() {
  await mkdir(path.dirname(dataPath), { recursive: true })
  const tempPath = `${dataPath}.${process.pid}.tmp`
  await writeFile(tempPath, JSON.stringify(conversations, null, 2), 'utf8')
  await rename(tempPath, dataPath)
}

function validateFriend(req, res, friendId) {
  if (!friendId || friendId === req.authUser.id) {
    res.status(400).json({ message: 'Geçerli bir arkadaş seç.' })
    return false
  }
  if (!areFriends(req.authUser.id, friendId)) {
    res.status(403).json({ message: 'Yalnızca arkadaşlarınla direkt mesajlaşabilirsin.' })
    return false
  }
  return true
}

export function getDirectMessages(req, res) {
  const friendId = String(req.params.userId || '')
  if (!validateFriend(req, res, friendId)) return
  const key = conversationKey(req.authUser.id, friendId)
  res.json({ messages: conversations[key]?.messages || [] })
}

export async function sendDirectMessage(req, res) {
  const friendId = String(req.params.userId || '')
  if (!validateFriend(req, res, friendId)) return
  const content = String(req.body?.content || '').trim()
  if (!content) return res.status(400).json({ message: 'Mesaj boş olamaz.' })
  if (content.length > 4000) return res.status(400).json({ message: 'Mesaj 4000 karakterden uzun olamaz.' })
  const key = conversationKey(req.authUser.id, friendId)
  const message = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    author: { id: req.authUser.id, username: req.authUser.username, displayName: req.authUser.displayName || req.authUser.username, avatar: req.authUser.avatar || null, avatarMediaKey: req.authUser.avatarMediaKey || null, avatarMediaType: req.authUser.avatarMediaType || '', avatarColor: req.authUser.avatarColor || '#5865f2' },
    content,
    timestamp: new Date().toISOString(),
  }
  conversations[key] ||= { users: [req.authUser.id, friendId], messages: [] }
  conversations[key].messages.push(message)
  await persist()
  res.status(201).json({ message })
}
