// Tarayıcı ekran paylaşımı ekran değişmediğinde yeni kare üretmez. Yeni izleyicinin çözücüsü
// ilk anahtar kareyi alamaz ve "Yayın bağlantısı kuruluyor" ekranında kalır. Bu sarmalayıcı
// gelen kareleri aynen iletir; 1 saniye yeni kare gelmezse son kareyi yeniden gönderir.
// Masaüstü uygulamasındaki karşılığı nativeCapture.js'teki tutma çizimidir.
// MediaStreamTrackProcessor olmayan tarayıcılarda (Firefox, Safari) akış olduğu gibi döner.
export function keepFramesFlowing(stream) {
  const source = stream?.getVideoTracks?.()[0]
  if (!source || typeof window.MediaStreamTrackProcessor !== 'function' || typeof window.MediaStreamTrackGenerator !== 'function') return stream
  let reader, writer, generator
  try {
    reader = new window.MediaStreamTrackProcessor({ track: source }).readable.getReader()
    generator = new window.MediaStreamTrackGenerator({ kind: 'video' })
    writer = generator.writable.getWriter()
  } catch { return stream }
  let last = null, lastAt = 0, closed = false, writing = Promise.resolve(), lastStamp = 0
  // Her kare tek bir saatten (performance.now) artan zaman damgası alır. Eskiden kaynak kareler kendi
  // damgasıyla, tekrar edilen kareler performance.now ile yazılıyordu; iki saat farklı olduğu için
  // sonraki gerçek kareler 'geriye giden' damgayla geliyor, WebRTC onları atıyor ve izleyen siyah
  // ekran görüyordu (yayıncının kendi önizlemesi ise damgaya bakmadığı için çalışıyordu).
  const stamp = () => { lastStamp = Math.max(Math.round(performance.now() * 1000), lastStamp + 1); return lastStamp }
  const write = source => {
    let frame
    try { frame = new VideoFrame(source, { timestamp: stamp() }) } catch { try { source.close() } catch {} return writing }
    try { source.close() } catch {}
    writing = writing.then(() => writer.write(frame)).catch(() => { try { frame.close() } catch {} })
    return writing
  }
  const close = () => {
    if (closed) return
    closed = true
    clearInterval(timer)
    try { last?.close() } catch {}
    last = null
    reader.cancel().catch(() => {})
    writer.close().catch(() => {})
  }
  ;(async () => {
    while (!closed) {
      const { value: frame, done } = await reader.read().catch(() => ({ done: true }))
      if (done) break
      try { last?.close() } catch {}
      last = frame.clone()
      lastAt = performance.now()
      write(frame)
    }
    close()
  })()
  const timer = setInterval(() => {
    if (closed || !last || performance.now() - lastAt < 1000) return
    lastAt = performance.now()
    try { write(last.clone()) } catch {}
  }, 250)

  // Diğer kod kaynak izle çalışıyormuş gibi davranabilsin: ayar, sonlanma ve durdurma aktarılır
  generator.contentHint = source.contentHint
  generator.getSettings = () => source.getSettings()
  generator.getCapabilities = () => source.getCapabilities?.() || {}
  generator.applyConstraints = constraints => source.applyConstraints(constraints)
  const stopGenerated = generator.stop.bind(generator)
  generator.stop = () => { close(); source.stop(); stopGenerated() }
  source.addEventListener('ended', () => { close(); generator.dispatchEvent(new Event('ended')) }, { once: true })
  return new MediaStream([generator, ...stream.getAudioTracks()])
}
