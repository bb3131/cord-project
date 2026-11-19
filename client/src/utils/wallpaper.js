import { applyTheme, getSavedTheme } from '../store/themes'
import { getAuthUser } from './authSession'

const DATABASE = 'cord-appearance-media'
const STORE = 'wallpapers'
let mediaUrl = null
let mediaElement = null
let activeAccountId = null
let activationVersion = 0
let renderFrame = 0
// Performans modunda duvar kağıdı çizimi durur; mod kapanınca bu fonksiyonla yeniden başlar
let resumePainting = null
window.addEventListener('duckie:performance-mode', event => { if (!event.detail?.active) resumePainting?.() })
let activeQuality = { resolution: 720, fps: 30 }
const RESOLUTIONS = [480, 720, 1080, 1440, 2160]
const FRAME_RATES = [15, 30, 60]

function resolveAccountId(accountId) { return String(accountId || getAuthUser()?.id || 'guest') }
function storageKey(accountId) { return `wallpaper:${resolveAccountId(accountId)}` }
function qualityKey(accountId) { return `cord-wallpaper-quality:${resolveAccountId(accountId)}` }
function unwrapWallpaper(value) {
  if (!value) return null
  if (value.__cordWallpaperRecord) {
    const file = new File([value.blob], value.name, { type: value.type || value.blob.type, lastModified: value.lastModified || Date.now() })
    Object.defineProperty(file, 'wallpaperId', { value: value.id })
    return file
  }
  return value
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transact(mode, action) {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    let result
    request.onsuccess = () => { result = request.result }
    request.onerror = () => reject(request.error)
    transaction.oncomplete = () => { database.close(); resolve(result) }
    transaction.onerror = () => { database.close(); reject(transaction.error) }
    transaction.onabort = () => { database.close(); reject(transaction.error || new Error('IndexedDB transaction aborted.')) }
  })
}

export function loadWallpaper(accountId) {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return transact('readonly', store => store.get(storageKey(accountId))).then(unwrapWallpaper).catch(() => null)
}

async function migrateLegacyWallpaper(accountId, version) {
  if (!accountId || version !== activationVersion || accountId !== activeAccountId) return null
  const database = await openDatabase().catch(() => null)
  if (!database) return null
  return new Promise(resolve => {
    const transaction = database.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    let migrated = null
    const marker = store.get('migration:legacy-wallpaper')
    marker.onsuccess = () => {
      if (marker.result || version !== activationVersion || accountId !== activeAccountId) return
      const legacyRequest = store.get('active')
      legacyRequest.onsuccess = () => {
        if (!legacyRequest.result || version !== activationVersion || accountId !== activeAccountId) return
        const accountRequest = store.get(storageKey(accountId))
        accountRequest.onsuccess = () => {
          if (accountRequest.result) return
          migrated = legacyRequest.result
          store.put(migrated, storageKey(accountId))
          store.put(true, 'migration:legacy-wallpaper')
        }
      }
    }
    transaction.oncomplete = () => { database.close(); resolve(unwrapWallpaper(migrated)) }
    transaction.onerror = () => { database.close(); resolve(null) }
    transaction.onabort = () => { database.close(); resolve(null) }
  })
}

export async function saveWallpaper(file, accountId) {
  if (!file) throw new Error('Bir arka plan dosyası seç.')
  const extension = file.name?.split('.').pop()?.toLowerCase()
  const accepted = /^(video\/(mp4|webm)|image\/(gif|webp))$/.test(file.type) || ['mp4', 'webm', 'gif', 'webp'].includes(extension)
  if (!accepted) {
    throw new Error('MP4, WebM, GIF veya WebP dosyası seç.')
  }
  if (file.size > 5 * 1024 * 1024) throw new Error('Arka plan dosyası en fazla 5 MB olabilir.')
  const record = {
    __cordWallpaperRecord: true,
    id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    blob: file,
    name: file.name || 'Duvar kâğıdı',
    type: file.type || '',
    size: file.size,
    lastModified: file.lastModified || Date.now(),
  }
  await transact('readwrite', store => store.put(record, storageKey(accountId)))
  const savedFile = await loadWallpaper(accountId)
  if (!savedFile || savedFile.wallpaperId !== record.id || savedFile.name !== file.name || savedFile.size !== file.size) {
    throw new Error('Kaydedilen duvar kâğıdı seçtiğin dosyayla eşleşmedi. Yeniden dene.')
  }
  if (resolveAccountId(accountId) === activeAccountId) {
    activationVersion += 1
    applyWallpaper(savedFile, activeQuality)
  }
  return savedFile
}

