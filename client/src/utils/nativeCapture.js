import { isDesktopRuntime } from './isDesktopRuntime'
import pcmPlayerWorkletUrl from './pcmPlayerWorklet.js?url&no-inline'

// Masaüstü uygulamasında ekran paylaşımı Duckie'nin kendi yakalayıcısıyla yapılır
// (Rust: src-tauri/src/wgc_capture.rs, Windows Graphics Capture). Gelen JPEG kareler çözülüp
// MediaStreamTrackGenerator ile doğrudan video karesi olarak WebRTC'ye verilir; kareler seçilen
// FPS'te sabit aralıkla yazılır (ekran durağanken son kare tekrarlanır), böylece kodlayıcı hep aynı
// kare hızını ve çözünürlüğü görür. Generator olmayan ortamda eski canvas yoluna düşülür.
export function nativeCaptureAvailable() {
  return Boolean(isDesktopRuntime() && typeof window !== 'undefined' && window.__TAURI_INTERNALS__)
}

async function core() { return import('@tauri-apps/api/core') }

export async function listCaptureSources({ thumbnails = true } = {}) {
  const { invoke } = await core()
  return invoke('list_capture_sources', { withThumbnails: thumbnails })
}

const toBuffer = data => {
  if (data instanceof ArrayBuffer) return data
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  if (Array.isArray(data)) return Uint8Array.from(data).buffer
  return null
}

// Yakalama sırasında kullanıcıya gösterilecek uyarılar (ör. sistem sesi ayrılamadı)
const warn = message => window.dispatchEvent(new CustomEvent('duckie:capture-warning', { detail: { message } }))

// Kare başlığı: "DK" + 2 boş bayt + sıra numarası (u32 LE). Eski yakalayıcı başlıksız JPEG gönderir.
function splitFrame(buffer) {
  const bytes = new Uint8Array(buffer)
  if (bytes.length > 8 && bytes[0] === 0x44 && bytes[1] === 0x4b) return { seq: new DataView(buffer).getUint32(4, true), jpeg: bytes.subarray(8) }
  return { seq: null, jpeg: bytes }
}

// Sabit kare hızlı video izi: yeni kare geldikçe en yenisi tutulur, zamanlayıcı her 1/fps saniyede
// bir kare yazar. Kodlayıcı düzensiz kare almaz; takılma ve bulanıklaşma azalır.
function createPacedTrack(fps) {
  if (typeof window.MediaStreamTrackGenerator !== 'function' || typeof window.VideoFrame !== 'function') return null
  const generator = new window.MediaStreamTrackGenerator({ kind: 'video' })
  const writer = generator.writable.getWriter()
  const interval = 1000 / fps
  let latest = null, closed = false, busy = false, timer = 0
  let nextAt = performance.now()
  const tick = () => {
    if (closed) return
    nextAt += interval
    const now = performance.now()
    if (nextAt < now - interval * 3) nextAt = now // uzun duraksamadan sonra kareleri yığma
    timer = setTimeout(tick, Math.max(0, nextAt - performance.now()))
    if (!latest || busy) return
    busy = true
    let frame
    try { frame = new VideoFrame(latest, { timestamp: Math.round(now * 1000) }) } catch { busy = false; return }
    writer.write(frame).catch(() => { try { frame.close() } catch {} }).finally(() => { busy = false })
  }
  timer = setTimeout(tick, interval)
  return {
    track: generator,
    push(bitmap) { if (closed) { bitmap.close(); return } try { latest?.close() } catch {} latest = bitmap },
    close() { if (closed) return; closed = true; clearTimeout(timer); try { latest?.close() } catch {} latest = null; writer.close().catch(() => {}) },
  }
}

