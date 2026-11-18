let ringtone
let fallbackContext
let fallbackOscillator

export function playDirectCallRingtone() {
  if (typeof Audio === 'undefined') return
  if (!ringtone) {
    ringtone = new Audio('/sounds/dm-ringing.mp3')
    ringtone.loop = true
    ringtone.volume = 0.55
  }
  if (ringtone.paused) {
    ringtone.currentTime = 0
    ringtone.play().catch(() => playFallbackTone())
  }
}

function playFallbackTone() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return
    fallbackContext ||= new Context()
    if (fallbackContext.state === 'suspended') void fallbackContext.resume()
    fallbackOscillator?.stop?.()
    fallbackOscillator = fallbackContext.createOscillator()
    const gain = fallbackContext.createGain()
    fallbackOscillator.frequency.value = 720
    gain.gain.value = 0.035
    fallbackOscillator.connect(gain).connect(fallbackContext.destination)
    fallbackOscillator.start()
  } catch {}
}
export function stopDirectCallRingtone() {
  if (ringtone) {
    ringtone.pause()
    ringtone.currentTime = 0
  }
  try { fallbackOscillator?.stop(); fallbackOscillator = null } catch {}
}
