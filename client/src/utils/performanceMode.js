// Otomatik performans modu: kullanıcıya açılıp kapanan bir ayar yoktur, sistem kendisi karar verir.
// Şunlardan biri doğruysa kök elemana data-perf="on" yazılır (kurallar index.css içinde):
//  - masaüstünde oyun algılandı (DesktopActivityTracker -> setGameRunning)
//  - kullanıcı yayın yapıyor ya da açık ses görünümünde birinin yayınını izliyor
//  - pencere gizli veya simge durumunda (document.hidden)
// prefers-reduced-motion ayrıca index.css içindeki medya sorgusuyla her zaman uygulanır.
import useStore from '../store/useStore'

let gameRunning = false
let active = null
// Süs amaçlı döngü videoları (avatar, isim plakası, banner) performans modunda duraklatılır.
// Yayın videoları srcObject kullanır ve loop değildir; onlara dokunulmaz.
const pausedLoops = new Set()
function pauseLoop(video) {
  if (!video.loop || video.paused) return
  video.pause()
  pausedLoops.add(video)
}

// Yayıncının kendi önizlemesi (VoiceBar): tam çözünürlüklü izi her karede yeniden çizer. Oyun öndeyken veya
// pencere gizliyken kimse bakmaz; duraklatılır, böylece GPU'yu oyunla ve kodlayıcıyla paylaşmaz. Yayın etkilenmez.
const selfPreviews = new Set()
function syncSelfPreviews() {
  const idle = gameRunning || document.hidden
  for (const video of selfPreviews) {
    if (!video.isConnected) { selfPreviews.delete(video); continue }
    if (idle) { if (!video.paused) video.pause() } else if (video.paused) video.play().catch(() => {})
  }
}
export function registerSelfPreview(video) {
  if (!video) return
  selfPreviews.add(video)
  syncSelfPreviews()
}

function streamActive(state) {
  if (state.streaming || state.screenStream) return true
  const myId = state.me?.id
  return Boolean(state.voiceViewOpen && state.voiceParticipants?.some(item => item.user?.id !== myId && item.user?.voice?.streaming))
}

function apply() {
  syncSelfPreviews()
  const next = gameRunning || document.hidden || streamActive(useStore.getState())
  if (next === active) return
  active = next
  if (next) {
    document.documentElement.dataset.perf = 'on'
    document.querySelectorAll('video[loop]').forEach(pauseLoop)
  } else {
    delete document.documentElement.dataset.perf
    pausedLoops.forEach(video => { if (video.isConnected) video.play().catch(() => {}) })
    pausedLoops.clear()
  }
  window.dispatchEvent(new CustomEvent('duckie:performance-mode', { detail: { active: next, gameRunning } }))
}

export function setGameRunning(running) {
  if (gameRunning === Boolean(running)) return
  gameRunning = Boolean(running)
  apply()
}

export function isPerformanceModeActive() { return Boolean(active) }
export function isGameRunning() { return gameRunning }

export function startAutoPerformanceMode() {
  // Eski sürümlerin elle seçilen tercih anahtarını temizle
  try { localStorage.removeItem('duckie:performance-mode') } catch {}
  document.addEventListener('visibilitychange', apply)
  // play olayı kabarcıklanmaz; yakalama aşamasında sonradan eklenen döngü videoları da yakalanır
  document.addEventListener('play', event => { if (active && event.target instanceof HTMLVideoElement) pauseLoop(event.target) }, true)
  useStore.subscribe(apply)
  apply()
}
