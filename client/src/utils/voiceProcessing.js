const PREF_KEY = 'cord-voice-processing'

const defaults = { noiseSuppression: true, echoCancellation: true, aiNoiseSuppression: true }
let processingStatus = { state: 'waiting', message: 'Ses işleme durumu, mikrofon açıldığında burada görünür.' }

export function getVoiceProcessingPreferences() {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') } }
  catch { return { ...defaults } }
}

export function setVoiceProcessingPreferences(patch) {
  const next = { ...getVoiceProcessingPreferences(), ...patch }
  try { localStorage.setItem(PREF_KEY, JSON.stringify(next)) } catch {}
  window.dispatchEvent(new CustomEvent('duckie:voice-processing', { detail: next }))
  return next
}

export function getVoiceProcessingStatus() {
  return processingStatus
}

export async function applyVoiceProcessing(stream, preferences = getVoiceProcessingPreferences()) {
  const tracks = stream?.getAudioTracks?.() || []
  if (!tracks.length) return publishStatus({ state: 'waiting', message: 'Mikrofon akışı henüz hazır değil.' })

  const wanted = {
    echoCancellation: Boolean(preferences.echoCancellation),
    noiseSuppression: Boolean(preferences.noiseSuppression),
  }
  let unsupported = 0
  let failed = 0

  await Promise.all(tracks.map(async item => {
    // RNNoise açıkken tarayıcı ayarları işlenmiş ize değil ham mikrofon izine uygulanır.
    const track = item.__duckieRawTrack || item
    if (typeof track.applyConstraints !== 'function') {
      unsupported += 1
      return
    }
    try {
      await track.applyConstraints({
        echoCancellation: { ideal: wanted.echoCancellation },
        noiseSuppression: { ideal: wanted.noiseSuppression },
      })
    } catch {
      failed += 1
    }
  }))

  if (failed || unsupported) {
    return publishStatus({ state: 'partial', message: 'Bu mikrofon veya tarayıcı seçilen ses işleme ayarlarını uygulayamadı.' })
  }

  const reported = tracks.map(track => track.getSettings?.() || {})
  const knownMismatch = ['echoCancellation', 'noiseSuppression'].some(key =>
    wanted[key] && reported.some(settings => typeof settings[key] === 'boolean' && !settings[key]),
  )
  if (knownMismatch) {
    return publishStatus({ state: 'partial', message: 'Mikrofon akışı hazır; tarayıcı istenen ses işleme ayarlarından birini etkinleştirmedi.' })
  }

  const allReported = reported.every(settings =>
    (!wanted.echoCancellation || typeof settings.echoCancellation === 'boolean') &&
    (!wanted.noiseSuppression || typeof settings.noiseSuppression === 'boolean'),
  )
  return publishStatus({
    state: allReported ? 'active' : 'requested',
    message: allReported
      ? 'Mikrofon akışında seçilen ses işleme ayarları etkin.'
      : 'Ayarlar mikrofona uygulandı; tarayıcı etkin durumlarını raporlamıyor.',
  })
}

function publishStatus(status) {
  processingStatus = status
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('duckie:voice-processing-status', { detail: status }))
  return status
}
