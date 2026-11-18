// Masaüstü uygulamasından gelen sistem sesi (PCM) parçalarını sırayla çalar.
// Küçük bir halka tampon kullanır; gecikme birikirse eski veriyi atlar.
// Kaynak örnekleme hızı ses bağlamınınkinden farklıysa doğrusal ara değerleme ile dönüştürür,
// böylece ses iz yayın başlamadan önce oluşturulabilir (kaynak bilgisi sonradan gelir).
class DuckiePcmPlayer extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.channels = options?.processorOptions?.channels || 2
    this.step = 1
    this.capacityFrames = Math.ceil(sampleRate * 2)
    this.buffer = new Float32Array(this.capacityFrames * this.channels)
    this.readFrame = 0 // kesirli okuma konumu (kare cinsinden)
    this.writeFrame = 0
    this.frames = 0
    this.port.onmessage = event => {
      const data = event.data
      if (data && data.config) {
        const channels = Math.max(1, Math.min(8, data.config.channels | 0))
        if (channels !== this.channels) { this.channels = channels; this.buffer = new Float32Array(this.capacityFrames * channels); this.readFrame = this.writeFrame = this.frames = 0 }
        if (data.config.sampleRate > 0) this.step = data.config.sampleRate / sampleRate
        return
      }
      if (!(data instanceof Float32Array)) return
      const incoming = Math.floor(data.length / this.channels)
      for (let frame = 0; frame < incoming; frame++) {
        const base = this.writeFrame * this.channels
        for (let channel = 0; channel < this.channels; channel++) this.buffer[base + channel] = data[frame * this.channels + channel]
        this.writeFrame = (this.writeFrame + 1) % this.capacityFrames
        if (this.frames < this.capacityFrames) this.frames++
        else this.readFrame = (this.readFrame + 1) % this.capacityFrames
      }
      // Gecikme 100 ms'yi geçerse eski veri atlanır (görüntüyle arasındaki fark büyümesin)
      const limit = Math.floor(sampleRate * this.step * 0.1)
      if (this.frames > limit) {
        const drop = this.frames - limit
        this.readFrame = (this.readFrame + drop) % this.capacityFrames
        this.frames -= drop
      }
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0]
    const length = output[0]?.length || 128
    for (let index = 0; index < length; index++) {
      const whole = Math.floor(this.readFrame)
      const fraction = this.readFrame - whole
      const hasNext = this.frames >= 2
      for (let channel = 0; channel < output.length; channel++) {
        const source = Math.min(channel, this.channels - 1)
        let value = 0
        if (this.frames >= 1) {
          const current = this.buffer[whole * this.channels + source]
          const next = hasNext ? this.buffer[((whole + 1) % this.capacityFrames) * this.channels + source] : current
          value = current + (next - current) * fraction
        }
        output[channel][index] = value
      }
      if (this.frames >= 1) {
        const before = Math.floor(this.readFrame)
        this.readFrame = (this.readFrame + this.step) % this.capacityFrames
        const advanced = (Math.floor(this.readFrame) - before + this.capacityFrames) % this.capacityFrames
        this.frames = Math.max(0, this.frames - advanced)
      }
    }
    return true
  }
}

registerProcessor('duckie-pcm-player', DuckiePcmPlayer)
