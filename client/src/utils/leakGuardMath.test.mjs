// Sızıntı bekçisi benzerlik testi. Çalıştır: node --test client/src/utils/leakGuardMath.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rmsEnvelope, envelopeCorrelation, createLeakDecision, directionalLeakScore, ENVELOPE_BLOCK } from './leakGuardMath.js'

const RATE = 48000, SECONDS = 10
const FPS = RATE / ENVELOPE_BLOCK
const LENGTH = Math.round(6 * FPS)

function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}
// Konuşmaya benzer: 100-300 ms heceler, aralarda 50-400 ms sessizlik, perde 110-220 Hz + gürültü
function voice(seed, gain = 0.3) {
  const r = rng(seed), out = new Float32Array(RATE * SECONDS)
  let i = 0
  while (i < out.length) {
    const on = Math.floor((0.1 + r() * 0.2) * RATE), off = Math.floor((0.05 + r() * 0.35) * RATE)
    const f = 110 + r() * 110, level = gain * (0.5 + r() * 0.5)
    for (let k = 0; k < on && i < out.length; k++, i++) {
      const env = Math.sin(Math.PI * k / on)
      out[i] = level * env * (0.7 * Math.sin(2 * Math.PI * f * i / RATE) + 0.3 * (r() * 2 - 1))
    }
    i += off
  }
  return out
}
// Müzik: 250-500 ms notalar (akor), her 500 ms'de bir vuruş
function music(seed, gain = 0.3) {
  const r = rng(seed), out = new Float32Array(RATE * SECONDS)
  let i = 0
  while (i < out.length) {
    const len = Math.floor((0.25 + r() * 0.25) * RATE), base = 200 + r() * 300
    for (let k = 0; k < len && i < out.length; k++, i++) {
      const decay = Math.exp(-3 * k / len)
      out[i] = gain * decay * (Math.sin(2 * Math.PI * base * i / RATE) + 0.5 * Math.sin(2 * Math.PI * base * 1.25 * i / RATE) + 0.4 * Math.sin(2 * Math.PI * base * 1.5 * i / RATE)) / 2
    }
  }
  for (let beat = 0; beat < out.length; beat += RATE / 2) for (let k = 0; k < 2000 && beat + k < out.length; k++) out[beat + k] += gain * Math.exp(-k / 300) * (r() * 2 - 1)
  return out
}
function noise(seed, gain = 0.1) { const r = rng(seed); return Float32Array.from({ length: RATE * SECONDS }, () => gain * (r() * 2 - 1)) }
function delay(signal, ms, gain = 1) {
  const shift = Math.round(ms / 1000 * RATE), out = new Float32Array(signal.length)
  for (let i = shift; i < signal.length; i++) out[i] = signal[i - shift] * gain
  return out
}
const mix = (...signals) => signals.reduce((acc, s) => acc.map((v, i) => v + s[i]), new Float32Array(signals[0].length))
const score = (ref, cand, maxLagMs) => envelopeCorrelation(rmsEnvelope(ref), rmsEnvelope(cand), LENGTH, 0, Math.ceil(maxLagMs / 1000 * FPS))

test('aynı konuşmanın gecikmeli kopyası yakalanır', () => {
  const v = voice(1)
  for (const ms of [0, 40, 180, 450]) {
    const result = score(v, delay(v, ms, 0.5), 500)
    assert.ok(result.score > 0.9, `${ms} ms: ${result.score}`)
    assert.ok(Math.abs(result.lag / FPS * 1000 - ms) < 40, `gecikme ${result.lag / FPS * 1000} ≠ ${ms}`)
  }
})

test('müziğin altına karışmış gecikmeli konuşma da yakalanır', () => {
  const v = voice(2)
  const result = score(v, mix(music(3, 0.15), delay(v, 120, 0.6)), 500)
  assert.ok(result.score > 0.6, `skor ${result.score}`)
})

test('izleyici tarafı: 1200 ms gecikmeli mikrofon yankısı yakalanır', () => {
  const mic = voice(4)
  const result = score(mic, mix(music(5, 0.1), delay(mic, 1200, 0.4)), 1500)
  assert.ok(result.score > 0.6, `skor ${result.score}`)
})

test('bağımsız gürültü, müzik ve başka bir konuşma yakalanmaz', () => {
  const v = voice(6)
  for (const [name, cand] of [['gürültü', noise(7)], ['müzik', music(8)], ['başka konuşma', voice(9)], ['müzik+başka konuşma', mix(music(10, 0.2), voice(11, 0.2))]]) {
    for (const maxLag of [500, 1500]) {
      const result = score(v, cand, maxLag)
      assert.ok(result.score < 0.6, `${name} (${maxLag} ms): ${result.score}`)
    }
  }
})

test('ters yön (referans yayını geciktirerek tekrarlıyor) yakalanmaz', () => {
  // İzleyicinin hoparlöründen mikrofona dönen yayın sesi: mikrofon yayının gecikmeli kopyası, yayın değil
  const stream = voice(12)
  const result = score(delay(stream, 300, 0.5), stream, 1500)
  assert.ok(result.score < 0.6, `skor ${result.score}`)
})

test('sessiz referans ve sessiz aday benzerlik üretmez', () => {
  const silent = new Float32Array(RATE * SECONDS)
  assert.equal(score(silent, voice(13), 500).score, 0)
  assert.equal(score(voice(14), silent, 500).score, 0)
})

test('karar: art arda iki eşik üstü ve tutarlı gecikme gerekir', () => {
  const decision = createLeakDecision()
  assert.equal(decision.push({ score: 0.9, lag: 5, refActive: 0.5 }), false)
  assert.equal(decision.push({ score: 0.9, lag: 6, refActive: 0.5 }), true)
  decision.reset()
  assert.equal(decision.push({ score: 0.9, lag: 5, refActive: 0.5 }), false)
  assert.equal(decision.push({ score: 0.9, lag: 20, refActive: 0.5 }), false)
  assert.equal(decision.push({ score: 0.5, lag: 20, refActive: 0.5 }), false)
  assert.equal(decision.push({ score: 0.9, lag: 5, refActive: 0.05 }), false)
})

// İzleyici bekçisinin gerçek ayarı: en az 150 ms gecikme, en çok 1500 ms, yönlü skor
const viewerScore = (mic, streamAudio) => directionalLeakScore(rmsEnvelope(mic), rmsEnvelope(streamAudio), LENGTH, Math.floor(0.15 * FPS), Math.ceil(1.5 * FPS))

test('izleyici: hoparlörden mikrofona dönen yayın sesi (yankı) sızıntı sayılmaz', () => {
  // QA benzetimi: yayın sesi 0.2 kazançla 20 ms gecikmeyle mikrofona karışıyor (kulaklıksız izleyici)
  for (const [name, stream] of [['müzik', music(11, 0.3)], ['konuşma', voice(12, 0.3)], ['müzik+konuşma', mix(music(13, 0.2), voice(14, 0.2))]]) {
    const mic = mix(delay(stream, 20, 0.2), noise(15, 0.005))
    const result = viewerScore(mic, stream)
    assert.ok(result.score <= 0.6, `${name}: skor ${result.score} (ters ${result.reverse})`)
  }
})

test('izleyici: gerçek sızıntı (kendi sesi 900 ms gecikmeyle yayında) yönlü skorla da yakalanır', () => {
  const mic = voice(16)
  const result = viewerScore(mic, mix(music(17, 0.1), delay(mic, 900, 0.4)))
  assert.ok(result.score > 0.6, `skor ${result.score} (ters ${result.reverse})`)
})
