import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dataDirectory, dataFile } from './dataStorage.js'
import { replaceFileAtomically } from './filePersistence.js'
import { sendProtectedMedia } from './protectedMedia.js'

const catalogPath = dataFile('nameplates.json')
const mediaDirectory = path.join(dataDirectory, 'nameplates')
const builtIn = [
  { id: 'turkey-flag', name: 'Türk Bayrağı', label: 'TÜRKİYE' },
  { id: 'duckie-germany-flag', name: 'Almanya Bayrağı', label: 'ALMANYA', videoUrl: '/nameplates/duckie/germany-flag.mp4' },
  { id: 'duckie-canada-flag', name: 'Kanada Bayrağı', label: 'KANADA', videoUrl: '/nameplates/duckie/canada-flag.mp4' },
  { id: 'duckie-cyprus-flag', name: 'Kıbrıs Bayrağı', label: 'KIBRIS', videoUrl: '/nameplates/duckie/cyprus-flag.mp4' },
  { id: 'duckie-turkey-flag', name: 'Türkiye Bayrağı', label: 'TÜRKİYE', videoUrl: '/nameplates/duckie/turkey-flag.mp4' },
  { id: 'aurora-plate', name: 'Aurora', label: 'AURORA' },
  { id: 'neon-plate', name: 'Neon Devre', label: 'NEON' },
  { id: 'royal-plate', name: 'Kraliyet', label: 'ROYAL' },
  { id: 'void-plate', name: 'Boşluk', label: 'VOID' },
  { id: 'ember-plate', name: 'Kor', label: 'EMBER' },
  { id: 'ice-plate', name: 'Buzul', label: 'GLACIER' },
  { id: 'gold-plate', name: 'Altın Seri', label: 'ELITE' },
]
let custom = []
try { custom = JSON.parse(await readFile(catalogPath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
// Yerleşik plakalar koddadır; yönetim panelinden yapılan ad değişikliği ve kaldırma ayrı dosyada tutulur
const builtInStatePath = dataFile('nameplates-builtin.json')
let builtInState = { removed: [], edits: {} }
try { builtInState = { removed: [], edits: {}, ...JSON.parse(await readFile(builtInStatePath, 'utf8')) } } catch (error) { if (error.code !== 'ENOENT') throw error }
let queue = Promise.resolve()
const visibleBuiltIn = () => builtIn.filter(item => !builtInState.removed.includes(item.id)).map(item => ({ ...item, ...builtInState.edits[item.id], builtIn: true }))
const allNameplates = () => [...visibleBuiltIn(), ...custom]
const persist = () => {
  queue = queue.catch(() => {}).then(async () => {
    await replaceFileAtomically(catalogPath, JSON.stringify(custom, null, 2), 'utf8')
    await replaceFileAtomically(builtInStatePath, JSON.stringify(builtInState, null, 2), 'utf8')
  })
  return queue
}
const safeColor = value => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : ''
// Medyanın plakada görünen kısmı: odak noktası (yüzde) ve yakınlaştırma
const clampNumber = (value, min, max, fallback) => { const number = Number(value); return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number * 100) / 100)) : fallback }
const framing = body => ({ focusX: clampNumber(body?.focusX, 0, 100, 50), focusY: clampNumber(body?.focusY, 0, 100, 50), zoom: clampNumber(body?.zoom, 0.5, 4, 1) })
const safeId = value => /^[a-z0-9][a-z0-9-]{2,47}$/.test(String(value || ''))

export function listNameplates(_req, res) {
  res.set('Cache-Control', 'no-store').json({ nameplates: allNameplates() })
}

// İsim plakası medyası: video veya görsel (alan adı geriye uyum için videoUrl kalır)
const MEDIA_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const SIGNATURES = {
  mp4: buffer => buffer.subarray(4, 8).toString('ascii') === 'ftyp',
  webm: buffer => buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  png: buffer => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: buffer => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  gif: buffer => buffer.subarray(0, 3).toString('ascii') === 'GIF',
  webp: buffer => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP',
}
export const NAMEPLATE_UPLOAD_TYPES = Object.keys(MEDIA_TYPES)
export async function uploadNameplateVideo(req, res) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
  const extension = MEDIA_TYPES[type] || ''
  if (!extension || !Buffer.isBuffer(req.body) || req.body.length < 12 || req.body.length > 25 * 1024 * 1024) {
    return res.status(400).json({ message: 'Görsel (PNG, JPG, GIF, WebP) veya video (MP4, WebM) seç; dosya en fazla 25 MB olabilir.' })
  }
  if (!SIGNATURES[extension](req.body)) return res.status(400).json({ message: 'Dosya içeriği türüyle eşleşmiyor.' })
  const filename = `${randomUUID()}.${extension}`
  await mkdir(mediaDirectory, { recursive: true })
  await writeFile(path.join(mediaDirectory, filename), req.body, { flag: 'wx' })
  res.status(201).json({ videoUrl: `/api/nameplates/media/${filename}` })
}

