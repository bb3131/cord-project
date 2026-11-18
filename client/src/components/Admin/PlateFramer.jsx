import { useEffect, useRef, useState } from 'react'
import { loadProtectedMedia } from '../../utils/protectedMedia'
import { plateMediaStyle } from '../CosmeticEffects'

// İsim plakasında medyanın hangi kısmının görüneceğini seçme aracı.
// Üstte medyanın tamamı ve üzerinde plakada görünecek alanı gösteren kutu (sürüklenir),
// altta yakınlaştırma çubuğu ve plakanın canlı önizlemesi.
// Görünen alan hesabı (object-fit: cover + odak noktası etrafında ölçek) Nameplate ile aynıdır:
// sol kenar = x * (1 - g), genişlik = g; g = kaplama oranı / yakınlaştırma.
const PLATE_RATIO = 5 // plakanın genişlik/yükseklik oranı (profil ve üye listesindeki geniş plaka)
const mediaTypeOf = path => ({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', webm: 'video/webm', mp4: 'video/mp4' })[String(path).split('.').pop().toLowerCase()] || ''
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export default function PlateFramer({ file, path, value, onChange, label, startColor, endColor }) {
  const [media, setMedia] = useState(null) // { url, video }
  const [ratio, setRatio] = useState(16 / 9)
  const box = useRef(null)
  const drag = useRef(null)

  useEffect(() => {
    let url = '', active = true
    if (file) { url = URL.createObjectURL(file); setMedia({ url, video: file.type.startsWith('video/') }) }
    else if (path?.startsWith('/api/')) loadProtectedMedia(path, mediaTypeOf(path)).then(blob => { if (!active) return; url = URL.createObjectURL(blob); setMedia({ url, video: blob.type.startsWith('video/') || /\.(mp4|webm)$/i.test(path) }) }).catch(() => setMedia(null))
    else if (path) setMedia({ url: path, video: /\.(mp4|webm)$/i.test(path) })
    else setMedia(null)
    return () => { active = false; if (url && url.startsWith('blob:')) URL.revokeObjectURL(url) }
  }, [file, path])

  const focusX = value.focusX ?? 50, focusY = value.focusY ?? 50, zoom = value.zoom ?? 1
  // Kaplama: medya plakadan genişse yatayda, darsa dikeyde bir kısmı görünür
  const coverW = ratio > PLATE_RATIO ? PLATE_RATIO / ratio : 1
  const coverH = ratio > PLATE_RATIO ? 1 : ratio / PLATE_RATIO
  const gw = coverW / zoom, gh = coverH / zoom
  const rect = { left: focusX / 100 * (1 - gw), top: focusY / 100 * (1 - gh), width: gw, height: gh }

  const onPointerDown = event => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top }
  }
  const onPointerMove = event => {
    if (!drag.current || !box.current) return
    const bounds = box.current.getBoundingClientRect()
    const left = drag.current.left + (event.clientX - drag.current.x) / bounds.width
    const top = drag.current.top + (event.clientY - drag.current.y) / bounds.height
    // Kutu medyadan büyükse (uzaklaştırma) o eksende ortada kalır
    const nextX = 1 - gw > 0.001 ? clamp(left / (1 - gw), 0, 1) * 100 : 50
    const nextY = 1 - gh > 0.001 ? clamp(top / (1 - gh), 0, 1) * 100 : 50
    onChange({ focusX: Math.round(nextX * 10) / 10, focusY: Math.round(nextY * 10) / 10, zoom })
  }
  const endDrag = () => { drag.current = null }
  const mediaProps = { src: media?.url, onLoadedMetadata: event => event.currentTarget.videoWidth && setRatio(event.currentTarget.videoWidth / event.currentTarget.videoHeight), onLoad: event => event.currentTarget.naturalWidth && setRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight), draggable: false }

  if (!media) return <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>Görünen kısmı ayarlamak için görsel veya video seç.</p>
  return <div style={{ display: 'grid', gap: 10, maxWidth: 520 }}>
    <small style={{ color: '#9fb3c8' }}>Kutuyu sürükleyerek plakada görünecek kısmı seç. Kutunun dışı plakada görünmez.</small>
    <div ref={box} style={{ position: 'relative', width: '100%', aspectRatio: String(ratio), overflow: 'hidden', borderRadius: 10, background: '#05070b', userSelect: 'none', touchAction: 'none' }}>
      {media.video ? <video {...mediaProps} autoPlay muted loop playsInline style={{ width: '100%', height: '100%', display: 'block' }} /> : <img {...mediaProps} alt="" style={{ width: '100%', height: '100%', display: 'block' }} />}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.55)', clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 ${rect.top * 100}%,${rect.left * 100}% ${rect.top * 100}%,${rect.left * 100}% ${(rect.top + rect.height) * 100}%,${(rect.left + rect.width) * 100}% ${(rect.top + rect.height) * 100}%,${(rect.left + rect.width) * 100}% ${rect.top * 100}%,0 ${rect.top * 100}%)`, pointerEvents: 'none' }} />
      <div role="slider" aria-label="Plakada görünen alan" aria-valuetext={`yatay %${Math.round(focusX)}, dikey %${Math.round(focusY)}`} tabIndex={0}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        onKeyDown={event => { const step = event.shiftKey ? 10 : 2; const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }; const move = keys[event.key]; if (!move) return; event.preventDefault(); onChange({ focusX: clamp(focusX + move[0], 0, 100), focusY: clamp(focusY + move[1], 0, 100), zoom }) }}
        style={{ position: 'absolute', left: `${rect.left * 100}%`, top: `${rect.top * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%`, border: '2px solid #8ce3dc', borderRadius: 6, boxShadow: '0 0 0 1px rgba(0,0,0,.6), 0 0 18px rgba(140,227,220,.45)', cursor: 'grab', boxSizing: 'border-box' }} />
    </div>
    <label style={{ display: 'grid', gap: 4, fontSize: 12, color: '#bdc9dc' }}>Yakınlaştırma ({zoom.toFixed(2)}×)
      <input type="range" min="0.5" max="4" step="0.05" value={zoom} onChange={event => onChange({ focusX, focusY, zoom: Number(event.target.value) })} />
    </label>
    <div style={{ display: 'grid', gap: 4 }}>
      <small style={{ color: '#9fb3c8' }}>Önizleme</small>
      <div style={{ position: 'relative', width: '100%', aspectRatio: String(PLATE_RATIO), overflow: 'hidden', borderRadius: 10, background: `linear-gradient(100deg, ${startColor || '#222'}, ${endColor || '#111'})` }}>
        {media.video ? <video src={media.url} autoPlay muted loop playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', ...plateMediaStyle({ focusX, focusY, zoom }) }} /> : <img src={media.url} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', ...plateMediaStyle({ focusX, focusY, zoom }) }} />}
        {label && <b style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: '#fff', fontSize: 13, letterSpacing: '.08em', textShadow: '0 1px 3px rgba(0,0,0,.75)' }}>{label}</b>}
      </div>
    </div>
  </div>
}
