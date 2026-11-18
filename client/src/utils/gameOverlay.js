// Oyun içi sesli sohbet katmanı köprüsü (yalnızca masaüstü). Katman penceresini açar/kapatır ve
// ses kanalındaki kişilerin durumunu ona olay olarak yollar. Aynı durum ikinci kez gönderilmez.
import { isDesktopRuntime } from './isDesktopRuntime'

const KEY = 'duckie:game-overlay'
export const OVERLAY_DEFAULTS = { enabled: false, position: 'top-left', opacity: 0.9, size: 'md', speakersOnly: false, hotkey: 'Ctrl+Shift+O' }
const WIDTHS = { sm: 200, md: 240, lg: 290 }
const ROWS = { sm: 32, md: 40, lg: 50 }

export function getOverlayPrefs() {
  try { return { ...OVERLAY_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...OVERLAY_DEFAULTS } }
}

export function setOverlayPrefs(next) {
  const previous = getOverlayPrefs()
  const prefs = { ...previous, ...next }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch {}
  if (prefs.hotkey !== previous.hotkey) registerHotkey(prefs.hotkey)
  syncGameOverlay(lastState)
  return prefs
}

let lastState = { inVoice: false, members: [] }
let openKey = ''
let lastPayload = ''
let hiddenByHotkey = false
let initialized = false
let queue = Promise.resolve()

const invoke = async (command, args) => (await import('@tauri-apps/api/core')).invoke(command, args)

// Ayarlar ekranı için: geçersiz veya başka uygulamanın kullandığı kısayolda hata fırlatır
export async function registerOverlayHotkey(accelerator) {
  await invoke('overlay_set_hotkey', { accelerator: String(accelerator || '') })
}

async function registerHotkey(accelerator) {
  try { await invoke('overlay_set_hotkey', { accelerator: String(accelerator || '') }) } catch (error) { console.warn('[overlay] kısayol kaydedilemedi', error) }
}

async function init() {
  initialized = true
  const { listen } = await import('@tauri-apps/api/event')
  await listen('overlay:ready', () => { lastPayload = ''; syncGameOverlay(lastState) })
  await listen('overlay:toggle', () => { hiddenByHotkey = !hiddenByHotkey; syncGameOverlay(lastState) })
  await registerHotkey(getOverlayPrefs().hotkey)
}

async function apply(state) {
  const prefs = getOverlayPrefs()
  const want = prefs.enabled && state.inVoice && !hiddenByHotkey
  const key = want ? `${prefs.position}|${prefs.size}` : ''
  if (key !== openKey) {
    if (key) await invoke('overlay_open', { position: prefs.position, width: WIDTHS[prefs.size] || WIDTHS.md, height: (ROWS[prefs.size] || ROWS.md) * 12 + 16 })
    else await invoke('overlay_close')
    openKey = key
    lastPayload = ''
  }
  if (!key) return
  const payload = JSON.stringify({ members: state.members, opacity: prefs.opacity, size: prefs.size, speakersOnly: prefs.speakersOnly })
  if (payload === lastPayload) return
  lastPayload = payload
  const { emitTo } = await import('@tauri-apps/api/event')
  await emitTo('overlay', 'overlay:state', JSON.parse(payload))
}

export function syncGameOverlay(state) {
  if (!isDesktopRuntime() || !state) return
  lastState = state
  if (!initialized) init().catch(error => console.warn('[overlay]', error))
  // Pencere aç/kapat çağrıları sırayla çalışsın (aynı anda iki pencere açılmasın)
  queue = queue.then(() => apply(lastState)).catch(error => console.warn('[overlay]', error))
}
