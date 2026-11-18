// Performans / Oyun Modu: animasyonları, geçişleri ve bulanıklık (backdrop-filter) efektlerini kapatır.
// Kök elemana data-perf="on" yazılır; asıl kurallar index.css içindedir.
// mode: 'off' | 'on' | 'auto' (auto = masaüstünde oyun algılanınca açılır)
const KEY = 'duckie:performance-mode'
let gameRunning = false

export function getPerformancePrefs() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { mode: ['off', 'on', 'auto'].includes(value.mode) ? value.mode : 'auto', reduceMotion: Boolean(value.reduceMotion) }
  } catch { return { mode: 'auto', reduceMotion: false } }
}

export function setPerformancePrefs(next) {
  const prefs = { ...getPerformancePrefs(), ...next }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch {}
  applyPerformanceMode()
  return prefs
}

export function setGameRunning(running) {
  if (gameRunning === Boolean(running)) return
  gameRunning = Boolean(running)
  applyPerformanceMode()
}

export function isPerformanceModeActive() {
  const { mode } = getPerformancePrefs()
  return mode === 'on' || (mode === 'auto' && gameRunning)
}

export function applyPerformanceMode() {
  const root = document.documentElement
  const active = isPerformanceModeActive()
  if (active) root.dataset.perf = 'on'
  else delete root.dataset.perf
  if (getPerformancePrefs().reduceMotion) root.dataset.reduceMotion = 'on'
  else delete root.dataset.reduceMotion
  window.dispatchEvent(new CustomEvent('duckie:performance-mode', { detail: { active, gameRunning } }))
}