export async function createNameplate(req, res) {
  const name = String(req.body?.name || '').trim().slice(0, 32)
  const label = String(req.body?.label || '').trim().slice(0, 20)
  const startColor = safeColor(req.body?.startColor)
  const endColor = safeColor(req.body?.endColor)
  const videoUrl = String(req.body?.videoUrl || '')
  const videoName = path.basename(videoUrl)
  if (name.length < 2 || label.length < 2 || !startColor || !endColor || !/^\/api\/nameplates\/media\/[a-f0-9-]{36}\.(mp4|webm|png|jpg|gif|webp)$/.test(videoUrl) || !safeId(`custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)) {
    return res.status(400).json({ message: 'İsim, etiket, renkler veya video bilgisi geçersiz.' })
  }
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
  if (!safeId(id) || [...builtIn, ...custom].some(item => item.id === id)) return res.status(409).json({ message: 'Bu isimde bir plaka zaten var.' })
  const item = { id, name, label, startColor, endColor, videoUrl: `/api/nameplates/media/${videoName}`, ...framing(req.body), createdAt: Date.now() }
  custom = [...custom, item]
  queue = queue.catch(() => {}).then(() => replaceFileAtomically(catalogPath, JSON.stringify(custom, null, 2), 'utf8'))
  await queue
  res.status(201).json({ nameplate: item, nameplates: allNameplates() })
}

export async function serveNameplateVideo(req, res) {
  const filename = String(req.params.filename || '')
  if (!/^[a-f0-9-]{36}\.(mp4|webm|png|jpg|gif|webp)$/.test(filename)) return res.status(404).end()
  try {
    const content = await readFile(path.join(mediaDirectory, filename))
    sendProtectedMedia(req, res, content)
  } catch { res.status(404).end() }
}

export async function updateNameplate(req, res) {
  const id = String(req.params.id || '')
  const patch = {}
  if (req.body?.name !== undefined) patch.name = String(req.body.name).trim().slice(0, 32)
  if (req.body?.label !== undefined) patch.label = String(req.body.label).trim().slice(0, 20)
  if (req.body?.startColor !== undefined) patch.startColor = safeColor(req.body.startColor)
  if (req.body?.endColor !== undefined) patch.endColor = safeColor(req.body.endColor)
  if (['focusX', 'focusY', 'zoom'].some(key => req.body?.[key] !== undefined)) Object.assign(patch, framing(req.body))
  if ((patch.name !== undefined && patch.name.length < 2) || (patch.label !== undefined && patch.label.length < 2) || patch.startColor === '' || patch.endColor === '') return res.status(400).json({ message: 'Ad ve etiket en az 2 karakter, renkler #rrggbb olmalı.' })
  const own = custom.find(item => item.id === id)
  if (own) custom = custom.map(item => item === own ? { ...item, ...patch } : item)
  else if (builtIn.some(item => item.id === id) && !builtInState.removed.includes(id)) builtInState = { ...builtInState, edits: { ...builtInState.edits, [id]: { ...builtInState.edits[id], ...patch } } }
  else return res.status(404).json({ message: 'Plaka bulunamadı.' })
  await persist()
  res.json({ nameplates: allNameplates() })
}

export async function deleteNameplate(req, res) {
  const id = String(req.params.id || '')
  const own = custom.find(item => item.id === id)
  if (own) {
    custom = custom.filter(item => item !== own)
    void unlink(path.join(mediaDirectory, path.basename(own.videoUrl || ''))).catch(() => {})
  } else if (builtIn.some(item => item.id === id) && !builtInState.removed.includes(id)) builtInState = { ...builtInState, removed: [...builtInState.removed, id] }
  else return res.status(404).json({ message: 'Plaka bulunamadı.' })
  await persist()
  res.json({ nameplates: allNameplates() })
}
