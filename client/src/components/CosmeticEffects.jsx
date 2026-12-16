import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { drawProtectedMedia } from '../utils/protectedMedia'
import { apiUrl } from '../utils/api'
import styles from './CosmeticEffects.module.css'

export const NAMEPLATES = [
  { id: 'turkey-flag', name: 'Türk Bayrağı', label: 'TÜRKİYE' },
  { id: 'duckie-germany-flag', name: 'Almanya Bayrağı', label: 'ALMANYA', videoUrl: '/nameplates/duckie/germany-flag.mp4' },
  { id: 'duckie-canada-flag', name: 'Kanada Bayrağı', label: 'KANADA', videoUrl: '/nameplates/duckie/canada-flag.mp4' },
  { id: 'duckie-cyprus-flag', name: 'Kıbrıs Bayrağı', label: 'KIBRIS', videoUrl: '/nameplates/duckie/cyprus-flag.mp4' },
  { id: 'duckie-turkey-flag', name: 'Türkiye Bayrağı', label: 'TÜRKİYE', videoUrl: '/nameplates/duckie/turkey-flag.mp4' },
  { id: 'aurora-plate', name: 'Aurora', label: 'AURORA' },
  { id: 'neon-plate', name: 'Neon Devre', label: 'NEON' },
  { id: 'royal-plate', name: 'Kraliyet', label: 'ROYAL' },
  { id: 'void-plate', name: 'Boşluk', label: 'VOID' },
  { id: 'ember-plate', name: 'Kor', label: 'EMBER' },
  { id: 'ice-plate', name: 'Buzul', label: 'GLACIER' },
  { id: 'gold-plate', name: 'Altın Seri', label: 'ELITE' },
]

let nameplateCatalog = NAMEPLATES
let catalogRequest
let catalogConsumers = 0
let catalogPollTimer = null
const catalogListeners = new Set()
const notifyCatalog = () => catalogListeners.forEach(listener => listener())
const subscribeCatalog = listener => { catalogListeners.add(listener); return () => catalogListeners.delete(listener) }
const getCatalog = () => nameplateCatalog
export function refreshNameplateCatalog() {
  if (!catalogRequest) catalogRequest = fetch(apiUrl('/api/nameplates'), { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
    if (Array.isArray(data?.nameplates)) { nameplateCatalog = data.nameplates; notifyCatalog() }
    return nameplateCatalog
  }).catch(() => nameplateCatalog).finally(() => { catalogRequest = null })
  return catalogRequest
}
export function useNameplates() {
  const catalog = useSyncExternalStore(subscribeCatalog, getCatalog, getCatalog)
  useEffect(() => {
    catalogConsumers += 1
    void refreshNameplateCatalog()
    if (!catalogPollTimer) catalogPollTimer = window.setInterval(() => { void refreshNameplateCatalog() }, 60_000)
    return () => {
      catalogConsumers = Math.max(0, catalogConsumers - 1)
      if (catalogConsumers === 0 && catalogPollTimer) {
        window.clearInterval(catalogPollTimer)
        catalogPollTimer = null
      }
    }
  }, [])
  return catalog
}

// Yönetim panelinde seçilen görünen kısım: odak noktası ve yakınlaştırma
export const plateMediaStyle = item => {
  const x = item?.focusX ?? 50, y = item?.focusY ?? 50, zoom = item?.zoom ?? 1
  return { objectPosition: `${x}% ${y}%`, transform: zoom !== 1 ? `scale(${zoom})` : undefined, transformOrigin: `${x}% ${y}%` }
}

export const hasNameplate = nameplate => nameplateCatalog.some(plate => plate.id === nameplate)

