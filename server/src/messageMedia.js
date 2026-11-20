import { spawn } from 'node:child_process'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { areFriends, getBotRecord, isBlocked } from './auth.js'
import { getSharedServerForMember, usersShareServer } from './invites.js'
import { decodeChatSnapshot, encodeChatSnapshot, hasMessageEncryptionKey } from './secureChatStore.js'
import { replaceFileAtomically } from './filePersistence.js'
import { dataDirectory } from './dataStorage.js'

const messageMediaDirectory = path.join(dataDirectory, 'message-media')
const metadataPath = path.join(messageMediaDirectory, 'index.json')
const MAX_UPLOAD_BYTES = 40 * 1024 * 1024
const MAX_STORED_BYTES = 15 * 1024 * 1024
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime', 'audio/ogg', 'audio/mpeg', 'audio/webm', 'audio/wav', 'audio/mp4', 'audio/aac'])
const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg'
// Uçtan uca şifreli DM eki: istemcide AES-GCM ile şifrelenmiş, sunucunun açamadığı blob.
// Sıkıştırılamaz (FFmpeg'e hiç verilmez); bu yüzden saklama sınırı (15 MB + GCM etiketi) baştan uygulanır.
export const OPAQUE_MEDIA_TYPE = 'application/x-duckie-e2ee'
const MAX_OPAQUE_BYTES = MAX_STORED_BYTES + 16
let media = {}
let writeQueue = Promise.resolve()
let legacyPlaintext = false
let activeTranscodes = 0

try {
  const snapshot = decodeChatSnapshot(await readFile(metadataPath))
  media = snapshot.data
  legacyPlaintext = !snapshot.encrypted
} catch (error) { if (error.code !== 'ENOENT') throw error }

function encryptionKey() {
  const key = Buffer.from(process.env.MESSAGE_MEDIA_ENCRYPTION_KEY || '', 'hex')
  if (key.length !== 32) throw new Error('MESSAGE_MEDIA_ENCRYPTION_KEY must be a 64-character hex key.')
  return key
}

function persist() {
  const write = writeQueue.catch(() => {}).then(async () => replaceFileAtomically(metadataPath, await encodeChatSnapshot(media)))
  writeQueue = write.catch(() => {})
  return write
}

if (legacyPlaintext && hasMessageEncryptionKey()) await persist()

// Yüklenen dosya yalnızca yerel dosya olarak ve bilinen medya biçimleriyle okunur. Aksi halde .mp4 adıyla
// yüklenen bir HLS/concat listesi sunucudaki başka dosyaları (ör. .env) ya da ağ adreslerini okutabilirdi.
const INPUT_GUARD = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,ogg,mp3,wav,flac,aac,png_pipe,jpeg_pipe,webp_pipe,gif,bmp_pipe,tiff_pipe,image2,asf,flv']

