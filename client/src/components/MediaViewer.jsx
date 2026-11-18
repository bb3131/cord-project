import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './MediaViewer.module.css'

// Duckie medya görüntüleyicisi: sohbetteki resim/video büyük açılır, tekerlekle
// yakınlaşır, sürükleyerek gezilir. Tarayıcının kendi oynatıcısı kullanılmaz.
const Icon = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const ICONS = {
  close: 'M6 6l12 12M18 6 6 18',
  zoomIn: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M11 8v6M8 11h6',
  zoomOut: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6',
  reset: 'M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  play: 'M7 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  volume: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  muted: 'M4 10v4h4l5 4V6L8 10zM17 9l5 6M22 9l-5 6',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
}

const formatTime = seconds => {
  if (!Number.isFinite(seconds)) return '0:00'
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60), rest = total % 60
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(rest).padStart(2, '0')}` : `${minutes}:${String(rest).padStart(2, '0')}`
}

// Kendi video oynatıcımız
export function DuckieVideo({ src, className, autoPlay = false, onExpand, large = false }) {
  const videoRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [buffered, setBuffered] = useState(0)
  const [hover, setHover] = useState(false)

  useEffect(() => { if (autoPlay) videoRef.current?.play().catch(() => {}) }, [autoPlay, src])
  const toggle = () => { const video = videoRef.current; if (!video) return; if (video.paused) video.play().catch(() => {}); else video.pause() }
  const seek = event => { const video = videoRef.current; if (!video || !duration) return; const rect = event.currentTarget.getBoundingClientRect(); video.currentTime = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * duration }
  const onKey = event => {
    const video = videoRef.current
    if (!video) return
    if (event.key === ' ' || event.key === 'k') { event.preventDefault(); toggle() }
    if (event.key === 'ArrowRight') video.currentTime = Math.min(duration, video.currentTime + 5)
    if (event.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5)
    if (event.key === 'm') { video.muted = !video.muted; setMuted(video.muted) }
  }
  const progress = duration ? (time / duration) * 100 : 0
  return <div className={`${styles.player} ${large ? styles.playerLarge : ''} ${className || ''}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onKeyDown={onKey} tabIndex={0}>
    <video ref={videoRef} src={src} playsInline preload="metadata" onClick={toggle}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
      onProgress={event => { const video = event.currentTarget; if (video.buffered.length && video.duration) setBuffered(video.buffered.end(video.buffered.length - 1) / video.duration * 100) }} />
    {!playing && <button type="button" className={styles.bigPlay} onClick={toggle} aria-label="Oynat"><Icon d={ICONS.play} size={30} /></button>}
    <div className={`${styles.controls} ${playing && !hover ? styles.controlsHidden : ''}`}>
      <button type="button" onClick={toggle} aria-label={playing ? 'Duraklat' : 'Oynat'}><Icon d={playing ? ICONS.pause : ICONS.play} /></button>
      <span className={styles.time}>{formatTime(time)} / {formatTime(duration)}</span>
      <div className={styles.seek} onClick={seek} role="slider" aria-label="Video konumu" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)}>
        <i style={{ width: `${buffered}%` }} className={styles.buffered} /><i style={{ width: `${progress}%` }} className={styles.played} /><b style={{ left: `${progress}%` }} />
      </div>
      <button type="button" onClick={() => { const video = videoRef.current; if (!video) return; video.muted = !video.muted; setMuted(video.muted) }} aria-label={muted ? 'Sesi aç' : 'Sesi kapat'}><Icon d={muted || volume === 0 ? ICONS.muted : ICONS.volume} /></button>
      <input className={styles.volume} type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} aria-label="Ses düzeyi" style={{ '--fill': `${(muted ? 0 : volume) * 100}%` }} onChange={event => { const video = videoRef.current; const next = Number(event.target.value); setVolume(next); setMuted(next === 0); if (video) { video.volume = next; video.muted = next === 0 } }} />
      {onExpand && <button type="button" onClick={onExpand} aria-label="Büyük göster"><Icon d={ICONS.expand} /></button>}
    </div>
  </div>
}

function Lightbox({ media, onClose }) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef(null)
  const reset = () => { setScale(1); setOffset({ x: 0, y: 0 }) }
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape') onClose()
      if (media.kind === 'image' && (event.key === '+' || event.key === '=')) setScale(value => Math.min(8, value * 1.25))
      if (media.kind === 'image' && event.key === '-') setScale(value => Math.max(1, value / 1.25))
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = previous }
  }, [onClose, media.kind])
  useEffect(() => { if (scale === 1) setOffset({ x: 0, y: 0 }) }, [scale])
  const onWheel = event => {
    if (media.kind !== 'image') return
    setScale(value => Math.max(1, Math.min(8, value * (event.deltaY < 0 ? 1.15 : 1 / 1.15))))
  }
  const onPointerDown = event => {
    if (media.kind !== 'image' || scale === 1) return
    drag.current = { x: event.clientX - offset.x, y: event.clientY - offset.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = event => { if (drag.current) setOffset({ x: event.clientX - drag.current.x, y: event.clientY - drag.current.y }) }
  const onPointerUp = () => { drag.current = null }
  return createPortal(<div className={styles.backdrop} role="dialog" aria-modal="true" aria-label={media.name || 'Medya'} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <header className={styles.bar}>
      <strong title={media.name}>{media.name || (media.kind === 'image' ? 'Görsel' : 'Video')}</strong>
      <div className={styles.barActions}>
        {media.kind === 'image' && <>
          <button type="button" onClick={() => setScale(value => Math.max(1, value / 1.25))} aria-label="Uzaklaştır"><Icon d={ICONS.zoomOut} /></button>
          <span className={styles.zoomLabel}>%{Math.round(scale * 100)}</span>
          <button type="button" onClick={() => setScale(value => Math.min(8, value * 1.25))} aria-label="Yakınlaştır"><Icon d={ICONS.zoomIn} /></button>
          <button type="button" onClick={reset} aria-label="Sığdır"><Icon d={ICONS.reset} /></button>
        </>}
        <a href={media.src} download={media.name || (media.kind === 'image' ? 'duckie-gorsel' : 'duckie-video')} aria-label="İndir"><Icon d={ICONS.download} /></a>
        <button type="button" onClick={onClose} aria-label="Kapat"><Icon d={ICONS.close} /></button>
      </div>
    </header>
    <div className={styles.stage} onWheel={onWheel} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      {media.kind === 'image'
        ? <img src={media.src} alt={media.name || ''} draggable="false" className={`${styles.image} ${scale > 1 ? styles.imageZoomed : ''}`}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
          onDoubleClick={() => (scale === 1 ? setScale(2.2) : reset())}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
        : <DuckieVideo src={media.src} autoPlay large className={styles.lightboxVideo} />}
    </div>
    {media.kind === 'image' && <footer className={styles.hint}>Tekerlek: yakınlaştır · Çift tık: büyüt / sığdır · Sürükle: gez · Esc: kapat</footer>}
  </div>, document.body)
}

export function useMediaViewer() {
  const [media, setMedia] = useState(null)
  const open = next => setMedia(next)
  const element = media ? <Lightbox media={media} onClose={() => setMedia(null)} /> : null
  return [element, open]
}
