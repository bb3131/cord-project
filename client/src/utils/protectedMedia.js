import { apiUrl } from './api'

// Kozmetik medyasını şifreli alır (server/src/protectedMedia.js) ve çözülmüş Blob döndürür.
// Aynı dosya bir kez indirilir; her gösterim kendi tuvaline çizer.
const cache = new Map()
const ascii = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end))
const looksLikeMedia = bytes => (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') || ascii(bytes, 0, 3) === 'GIF' || (bytes[0] === 0xff && bytes[1] === 0xd8) || (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') || ascii(bytes, 4, 8) === 'ftyp' || (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
// Mağazada onlarca büyük dosya aynı anda istenince bağlantılar kopuyordu: en çok 4 iniş aynı anda
// yapılır, kopan ya da 429/5xx dönen iniş artan beklemeyle 4 kez daha denenir.
const MAX_PARALLEL = 4
let active = 0
const waiting = []
const runQueued = task => new Promise((resolve, reject) => {
  const start = () => { active += 1; task().then(resolve, reject).finally(() => { active -= 1; waiting.shift()?.() }) }
  if (active < MAX_PARALLEL) start(); else waiting.push(start)
})
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function fetchWithRetry(path, key) {
  for (let attempt = 0; ; attempt++) {
    try {
      // ?p=2: CDN'de (Cloudflare) eski, şifresiz ve "immutable" önbelleğe alınmış kopyayı atlar
      const response = await fetch(apiUrl(`${path}?p=2`), { headers: { 'X-Duckie-Key': key }, cache: 'no-store', credentials: 'omit' })
      if (response.ok) return { response, raw: new Uint8Array(await response.arrayBuffer()) }
      if (attempt >= 4 || (response.status !== 429 && response.status < 500)) throw Object.assign(new Error('media'), { final: true })
      await pause(Number(response.headers.get('retry-after')) * 1000 || 600 * 2 ** attempt)
    } catch (error) {
      if (error.final || attempt >= 4) throw error
      await pause(600 * 2 ** attempt)
    }
  }
}
export function loadProtectedMedia(path, type) {
  if (!cache.has(path)) {
    const keyBytes = crypto.getRandomValues(new Uint8Array(32))
    const key = Array.from(keyBytes, byte => byte.toString(16).padStart(2, '0')).join('')
    cache.set(path, runQueued(() => fetchWithRetry(path, key)).then(async ({ response, raw }) => {
      // Araya giren bir önbellek yine de düz dosya döndürdüyse onu olduğu gibi kullan
      if (response.headers.get('content-type') !== 'application/octet-stream' && looksLikeMedia(raw)) return new Blob([raw], { type })
      const bytes = raw.slice()
      for (let index = 0; index < bytes.length; index++) bytes[index] ^= keyBytes[index & 31]
      return new Blob([looksLikeMedia(bytes) || !looksLikeMedia(raw) ? bytes : raw], { type })
    }).catch(error => { cache.delete(path); throw error }))
  }
  return cache.get(path)
}

const typeOf = path => ({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', webm: 'video/webm', mp4: 'video/mp4' })[String(path).split('.').pop().toLowerCase()] || ''

// Medyayı <canvas> üzerine çizer; sayfada <img>/<video> ya da dosya adresi bulunmaz.
// Animasyonlu görseller (GIF, WebP, APNG) ImageDecoder ile kare kare, videolar DOM'a eklenmeyen
// bir video öğesinden çizilir. Her ikisi de sürekli döngüde oynar.
// Tuvale çizim başarısız olursa (çözücü hatası, desteklenmeyen biçim) ya da 4 sn içinde hiç
// kare çizilmezse onFallback(blob) çağrılır; çağıran medyayı normal öğeyle gösterir.
export function drawProtectedMedia(canvas, path, mediaType, onFallback = () => {}) {
  const type = mediaType || typeOf(path)
  let stopped = false, cleanup = () => {}
  const context = canvas.getContext('2d')
  let drawn = false, media = null, fellBack = false
  const size = (width, height) => { drawn = true; if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height } }
  const fallBack = reason => {
    if (stopped || fellBack || !media) return
    fellBack = true
    console.warn('[cosmetic] Tuvale çizilemedi, normal gösterime geçildi:', path, reason)
    cleanup()
    onFallback(media)
  }
  let watchdog = 0
  loadProtectedMedia(path, type).then(async blob => {
    if (stopped) return
    media = blob
    // Dosya indikten sonra 4 sn içinde kare çizilmezse normal gösterime geç
    watchdog = setTimeout(() => { if (!drawn) fallBack('kare çizilmedi') }, 4000)
    if (type.startsWith('video/')) {
      const url = URL.createObjectURL(blob)
      const video = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: url })
      let frame = 0
      // requestVideoFrameCallback yalnızca yeni kare gelince çağrılır; video durunca döngü de durur
      const rvfc = typeof video.requestVideoFrameCallback === 'function'
      const schedule = () => { frame = rvfc ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw) }
      const draw = () => {
        if (stopped) return
        if (video.videoWidth) { size(video.videoWidth, video.videoHeight); context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(video, 0, 0) }
        schedule()
      }
      // Performans modunda (oyun, yayın, gizli pencere) süs videosu duraklar
      const onPerf = event => { if (event.detail?.active) video.pause(); else video.play().catch(() => {}) }
      window.addEventListener('duckie:performance-mode', onPerf)
      cleanup = () => { window.removeEventListener('duckie:performance-mode', onPerf); if (rvfc) video.cancelVideoFrameCallback(frame); else cancelAnimationFrame(frame); video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url) }
      await video.play().catch(() => {})
      draw()
      if (document.documentElement.dataset.perf === 'on') video.pause()
      return
    }
    if (typeof window.ImageDecoder === 'function' && type.startsWith('image/') && await window.ImageDecoder.isTypeSupported(type).catch(() => false)) {
      const decoder = new window.ImageDecoder({ data: await blob.arrayBuffer(), type })
      await decoder.tracks.ready
      const count = decoder.tracks.selectedTrack?.frameCount || 0
      if (!count) throw new Error('çözücü kare bulamadı')
      let index = 0, timer = 0
      cleanup = () => { clearTimeout(timer); decoder.close() }
      const next = async () => {
        if (stopped) return
        try {
          const { image } = await decoder.decode({ frameIndex: index })
          if (stopped) { image.close(); return }
          size(image.displayWidth, image.displayHeight)
          context.clearRect(0, 0, canvas.width, canvas.height)
          context.drawImage(image, 0, 0)
          const delay = Math.max(20, (image.duration || 100000) / 1000)
          image.close()
          index = (index + 1) % count
          if (count > 1) timer = setTimeout(next, delay)
        } catch (error) { fallBack(error) }
      }
      next()
      return
    }
    const bitmap = await createImageBitmap(blob)
    if (stopped) return bitmap.close()
    size(bitmap.width, bitmap.height)
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
  }).catch(error => { if (media) fallBack(error); else console.warn('[cosmetic] Medya indirilemedi:', path, error) })
  return () => { stopped = true; clearTimeout(watchdog); cleanup() }
}