export function Nameplate({ nameplate, preview = false, compact = false, wide = false, fill = false, backgroundOnly = false, label }) {
  const catalog = useNameplates()
  const item = catalog.find(plate => plate.id === nameplate)
  if (!item) return null
  const customStyle = {
    ...(item.videoUrl && item.startColor && item.endColor ? { background: `linear-gradient(100deg, ${item.startColor}, ${item.endColor})` } : {}),
    ...(fill ? { position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', minWidth: 0, maxWidth: 'none', boxSizing: 'border-box', borderRadius: 'inherit' } : {}),
  }
  return <span style={customStyle} className={`${styles.nameplate} ${styles[`nameplate_${nameplate}`] || ''} ${item.videoUrl ? styles.customPlate : ''} ${preview ? styles.nameplatePreview : ''} ${compact ? styles.nameplateCompact : ''} ${wide ? styles.nameplateWide : ''} ${fill ? styles.nameplateFill : ''}`} aria-label={`${item.name} isim plakası`} title={item.name}>
    {!backgroundOnly && <b>{label || item.label}</b>}
    {nameplate === 'turkey-flag' && <video className={styles.flagVideo} src="/nameplates/turkey-flag.mp4" autoPlay loop muted playsInline aria-hidden="true" />}
    {item.videoUrl && (item.videoUrl.startsWith('/api/') ? <ProtectedMedia className={styles.customPlateVideo} style={plateMediaStyle(item)} path={item.videoUrl} /> : <video className={styles.customPlateVideo} style={plateMediaStyle(item)} src={item.videoUrl} autoPlay loop muted playsInline aria-hidden="true" />)}
  </span>
}

// Yönetim panelinden eklenen dekorasyon ve efektler (server/src/cosmeticCatalog.js)
let customCosmetics = []
let customRequest = null
const customListeners = new Set()
const getCustom = () => customCosmetics
const subscribeCustom = listener => { customListeners.add(listener); return () => customListeners.delete(listener) }
export function refreshCustomCosmetics() {
  if (!customRequest) customRequest = fetch(apiUrl('/api/cosmetics'), { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(data => {
    if (Array.isArray(data?.cosmetics)) { customCosmetics = data.cosmetics; customListeners.forEach(listener => listener()) }
  }).catch(() => {}).finally(() => { customRequest = null })
  return customRequest
}
export function useCustomCosmetics() {
  const list = useSyncExternalStore(subscribeCustom, getCustom, getCustom)
  useEffect(() => { void refreshCustomCosmetics() }, [])
  return list
}
// Medya şifreli alınıp tuvale çizilir (utils/protectedMedia.js): sayfada dosya adresi yoktur
const blockSave = event => event.preventDefault()
export function ProtectedMedia({ path, mediaType, className, style }) {
  const canvas = useRef(null)
  const [fallback, setFallback] = useState(null)
  const [visible, setVisible] = useState(typeof IntersectionObserver !== 'function')
  // Ekrana girmeyen medya indirilmez (mağazada 60+ büyük animasyon var)
  useEffect(() => {
    if (visible || !canvas.current) return
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect() } }, { rootMargin: '300px' })
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    if (!visible) return
    setFallback(null)
    let url = ''
    const stop = drawProtectedMedia(canvas.current, path, mediaType, blob => { url = URL.createObjectURL(blob); setFallback({ url, video: blob.type.startsWith('video/') }) })
    return () => { stop(); if (url) URL.revokeObjectURL(url) }
  }, [path, mediaType, visible])
  const common = { className, style, 'aria-hidden': 'true', onContextMenu: blockSave, onDragStart: blockSave, draggable: false }
  if (fallback) return fallback.video ? <video {...common} src={fallback.url} autoPlay muted loop playsInline disablePictureInPicture /> : <img {...common} src={fallback.url} alt="" />
  return <canvas ref={canvas} {...common} />
}
export function CosmeticMedia({ item, className, style }) {
  return <ProtectedMedia path={item.mediaUrl} mediaType={item.mediaType} className={className} style={{ ...style, ...(item.blend ? { mixBlendMode: item.blend } : {}) }} />
}
function CustomCosmeticMedia({ id, kind }) {
  const list = useCustomCosmetics()
  const item = list.find(entry => entry.id === id && entry.kind === kind)
  if (!item) return null
  return <CosmeticMedia item={item} className={kind === 'decoration' ? styles.customDecoration : styles.customEffect} />
}

// Eski yerleşik dekorasyon/efektler kaldırıldı; yalnızca yönetim panelinden eklenenler çizilir.
export function AvatarDecoration({ effect }) {
  if (!String(effect || '').startsWith('custom-decoration-')) return null
  return <span className={styles.avatarDecoration} aria-hidden="true"><CustomCosmeticMedia id={effect} kind="decoration" /></span>
}

export function ProfileEffect({ effect }) {
  if (!String(effect || '').startsWith('custom-effect-')) return null
  return <div className={styles.profileEffect} aria-hidden="true"><CustomCosmeticMedia id={effect} kind="effect" /></div>
}
