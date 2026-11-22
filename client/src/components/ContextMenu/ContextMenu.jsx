import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyId, useDeveloperMode } from '../../utils/developerMode'
import styles from './ContextMenu.module.css'

// Sağ tık menüsü: imlecin olduğu yerde açılır, ekrandan taşmaz; dışarı tıklayınca, Esc ile veya pencere odağı kaybolunca kapanır.
export default function ContextMenu({ x, y, onClose, label, children }) {
  const ref = useRef(null)
  const [position, setPosition] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    setPosition({ left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) })
  }, [x, y, children])
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    const onDown = event => { if (!ref.current?.contains(event.target)) onClose() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('blur', onClose)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown, true); window.removeEventListener('blur', onClose) }
  }, [onClose])
  return createPortal(<div ref={ref} className={styles.menu} style={position} role="menu" aria-label={label} onContextMenu={event => { event.preventDefault(); onClose() }}>{children}</div>, document.body)
}

export function MenuItem({ danger = false, children, ...props }) {
  return <button type="button" role="menuitem" className={`${styles.item} ${danger ? styles.danger : ''}`} {...props}>{children}</button>
}

export function MenuDivider() { return <div className={styles.divider} role="separator" /> }

export function SubMenu({ children }) { return <div className={styles.submenu} role="menu">{children}</div> }

export function IdIcon({ size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.8" /><path d="M7.5 9v6M11 9v6h1.6a3 3 0 0 0 0-6H11Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

// Geliştirici modu kapalıyken hiçbir şey çizmez. className verilirse çağıran menünün kendi buton stilini kullanır.
export function CopyIdItem({ label, id, onDone, className }) {
  const enabled = useDeveloperMode()
  if (!enabled || id === undefined || id === null || id === '') return null
  return <button type="button" role="menuitem" className={`${className || styles.item} ${styles.idItem}`} onClick={() => { void copyId(id); onDone?.() }}>
    <span className={styles.idLabel}>{label}</span><span className={styles.idIcon}><IdIcon /></span>
  </button>
}
