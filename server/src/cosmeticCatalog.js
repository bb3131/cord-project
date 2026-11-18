import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dataDirectory, dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'
import { sendProtectedMedia } from './protectedMedia.js'

// Yönetim panelinden eklenen avatar dekorasyonları (profil çerçeveleri) ve profil efektleri.
// Dekorasyon avatarın üstüne, efekt profil kartının üstüne şeffaf katman olarak çizilir:
// PNG/GIF/WebP görsel veya WebM video (şeffaflık için WebM önerilir).
const catalogPath = dataFile('cosmetics.json')
const mediaDirectory = path.join(dataDirectory, 'cosmetics')
const KINDS = ['decoration', 'effect']
const TYPES = { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'video/webm': 'webm', 'video/mp4': 'mp4' }
const SIGNATURES = {
  png: buffer => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  gif: buffer => buffer.subarray(0, 3).toString('ascii') === 'GIF',
  webp: buffer => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP',
  webm: buffer => buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  mp4: buffer => buffer.subarray(4, 8).toString('ascii') === 'ftyp',
}
let items = []
try { items = JSON.parse(await readFile(catalogPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
let queue = Promise.resolve()
const save = () => { queue = queue.catch(() => {}).then(() => replaceFileAtomically(catalogPath, JSON.stringify(items, null, 2), 'utf8')); return queue }

export function listCosmetics(_req, res) {
  res.set('Cache-Control', 'no-store').json({ cosmetics: items })
}

export async function uploadCosmeticMedia(req, res) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  const extension = TYPES[type]
  if (!extension || !Buffer.isBuffer(req.body) || req.body.length < 12 || req.body.length > 10 * 1024 * 1024) return res.status(400).json({ message: 'PNG, GIF, WebP, WebM veya MP4 seç; en fazla 10 MB.' })
  if (!SIGNATURES[extension](req.body)) return res.status(400).json({ message: 'Dosya içeriği türüyle eşleşmiyor.' })
  const filename = `${randomUUID()}.${extension}`
  await mkdir(mediaDirectory, { recursive: true })
  await writeFile(path.join(mediaDirectory, filename), req.body, { flag: 'wx' })
  res.status(201).json({ mediaUrl: `/api/cosmetics/media/${filename}`, mediaType: type })
}

export async function createCosmetic(req, res) {
  const kind = String(req.body?.kind || '')
  const name = String(req.body?.name || '').trim().slice(0, 32)
  const description = String(req.body?.description || '').trim().slice(0, 120)
  const mediaUrl = String(req.body?.mediaUrl || '')
  const mediaType = String(req.body?.mediaType || '')
  const blend = ['screen', 'multiply'].includes(req.body?.blend) ? req.body.blend : undefined
  if (!KINDS.includes(kind)) return res.status(400).json({ message: 'Tür "decoration" veya "effect" olmalı.' })
  if (name.length < 2) return res.status(400).json({ message: 'Ad en az 2 karakter olmalı.' })
  if (!/^\/api\/cosmetics\/media\/[a-f0-9-]{36}\.(png|gif|webp|webm|mp4)$/.test(mediaUrl) || !TYPES[mediaType]) return res.status(400).json({ message: 'Önce görseli veya videoyu yükle.' })
  if (items.filter(item => item.kind === kind).length >= 200) return res.status(400).json({ message: 'Bu türde en fazla 200 öğe olabilir.' })
  const item = { id: `custom-${kind}-${randomUUID().slice(0, 8)}`, kind, name, description, mediaUrl, mediaType, ...(blend ? { blend } : {}), createdAt: Date.now(), createdBy: req.authUser.displayName || req.authUser.username || 'Yönetici' }
  items = [...items, item]
  await save()
  res.status(201).json({ cosmetic: item, cosmetics: items })
}

export async function updateCosmetic(req, res) {
  const item = items.find(entry => entry.id === req.params.id)
  if (!item) return res.status(404).json({ message: 'Bulunamadı.' })
  const name = req.body?.name === undefined ? item.name : String(req.body.name).trim().slice(0, 32)
  const description = req.body?.description === undefined ? item.description : String(req.body.description).trim().slice(0, 120)
  if (name.length < 2) return res.status(400).json({ message: 'Ad en az 2 karakter olmalı.' })
  items = items.map(entry => entry === item ? { ...entry, name, description } : entry)
  await save()
  res.json({ cosmetics: items })
}

export async function deleteCosmetic(req, res) {
  const item = items.find(entry => entry.id === req.params.id)
  if (!item) return res.status(404).json({ message: 'Bulunamadı.' })
  items = items.filter(entry => entry !== item)
  await save()
  void unlink(path.join(mediaDirectory, path.basename(item.mediaUrl))).catch(() => {})
  res.json({ cosmetics: items })
}

export async function serveCosmeticMedia(req, res) {
  const filename = String(req.params.filename || '')
  const match = /^[a-f0-9-]{36}\.(png|gif|webp|webm|mp4)$/.exec(filename)
  if (!match) return res.status(404).end()
  try {
    const content = await readFile(path.join(mediaDirectory, filename))
    sendProtectedMedia(req, res, content)
  } catch { res.status(404).end() }
}
