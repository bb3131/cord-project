import styles from './DesktopTitlebar.module.css'
import { isDesktopRuntime } from '../utils/isDesktopRuntime'

const isDesktopApp = isDesktopRuntime()

async function controlWindow(action) {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const windowHandle = getCurrentWindow()
  await windowHandle[action]()
}

// Başlık çubuğundan tutup sürükleme; çift tıklama ekranı kaplar/eski boyuta döner.
// İzinler: src-tauri/capabilities/default.json (allow-start-dragging)
function dragWindow(event) {
  if (event.button !== 0 || event.target.closest('button')) return
  event.preventDefault()
  import('@tauri-apps/api/window').then(({ getCurrentWindow }) => event.detail === 2 ? getCurrentWindow().toggleMaximize() : getCurrentWindow().startDragging()).catch(() => {})
}

export default function DesktopTitlebar() {
  if (!isDesktopApp) return null

  return <header className={styles.bar} data-tauri-drag-region onMouseDown={dragWindow}>
    {/* Başlık çubuğu doğrudan arama ile başlar; arama penceresi MainLayout içindeki QuickSwitcher'dadır */}
    <button type="button" className={styles.search} onClick={() => window.dispatchEvent(new CustomEvent('duckie:quick-switcher'))} aria-label="Ara veya sohbet başlat (Ctrl+K)" title="Ara (Ctrl+K)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
      <span>Ara veya sohbet başlat</span>
      <kbd>Ctrl K</kbd>
    </button>
    <div className={styles.controls}>
      <button type="button" aria-label="Küçült" title="Küçült" onClick={() => controlWindow('minimize')}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" /></svg>
      </button>
      <button type="button" aria-label="Ekranı kapla" title="Ekranı kapla" onClick={() => controlWindow('toggleMaximize')}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5h7v7h-7z" /></svg>
      </button>
      <button type="button" className={styles.close} aria-label="Duckie'yi kapat" title="Kapat" onClick={() => controlWindow('close')}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 3 6 6M9 3 3 9" /></svg>
      </button>
    </div>
  </header>
}
