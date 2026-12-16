// Sızıntı bekçisi: yayın sesine sesli sohbetin karışıp karışmadığını ses zarfı benzerliğiyle yakalar.
//
// Ses P2P (WebRTC mesh) akar, medya sunucusu yoktur; sunucuda "mix-minus" yapılamaz. Bu yüzden iki uçta da
// ucuz bir denetim çalışır:
//   * Yayıncı: giden yayın sesinin zarfı, yerelde çalınan uzak konuşma seslerinin zarfına 0-500 ms gecikmeyle
//     benziyorsa sistem sesi sohbeti yakalıyor demektir; yayın sesi hemen kapatılır.
//   * İzleyici: alınan yayın sesinin zarfı kendi mikrofonunun zarfına 0-1500 ms gecikmeyle benziyorsa izleyici
//     yayından kendi sesini duyuyor demektir; o yayın sesi yalnızca bu cihazda susturulur.
// Zarf: 1024 örneklik bloklarda RMS (~47 kare/sn), AudioWorklet'te hesaplanır. Karşılaştırma saniyede bir,
// ~6 sn'lik pencerede yapılır. Ölçüm yalnızca yayın açıkken veya izlenirken çalışır.
import envelopeWorkletUrl from './leakGuardWorklet.js?url&no-inline'
import { ENVELOPE_BLOCK, envelopeCorrelation, createLeakDecision, directionalLeakScore } from './leakGuardMath'

const RING = 512 // kare; 6 sn pencere + 1,5 sn gecikme için yeterli (2'nin kuvveti)
// 6 sn: 4 sn'lik pencerede bağımsız konuşmalar ara sıra 0,6'yı aşıyordu (benzetim, leakGuardMath.test.mjs)
const WINDOW_SECONDS = 6
const EVALUATE_MS = 1000

// ---------------- Tarayıcıda çalışan kısım ----------------
const debugEnabled = () => { try { return localStorage.getItem('duckie:debug-audio') === '1' } catch { return false } }
export const leakGuardLog = { last: {}, leaks: [] }

let context = null, contextReady = null, guards = 0, resumeBound = false
const taps = new Map() // track -> tap
const resume = () => { if (context?.state === 'suspended') context.resume().catch(() => {}) }

function ensureContext() {
  if (context && context.state !== 'closed') return contextReady
  context = new AudioContext({ latencyHint: 'playback' })
  contextReady = context.audioWorklet.addModule(envelopeWorkletUrl).then(() => context)
  resume()
  if (!resumeBound) {
    resumeBound = true
    document.addEventListener('pointerdown', resume, { passive: true })
    document.addEventListener('keydown', resume)
  }
  return contextReady
}

