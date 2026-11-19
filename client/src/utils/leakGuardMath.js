// Sızıntı bekçisinin saf hesapları (tarayıcı API'si yok; Node testleri: leakGuardMath.test.mjs)
export const ENVELOPE_BLOCK = 1024
// Zarf değerleri bu sınırın altındaysa sessizlik sayılır (yaklaşık -60 dBFS)
export const SILENCE_RMS = 0.001

// Ses örneklerinden blok RMS zarfı (worklet ile aynı hesap; testler için)
export function rmsEnvelope(samples, block = ENVELOPE_BLOCK) {
  const out = new Float32Array(Math.floor(samples.length / block))
  for (let b = 0; b < out.length; b++) {
    let sum = 0
    for (let i = b * block; i < (b + 1) * block; i++) sum += samples[i] * samples[i]
    out[b] = Math.sqrt(sum / block)
  }
  return out
}

// Zarf benzerliği. ref: referans (konuşma), cand: aday (yayın sesi). İki dizi aynı uzunlukta ve aynı zamana
// hizalı (son eleman en yeni). cand'in son `length` karesi, ref'in L kare öncesiyle karşılaştırılır
// (L = minLag..maxLag; yani yayın sesi referansın gecikmeli kopyası mı?). Doğrusal RMS zarfları üzerinde
// Pearson benzerliği: ses düzeyinden bağımsızdır. Log ve birinci fark denendi; blok kaymasına ve müzik
// altındaki konuşmaya karşı daha zayıf çıktı (bkz. leakGuardMath.test.mjs).
// Dönen: { score: -1..1, lag: kare, refActive: referansta konuşma oranı 0..1 }
export function envelopeCorrelation(ref, cand, length, minLag, maxLag) {
  const n = Math.min(ref.length, cand.length)
  maxLag = Math.min(maxLag, n - length)
  if (length < 8 || maxLag < minLag) return { score: 0, lag: 0, refActive: 0 }
  let best = -2, bestLag = minLag, refActive = 0
  const cStart = n - length
  // Aday penceresi gecikmeden bağımsızdır: ortalama ve varyans bir kez
  let cMean = 0
  for (let i = cStart; i < n; i++) cMean += cand[i]
  cMean /= length
  let cVar = 0
  for (let i = cStart; i < n; i++) { const d = cand[i] - cMean; cVar += d * d }
  for (let lag = minLag; lag <= maxLag; lag++) {
    let rMean = 0, active = 0
    for (let i = cStart; i < n; i++) { rMean += ref[i - lag]; if (ref[i - lag] > SILENCE_RMS) active += 1 }
    rMean /= length
    let rVar = 0, cov = 0
    for (let i = cStart; i < n; i++) {
      const r = ref[i - lag] - rMean
      rVar += r * r
      cov += r * (cand[i] - cMean)
    }
    const score = rVar > 1e-12 && cVar > 1e-12 ? cov / Math.sqrt(rVar * cVar) : 0
    if (score > best) { best = score; bestLag = lag; refActive = active / length }
  }
  return { score: best < -1 ? 0 : best, lag: bestLag, refActive }
}

// Karar: eşik üstü benzerlik art arda `hits` değerlendirmede ve tutarlı gecikmeyle görülürse sızıntı.
export function createLeakDecision({ threshold = 0.6, hits = 2, minActive = 0.15, lagTolerance = 3 } = {}) {
  let streak = 0, lastLag = null
  return {
    push(result) {
      const hit = result.score > threshold && result.refActive >= minActive
      if (!hit) { streak = 0; lastLag = null; return false }
      streak = lastLag === null || Math.abs(result.lag - lastLag) <= lagTolerance ? streak + 1 : 1
      lastLag = result.lag
      return streak >= hits
    },
    reset() { streak = 0; lastLag = null },
  }
}

// Yönlü skor (izleyici bekçisi): yayın sesi referansın gecikmeli kopyası olmalı. Referans yayın sesini izliyorsa
// (izleyicinin hoparlöründen mikrofonuna dönen yankı) ters yön skoru yüksek çıkar; ileri yön ondan en az
// `margin` kadar yüksek değilse skor ters yönün altına çekilir ve sızıntı sayılmaz.
export function directionalLeakScore(ref, cand, length, minLag, maxLag, margin = 0.1) {
  const forward = envelopeCorrelation(ref, cand, length, minLag, maxLag)
  const reverse = envelopeCorrelation(cand, ref, length, 0, maxLag)
  if (forward.score - reverse.score >= margin) return { ...forward, reverse: reverse.score }
  return { ...forward, score: Math.min(forward.score, reverse.score), reverse: reverse.score }
}
