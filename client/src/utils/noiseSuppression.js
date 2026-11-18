import { loadGtcrn, loadRnnoise, GtcrnWorkletNode, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor'
import gtcrnWorkletUrl from '@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url'
import gtcrnWasmUrl from '@sapphi-red/web-noise-suppressor/gtcrn.wasm?url'
import rnnoiseWorkletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'
import rnnoiseWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'
import rnnoiseSimdWasmUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'
import voiceGateWorkletUrl from './voiceGateWorklet.js?url&no-inline'

// Güçlü gürültü engelleme zinciri (mikrofon karşıya gitmeden önce tarayıcıda çalışır):
//   alçak frekans filtresi -> GTCRN (derin öğrenme) -> RNNoise -> yumuşak ses kapısı
// GTCRN müzik, video ve klavye gibi değişken sesleri bastırır; RNNoise kalan
// uğultuyu temizler; ses kapısı konuşma yokken kalan her şeyi susturur.
// Bir halka kurulamazsa zincir onsuz devam eder; hiçbiri kurulamazsa hata fırlatır.
let gtcrnPromise = null
let rnnoisePromise = null

const once = (cacheKey, loader) => {
  if (cacheKey === 'gtcrn') return gtcrnPromise ||= loader().catch(error => { gtcrnPromise = null; throw error })
  return rnnoisePromise ||= loader().catch(error => { rnnoisePromise = null; throw error })
}

export function isNoiseSuppressionSupported() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  return Boolean(AudioContextClass && typeof AudioWorkletNode !== 'undefined' && typeof WebAssembly !== 'undefined')
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function addStage(context, build) {
  try { return await build() } catch (error) {
    console.warn('[voice] Gürültü engelleme halkası atlandı:', error?.message || error)
    return null
  }
}

/**
 * Ham mikrofon akışını gürültü engelleme zincirinden geçirip yeni bir akış döndürür.
 * Dönen izin stop() çağrısı ham mikrofonu ve ses bağlamını da kapatır.
 * Ses bağlamı çalışmaya başlamazsa hata fırlatır; çağıran ham akışla devam etmelidir.
 */
export async function applyRnnoise(rawStream, { strength = 'strong', onFailure = null } = {}) {
  const rawTrack = rawStream?.getAudioTracks?.()[0]
  if (!rawTrack) throw new Error('Mikrofon izi bulunamadı.')
  if (!isNoiseSuppressionSupported()) throw new Error('Bu tarayıcı gelişmiş gürültü azaltmayı desteklemiyor.')
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  const context = new AudioContextClass({ sampleRate: 48000, latencyHint: 'interactive' })
  const nodes = []
  try {
    const source = context.createMediaStreamSource(new MediaStream([rawTrack]))
    const highpass = context.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 90
    highpass.Q.value = 0.7
    nodes.push(highpass)

    const capable = (navigator.hardwareConcurrency || 4) >= 4
    const gtcrn = strength === 'strong' && capable ? await addStage(context, async () => {
      const [wasmBinary] = await Promise.all([once('gtcrn', () => loadGtcrn({ url: gtcrnWasmUrl })), context.audioWorklet.addModule(gtcrnWorkletUrl)])
      return new GtcrnWorkletNode(context, { wasmBinary, maxChannels: 1 })
    }) : null
    const rnnoise = await addStage(context, async () => {
      const [wasmBinary] = await Promise.all([once('rnnoise', () => loadRnnoise({ url: rnnoiseWasmUrl, simdUrl: rnnoiseSimdWasmUrl })), context.audioWorklet.addModule(rnnoiseWorkletUrl)])
      return new RnnoiseWorkletNode(context, { wasmBinary, maxChannels: 1 })
    })
    const gate = await addStage(context, async () => {
      await context.audioWorklet.addModule(voiceGateWorkletUrl)
      return new AudioWorkletNode(context, 'duckie-voice-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: strength === 'strong' ? { minOpenDb: -52, marginDb: 12, holdMs: 420, nearFieldDb: 15, sustainMs: 35, maxNearDb: -42 } : { minOpenDb: -56, marginDb: 9, holdMs: 420, nearFieldDb: 18, sustainMs: 30 } })
    })
    if (!gtcrn && !rnnoise) throw new Error('Gürültü engelleme modeli yüklenemedi.')
    for (const node of [gtcrn, rnnoise, gate]) if (node) nodes.push(node)

    const destination = context.createMediaStreamDestination()
    let previous = source
    let beforeGate = source
    for (const node of nodes) { previous.connect(node); if (node !== gate) beforeGate = node; previous = node }
    previous.connect(destination)

    // Bazı cihazlarda ses bağlamı askıda başlar; o durumda işlenmiş iz sessiz kalır.
    // Kısa süre içinde çalışmaya başlamazsa ham mikrofona dönülsün diye hata fırlatılır.
    if (context.state !== 'running') await Promise.race([context.resume().catch(() => {}), sleep(1200)])
    if (context.state !== 'running') throw new Error('Ses işleme başlatılamadı.')

    const processedTrack = destination.stream.getAudioTracks()[0]
    if (!processedTrack) throw new Error('Gürültü azaltılmış ses izi oluşturulamadı.')
    const stopProcessed = processedTrack.stop.bind(processedTrack)
    let stopped = false
    let monitor = null
    processedTrack.stop = () => {
      if (stopped) return
      stopped = true
      clearInterval(monitor)
      stopProcessed()
      try { source.disconnect() } catch {}
      for (const node of nodes) { try { node.disconnect(); node.destroy?.() } catch {} }
      // Ham mikrofona geçildiyse ham izi kapatma.
      if (!processedTrack.__duckieKeepRaw) rawStream.getTracks().forEach(track => track.stop())
      context.close().catch(() => {})
    }
    // Zincir bozulursa (WASM yüklenemedi, işlemci hatası) karşıya sessizlik gider:
    // bunu yakala ve ham mikrofona dönülmesi için haber ver.
    let failed = false
    const fail = reason => {
      if (failed || stopped) return
      failed = true
      console.warn('[voice] Gürültü engelleme bozuldu:', reason)
      onFailure?.(rawTrack)
    }
    for (const node of nodes) if (node instanceof AudioWorkletNode) node.onprocessorerror = () => fail('işlemci hatası')
    // Bozuk zincir tam sıfır üretir. Ölçüm ses kapısından ÖNCE yapılır: kapı ve modeller
    // gürültüyü bilerek susturur; bu sessizlik arıza sayılırsa gürültü varken ham mikrofona
    // dönülür ve gürültü engelleme hiç çalışmıyormuş gibi olur.
    const rawMeter = context.createAnalyser(), outMeter = context.createAnalyser()
    rawMeter.fftSize = outMeter.fftSize = 1024
    source.connect(rawMeter); beforeGate.connect(outMeter)
    const rawData = new Float32Array(1024), outData = new Float32Array(1024)
    let silentWhileLoud = 0
    monitor = setInterval(() => {
      if (stopped || failed || context.state !== 'running') return
      rawMeter.getFloatTimeDomainData(rawData); outMeter.getFloatTimeDomainData(outData)
      let rawPower = 0, outPeak = 0
      for (let index = 0; index < 1024; index++) { rawPower += rawData[index] * rawData[index]; outPeak = Math.max(outPeak, Math.abs(outData[index])) }
      const rawDb = 10 * Math.log10(rawPower / 1024 + 1e-12)
      if (rawDb > -32) silentWhileLoud = outPeak < 1e-10 ? silentWhileLoud + 1 : 0
      if (silentWhileLoud >= 12) fail('çıkış sessiz')
    }, 250)
    // Ses bağlamı sonradan askıya alınırsa (uyku, cihaz değişimi) yeniden başlat.
    context.addEventListener?.('statechange', () => { if (!stopped && context.state === 'suspended') context.resume().catch(() => {}) })
    rawTrack.addEventListener('ended', () => processedTrack.stop(), { once: true })
    processedTrack.__duckieRawTrack = rawTrack
    processedTrack.__duckieNoiseContext = context
    return new MediaStream([processedTrack])
  } catch (error) {
    for (const node of nodes) { try { node.destroy?.() } catch {} }
    context.close().catch(() => {})
    throw error
  }
}
