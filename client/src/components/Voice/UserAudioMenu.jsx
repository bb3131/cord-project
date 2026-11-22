import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Avatar from '../Avatar/Avatar'
import { CopyIdItem } from '../ContextMenu/ContextMenu'
import { getUserAudioPrefs, setUserAudioPrefs, subscribeUserAudioPrefs } from './voiceEngine'
import styles from './UserAudioMenu.module.css'

// Sesteki bir kişiye veya yayına sağ tıklayınca açılan menü:
// o kişiden bize gelen konuşma sesini ve yayın sesini ayrı ayrı ayarlar.
function VolumeRow({ label, value, muted, onVolume, onMute, muteLabel }) {
  const percent = Math.round(value * 100)
  return <div className={styles.row}>
    <div className={styles.rowHead}><span>{label}</span><b>{muted ? 'Kapalı' : `%${percent}`}</b></div>
    <input type="range" min="0" max="100" step="1" value={percent} disabled={muted} aria-label={label} style={{ '--fill': `${muted ? 0 : percent}%` }} onChange={event => onVolume(Number(event.target.value) / 100)} />
    <label className={styles.toggle}><input type="checkbox" checked={muted} onChange={event => onMute(event.target.checked)} /><span>{muteLabel}</span></label>
  </div>
}

function UserAudioMenu({ menu, onClose }) {
  const ref = useRef(null)
  const [prefs, setPrefs] = useState(() => getUserAudioPrefs(menu.user.id))
  const [position, setPosition] = useState({ left: menu.x, top: menu.y })

  useEffect(() => subscribeUserAudioPrefs(id => { if (String(id) === String(menu.user.id)) setPrefs(getUserAudioPrefs(id)) }), [menu.user.id])
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    setPosition({ left: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)), top: Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8)) })
  }, [menu.x, menu.y])
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    const onDown = event => { if (!ref.current?.contains(event.target)) onClose() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('blur', onClose)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown, true); window.removeEventListener('blur', onClose) }
  }, [onClose])

  const update = patch => setUserAudioPrefs(menu.user.id, patch)
  const name = menu.user.displayName || menu.user.username || 'Kullanıcı'
  const changed = prefs.voice !== 1 || prefs.stream !== 1 || prefs.voiceMuted || prefs.streamMuted
  return createPortal(<div ref={ref} className={styles.menu} style={position} role="menu" aria-label={`${name} ses ayarları`} onContextMenu={event => event.preventDefault()}>
    <header className={styles.head}><Avatar user={menu.user} size={28} /><div><strong>{name}</strong><small>Yalnızca senin duyduğunu değiştirir</small></div></header>
    {menu.showVoice !== false && <VolumeRow label="Kullanıcı ses düzeyi" value={prefs.voice} muted={prefs.voiceMuted} muteLabel="Bu kişiyi sustur" onVolume={voice => update({ voice, voiceMuted: false })} onMute={voiceMuted => update({ voiceMuted })} />}
    {menu.showStream && <VolumeRow label="Yayın ses düzeyi" value={prefs.stream} muted={prefs.streamMuted} muteLabel="Yayın sesini kapat" onVolume={stream => update({ stream, streamMuted: false })} onMute={streamMuted => update({ streamMuted })} />}
    {changed && <button type="button" className={styles.reset} onClick={() => update({ voice: 1, stream: 1, voiceMuted: false, streamMuted: false })}>Varsayılana döndür</button>}
    <CopyIdItem className={`${styles.reset} ${styles.idCopy}`} label="Kullanıcı ID'sini Kopyala" id={menu.user.id} onDone={onClose} />
  </div>, document.body)
}

// Kullanım: const [menu, openMenu] = useUserAudioMenu(); onContextMenu={event => openMenu(event, user, { showStream })}
export function useUserAudioMenu() {
  const [menu, setMenu] = useState(null)
  const close = useCallback(() => setMenu(null), [])
  const open = useCallback((event, user, { showStream = false, showVoice = true } = {}) => {
    if (!user?.id) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ user, x: event.clientX, y: event.clientY, showStream, showVoice })
  }, [])
  const element = menu ? <UserAudioMenu key={`${menu.user.id}-${menu.x}-${menu.y}`} menu={menu} onClose={close} /> : null
  return [element, open]
}
