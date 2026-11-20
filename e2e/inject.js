// Duckie e2e: her sayfaya yüklenen enjeksiyon betiği. Uygulama koduna dokunmaz; yalnızca tarayıcı
// API'lerini sarar. window.__E2E_CFG = { tone, rnnoise } addInitScript ile önceden verilir.
(() => {
  if (window.__e2e) return
  const cfg = window.__E2E_CFG || { tone: 440 }
  const FREQS = [300, 600, 900, 1200]
  // surface: sahte yakalamanın displaySurface değeri ('monitor' | 'window'); leak: null | 'false' | 'true'
  // (sızıntı benzetimi: sahte sistem sesi alınan sohbet seslerini her durumda karıştırır, getSettings().restrictOwnAudio bu değeri bildirir)
  // cfg.leak (--leak / --leak-viewer) başlangıçta 'true' değişkenini açar; tam koşudaki --leak-sim değişkenleri çalışırken ayarlar.
  const e2e = window.__e2e = { cfg, pcs: [], remoteTracks: [], displayRequests: [], errors: [], firstFrames: [], watchClicks: [], frameLog: null, surface: 'monitor', leak: cfg.leak ? 'true' : null, captureCount: 0 }

  // RNNoise saf sinüsü gürültü sayıp bastırabilir; ölçümü bozmasın diye varsayılan olarak kapalı.
  try {
    if (!cfg.rnnoise) {
      const current = JSON.parse(localStorage.getItem('cord-voice-processing') || '{}')
      if (current.aiNoiseSuppression !== false) localStorage.setItem('cord-voice-processing', JSON.stringify({ ...current, aiNoiseSuppression: false }))
    }
    if (cfg.quality && cfg.userId) localStorage.setItem(`cord-stream-quality:${cfg.userId}`, JSON.stringify(cfg.quality))
    // Sızıntı bekçisi değerlerini window.__duckieLeakGuard'a ve konsola yazsın
    if (cfg.leak || cfg.leakSim) localStorage.setItem('duckie:debug-audio', '1')
    // --media-e2ee: şifreleme durumu window.__duckieMediaE2ee'den okunur; kare şifreleme kapatılabilir, eski dönüşüm API'si seçilebilir
    if (cfg.mediaE2ee) localStorage.setItem('duckie:debug-e2ee', '1')
    if (cfg.frameOff) localStorage.setItem('duckie:frame-e2ee', 'off'); else localStorage.removeItem('duckie:frame-e2ee')
    if (cfg.legacyTransform) localStorage.setItem('duckie:e2ee-transform', 'legacy'); else localStorage.removeItem('duckie:e2ee-transform')
  } catch {}

  let ctx = null
  const audioCtx = () => {
    if (!ctx) ctx = new AudioContext({ sampleRate: 48000 })
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    return ctx
  }
  e2e.audioCtx = audioCtx
  const toneStream = (freq, extraTracks = []) => {
    const c = audioCtx()
    const osc = c.createOscillator(); osc.frequency.value = freq
    const gain = c.createGain(); gain.gain.value = 0.3
    const dest = c.createMediaStreamDestination()
    osc.connect(gain).connect(dest); osc.start()
    for (const track of extraTracks) {
      try {
        // cfg.leakDelayMs: sızan sesler gecikmeli karışır (yayıncı bekçisinin 500 ms aralığı dışında; izleyici bekçisini sınar)
        const delay = c.createDelay(2); delay.delayTime.value = (cfg.leakDelayMs || 0) / 1000
        c.createMediaStreamSource(new MediaStream([track])).connect(delay).connect(dest)
      } catch (er) { e2e.errors.push('mix:' + er.message) }
    }
    return dest.stream
  }

  // ---- Mikrofon: kullanıcıya özel sinüs, konuşma gibi aç/kapa zarfıyla (çapraz ilinti ve sızıntı bekçisi için imza) ----
  // 100-300 ms "konuşma" (rastgele 0.15-0.3), 50-400 ms "sus". --leak / --leak-viewer'da sus düzeyi 0 (WP2 benzetimi);
  // tam koşuda 0.03: FFT ses matrisi medyanı sessiz aralıklara düşmesin. Kaynak düğüm e2e.micRef'te tutulur;
  // envelopes() aynı AudioContext saatinde hem bu referansı hem alınan izleri kaydeder.
  const micStream = () => {
    const c = audioCtx()
    const osc = c.createOscillator(); osc.frequency.value = cfg.tone
    const gain = c.createGain(); gain.gain.value = 0.2
    const dest = c.createMediaStreamDestination()
    osc.connect(gain).connect(dest); osc.start()
    let seed = cfg.tone
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
    const quiet = cfg.leak ? 0 : 0.03
    const step = on => { gain.gain.setTargetAtTime(on ? 0.15 + rand() * 0.15 : quiet, c.currentTime, 0.01); setTimeout(() => step(!on), on ? 100 + rand() * 200 : 50 + rand() * 350) }
    step(true)
    e2e.micRef = gain
    return dest.stream
  }
  const md = navigator.mediaDevices
  const origGUM = md.getUserMedia.bind(md)
  md.getUserMedia = async constraints => {
    if (constraints?.audio && !constraints?.video) return micStream()
    return origGUM(constraints)
  }

  // ---- Ekran: hareketli tuval + 1200 Hz "sistem sesi" ----
  const pick = (v, fallback) => (typeof v === 'number' ? v : v?.ideal ?? v?.max ?? v?.exact ?? fallback)
  md.getDisplayMedia = async (constraints = {}) => {
    const vc = typeof constraints.video === 'object' ? constraints.video : {}
    let width = pick(vc.width, 1920), height = pick(vc.height, 1080), fps = pick(vc.frameRate, 30)
    const ac = constraints.audio
    e2e.displayRequests.push({ at: performance.now(), width, height, fps, audio: ac ? { ...ac } : ac, systemAudio: constraints.systemAudio })
    const canvas = document.createElement('canvas')
    canvas.width = width; canvas.height = height
    const g = canvas.getContext('2d')
    let frame = 0, stopped = false
    const draw = () => {
      const t = performance.now() / 1000
      g.fillStyle = `hsl(${(t * 40) % 360},60%,30%)`; g.fillRect(0, 0, width, height)
      // ayrıntılı, hareketli içerik: kodlayıcıyı gerçekçi şekilde çalıştırsın
      g.fillStyle = '#fff'; g.font = `${Math.round(height / 40)}px monospace`
      for (let row = 0; row < 12; row++) g.fillText(`frame ${frame} row ${row} ${'#'.repeat((frame + row) % 40)}`, ((frame * 3 + row * 50) % width), (row + 1) * height / 13)
      g.fillStyle = '#ff0'; g.fillRect((frame * 8) % width, height / 2, width / 10, height / 10)
      frame++
    }
    const track = canvas.captureStream().getVideoTracks()[0]
    let next = performance.now()
    const loop = () => {
      if (stopped) return
      draw()
      next += 1000 / fps
      setTimeout(loop, Math.max(0, next - performance.now()))
    }
    loop()
    const surface = e2e.surface
    track.getSettings = () => ({ width, height, frameRate: fps, displaySurface: surface, deviceId: 'e2e-screen' })
    track.getCapabilities = () => ({ width: { min: 1, max: 3840 }, height: { min: 1, max: 2160 }, frameRate: { min: 1, max: 60 } })
    track.applyConstraints = async c => {
      width = pick(c?.width, width); height = pick(c?.height, height); fps = pick(c?.frameRate, fps)
      canvas.width = width; canvas.height = height; next = performance.now()
      e2e.displayRequests.push({ at: performance.now(), applyConstraints: true, width, height, fps })
    }
    const origStop = track.stop.bind(track)
    // Kim durdurdu: beklenmeyen yayın bitişlerinde çağrı yığını rapora girer
    track.stop = () => { stopped = true; (e2e.trackStops ||= []).push({ at: Date.now(), stack: String(new Error().stack).split('\n').slice(2, 9).join(' | ') }); origStop() }
    track.addEventListener('ended', () => (e2e.trackStops ||= []).push({ at: Date.now(), ended: true }))
    const tracks = [track]
    e2e.shareAudioTrack = null
    // Windows Chrome pencere paylaşımında ses vermez; sahte yakalama da vermez.
    if (ac && surface !== 'window') {
      // Gerçek sekme/ekran yakalamasını taklit: restrictOwnAudio istenmediyse sayfanın çaldığı uzak sesler de karışır.
      // Sızıntı benzetiminde (Windows 10 Chrome sistem döngüsü) istense de karışır.
      const restrict = typeof ac === 'object' && ac.restrictOwnAudio === true
      const leak = e2e.leak
      const own = restrict && !leak ? [] : e2e.remoteTracks.filter(r => r.kind === 'audio' && r.track.readyState === 'live').map(r => r.track)
      const audioTrack = toneStream(1200, own).getAudioTracks()[0]
      const reported = leak ? leak === 'true' : restrict
      const baseSettings = audioTrack.getSettings.bind(audioTrack)
      audioTrack.getSettings = () => ({ ...baseSettings(), restrictOwnAudio: reported })
      audioTrack.__e2eShare = true
      tracks.push(audioTrack)
      e2e.shareAudioTrack = audioTrack
    }
    e2e.captureCount++
    return new MediaStream(tracks)
  }

  // ---- RTCPeerConnection kaydı ----
  const Native = window.RTCPeerConnection
  class Wrapped extends Native {
    constructor(...args) {
      super(...args)
      this.__e2eIndex = e2e.pcs.length
      this.__e2eCreated = performance.now()
      e2e.pcs.push(this)
      this.addEventListener('track', ev => {
        const rec = { pc: this.__e2eIndex, mid: ev.transceiver?.mid, kind: ev.track.kind, trackId: ev.track.id, streamIds: ev.streams.map(s => s.id), at: performance.now(), track: ev.track, transceiver: ev.transceiver }
        e2e.remoteTracks.push(rec)
        if (ev.track.kind === 'audio') attachAnalyser(ev.track)
      })
    }
  }
  window.RTCPeerConnection = Wrapped

  // Sinyal isteğinden hangi bağlantının hangi kullanıcıya ait olduğunu çıkar.
  const origFetch = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    try {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      if (body?.targetId && body.description?.sdp) {
        queueMicrotask(() => { for (const pc of e2e.pcs) if (pc.localDescription?.sdp === body.description.sdp) pc.__e2ePeer = String(body.targetId) })
        setTimeout(() => { for (const pc of e2e.pcs) if (pc.localDescription?.sdp === body.description.sdp) pc.__e2ePeer = String(body.targetId) }, 50)
      }
      // Ortadaki adam benzetimi: sinyal aktarımında bu kişiye giden SDP'nin DTLS parmak izi değiştirilir (imza aynı kalır)
      if (e2e.tamperTo && String(body?.targetId) === e2e.tamperTo && body.description?.sdp) {
        const sdp = body.description.sdp.replace(/(a=fingerprint:\S+ )([0-9A-F]{2})/gi, (_, prefix, hex) => prefix + (hex.toUpperCase() === '00' ? '11' : '00'))
        init = { ...init, body: JSON.stringify({ ...body, description: { ...body.description, sdp } }) }
        e2e.tampered = (e2e.tampered || 0) + 1
      }
    } catch {}
    return origFetch(input, init)
  }

  // ---- Ses analizi ----
  const analysers = new Map()
  function attachAnalyser(track) {
    if (analysers.has(track.id)) return analysers.get(track.id)
    const c = audioCtx()
    const src = c.createMediaStreamSource(new MediaStream([track]))
    const an = c.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0.5
    src.connect(an)
    const entry = { an, src, track }
    analysers.set(track.id, entry)
    return entry
  }
  const binDb = (data, sampleRate, freq, fftSize) => {
    const bin = freq / (sampleRate / fftSize)
    let best = -Infinity
    for (let i = Math.floor(bin) - 2; i <= Math.ceil(bin) + 2; i++) if (data[i] > best) best = data[i]
    return best
  }
  async function measure(track, ms = 2000) {
    const { an } = attachAnalyser(track)
    const c = audioCtx()
    const data = new Float32Array(an.frequencyBinCount)
    const samples = Object.fromEntries(FREQS.map(f => [f, []]))
    const floor = []
    const end = performance.now() + ms
    while (performance.now() < end) {
      an.getFloatFrequencyData(data)
      for (const f of FREQS) samples[f].push(binDb(data, c.sampleRate, f, an.fftSize))
      // gürültü tabanı: 2000-4000 Hz arası medyan
      const lo = Math.floor(2000 / (c.sampleRate / an.fftSize)), hi = Math.floor(4000 / (c.sampleRate / an.fftSize))
      const slice = Array.from(data.slice(lo, hi)).sort((a, b) => a - b)
      floor.push(slice[slice.length >> 1])
      await new Promise(r => setTimeout(r, 100))
    }
    const median = arr => { const s = arr.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : -200 }
    return { tones: Object.fromEntries(FREQS.map(f => [f, Math.round(median(samples[f]) * 10) / 10])), floor: Math.round(median(floor) * 10) / 10, muted: track.muted, readyState: track.readyState }
  }

  // Alınan ses izleri: mid sırası ile mikrofon / yayın sesi ayrımı (uygulamanın firstAudioTransceiver mantığıyla aynı).
  e2e.audioReport = async (ms = 2000) => {
    const out = []
    for (const pc of e2e.pcs) {
      if (pc.connectionState === 'closed') continue
      const audios = pc.getTransceivers().filter(t => t.receiver?.track?.kind === 'audio' && t.direction !== 'stopped')
      const hasVideo = pc.getTransceivers().some(t => t.receiver?.track?.kind === 'video' && t.currentDirection && t.currentDirection.includes('recv'))
      const jobs = audios.map(async (t, i) => ({ pc: pc.__e2eIndex, peer: pc.__e2ePeer || null, mid: t.mid, role: i === 0 ? 'mic' : 'share', direction: t.currentDirection, ...(await measure(t.receiver.track, ms)) }))
      for (const r of await Promise.all(jobs)) out.push({ ...r, pcHasVideo: hasVideo })
    }
    return out
  }
  // Giden ses izleri (gönderici tarafı): mikrofon mu, yayın sesi mi?
  e2e.outgoingAudioReport = async (ms = 2000) => {
    const out = []
    for (const pc of e2e.pcs) {
      if (pc.connectionState === 'closed') continue
      const senders = pc.getTransceivers().filter(t => t.sender?.track?.kind === 'audio')
      for (const t of senders) out.push({ pc: pc.__e2eIndex, peer: pc.__e2ePeer || null, mid: t.mid, role: t.sender.track.__e2eShare ? 'share' : 'mic', ...(await measure(t.sender.track, ms)) })
    }
    return out
  }

  // ---- Genlik zarfı kaydı (çapraz ilinti için) ----
  // Kendi mikrofon referansı ve tüm alınan ses izleri tek ChannelMerger + ScriptProcessor ile aynı örnekte
  // kaydedilir; her 10 ms'lik çerçevede (Hann) FREQS frekanslarındaki genlik Goertzel ile çıkarılır.
  // İlinti Node tarafında hesaplanır (tarayıcılar arası referans da gerekebildiği için).
  e2e.envelopes = async (ms = 8000) => {
    const c = audioCtx()
    const sources = [{ id: 'ref', node: e2e.micRef }]
    for (const pc of e2e.pcs) {
      if (pc.connectionState === 'closed') continue
      const audios = pc.getTransceivers().filter(t => t.receiver?.track?.kind === 'audio' && t.direction !== 'stopped')
      audios.forEach((t, i) => sources.push({ id: `${pc.__e2eIndex}:${t.mid}`, peer: pc.__e2ePeer || null, role: i === 0 ? 'mic' : 'share', node: c.createMediaStreamSource(new MediaStream([t.receiver.track])) }))
    }
    const live = sources.filter(s => s.node)
    const merger = c.createChannelMerger(live.length)
    live.forEach((s, i) => s.node.connect(merger, 0, i))
    const proc = c.createScriptProcessor(4096, live.length, 1)
    const sink = c.createGain(); sink.gain.value = 0
    merger.connect(proc); proc.connect(sink).connect(c.destination)
    const N = Math.round(c.sampleRate / 100)
    const hann = Float32Array.from({ length: N }, (_, n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (N - 1)))
    const coef = FREQS.map(f => 2 * Math.cos(2 * Math.PI * f / c.sampleRate))
    const env = live.map(() => FREQS.map(() => []))
    const carry = live.map(() => new Float32Array(0))
    let startEpochMs = null
    await new Promise(resolve => {
      const end = performance.now() + ms
      proc.onaudioprocess = ev => {
        // shortcut: başlangıç zamanı ~±50 ms belirsiz; tarayıcılar arası hizalama yalnızca kaba, gecikme penceresi bunu kapsar
        if (startEpochMs == null) startEpochMs = Date.now() - ev.inputBuffer.duration * 1000
        live.forEach((s, ch) => {
          const input = ev.inputBuffer.getChannelData(ch)
          const buf = new Float32Array(carry[ch].length + input.length); buf.set(carry[ch]); buf.set(input, carry[ch].length)
          let off = 0
          for (; off + N <= buf.length; off += N) {
            FREQS.forEach((_, k) => {
              let s1 = 0, s2 = 0
              for (let n = 0; n < N; n++) { const s0 = buf[off + n] * hann[n] + coef[k] * s1 - s2; s2 = s1; s1 = s0 }
              env[ch][k].push(Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coef[k] * s1 * s2)) / N)
            })
          }
          carry[ch] = buf.slice(off)
        })
        if (performance.now() >= end) resolve()
      }
    })
    proc.onaudioprocess = null
    proc.disconnect(); merger.disconnect()
    live.forEach(s => { if (s.id !== 'ref') s.node.disconnect(); else s.node.disconnect(merger) })
    return { startEpochMs, frameMs: 10, tone: cfg.tone, tracks: live.map((s, ch) => ({ id: s.id, peer: s.peer, role: s.role || 'ref', env: Object.fromEntries(FREQS.map((f, k) => [f, env[ch][k].map(v => Math.round(v * 1e6) / 1e6)])) })) }
  }

  // ---- İstatistik ----
  e2e.stats = async () => {
    const out = []
    for (const pc of e2e.pcs) {
      if (pc.connectionState === 'closed') continue
      const report = await pc.getStats()
      const rows = []
      report.forEach(s => {
        if (s.type === 'outbound-rtp' && s.kind === 'video') rows.push({ type: s.type, id: s.id, frameWidth: s.frameWidth, frameHeight: s.frameHeight, framesPerSecond: s.framesPerSecond, framesEncoded: s.framesEncoded, framesSent: s.framesSent, bytesSent: s.bytesSent, timestamp: s.timestamp, qualityLimitationReason: s.qualityLimitationReason, qualityLimitationDurations: s.qualityLimitationDurations, encoderImplementation: s.encoderImplementation, powerEfficientEncoder: s.powerEfficientEncoder, targetBitrate: s.targetBitrate, nackCount: s.nackCount, pliCount: s.pliCount, firCount: s.firCount, mediaSourceId: s.mediaSourceId, codecId: s.codecId, retransmittedBytesSent: s.retransmittedBytesSent })
        if (s.type === 'inbound-rtp' && s.kind === 'video') rows.push({ type: s.type, id: s.id, frameWidth: s.frameWidth, frameHeight: s.frameHeight, framesPerSecond: s.framesPerSecond, framesDecoded: s.framesDecoded, framesReceived: s.framesReceived, framesDropped: s.framesDropped, freezeCount: s.freezeCount, totalFreezesDuration: s.totalFreezesDuration, pauseCount: s.pauseCount, totalPausesDuration: s.totalPausesDuration, jitter: s.jitter, packetsLost: s.packetsLost, packetsReceived: s.packetsReceived, bytesReceived: s.bytesReceived, timestamp: s.timestamp, decoderImplementation: s.decoderImplementation, jitterBufferDelay: s.jitterBufferDelay, jitterBufferEmittedCount: s.jitterBufferEmittedCount, keyFramesDecoded: s.keyFramesDecoded, codecId: s.codecId, trackIdentifier: s.trackIdentifier })
        if (s.type === 'media-source' && s.kind === 'video') rows.push({ type: s.type, id: s.id, width: s.width, height: s.height, framesPerSecond: s.framesPerSecond, frames: s.frames })
        if (s.type === 'codec') rows.push({ type: s.type, id: s.id, mimeType: s.mimeType })
        if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') rows.push({ type: s.type, availableOutgoingBitrate: s.availableOutgoingBitrate, currentRoundTripTime: s.currentRoundTripTime })
      })
      out.push({ pc: pc.__e2eIndex, peer: pc.__e2ePeer || null, state: pc.connectionState, rows })
    }
    return out
  }
  e2e.connectedPeers = () => e2e.pcs.filter(pc => pc.connectionState === 'connected').map(pc => pc.__e2ePeer || '?')
  e2e.senderParams = () => e2e.pcs.filter(pc => pc.connectionState !== 'closed').map(pc => ({ pc: pc.__e2eIndex, peer: pc.__e2ePeer || null, video: pc.getTransceivers().filter(t => t.sender?.track?.kind === 'video' || t.receiver?.track?.kind === 'video').map(t => { const p = t.sender.getParameters(); return { mid: t.mid, hasTrack: !!t.sender.track, contentHint: t.sender.track?.contentHint, degradationPreference: p.degradationPreference, encodings: (p.encodings || []).map(e => ({ maxBitrate: e.maxBitrate, maxFramerate: e.maxFramerate, scaleResolutionDownBy: e.scaleResolutionDownBy, priority: e.priority })) } }) }))

  // İzleyici arayüzü ile RTP durumunu karşılaştırmak için
  e2e.videoDiag = () => ({
    loadingText: /Yayın bağlantısı kuruluyor/.test(document.body.innerText),
    watchButton: [...document.querySelectorAll('button')].some(b => /Yayını İzle/.test(b.textContent || '')),
    stopWatchButton: [...document.querySelectorAll('button')].some(b => /Yayından Çık/.test(b.textContent || '')),
    videoElements: [...document.querySelectorAll('video')].map(v => ({ tracks: v.srcObject?.getVideoTracks?.().map(t => ({ id: t.id.slice(0, 8), remote: remoteVideoIds().has(t.id), readyState: t.readyState, muted: t.muted })) || [], w: v.videoWidth, h: v.videoHeight })),
    remoteVideo: e2e.remoteTracks.filter(r => r.kind === 'video').map(r => ({ pc: r.pc, pcState: e2e.pcs[r.pc]?.connectionState, id: r.trackId.slice(0, 8), readyState: r.track.readyState, muted: r.track.muted, dir: r.transceiver?.currentDirection })),
    pcs: e2e.pcs.map(pc => ({ i: pc.__e2eIndex, peer: pc.__e2ePeer, state: pc.connectionState })),
  })

  // Ses motorunun kendi durumu (yalnızca Vite geliştirme sunucusunda; modül aynı URL'den paylaşılır)
  e2e.engineDiag = async () => {
    try {
      const m = await import('/src/components/Voice/voiceEngine.js')
      const s = m.getVoiceSnapshot()
      return {
        members: s.members.map(x => ({ id: x.id, streaming: !!x.voice?.streaming, streamId: x.voice?.streamId?.slice?.(0, 8) })),
        videoStreams: [...s.videoStreams].map(([id, st]) => ({ id, streamId: st.id.slice(0, 8), active: st.active, tracks: st.getVideoTracks().map(t => ({ id: t.id.slice(0, 8), readyState: t.readyState, muted: t.muted })) })),
        remoteTrackStreams: e2e.remoteTracks.filter(r => r.kind === 'video').map(r => ({ id: r.trackId.slice(0, 8), streamIds: r.streamIds.map(x => x.slice(0, 8)) })),
      }
    } catch (er) { return { error: er.message } }
  }

  // ---- İlk kare ve kareler arası süre ----
  const remoteVideoIds = () => new Set(e2e.remoteTracks.filter(r => r.kind === 'video').map(r => r.trackId))
  const watchedVideo = () => [...document.querySelectorAll('video')].find(v => v.srcObject?.getVideoTracks?.().some(t => remoteVideoIds().has(t.id)))
  document.addEventListener('click', ev => {
    const btn = ev.target?.closest?.('button')
    if (btn && /Yayını İzle/.test(btn.textContent || '')) e2e.watchClicks.push(performance.now())
  }, true)
  let seen = new WeakSet()
  // Her "Yayını İzle" tıklamasında yeniden say: uygulama aynı <video> öğesini yeniden kullanırsa da ilk kare ölçülsün
  document.addEventListener('click', ev => { if (/Yayını İzle/.test(ev.target?.closest?.('button')?.textContent || '')) seen = new WeakSet() }, true)
  setInterval(() => {
    const v = watchedVideo()
    if (!v || seen.has(v) || !v.requestVideoFrameCallback) return
    seen.add(v)
    const attachedAt = performance.now()
    v.requestVideoFrameCallback((now, meta) => e2e.firstFrames.push({ attachedAt, firstFrameAt: performance.now(), width: meta.width, height: meta.height, lastClick: e2e.watchClicks[e2e.watchClicks.length - 1] ?? null }))
  }, 10)
  e2e.startFrameLog = (ownElement = false) => {
    let v = watchedVideo()
    if (!v && ownElement) {
      // Uygulama arayüzü videoyu göstermiyorsa: alınan izi testin kendi <video> öğesine bağla (RTP/çözücü donmasını yine ölçer)
      const live = e2e.remoteTracks.filter(r => r.kind === 'video' && r.track.readyState === 'live' && e2e.pcs[r.pc]?.__e2ePeer === cfg.streamerId).pop()
      if (!live) return false
      v = document.createElement('video'); v.muted = true; v.autoplay = true; v.playsInline = true
      v.style.cssText = 'position:fixed;right:0;bottom:0;width:320px;height:180px;z-index:99999'
      v.srcObject = new MediaStream([live.track]); document.body.append(v); v.play().catch(() => {})
      v.__e2eOwn = true
    }
    if (!v) return false
    const log = e2e.frameLog = { start: performance.now(), last: null, intervals: [], presented: null, presentedStart: null, video: v }
    const cb = (now, meta) => {
      if (e2e.frameLog !== log) return
      if (log.last != null) log.intervals.push(now - log.last)
      log.last = now
      log.presentedStart ??= meta.presentedFrames
      log.presented = meta.presentedFrames
      log.width = meta.width; log.height = meta.height
      v.requestVideoFrameCallback(cb)
    }
    v.requestVideoFrameCallback(cb)
    return true
  }
  e2e.stopFrameLog = () => {
    const log = e2e.frameLog
    e2e.frameLog = null
    if (!log) return null
    const iv = log.intervals.slice().sort((a, b) => a - b)
    const q = p => iv.length ? Math.round(iv[Math.min(iv.length - 1, Math.floor(p * iv.length))] * 10) / 10 : null
    if (log.video.__e2eOwn) log.video.remove()
    return { ownTestElement: !!log.video.__e2eOwn, durationMs: Math.round(performance.now() - log.start), callbacks: iv.length + 1, presentedFrames: log.presented != null ? log.presented - log.presentedStart : null, mean: iv.length ? Math.round(iv.reduce((a, b) => a + b, 0) / iv.length * 10) / 10 : null, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1), over100ms: iv.filter(x => x > 100).length, over250ms: iv.filter(x => x > 250).length, over1000ms: iv.filter(x => x > 1000).length, width: log.width, height: log.height }
  }
})()
