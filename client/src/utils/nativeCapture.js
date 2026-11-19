import { isDesktopRuntime } from './isDesktopRuntime'
import pcmPlayerWorkletUrl from './pcmPlayerWorklet.js?url&no-inline'

// Masaüstü uygulamasında ekran paylaşımı Duckie'nin kendi yakalayıcısıyla yapılır
// (Rust: src-tauri/src/wgc_capture.rs, Windows Graphics Capture).
// Asıl yol: Rust kareyi GPU'da ölçekleyip NV12'ye çevirir ve WebView2 paylaşılan belleğine yazar; burada
// 'sharedbufferreceived' olayında tek kopyayla VideoFrame yapılıp MediaStreamTrackGenerator'a yazılır.
// JPEG çözme, canvas ve ek kopya yoktur. Eski WebView2 çalışma zamanında Rust JPEG kanalına düşer.
// Kareler geldikleri anda yazılır (Rust seçilen FPS'te gönderir); ekran 1 sn'den uzun durağansa son kare
// tekrarlanır ki yeni izleyici anahtar kare alabilsin.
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

// Rust NV12'yi BT.709 sınırlı aralıkta üretir (wgc_capture.rs Converter)
const NV12_COLOR = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false }

// Video izi: her gerçek kare bir kez yazılır; ekran durağansa saniyede bir son kare tekrarlanır.
// Tüm zaman damgaları tek saatten (performance.now, mikro saniye) ve artan sırada verilir; karışık saat
// izleyicide siyah ekrana yol açmıştı. Generator yoksa canvas.captureStream yedeği kullanılır.
function createFrameSink(fps, height) {
  let lastStamp = 0, last = null, lastAt = 0, pending = 0, closed = false, hostBase = null, drops = 0
  const stamp = micros => { lastStamp = Math.max(Math.round(micros), lastStamp + 1); return lastStamp }
  let track, emit
  if (typeof window.MediaStreamTrackGenerator === 'function' && typeof window.VideoFrame === 'function') {
    track = new window.MediaStreamTrackGenerator({ kind: 'video' })
    const writer = track.writable.getWriter()
    emit = frame => {
      // Kodlayıcı yetişemiyorsa kuyruk biriktirme, kareyi at (gecikme artmasın)
      if (pending >= 2) { drops += 1; frame.close(); return }
      pending += 1
      writer.write(frame).catch(() => { try { frame.close() } catch {} }).finally(() => { pending -= 1 })
    }
    track.__close = () => writer.close().catch(() => {})
  } else {
    const canvas = document.createElement('canvas')
    canvas.height = Math.max(360, Number(height) || 1080); canvas.width = Math.round(canvas.height * 16 / 9)
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true })
    track = canvas.captureStream(fps).getVideoTracks()[0]
    emit = frame => {
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) { canvas.width = frame.displayWidth; canvas.height = frame.displayHeight }
      try { context.drawImage(frame, 0, 0) } catch {}
      frame.close()
    }
  }
  const timer = setInterval(() => {
    const now = performance.now()
    if (closed || !last || now - lastAt < 1000) return
    lastAt = now
    try { emit(new VideoFrame(last, { timestamp: stamp(now * 1000) })) } catch {}
  }, 250)
  return {
    track,
    // Rust'ın kare zamanını (yakalama başından beri µs) performance.now saatine bir kez hizalar
    hostStamp(micros) { if (hostBase === null) hostBase = performance.now() * 1000 - micros; return stamp(hostBase + micros) },
    nowStamp() { return stamp(performance.now() * 1000) },
    push(frame) {
      if (closed) { frame.close(); return }
      try { last?.close() } catch {}
      // clone piksel kopyalamaz, yalnızca tekrar için tutulan tutamaçtır
      last = frame.clone(); lastAt = performance.now()
      emit(frame)
    },
    // Kodlayıcı yetişemediği için atılan kareler (otomatik kalite ayarı için)
    drops: () => drops,
    // Yeni izleyici / tam kaliteye geçiş: son kare hemen tekrarlansın ki anahtar kare beklemeden gelsin
    refresh() { lastAt = 0 },
    close() { if (closed) return; closed = true; clearInterval(timer); try { last?.close() } catch {} last = null; track.__close?.() },
  }
}

// Aynı anda tek yakalama vardır; yayın kaynağı değişince eski dinleyiciler yeni kareleri ve durdurmayı ellemesin
let activeCapture = 0