function runFfmpeg(args) {
  const inputAt = args.indexOf('-i')
  if (inputAt >= 0) args = [...args.slice(0, inputAt), ...INPUT_GUARD, ...args.slice(inputAt)]
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    const timeout = setTimeout(() => child.kill('SIGKILL'), 120_000)
    child.stderr.on('data', chunk => { if (stderr.length < 8000) stderr += chunk.toString() })
    child.once('error', error => { clearTimeout(timeout); reject(error) })
    child.once('close', code => {
      clearTimeout(timeout)
      code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg exited with code ${code}`))
    })
  })
}

async function transcode(inputPath, outputPath, mime) {
  if (mime.startsWith('image/') && mime !== 'image/gif') {
    await runFfmpeg(['-v', 'error', '-y', '-i', inputPath, '-frames:v', '1', '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', '95', outputPath])
    return { path: outputPath, type: 'image/webp', extension: 'webp' }
  }

  let best = null
  for (const crf of [18, 20, 22]) {
    await runFfmpeg([
      '-v', 'error', '-y', '-i', inputPath, '-map', '0:v:0', '-map', '0:a?', '-map_metadata', '-1',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath,
    ])
    const size = (await stat(outputPath)).size
    if (!best || size < best.size) best = { size, crf }
    if (size <= MAX_STORED_BYTES) return { path: outputPath, type: 'video/mp4', extension: 'mp4', size, crf }
  }
  throw Object.assign(new Error(`Sıkıştırılmış dosya 15 MB sınırını aşıyor (${(best.size / 1024 / 1024).toFixed(1)} MB). Daha kısa veya daha küçük bir dosya seç.`), { status: 413 })
}

function canUploadScope(req, scope) {
  if (scope.kind === 'channel') {
    const server = getSharedServerForMember(scope.serverId, req.authUser.id)
    if (!server?.channels?.some(channel => channel.id === scope.channelId && ['text', 'thread', 'announcements'].includes(channel.type))) return null
    if (req.authUser.id !== server.ownerId && server.roles?.length) {
      const member = server.members?.find(item => item.id === req.authUser.id)
      const permissions = (member?.roleIds || []).flatMap(roleId => server.roles?.find(role => role.id === roleId)?.permissions || [])
      const normalized = permissions.map(permission => ({ send: 'sendMessages' })[permission] || permission)
      if (!normalized.some(permission => ['sendMessages', 'manageServer', 'administrator'].includes(permission))) return null
    }
    return server
  }
  if (scope.kind === 'dm') {
    const peerId = scope.peerId
    // Botla DM: ortak sunucu yeterlidir (arkadaşlık gerekmez)
    const botConversation = Boolean(getBotRecord(req.authUser.id) || getBotRecord(peerId)) && usersShareServer(req.authUser.id, peerId)
    if (!peerId || peerId === req.authUser.id || (!areFriends(req.authUser.id, peerId) && !botConversation) || isBlocked(req.authUser.id, peerId) || isBlocked(peerId, req.authUser.id)) return null
    return { users: [req.authUser.id, peerId] }
  }
  return null
}

function makeScope(req) {
  if (req.params.serverId && req.params.channelId) return { kind: 'channel', serverId: req.params.serverId, channelId: req.params.channelId }
  if (req.params.userId) return { kind: 'dm', peerId: req.params.userId }
  return null
}

export async function uploadMessageMedia(req, res) {
  const scope = makeScope(req)
  if (!scope || !canUploadScope(req, scope)) return res.status(403).json({ message: 'Bu konuşmaya dosya yükleme yetkin yok.' })
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ message: 'Yüklenecek dosya boş.' })
  if (req.body.length > MAX_UPLOAD_BYTES) return res.status(413).json({ message: 'Dosya 40 MB sınırını aşıyor.' })
  const mime = String(req.get('Content-Type') || '').split(';')[0].toLowerCase()
  const opaque = mime === OPAQUE_MEDIA_TYPE
  if (opaque && (scope.kind !== 'dm' || getBotRecord(scope.peerId) || getBotRecord(req.authUser.id))) return res.status(415).json({ message: 'Şifreli ek yalnızca uçtan uca şifreli DM\'lerde kullanılabilir.' })
  if (opaque && req.body.length > MAX_OPAQUE_BYTES) return res.status(413).json({ message: 'Şifreli ekler en fazla 15 MB olabilir.' })
  if (!opaque && !ALLOWED_MIME.has(mime)) return res.status(415).json({ message: 'JPG, PNG, WebP, GIF, MP4, WebM, MOV veya ses (OGG, MP3, WebM, WAV, M4A, AAC) dosyası seç.' })
  // Ses dosyaları sıkıştırılmaz; 15 MB'ı geçemez
  if (mime.startsWith('audio/') && req.body.length > MAX_STORED_BYTES) return res.status(413).json({ message: 'Ses dosyası 15 MB sınırını aşıyor.' })

  let key
  try { key = encryptionKey() } catch (error) { return res.status(503).json({ message: error.message }) }
  const needsTranscode = !opaque && req.body.length > MAX_STORED_BYTES
  if (needsTranscode && activeTranscodes >= 2) return res.status(429).json({ message: 'Şu anda medya işleme sırası dolu; kısa süre sonra tekrar dene.' })
  if (needsTranscode) activeTranscodes += 1
  let workDirectory = ''
  const id = randomUUID()
  const rawName = String(req.get('X-File-Name') || 'dosya')
  let displayName = rawName
  try { displayName = decodeURIComponent(rawName) } catch {}
  displayName = path.basename(displayName.replaceAll('\\', '/')).slice(0, 180) || 'dosya'
  // Şifreli ekte gerçek ad ve tür zarfın içindedir; sunucuda saklanmaz
  if (opaque) displayName = 'sifreli-ek'
  try {
    workDirectory = await mkdtemp(path.join(process.env.MEDIA_TEMP_DIRECTORY || os.tmpdir(), 'duckie-media-'))
    const inputPath = path.join(workDirectory, `input${path.extname(String(req.get('X-File-Name') || 'upload.bin')).replace(/[^.a-z0-9]/gi, '').slice(0, 12)}`)
    const imageOutput = mime.startsWith('image/') && mime !== 'image/gif'
    const outputPath = path.join(workDirectory, `output-${id}.${imageOutput ? 'webp' : 'mp4'}`)
    await writeFile(inputPath, req.body, { flag: 'wx' })
    const encoded = !needsTranscode
      ? { path: inputPath, type: mime }
      : await transcode(inputPath, outputPath, mime)
    const plaintext = await readFile(encoded.path)
    if (plaintext.length > (opaque ? MAX_OPAQUE_BYTES : MAX_STORED_BYTES)) return res.status(413).json({ message: 'Sıkıştırılmış dosya 15 MB sınırını aşıyor.' })
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()])
    const tag = cipher.getAuthTag()
    await mkdir(messageMediaDirectory, { recursive: true })
    const tempPath = path.join(messageMediaDirectory, `${id}.tmp`)
    const storedPath = path.join(messageMediaDirectory, `${id}.enc`)
    await writeFile(tempPath, Buffer.concat([iv, tag, encrypted]), { flag: 'wx' })
    await rename(tempPath, storedPath)
    const record = {
      id, name: displayName, size: plaintext.length, type: encoded.type, uploadedBy: req.authUser.id,
      scope, storedFile: `${id}.enc`, createdAt: new Date().toISOString(),
    }
    media[id] = record
    try { await persist() } catch (error) { delete media[id]; await rm(storedPath, { force: true }); throw error }
    res.status(201).json({ attachment: { id, name: displayName, size: plaintext.length, type: encoded.type } })
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Dosya sıkıştırılamadı veya kaydedilemedi.' })
  } finally {
    if (needsTranscode) activeTranscodes -= 1
    if (workDirectory) await rm(workDirectory, { recursive: true, force: true }).catch(() => {})
  }
}

// e2ee: şifreli mesaj yalnızca şifreli (opak) ekler, düz mesaj yalnızca düz ekler taşıyabilir
export async function validateMessageMedia(ids, req, scope, { e2ee = false } = {}) {
  if (!Array.isArray(ids) || ids.length > 10) return null
  const records = []
  for (const rawId of ids) {
    const record = media[String(rawId)]
    if (!record || record.uploadedBy !== req.authUser.id || JSON.stringify(record.scope) !== JSON.stringify(scope)) return null
    if ((record.type === OPAQUE_MEDIA_TYPE) !== e2ee) return null
    records.push({ id: record.id, name: record.name, size: record.size, type: record.type })
  }
  return records
}

export async function getMessageMedia(req, res) {
  const record = media[String(req.params.id || '')]
  if (!record) return res.status(404).json({ message: 'Dosya bulunamadı.' })
  const { scope } = record
  if (scope.kind === 'channel') {
    if (!canUploadScope(req, scope)) return res.status(403).json({ message: 'Bu dosyayı görüntüleme yetkin yok.' })
  } else {
    const requesterId = req.authUser.id
    const peerId = scope.peerId
    // DM scopes are stored from the uploader's perspective. The recipient is
    // therefore `scope.peerId`, not necessarily the current requester's peer.
    // Check both participants against the uploader so either side can open it.
    const isParticipant = requesterId === record.uploadedBy || requesterId === peerId
    const isUploader = requesterId === record.uploadedBy
    const blockedConversation = isBlocked(record.uploadedBy, peerId) || isBlocked(peerId, record.uploadedBy)
    if (!isParticipant || (!isUploader && ((!areFriends(record.uploadedBy, peerId) && !((getBotRecord(record.uploadedBy) || getBotRecord(peerId)) && usersShareServer(record.uploadedBy, peerId))) || blockedConversation))) {
      return res.status(403).json({ message: 'Bu dosyayı görüntüleme yetkin yok.' })
    }
  }
  let key
  try { key = encryptionKey() } catch (error) { return res.status(503).json({ message: error.message }) }
  try {
    const encrypted = await readFile(path.join(messageMediaDirectory, record.storedFile || `${record.id}.enc`))
    const iv = encrypted.subarray(0, 12)
    const tag = encrypted.subarray(12, 28)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    const contents = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()])
    res.set({ 'Content-Type': record.type, 'Content-Length': String(contents.length), 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' })
    res.send(contents)
  } catch {
    res.status(500).json({ message: 'Dosya açılamadı; şifreleme anahtarı veya dosya geçersiz.' })
  }
}
