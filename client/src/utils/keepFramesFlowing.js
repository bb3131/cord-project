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
  let last = null, lastAt = 0, lastRealAt = 0, closed = false, writing = Promise.resolve(), lastStamp = -1
  // Tüm kareler tek saatten (kaynağın kendi saati) artan damga alır. Eskiden tekrar edilen kareler
  // performance.now ile damgalanıyordu; iki saat farklı olduğu için sonraki gerçek kareler 'geriye giden'
  // damgayla geliyor, WebRTC onları atıyor ve izleyen siyah ekran görüyordu. Artık tekrar karesi son
  // gerçek karenin damgasına geçen süre eklenerek damgalanır; gerçek kareler yeniden sarılmadan geçer.
  const write = (source, timestamp = source.timestamp) => {
    let frame = source
    if (timestamp <= lastStamp || timestamp !== source.timestamp) {
      try { frame = new VideoFrame(source, { timestamp: Math.max(timestamp, lastStamp + 1) }) } catch { try { source.close() } catch {} return writing }
      try { source.close() } catch {}
    }
    lastStamp = frame.timestamp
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
      lastAt = lastRealAt = performance.now()
      write(frame)
    }
    close()
  })()
  const timer = setInterval(() => {
    const now = performance.now()
    if (closed || !last || now - lastAt < 1000) return
    lastAt = now
    try { write(last.clone(), last.timestamp + Math.round((now - lastRealAt) * 1000)) } catch {}
  }, 250)

  // Diğer kod kaynak izle çalışıyormuş gibi davranabilsin: ayar, sonlanma ve durdurma aktarılır
  generator.contentHint = source.contentHint
  generator.getSettings = () => source.getSettings()
  generator.getCapabilities = () => source.getCapabilities?.() || {}
  generator.applyConstraints = constraints => source.applyConstraints(constraints)
  // İzleyici tam kaliteye geçince son kare hemen tekrarlansın (durağan ekranda anahtar kare 1 sn beklemesin)
  generator.duckieRefresh = () => { lastAt = 0 }
  const stopGenerated = generator.stop.bind(generator)
  generator.stop = () => { close(); source.stop(); stopGenerated() }
  source.addEventListener('ended', () => { close(); generator.dispatchEvent(new Event('ended')) }, { once: true })
  return new MediaStream([generator, ...stream.getAudioTracks()])
}