export async function startNativeCapture({ sourceId, fps = 30, height = 1080, audio = false }) {
  const { invoke, Channel } = await core()
  const token = ++activeCapture
  const isActive = () => activeCapture === token
  const sink = createFrameSink(fps, height)
  const stream = new MediaStream([sink.track])
  const videoTrack = sink.track
  try { videoTrack.contentHint = 'detail' } catch {}
  let finished = false
  let decoding = 0
  let newestSeq = -1
  // Otomatik kalite ayarı için: arayüze ulaşan kareler ve Rust'ın meşguliyet yüzünden attığı kareler (toplam)
  let delivered = 0, nativeDrops = 0, blankWarned = false
  let firstFrame
  const firstFrameReady = new Promise(resolve => { firstFrame = resolve })
  const webview = window.chrome?.webview

  // Yalnızca bu yakalama etkinse Rust'ı durdur (kaynak değiştirilirken yeni yakalamayı kesme)
  const stopNative = () => {
    if (isActive()) { activeCapture += 1; invoke('stop_screen_capture').catch(() => {}) }
    webview?.removeEventListener?.('sharedbufferreceived', onShared)
    audioContext?.close().catch(() => {})
    sink.close()
  }
  const finish = () => {
    if (finished) return
    finished = true
    stopNative()
    for (const track of stream.getTracks()) {
      originalStop.get(track)?.()
      // Motor "ended" olayını dinleyerek yayını kapatır
      track.dispatchEvent(new Event('ended'))
    }
  }

  // Asıl yol: paylaşılan bellekteki NV12 kare. Kopyalandıktan hemen sonra bayrak sıfırlanır ve tampon
  // bırakılır; Rust aynı tamponu sonraki kare için yeniden kullanır.
  function onShared(event) {
    const info = event.additionalData
    if (!info?.duckie || !isActive()) return
    const buffer = event.getBuffer()
    try {
      if (!finished) {
        sink.push(new VideoFrame(buffer, { format: 'NV12', codedWidth: info.width, codedHeight: info.height, timestamp: sink.hostStamp(info.timestamp), colorSpace: NV12_COLOR }))
        firstFrame()
        delivered += 1
        nativeDrops = Number(info.drops) || 0
        // Tarayıcı / oynatıcı penceresinin ortası ~3 sn siyah: içerik kopya korumalı olabilir (aşılmaya çalışılmaz)
        if (info.blank && !blankWarned) {
          blankWarned = true
          warn('Paylaştığın pencerede oynatılan dizi veya film kopya korumalı olabilir. Bu tür içerik yakalanamıyor, izleyenler video alanını siyah görüyor. Yayının geri kalanı görünmeye devam ediyor.')
        }
      }
    } catch (error) {
      console.warn('[capture] Kare alınamadı:', error)
    } finally {
      try { new Uint32Array(buffer, info.flag, 1)[0] = 0 } catch {}
      try { webview.releaseBuffer(buffer) } catch {}
    }
  }
  webview?.addEventListener?.('sharedbufferreceived', onShared)

  // Yedek yol (eski çalışma zamanı): JPEG kareler. Boş mesaj = pencere kapandı.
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
      let frame
      try { frame = new VideoFrame(bitmap, { timestamp: sink.nowStamp() }) } finally { bitmap.close() }
      sink.push(frame)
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
    track.stop = () => { stop(); if (!finished) { finished = true; stopNative() } }
  }
  for (const track of stream.getTracks()) wrapStop(track)
  videoTrack.duckieCaptureStats = () => ({ delivered, nativeDrops, sinkDrops: sink.drops() })
  videoTrack.duckieRefresh = () => sink.refresh()
  // İşlemci zorlanınca motor yakalamayı hafifletir (voiceEngine.js adaptCaptureToCpu); seçilen kaliteyi aşmaz
  videoTrack.duckieSetCaptureLimits = ({ fps: limitFps = 0, height: limitHeight = 0 } = {}) => {
    if (isActive() && !finished) invoke('set_screen_capture_limits', { fps: limitFps, maxHeight: limitHeight }).catch(() => {})
  }

  try {
    await invoke('start_screen_capture', { sourceId, fps, maxHeight: height, audio, onFrame, onAudio })
  } catch (error) {
    finished = true; stopNative()
    throw error
  }
  // İlk kare gelmeden izi göndermeyelim (karşı tarafta siyah ekran görünmesin)
  await Promise.race([firstFrameReady, new Promise(resolve => setTimeout(resolve, 2500))])
  // Sistem sesi izi hazır olsun diye kısa bir süre bekle
  if (audio) await new Promise(resolve => setTimeout(resolve, 400))
  return stream
}