export async function clearWallpaper(accountId) {
  if (typeof indexedDB !== 'undefined') await transact('readwrite', store => store.delete(storageKey(accountId)))
  if (resolveAccountId(accountId) !== activeAccountId) return
  activationVersion += 1
  removeWallpaperElement()
  const root = document.documentElement
  delete root.dataset.wallpaper
  root.style.background = ''
  applyTheme(getSavedTheme(activeAccountId))
}

export function deactivateWallpaper() {
  activationVersion += 1
  activeAccountId = null
  removeWallpaperElement()
  const root = document.documentElement
  delete root.dataset.wallpaper
  root.style.background = ''
}

export function applyWallpaper(file, quality = activeQuality) {
  if (!file || typeof document === 'undefined') return
  activeQuality = quality
  removeWallpaperElement()
  const root = document.documentElement
  root.dataset.wallpaper = 'true'
  root.style.background = 'transparent'
  applyTheme(getSavedTheme(activeAccountId))
  mediaUrl = URL.createObjectURL(file)
  const extension = file.name?.split('.').pop()?.toLowerCase()
  const video = file.type.startsWith('video/') || ['mp4', 'webm'].includes(extension)
  const source = video ? document.createElement('video') : document.createElement('img')
  source.className = 'cord-wallpaper-source'
  source.setAttribute('aria-hidden', 'true')
  if (video) {
    source.autoplay = true
    source.loop = true
    source.muted = true
    source.playsInline = true
    source.preload = 'auto'
  } else source.alt = ''
  if (video) {
    // Keep the decoder active while the canvas is the visible wallpaper.
    source.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover;opacity:0.001;pointer-events:none;z-index:-1'
  }
  const canvas = document.createElement('canvas')
  canvas.className = 'cord-wallpaper-media'
  canvas.setAttribute('aria-hidden', 'true')
  const layer = document.createElement('div')
  layer.className = 'cord-wallpaper-layer'
  layer.append(source, canvas)
  document.body.prepend(layer)
  mediaElement = layer

  const fps = FRAME_RATES.includes(activeQuality.fps) ? activeQuality.fps : 30
  const height = RESOLUTIONS.includes(activeQuality.resolution) ? activeQuality.resolution : 720
  const context = canvas.getContext('2d', { alpha: false })
  if (context) {
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
  }
  let lastPaint = 0
  const paint = now => {
    if (!mediaElement || !context) return
    if (document.documentElement.dataset.perf === 'on') { if (video) source.pause(); renderFrame = 0; return }
    if (now - lastPaint >= 1000 / fps) {
      const width = Math.max(1, Math.round(height * window.innerWidth / Math.max(1, window.innerHeight)))
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
      const sourceWidth = source.videoWidth || source.naturalWidth
      const sourceHeight = source.videoHeight || source.naturalHeight
      if (sourceWidth && sourceHeight) {
        const sourceRatio = sourceWidth / sourceHeight
        const targetRatio = width / height
        const cropWidth = sourceRatio > targetRatio ? sourceHeight * targetRatio : sourceWidth
        const cropHeight = sourceRatio > targetRatio ? sourceHeight : sourceWidth / targetRatio
        const cropX = (sourceWidth - cropWidth) / 2
        const cropY = (sourceHeight - cropHeight) / 2
        context.drawImage(source, cropX, cropY, cropWidth, cropHeight, 0, 0, width, height)
      }
      lastPaint = now
    }
    if (video && source.paused && !source.ended) source.play().catch(() => {})
    renderFrame = requestAnimationFrame(paint)
  }
  const startPainting = () => {
    if (video) source.play().catch(() => {})
    if (!renderFrame) renderFrame = requestAnimationFrame(paint)
  }
  resumePainting = () => { if (mediaElement === layer) startPainting() }
  if (video) {
    source.addEventListener('loadeddata', startPainting, { once: true })
    source.addEventListener('canplay', startPainting, { once: true })
    source.addEventListener('error', () => { if (mediaElement === layer) console.warn('Wallpaper video could not be decoded:', file.name) }, { once: true })
  } else {
    source.addEventListener('load', startPainting, { once: true })
  }
  source.src = mediaUrl
  if (source.readyState >= 2 || source.complete) startPainting()
}

