import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { listCaptureSources, startNativeCapture } from '../../utils/nativeCapture'
import styles from './ScreenSharePicker.module.css'

// Duckie'nin kendi yayın seçme penceresi (masaüstü uygulaması). Tek pencere: uygulama veya ekranı seç,
// kaliteyi seç, "Yayına başla". Yakalama Windows Graphics Capture ile yapılır (src-tauri/src/wgc_capture.rs);
// Windows'un kendi seçicisi açılmaz.
const QUALITIES = [
  { id: '720-30', label: '720p · 30 FPS', height: 720, fps: 30 },
  { id: '720-60', label: '720p · 60 FPS', height: 720, fps: 60 },
  { id: '1080-30', label: '1080p · 30 FPS', height: 1080, fps: 30 },
  { id: '1080-60', label: '1080p · 60 FPS', height: 1080, fps: 60 },
  { id: '1440-60', label: '1440p · 60 FPS', height: 1440, fps: 60 },
]

export default function ScreenSharePicker({ request, onDone }) {
  const [tab, setTab] = useState('window')
  const [sources, setSources] = useState(null)
  const [selected, setSelected] = useState('')
  const [quality, setQuality] = useState(() => QUALITIES.find(item => item.height === request.height && item.fps === request.fps)?.id || '1080-60')
  const [audio, setAudio] = useState(request.audio !== false)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    let active = true
    const load = () => listCaptureSources().then(list => { if (active) setSources(list) }).catch(reason => { if (active) setError(String(reason?.message || reason || 'Kaynaklar listelenemedi.')) })
    load()
    // Önizlemeler canlı kalsın; pencere gizliyken her kaynağı yakalayıp kodlamaya gerek yok
    const timer = setInterval(() => { if (!document.hidden) load() }, 4000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onDone(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDone])
  useEffect(() => {
    if (!sources) return
    if (!sources.some(item => item.kind === 'window') && tab === 'window') setTab('screen')
    // Seçilen pencere kapandıysa seçimi bırak
    if (selected && !sources.some(item => item.id === selected)) setSelected('')
  }, [sources, tab, selected])

  const visible = (sources || []).filter(item => item.kind === tab)
  const start = useCallback(async sourceId => {
    const id = sourceId || selected
    if (starting || !id) return
    const choice = QUALITIES.find(item => item.id === quality) || QUALITIES[3]
    setStarting(true); setError('')
    try {
      const stream = await startNativeCapture({ sourceId: id, fps: choice.fps, height: choice.height, audio })
      onDone({ stream, audio, fps: choice.fps, height: choice.height })
    } catch (reason) {
      setError(String(reason?.message || reason || 'Yayın başlatılamadı.'))
      setStarting(false)
    }
  }, [audio, onDone, quality, selected, starting])

  return createPortal(<div className={styles.backdrop} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onDone(null) }}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Ekran paylaş">
      <header className={styles.head}>
        <div><h2>Ekran paylaş</h2><p>Paylaşmak istediğin uygulamayı veya ekranı seç.</p></div>
        <button type="button" className={styles.close} onClick={() => onDone(null)} aria-label="Kapat">×</button>
      </header>
      <nav className={styles.tabs}>
        <button type="button" className={tab === 'window' ? styles.tabActive : ''} onClick={() => setTab('window')}>Uygulamalar</button>
        <button type="button" className={tab === 'screen' ? styles.tabActive : ''} onClick={() => setTab('screen')}>Ekranlar</button>
      </nav>
      <div className={styles.grid}>
        {!sources && !error && <p className={styles.empty}>Kaynaklar yükleniyor…</p>}
        {sources && !visible.length && <p className={styles.empty}>{tab === 'window' ? 'Paylaşılabilecek açık uygulama yok.' : 'Ekran bulunamadı.'}</p>}
        {visible.map(source => <button type="button" key={source.id} className={`${styles.source} ${selected === source.id ? styles.sourceActive : ''}`} onClick={() => setSelected(source.id)} onDoubleClick={() => { setSelected(source.id); void start(source.id) }}>
          <span className={styles.thumb}>{source.thumbnail ? <img src={source.thumbnail} alt="" draggable="false" /> : <i />}</span>
          <strong title={source.name}>{source.name}</strong>
          <small>{source.width}×{source.height}</small>
        </button>)}
      </div>
      <footer className={styles.foot}>
        <label className={styles.quality}>Kalite
          <select value={quality} onChange={event => setQuality(event.target.value)}>{QUALITIES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
        </label>
        <label className={styles.toggle}><input type="checkbox" checked={audio} onChange={event => setAudio(event.target.checked)} /><span>Sistem sesini de paylaş</span></label>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={() => onDone(null)}>İptal</button>
          <button type="button" className={styles.primary} disabled={!selected || starting} onClick={() => void start()}>{starting ? 'Başlatılıyor…' : 'Yayına başla'}</button>
        </div>
      </footer>
    </section>
  </div>, document.body)
}
