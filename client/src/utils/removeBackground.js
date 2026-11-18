// Yüklenen dekorasyon/efekt görselinin düz renkli arka planını kaldırır.
// Durağan PNG/WebP: köşelerden başlayıp arka plan rengine benzeyen bitişik pikselleri şeffaf yapar.
// GIF/video (animasyonlu, kare kare işlenemez): koyu arka planda "screen", açıkta "multiply" karışımı döner.
const loadFrame = file => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file)
  const done = element => { const width = element.naturalWidth || element.videoWidth; const height = element.naturalHeight || element.videoHeight; resolve({ element, width, height, release: () => URL.revokeObjectURL(url) }) }
  if (file.type.startsWith('video/')) {
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url })
    video.onloadeddata = () => done(video)
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Video okunamadı.')) }
  } else {
    const image = new Image()
    image.onload = () => done(image)
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Görsel okunamadı.')) }
    image.src = url
  }
})

// Animasyonlu PNG (APNG) ve WebP tuvalde tek kareye düşer; bunlara karışım modu uygulanır
async function isAnimated(file) {
  if (typeof window.ImageDecoder !== 'function') return false
  try {
    const decoder = new window.ImageDecoder({ data: await file.arrayBuffer(), type: file.type })
    await decoder.tracks.ready
    await decoder.completed
    const frames = decoder.tracks.selectedTrack?.frameCount || 1
    decoder.close()
    return frames > 1
  } catch { return false }
}

const cornerColor = (data, width, height) => {
  const points = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]
  const colors = points.map(([x, y]) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]] })
  return colors.reduce((sum, color) => sum.map((value, index) => value + color[index] / 4), [0, 0, 0, 0])
}

export async function removeBackground(file) {
  const frame = await loadFrame(file)
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: frame.width, height: frame.height })
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(frame.element, 0, 0)
    const pixels = context.getImageData(0, 0, frame.width, frame.height)
    const { data, width, height } = pixels
    const [r, g, b, a] = cornerColor(data, width, height)
    if (a < 16) return { file } // zaten şeffaf
    const animated = file.type !== 'image/png' && file.type !== 'image/webp' || await isAnimated(file)
    if (animated) {
      const light = 0.299 * r + 0.587 * g + 0.114 * b
      return { file, blend: light < 70 ? 'screen' : light > 200 ? 'multiply' : undefined }
    }
    const tolerance = 48, feather = 40
    const distance = i => Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b))
    const seen = new Uint8Array(width * height)
    const stack = []
    for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x)
    for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1)
    while (stack.length) {
      const p = stack.pop()
      if (seen[p]) continue
      seen[p] = 1
      const d = distance(p * 4)
      if (d > tolerance + feather) continue
      // kenarda yumuşak geçiş: tam arka plan şeffaf, sınırdakiler yarı saydam
      data[p * 4 + 3] = d <= tolerance ? 0 : Math.round(data[p * 4 + 3] * (d - tolerance) / feather)
      if (d > tolerance) continue
      const x = p % width
      if (x > 0) stack.push(p - 1)
      if (x < width - 1) stack.push(p + 1)
      if (p >= width) stack.push(p - width)
      if (p < width * (height - 1)) stack.push(p + width)
    }
    context.putImageData(pixels, 0, 0)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    return { file: blob ? new File([blob], 'cosmetic.png', { type: 'image/png' }) : file }
  } finally { frame.release() }
}
