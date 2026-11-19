// Yalnızca pencere görünürken çalışan yoklama. Canlı veriler Socket.IO ile gelir; bu yoklamalar
// kurtarma amaçlıdır. Pencere gizliyken (oyun, simge durumu) atlanır, görünür olunca bir kez hemen çalışır.
// Dönen fonksiyon zamanlayıcıyı ve dinleyiciyi temizler.
export function setVisibleInterval(callback, ms) {
  const run = () => { if (!document.hidden) callback() }
  const timer = window.setInterval(run, ms)
  document.addEventListener('visibilitychange', run)
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', run)
  }
}
