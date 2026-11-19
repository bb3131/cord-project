// Oyun içi sesli sohbet katmanı köprüsü (yalnızca masaüstü). Durum yerel katmanda tutulur
// (src-tauri/src/overlay.rs): burası yalnızca ses kanalı durumu veya ayarlar değişince onu
// `overlay_update` ile iletir. Pencereyi açma/gizleme, konum, en üstte kalma ve kısayol orada yapılır;
// bu yüzden ana pencere simge durumunda veya gizliyken de katman çalışır.
import { isDesktopRuntime } from './isDesktopRuntime'

const KEY = 'duckie:game-overlay'
const DEBUG_KEY = 'duckie:debug-overlay'
export const OVERLAY_POSITIONS = ['top-left', 'middle-left', 'bottom-left', 'top-right', 'middle-right', 'bottom-right']
export const OVERLAY_SIZES = ['sm', 'md', 'lg']
export const OVERLAY_MONITORS = ['auto', 'primary']
export const OVERLAY_DEFAULTS = { enabled: false, position: 'top-left', opacity: 0.9, size: 'md', speakersOnly: false, showIcons: true, monitor: 'auto', hotkey: 'Ctrl+Shift+O' }

const pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback

export function getOverlayPrefs() {
  let stored = {}
  try { stored = JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch {}
  const opacity = Number(stored.opacity)
  return {
    enabled: Boolean(stored.enabled ?? OVERLAY_DEFAULTS.enabled),
    position: pick(stored.position, OVERLAY_POSITIONS, OVERLAY_DEFAULTS.position),
    size: pick(stored.size, OVERLAY_SIZES, OVERLAY_DEFAULTS.size),
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.2, opacity)) : OVERLAY_DEFAULTS.opacity,
    speakersOnly: Boolean(stored.speakersOnly),
    showIcons: stored.showIcons !== false,
    monitor: pick(stored.monitor, OVERLAY_MONITORS, OVERLAY_DEFAULTS.monitor),
    hotkey: typeof stored.hotkey === 'string' ? stored.hotkey : OVERLAY_DEFAULTS.hotkey,
  }
}

export function setOverlayPrefs(next) {
  const previous = getOverlayPrefs()
  const prefs = { ...previous, ...next }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch {}
  if (prefs.hotkey !== previous.hotkey) registerHotkey(prefs.hotkey)
  syncGameOverlay(lastState)
  return getOverlayPrefs()
}

let lastState = { inVoice: false, members: [] }
let initialized = false
let lastSent = ''
let pending = null
let sending = false

const invoke = async (command, args) => (await import('@tauri-apps/api/core')).invoke(command, args)

// Ayarlar ekranı için: geçersiz veya başka uygulamanın kullandığı kısayolda hata fırlatır
export async function registerOverlayHotkey(accelerator) {
  await invoke('overlay_set_hotkey', { accelerator: String(accelerator || '') })
}

async function registerHotkey(accelerator) {
  try { await registerOverlayHotkey(accelerator) } catch (error) { console.warn('[overlay] kısayol kaydedilemedi', error) }
}

// Ayarlar ekranındaki özel tam ekran ipucu için
export async function getOverlayStatus() {
  if (!isDesktopRuntime()) return null
  try { return await invoke('overlay_get_state') } catch { return null }
}

function debugEnabled() {
  try { return localStorage.getItem(DEBUG_KEY) === '1' } catch { return false }
}

// Çağrılar sırayla gider ve birikenlerden yalnızca sonuncusu yollanır (kaydırıcı sürüklenirken bile)
async function flush() {
  sending = true
  while (pending) {
    const body = pending
    pending = null
    if (body === lastSent) continue
    try {
      await invoke('overlay_update', { update: JSON.parse(body) })
      lastSent = body
    } catch (error) { console.warn('[overlay]', error) }
  }
  sending = false
}

export function syncGameOverlay(state) {
  if (!isDesktopRuntime() || !state) return
  lastState = state
  if (!initialized) {
    initialized = true
    registerHotkey(getOverlayPrefs().hotkey)
  }
  const prefs = getOverlayPrefs()
  delete prefs.hotkey
  const body = JSON.stringify({ inVoice: Boolean(state.inVoice), members: Array.isArray(state.members) ? state.members : [], prefs: { ...prefs, debug: debugEnabled() } })
  if (body === lastSent && !pending) return
  pending = body
  if (!sending) flush()
}
