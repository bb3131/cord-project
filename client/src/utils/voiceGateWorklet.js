// Duckie ses kapısı: yalnızca mikrofonun hemen önünde konuşan kişinin sesini geçirir.
//
// Üç denetim birlikte çalışır:
//  1. Konuşma bandı: ses enerjisinin çoğu 90–3500 Hz'te olmalı. Klavye ve fare tıkırtıları
//     geniş bantlıdır ve yüksek frekansta yoğundur; konuşma sayılmaz.
//  2. Süreklilik: kapı ancak ~35 ms boyunca kesintisiz konuşma algılanınca açılır. Tıkırtılar
//     bundan kısadır. Konuşmanın başı kesilmesin diye ses 35 ms geciktirilir (ileriye bakış).
//  3. Yakınlık: kullanıcının kendi konuşma seviyesi öğrenilir; bundan çok daha kısık sesler
//     (masadaki telefonda oynayan video, odadaki başka biri) kapıyı açmaz.
// Gürültü tabanı sürekli ölçülür; açılıp kapanırken kazanç yumuşak değiştiği için tıkırtı oluşmaz.
function biquad(type, frequency, q) {
  const w = 2 * Math.PI * frequency / sampleRate
  const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q)
  const a0 = 1 + alpha
  const b = type === 'high' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
  return { b0: b[0] / a0, b1: b[1] / a0, b2: b[2] / a0, a1: -2 * cos / a0, a2: (1 - alpha) / a0, x1: 0, x2: 0, y1: 0, y2: 0 }
}
function run(filter, x) {
  const y = filter.b0 * x + filter.b1 * filter.x1 + filter.b2 * filter.x2 - filter.a1 * filter.y1 - filter.a2 * filter.y2
  filter.x2 = filter.x1; filter.x1 = x; filter.y2 = filter.y1; filter.y1 = y
  return y
}
const db = power => 10 * Math.log10(power + 1e-12)

class DuckieVoiceGate extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const config = options?.processorOptions || {}
    this.minOpenDb = config.minOpenDb ?? -50
    this.marginDb = config.marginDb ?? 12
    this.holdMs = config.holdMs ?? 380
    this.nearFieldDb = config.nearFieldDb ?? 16
    this.sustainMs = config.sustainMs ?? 35
    this.maxNearDb = config.maxNearDb ?? -42
    this.floorDb = -70
    this.speechDb = -100
    this.gain = 0
    this.holdLeft = 0
    this.sustained = 0
    this.attack = 1 - Math.exp(-1 / (sampleRate * 0.006))
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.08))
    this.bandLow = biquad('high', 90, 0.707)
    this.bandHigh = biquad('low', 3500, 0.707)
    this.highBand = biquad('high', 5000, 0.707)
    // İleriye bakış için gecikme hattı
    this.delay = Math.round(sampleRate * this.sustainMs / 1000)
    this.line = new Float32Array(this.delay + 256)
    this.writeAt = 0
    this.port.onmessage = event => {
      for (const key of ['minOpenDb', 'marginDb', 'nearFieldDb']) if (typeof event.data?.[key] === 'number') this[key] = event.data[key]
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]
    if (!input?.length || !input[0]?.length) return true
    const samples = input[0]
    let total = 0, band = 0, high = 0
    for (let index = 0; index < samples.length; index++) {
      const x = samples[index]
      total += x * x
      const b = run(this.bandHigh, run(this.bandLow, x))
      band += b * b
      const h = run(this.highBand, x)
      high += h * h
    }
    const n = samples.length
    const level = db(total / n)
    const speechBand = band / (total + 1e-12)
    const highShare = high / (total + 1e-12)
    const speechLike = speechBand > 0.5 && highShare < 0.3

    // Gürültü tabanı: sessizlikte hızlı iner, seste çok yavaş yükselir; konuşma sürerken yükselmez.
    if (level < this.floorDb) this.floorDb += (level - this.floorDb) * 0.2
    else if (this.holdLeft === 0) this.floorDb += (level - this.floorDb) * 0.0006

    let threshold = Math.max(this.minOpenDb, this.floorDb + this.marginDb)
    // Kullanıcının konuşma seviyesi öğrenildiyse ondan çok kısık sesler geçmez
    if (this.speechDb > this.minOpenDb + 6) threshold = Math.max(threshold, Math.min(this.speechDb - this.nearFieldDb, this.maxNearDb))

    // Karar, ~10 ms'lik yumuşatılmış seviyeyle verilir; sesli harflerdeki anlık iniş çıkışlar
    // süreklilik sayacını sıfırlamasın
    this.smoothDb = this.smoothDb === undefined ? level : this.smoothDb + (level - this.smoothDb) * 0.3
    const blockMs = n / sampleRate * 1000
    if (this.smoothDb > threshold && speechLike) this.sustained += blockMs
    else this.sustained = Math.max(0, this.sustained - blockMs)

    if (this.sustained >= this.sustainMs || (this.holdLeft > 0 && level > threshold && speechBand > 0.35)) {
      this.holdLeft = this.holdMs / 1000 * sampleRate
      // Konuşma seviyesi: yükselişe hızlı, düşüşe çok yavaş uyar
      // Aşağı yönde yalnızca kullanıcının kendi sesine yakın seviyeler öğrenilir: kısık bir video
      // sürekli çalarken öğrenilen seviyeyi kendine doğru çekip kapıyı açık tutamasın.
      // Yukarı yavaş (tek bağırış/öksürük seviyeyi şişirmesin), aşağı orta hızda uyar;
      // yalnızca kullanıcının sesine yakın seviyeler öğrenilir, kısık video çekemez.
      if (level > this.speechDb) this.speechDb += (level - this.speechDb) * 0.015
      else if (level > this.speechDb - 12) this.speechDb += (level - this.speechDb) * 0.004
    } else this.holdLeft = Math.max(0, this.holdLeft - n)

    const target = this.holdLeft > 0 ? 1 : 0
    const line = this.line, size = line.length
    for (let index = 0; index < n; index++) {
      line[this.writeAt] = samples[index]
      const delayed = line[(this.writeAt - this.delay + size) % size]
      this.writeAt = (this.writeAt + 1) % size
      this.gain += (target - this.gain) * (target > this.gain ? this.attack : this.release)
      const value = delayed * this.gain
      for (let channel = 0; channel < output.length; channel++) output[channel][index] = value
    }
    return true
  }
}

registerProcessor('duckie-voice-gate', DuckieVoiceGate)