export async function startNativeCapture({ sourceId, fps = 30, height = 1080, audio = false }) {
  const { invoke, Channel } = await core()
  const canvas = document.createElement('canvas')
  // Kanvas baştan hedef boyutta açılır; küçük başlarsa kodlayıcı düşük çözünürlükte kilitlenip bulanık gönderir
  canvas.height = Math.max(360, Number(height) || 1080); canvas.width = Math.round(canvas.height * 16 / 9)
  const context = canvas.getContext('2d', { alpha: false, desynchronized: true })
  const paced = createPacedTrack(fps)
  const stream = paced ? new MediaStream([paced.track]) : canvas.captureStream(fps)
  const videoTrack = stream.getVideoTracks()[0]
  // Çözünürlük asla düşürülmesin (bkz. voiceEngine.js bindScreenStream)
  try { videoTrack.contentHint = 'detail' } catch {}
  let finished = false
  let decoding = 0
  let newestSeq = -1
  let firstFrame
  const firstFrameReady = new Promise(resolve => { firstFrame = resolve })

  const finish = () => {
    if (finished) return
    finished = true
    invoke('stop_screen_capture').catch(() => {})
    audioContext?.close().catch(() => {})
    paced?.close()
    for (const track of stream.getTracks()) {
      originalStop.get(track)?.()
      // Motor "ended" olayını dinleyerek yayını kapatır
      track.dispatchEvent(new Event('ended'))
    }
  }

  const onFrame = new Channel()
  onFrame.onmessage = async data => {
    if (finished) return
    const buffer = toBuffer(data)
    if (!buffer || buffer.byteLength === 0) { finish(); return }
    const { seq, jpeg } = splitFrame(buffer)
    // Kareler birden çok iş parçacığında kodlanır; sıradan eski kalanlar atılır. En çok 3 kare aynı anda çözülür.
    if (seq !== null && seq <= newestSeq) return
    if (decoding >= 3) return
    decoding += 1
    try {
      const bitmap = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }))
      if (finished || (seq !== null && seq <= newestSeq)) { bitmap.close(); return }
      if (seq !== null) newestSeq = seq
      if (paced) paced.push(bitmap)
      else {
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) { canvas.width = bitmap.width; canvas.height = bitmap.height }
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
      }
      lastFrameAt = Date.now()
      firstFrame()
    } catch {} finally { decoding -= 1 }
  }

  // Sistem sesi: Rust önce {sampleRate, channels} bilgisini, sonra PCM parçalarını gönderir.
  // Ses izi yayın başlamadan ÖNCE oluşturulur; aksi halde yayın, ses izi henüz yokken
  // başlar ve izleyicilere sistem sesi hiç gitmez. Kaynak bilgisi gelince oynatıcı ayarlanır.
  let audioContext = null, player = null
  if (audio) {
    try {
      audioContext = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
      await audioContext.audioWorklet.addModule(pcmPlayerWorkletUrl)
      player = new AudioWorkletNode(audioContext, 'duckie-pcm-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { channels: 2 } })
      const destination = audioContext.createMediaStreamDestination()
      player.connect(destination)
      const audioTrack = destination.stream.getAudioTracks()[0]
      if (audioTrack) { try { audioTrack.contentHint = 'music' } catch {} stream.addTrack(audioTrack) }
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {})
    } catch (error) {
      console.warn('[capture] Sistem sesi başlatılamadı:', error)
      audioContext?.close().catch(() => {}); audioContext = null; player = null
    }
  }
  const onAudio = new Channel()
  onAudio.onmessage = async data => {
    if (finished) return
    if (data && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer) && !Array.isArray(data)) {
      const info = typeof data === 'string' ? JSON.parse(data) : data
      if (info.error) { console.warn('[capture] Sistem sesi alınamadı:', info.error); warn('Sistem sesi, sohbetteki seslerden ayrılamadığı için yayına eklenmedi. Görüntü paylaşılmaya devam ediyor.'); return }
      player?.port.postMessage({ config: { sampleRate: Number(info.sampleRate) || 48000, channels: Number(info.channels) || 2 } })
      if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {})
      return
    }
    const buffer = toBuffer(data)
    if (!buffer || !player) return
    const samples = new Float32Array(buffer)
    player.port.postMessage(samples, [samples.buffer])
  }

  // Yayın durdurulunca yerel yakalamayı da durdur
  const originalStop = new Map()
  const wrapStop = track => {
    const stop = track.stop.bind(track)
    originalStop.set(track, stop)
    track.stop = () => { stop(); if (!finished) { finished = true; invoke('stop_screen_capture').catch(() => {}); audioContext?.close().catch(() => {}); paced?.close() } }
  }
  for (const track of stream.getTracks()) wrapStop(track)
  // Ekran değişmese de saniyede bir kare gönderilir; yoksa izleyenin görüntüsü hiç başlamayabilir
  let lastFrameAt = 0
  const keepAlive = setInterval(() => {
    if (finished) { clearInterval(keepAlive); return }
    if (!paced && Date.now() - lastFrameAt > 900 && canvas.width > 16) { try { context.drawImage(canvas, 0, 0) } catch {} }
  }, 1000)

  await invoke('start_screen_capture', { sourceId, fps, maxHeight: height, audio, onFrame, onAudio })
  // İlk kare gelmeden izi göndermeyelim (karşı tarafta siyah ekran görünmesin)
  await Promise.race([firstFrameReady, new Promise(resolve => setTimeout(resolve, 2500))])
  // Sistem sesi izi hazır olsun diye kısa bir süre bekle
  if (audio) await new Promise(resolve => setTimeout(resolve, 400))
  return stream
}
