import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import path from 'node:path'
import { dataDirectory } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'

const mediaDirectory = path.join(dataDirectory, 'profile-media')
const MEDIA_MAGIC = Buffer.from('CORDMED1')
const extensionsByType = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['video/mp4', 'mp4'], ['video/webm', 'webm'],
])

function safeId(value) {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : ''
}

function mediaKey() {
  const rootKey = Buffer.from(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '', 'hex')
  if (rootKey.length !== 32) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY must be a 64-character hex key.')
  return createHmac('sha256', rootKey).update('duckie-profile-media-at-rest-v1').digest()
}

function encodeProfileMedia(input) {
  const compressed = gzipSync(input, { level: 6 })
  const useCompression = compressed.length < input.length
  const plaintext = useCompression ? compressed : input
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', mediaKey(), iv)
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return Buffer.concat([MEDIA_MAGIC, Buffer.from([useCompression ? 1 : 0]), iv, cipher.getAuthTag(), encrypted])
}

function decodeProfileMedia(input) {
  if (!Buffer.isBuffer(input) || !input.subarray(0, MEDIA_MAGIC.length).equals(MEDIA_MAGIC)) {
    return { contents: input, encrypted: false }
  }
  if (input.length < 37) throw new Error('Encrypted profile media header is incomplete.')
  const compressed = input[8] === 1
  const iv = input.subarray(9, 21)
  const tag = input.subarray(21, 37)
  const decipher = createDecipheriv('aes-256-gcm', mediaKey(), iv)
  decipher.setAuthTag(tag)
  const plaintext = Buffer.concat([decipher.update(input.subarray(37)), decipher.final()])
  return { contents: compressed ? gunzipSync(plaintext) : plaintext, encrypted: true }
}

async function storeProfileMedia(req, res, userIdValue) {
  const kind = String(req.params.kind || '')
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  const extension = extensionsByType.get(type)
  if (!['avatar', 'banner'].includes(kind) || !extension) return res.status(400).json({ message: 'Profil görseli türü desteklenmiyor.' })
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ message: 'Yüklenecek dosya boş.' })
  const userId = safeId(userIdValue)
  if (!userId) return res.status(400).json({ message: 'Hesap kimliği geçersiz.' })
  const folder = path.join(mediaDirectory, userId)
  const filename = `${kind}-${randomUUID()}.${extension}`
  try {
    await mkdir(folder, { recursive: true })
    await writeFile(path.join(folder, filename), encodeProfileMedia(req.body), { flag: 'wx' })
    const origin = `${req.protocol}://${req.get('host')}`
    res.status(201).json({ url: `${origin}/users/${encodeURIComponent(userId)}/media/${kind}/${encodeURIComponent(filename)}`, mediaType: type })
  } catch {
    res.status(500).json({ message: 'Profil görseli kaydedilemedi.' })
  }
}

export async function uploadProfileMedia(req, res) {
  return storeProfileMedia(req, res, req.authUser.id)
}

export async function uploadAdminProfileMedia(req, res) {
  return storeProfileMedia(req, res, req.params.ownerId)
}

export async function getProfileMedia(req, res) {
  const userId = safeId(String(req.params.userId || ''))
  const kind = String(req.params.kind || '')
  const filename = String(req.params.filename || '')
  if (!userId || !['avatar', 'banner'].includes(kind) || !new RegExp(`^${kind}-[a-f0-9-]{36}\\.(png|jpg|webp|gif|mp4|webm)$`).test(filename)) {
    return res.status(404).end()
  }
  try {
    const filePath = path.join(mediaDirectory, userId, filename)
    const stored = await readFile(filePath)
    const decoded = decodeProfileMedia(stored)
    // Convert existing raw PNG/JPEG/MP4 files in place the first time they're
    // read. Their UUID URLs and original bytes remain unchanged after decrypting.
    if (!decoded.encrypted) {
      replaceFileAtomically(filePath, encodeProfileMedia(decoded.contents)).catch(error => {
        console.warn('[ProfileMedia] Could not migrate legacy media:', error?.message || error)
      })
    }
    const extension = filename.split('.').pop()
    const type = [...extensionsByType].find(([, ext]) => ext === extension)?.[0] || 'application/octet-stream'
    res.set('Content-Type', type)
    res.set('Cache-Control', 'public, max-age=31536000, immutable')
    res.send(decoded.contents)
  } catch {
    res.status(404).end()
  }
}

export async function migrateLegacyProfileMedia() {
  let converted = 0
  let failed = 0
  let users
  try { users = await readdir(mediaDirectory, { withFileTypes: true }) }
  catch (error) { if (error.code === 'ENOENT') return { converted, failed }; throw error }
  for (const user of users) {
    if (!user.isDirectory() || !safeId(user.name)) continue
    const folder = path.join(mediaDirectory, user.name)
    let files
    try { files = await readdir(folder) } catch { continue }
    for (const filename of files) {
      if (!/^(avatar|banner)-[a-f0-9-]{36}\.(png|jpg|webp|gif|mp4|webm)$/.test(filename)) continue
      const filePath = path.join(folder, filename)
      try {
        const stored = await readFile(filePath)
        const decoded = decodeProfileMedia(stored)
        if (decoded.encrypted) continue
        await replaceFileAtomically(filePath, encodeProfileMedia(decoded.contents))
        converted += 1
      } catch (error) {
        failed += 1
        console.warn('[ProfileMedia] Legacy media encryption failed:', filename, error?.message || error)
      }
    }
  }
  return { converted, failed }
}

// Geliştirici portalı: sahibi olduğu botun simgesini veya afişini yükler
export async function uploadBotProfileMedia(req, res) {
  return storeProfileMedia(req, res, req.params.botId)
}