export async function activateWallpaper(accountId, theme) {
  accountId = resolveAccountId(accountId)
  activeAccountId = accountId
  const version = ++activationVersion
  removeWallpaperElement()
  const root = document.documentElement
  delete root.dataset.wallpaper
  root.style.background = ''
  applyTheme(theme || getSavedTheme(accountId))
  const file = await loadWallpaper(accountId) || await migrateLegacyWallpaper(accountId, version)
  if (version !== activationVersion || accountId !== activeAccountId) return
  activeQuality = getWallpaperQuality(accountId)
  if (file) applyWallpaper(file, activeQuality)
}

export function getWallpaperQuality(accountId) {
  try {
    const saved = JSON.parse(localStorage.getItem(qualityKey(accountId)) || '{}')
    return {
      resolution: RESOLUTIONS.includes(Number(saved.resolution)) ? Number(saved.resolution) : 720,
      fps: FRAME_RATES.includes(Number(saved.fps)) ? Number(saved.fps) : 30,
    }
  } catch { return { resolution: 720, fps: 30 } }
}

export async function setWallpaperQuality(quality, accountId) {
  accountId = resolveAccountId(accountId)
  const next = {
    resolution: RESOLUTIONS.includes(Number(quality.resolution)) ? Number(quality.resolution) : 720,
    fps: FRAME_RATES.includes(Number(quality.fps)) ? Number(quality.fps) : 30,
  }
  localStorage.setItem(qualityKey(accountId), JSON.stringify(next))
  if (accountId !== activeAccountId) return next
  activeQuality = next
  const version = ++activationVersion
  const file = await loadWallpaper(accountId)
  if (file && version === activationVersion && accountId === activeAccountId) applyWallpaper(file, next)
  return next
}

export function inspectWallpaper(file) {
  if (!file) return Promise.resolve(null)
  return new Promise(resolve => {
    const isVideo = file.type?.startsWith('video/') || /\.(mp4|webm)$/i.test(file.name || '')
    const media = document.createElement(isVideo ? 'video' : 'img')
    const url = URL.createObjectURL(file)
    let done = false
    const finish = () => {
      if (done) return
      done = true
      const width = media.videoWidth || media.naturalWidth || 0
      const height = media.videoHeight || media.naturalHeight || 0
      URL.revokeObjectURL(url)
      resolve(width && height ? { width, height, resolution: RESOLUTIONS.filter(value => value <= height).pop() || RESOLUTIONS[0] } : null)
    }
    media.preload = 'metadata'
    media.muted = true
    media.addEventListener(isVideo ? 'loadedmetadata' : 'load', finish, { once: true })
    media.addEventListener('error', finish, { once: true })
    media.src = url
  })
}

function removeWallpaperElement() {
  cancelAnimationFrame(renderFrame)
  renderFrame = 0
  resumePainting = null
  mediaElement?.remove()
  mediaElement = null
  if (mediaUrl) URL.revokeObjectURL(mediaUrl)
  mediaUrl = null
}

