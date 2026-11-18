import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataDirectory, dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'

// Yerleşik rozetler API üzerinden sunulur; böylece statik dosya barındırma
// ayarından (Nginx/Caddy kökü, eksik public klasörü) bağımsız olarak yüklenir.
const builtinFiles = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'badges')
const builtin = Object.freeze([
  { id: 'duckie-admin', name: 'Duckie Yönetici', image: '/api/badges/media/duckie-admin' },
  { id: 'early-supporter', name: 'Erken Destekçi', image: '/api/badges/media/early-supporter' },
  { id: 'duckie-official', name: 'Duckie Resmî', image: '/api/badges/media/duckie-official' },
  { id: 'creator', name: 'İçerik Üreticisi', image: '/api/badges/media/creator' },
  { id: 'verified-bot-developer', name: 'Doğrulanmış Bot Geliştiricisi', image: '/api/badges/media/verified-bot-developer' },
])
const catalogFile = dataFile('custom-badges.json')
const mediaDirectory = path.join(dataDirectory, 'custom-badges')
const safeId = value => /^[a-z0-9][a-z0-9-]{2,63}$/.test(String(value || ''))

async function readCustomCatalog() {
  try {
    const saved = JSON.parse(await readFile(catalogFile, 'utf8'))
    return Array.isArray(saved) ? saved.filter(item => safeId(item?.id)
      && typeof item.name === 'string' && item.name.length <= 80
      && /^[a-f0-9-]+\.(?:png|webp)$/.test(item.file || '')
      && ['image/png', 'image/webp'].includes(item.contentType)) : []
  } catch (error) { if (error.code === 'ENOENT') return []; throw error }
}

export async function getBadgeCatalogEntries() {
  const extra = (await readCustomCatalog()).map(item => ({ id: item.id, name: item.name, image: `/api/badges/media/${item.id}` }))
  const seen = new Set(builtin.map(item => item.id))
  return [...builtin, ...extra.filter(item => !seen.has(item.id) && (seen.add(item.id), true))]
}

export async function addCustomBadge({ name, bytes }) {
  const label = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!label) throw new Error('Rozet adı gerekli.')
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.length > 2 * 1024 * 1024) throw new Error('Rozet görseli 2 MB altında olmalı.')
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const isWebp = bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  if (!isPng && !isWebp) throw new Error('Yalnızca geçerli PNG veya WebP rozetleri yüklenebilir.')
  const extension = isPng ? 'png' : 'webp'
  const contentType = isPng ? 'image/png' : 'image/webp'
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 20)
  const base = label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'badge'
  const id = `duckie-${base}-${digest}`
  const file = `${id}.${extension}`
  const catalog = await readCustomCatalog()
  if (catalog.some(item => item.id === id)) return { id, name: label, image: `/api/badges/media/${id}` }
  await mkdir(mediaDirectory, { recursive: true })
  await writeFile(path.join(mediaDirectory, file), bytes, { flag: 'wx' })
  catalog.push({ id, name: label, file, contentType })
  try { await replaceFileAtomically(catalogFile, JSON.stringify(catalog, null, 2), 'utf8') }
  catch (error) { await unlink(path.join(mediaDirectory, file)).catch(() => {}); throw error }
  return { id, name: label, image: `/api/badges/media/${id}` }
}

export async function removeCustomBadge(id) {
  if (!safeId(id) || builtin.some(item => item.id === id)) throw new Error('Bu rozet silinemez.')
  const catalog = await readCustomCatalog()
  const entry = catalog.find(item => item.id === id)
  if (!entry) return false
  const next = catalog.filter(item => item.id !== id)
  await replaceFileAtomically(catalogFile, JSON.stringify(next, null, 2), 'utf8')
  await unlink(path.join(mediaDirectory, entry.file)).catch(error => { if (error.code !== 'ENOENT') throw error })
  return true
}

export async function serveBadgeMedia(req, res) {
  const id = String(req.params.id || '')
  if (!safeId(id)) return res.status(404).end()
  if (builtin.some(item => item.id === id)) {
    try {
      const bytes = await readFile(path.join(builtinFiles, `${id}.webp`))
      res.set('Content-Type', 'image/webp')
      res.set('X-Content-Type-Options', 'nosniff')
      res.set('Cache-Control', 'public, max-age=86400')
      return res.send(bytes)
    } catch { return res.status(404).end() }
  }
  try {
    const saved = JSON.parse(await readFile(catalogFile, 'utf8'))
    const item = Array.isArray(saved) && saved.find(entry => entry?.id === id && /^[a-f0-9-]+\.(?:png|webp)$/.test(entry.file || ''))
    if (!item || !['image/png', 'image/webp'].includes(item.contentType)) return res.status(404).end()
    const bytes = await readFile(path.join(mediaDirectory, item.file))
    res.set('Content-Type', item.contentType)
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Cache-Control', 'public, max-age=31536000, immutable')
    return res.send(bytes)
  } catch { return res.status(404).end() }
}

export function getBuiltinBadgeCatalog() { return builtin }