function acquireTap(track) {
  let tap = taps.get(track)
  if (tap) { tap.users += 1; return tap }
  tap = { track, users: 1, ring: new Float32Array(RING), latest: -1, first: -1, source: null, node: null }
  taps.set(track, tap)
  contextReady.then(ctx => {
    if (taps.get(track) !== tap || ctx !== context) return
    tap.source = ctx.createMediaStreamSource(new MediaStream([track]))
    tap.node = new AudioWorkletNode(ctx, 'duckie-envelope', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
    tap.node.port.onmessage = ({ data }) => writeTap(tap, data.start, data.values)
    tap.source.connect(tap.node)
    // Çıkış sessizdir; hedefe bağlamak düğümün her tarayıcıda işlenmesini garanti eder
    tap.node.connect(ctx.destination)
  }).catch(error => console.warn('[leak-guard] ölçer kurulamadı:', error?.message || error))
  return tap
}

function writeTap(tap, start, values) {
  if (tap.first < 0) tap.first = start
  // Arada gelmeyen bloklar sıfırlanır (halkadaki eski veri karışmasın)
  for (let b = Math.max(tap.latest + 1, start - RING); b < start; b++) tap.ring[b & (RING - 1)] = 0
  for (let i = 0; i < values.length; i++) tap.ring[(start + i) & (RING - 1)] = values[i]
  tap.latest = Math.max(tap.latest, start + values.length - 1)
}

function releaseTap(tap) {
  tap.users -= 1
  if (tap.users > 0) return
  taps.delete(tap.track)
  try { tap.node?.port.postMessage('stop') } catch {}
  try { tap.source?.disconnect() } catch {}
  try { tap.node?.disconnect() } catch {}
}

// Halkadaki [end-n+1, end] karelerini dışarı kopyala; ölçülmemiş kareler 0
function copyWindow(tap, end, out) {
  const n = out.length
  for (let k = 0; k < n; k++) {
    const b = end - n + 1 + k
    out[k] = b < tap.first || b > tap.latest || b < 0 ? 0 : tap.ring[b & (RING - 1)]
  }
}

// source: izlenen iz (yayın sesi). references(): karşılaştırılacak izler (her değerlendirmede yeniden okunur).
// Sızıntı görülünce onLeak(result) bir kez çağrılır ve bekçi durur.
// requireDirection: yayın sesi referansın gecikmeli kopyası olmalı, tersi (referans yayın sesini izliyor:
// hoparlörden mikrofona yankı) değil. İleri yön skoru ters yönden belirgin yüksek değilse sızıntı sayılmaz.
export function watchLeak({ source, references, minLagMs = 0, maxLagMs, label = 'leak', threshold = 0.6, requireDirection = false, onLeak }) {
  if (!source || typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') return { stop() {} }
  guards += 1
  const debug = debugEnabled()
  if (debug) window.__duckieLeakGuard = leakGuardLog
  let stopped = false, timer = 0
  const ready = ensureContext()
  const sourceTap = acquireTap(source)
  const refTaps = new Map()
  const decision = createLeakDecision({ threshold })
  let frames = 0, length = 0, minLag = 0, maxLag = 0, cand = null, ref = null, sum = null
  ready.then(ctx => {
    if (stopped) return
    const fps = ctx.sampleRate / ENVELOPE_BLOCK
    length = Math.round(WINDOW_SECONDS * fps)
    minLag = Math.floor(minLagMs / 1000 * fps)
    maxLag = Math.ceil(maxLagMs / 1000 * fps)
    frames = Math.min(RING, length + maxLag + 1)
    cand = new Float32Array(frames); ref = new Float32Array(frames); sum = new Float32Array(frames)
    timer = setInterval(evaluate, EVALUATE_MS)
  }).catch(() => {})

  function evaluate() {
    if (stopped) return
    // Referans izlerini güncelle (kişi katıldı/ayrıldı, mikrofon değişti)
    const wanted = new Set((references() || []).filter(track => track && track.readyState === 'live' && track !== source))
    for (const [track, tap] of refTaps) if (!wanted.has(track)) { releaseTap(tap); refTaps.delete(track) }
    for (const track of wanted) if (!refTaps.has(track)) refTaps.set(track, acquireTap(track))
    const end = sourceTap.latest
    if (end < 0 || end - sourceTap.first < frames || !refTaps.size) return
    copyWindow(sourceTap, end, cand)
    sum.fill(0)
    let best = { score: 0, lag: 0, refActive: 0 }
    for (const tap of refTaps.values()) {
      copyWindow(tap, end, ref)
      for (let i = 0; i < frames; i++) sum[i] += ref[i]
      if (refTaps.size === 1) continue
      const result = envelopeCorrelation(ref, cand, length, minLag, maxLag)
      if (result.score > best.score) best = result
    }
    const total = envelopeCorrelation(sum, cand, length, minLag, maxLag)
    if (total.score > best.score) best = total
    if (requireDirection) best = directionalLeakScore(sum, cand, length, minLag, maxLag)
    const fps = frames && context ? context.sampleRate / ENVELOPE_BLOCK : 1
    const entry = { label, score: Math.round(best.score * 1000) / 1000, lagMs: Math.round(best.lag / fps * 1000), refActive: Math.round(best.refActive * 100) / 100, refs: refTaps.size, at: Date.now() }
    leakGuardLog.last[label] = entry
    if (debug) console.info('[duckie:debug-audio]', JSON.stringify(entry))
    if (!decision.push(best)) return
    leakGuardLog.leaks.push(entry)
    stop()
    try { onLeak?.(entry) } catch (error) { console.warn('[leak-guard]', error) }
  }

  function stop() {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    releaseTap(sourceTap)
    for (const tap of refTaps.values()) releaseTap(tap)
    refTaps.clear()
    guards -= 1
    if (guards === 0 && context) {
      const closing = context
      context = null; contextReady = null
      closing.close().catch(() => {})
    }
  }
  return { stop }
}

// Kendi ses yankısını kısma (izleyici). Yayın sesinde izleyicinin kendi sesi lagMs gecikmeyle geri geliyorsa yayın
// sesinin tamamı kapatılmaz: yalnızca mikrofonun lagMs önceki halinde konuşma varken (yankının geleceği anlarda)
// apply(duck) çağrılır, diğer anlarda apply(1). Yayın sesi duyulmaya devam eder, kendi ses duyulmaz.
const SPEECH_RMS = 0.004 // ~-48 dBFS; işlenmiş mikrofonda kapı sessizliği zaten sıfıra indirir
export function duckDelayedVoice({ reference, lagMs, jitterMs = 160, holdMs = 250, duck = 0.06, apply }) {
  if (!reference || typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') return { stop() {} }
  guards += 1
  let stopped = false, timer = 0, current = 1, holdUntil = 0
  const ready = ensureContext()
  const tap = acquireTap(reference)
  ready.then(ctx => {
    if (stopped) return
    const fps = ctx.sampleRate / ENVELOPE_BLOCK
    const lag = Math.round(lagMs / 1000 * fps), jitter = Math.ceil(jitterMs / 1000 * fps)
    timer = setInterval(() => {
      if (tap.latest < 0) return
      let speaking = false
      for (let b = tap.latest - lag - jitter; b <= tap.latest - lag + jitter && !speaking; b++) {
        if (b >= tap.first && b >= 0 && tap.ring[b & (RING - 1)] > SPEECH_RMS) speaking = true
      }
      const now = performance.now()
      if (speaking) holdUntil = now + holdMs
      const next = now < holdUntil ? duck : 1
      if (next !== current) { current = next; try { apply(next) } catch {} }
    }, 20)
  }).catch(() => {})
  return {
    stop() {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      releaseTap(tap)
      if (current !== 1) { try { apply(1) } catch {} }
      guards -= 1
      if (guards === 0 && context) { const closing = context; context = null; contextReady = null; closing.close().catch(() => {}) }
    },
  }
}
