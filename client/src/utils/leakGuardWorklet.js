// Sızıntı bekçisi zarf ölçer: her 1024 örneklik blok için RMS hesaplar, 16 blokta bir ana iş parçacığına yollar.
// Blok sırası bağlamın saatinden (currentFrame) alınır; aynı bağlamdaki tüm izler bu sayede kendiliğinden hizalıdır.
const BLOCK = 1024
const BATCH = 16

class DuckieEnvelope extends AudioWorkletProcessor {
  constructor() {
    super()
    this.sum = 0
    this.samples = 0
    this.block = -1
    this.values = new Float32Array(BATCH)
    this.filled = 0
    this.batchStart = 0
    this.alive = true
    this.port.onmessage = event => { if (event.data === 'stop') this.alive = false }
  }

  process(inputs) {
    if (!this.alive) return false
    // Blok sınırına hizalan (BLOCK, 128'lik işleme dilimlerinin katı)
    if (this.block < 0) {
      if (currentFrame % BLOCK !== 0) return true
      this.block = currentFrame / BLOCK
    }
    const channels = inputs[0] || []
    let sum = 0, count = 0
    for (let c = 0; c < channels.length; c++) {
      const data = channels[c]
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
      count += data.length
    }
    this.sum += count ? sum / channels.length : 0
    this.samples += 128
    if (this.samples < BLOCK) return true
    if (this.filled === 0) this.batchStart = this.block
    this.values[this.filled++] = Math.sqrt(this.sum / this.samples)
    this.sum = 0; this.samples = 0; this.block += 1
    if (this.filled === BATCH) {
      this.port.postMessage({ start: this.batchStart, values: this.values }, [this.values.buffer])
      this.values = new Float32Array(BATCH)
      this.filled = 0
    }
    return true
  }
}

registerProcessor('duckie-envelope', DuckieEnvelope)
