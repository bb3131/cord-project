const PREF_KEY = 'cord-ui-sounds'
let audioContext
let lastKeySound = 0

export function getSoundPreferences() {
  try { return { typing: true, voice: true, home: true, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') } }
  catch { return { typing: true, voice: true, home: true } }
}

export function setSoundPreferences(prefs) {
  const next = { ...getSoundPreferences(), ...prefs }
  localStorage.setItem(PREF_KEY, JSON.stringify(next))
  return next
}

export function playUiSound(kind) {
  const prefs = getSoundPreferences()
  if ((kind === 'typing' && !prefs.typing) || (kind !== 'typing' && !prefs.voice)) return
  const now = performance.now()
  if (kind === 'typing' && now - lastKeySound < 45) return
  lastKeySound = now
  try {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return
    audioContext ||= new Context()
    if (audioContext.state === 'suspended') void audioContext.resume()
    const oscillator = audioContext.createOscillator()
    const gain = audioContext.createGain()
    const start = audioContext.currentTime
    const isTyping = kind === 'typing'
    oscillator.type = isTyping ? 'triangle' : 'sine'
    oscillator.frequency.setValueAtTime(kind === 'voice-connect' ? 660 : kind === 'voice-disconnect' ? 440 : 1150 + Math.random() * 180, start)
    if (!isTyping) oscillator.frequency.exponentialRampToValueAtTime(kind === 'voice-connect' ? 880 : 330, start + .12)
    gain.gain.setValueAtTime(isTyping ? .012 : .035, start)
    gain.gain.exponentialRampToValueAtTime(.001, start + (isTyping ? .025 : .16))
    oscillator.connect(gain).connect(audioContext.destination)
    oscillator.start(start)
    oscillator.stop(start + (isTyping ? .03 : .17))
  } catch {}
}
