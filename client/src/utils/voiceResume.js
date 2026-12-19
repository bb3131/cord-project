// Çökme sonrası sesli kanala geri dönüş.
// Ürün kararı: uygulama normal açılışta önceki ses kanalına kendiliğinden GİRMEZ. Yalnızca
//  - sayfa yeniden yüklendiyse (görüntü süreci çöktü ve yenilendi, ya da kullanıcı yeniledi): sessionStorage
//    yenilemeden sağ çıkar, işaret oradadır;
//  - masaüstü uygulaması çökmeden sonra kendini yeniden başlattıysa: Rust tarafı take_recovery_flag ile bildirir
// son ses kanalına (useStore.restoreDesiredVoice, localStorage'daki duckie:voice-desired) yeniden girilir.
import useStore from '../store/useStore'
import { isDesktopRuntime } from './isDesktopRuntime'

const KEY = 'duckie:voice-active'
let tracking = false

export function trackVoiceForRecovery() {
  if (tracking) return
  tracking = true
  let last = null
  let lastCall = null
  useStore.subscribe(state => {
    // Android uygulaması: arama sürerken ekran kilitlense de ses kopmasın (ön plan hizmeti açılır)
    const inCall = Boolean(state.inVoiceChannel || state.dmCall)
    if (inCall !== lastCall) {
      lastCall = inCall
      try { window.DuckieAndroid?.setInCall(inCall) } catch {}
    }
    const voice = state.inVoiceChannel
    // DM aramaları geri yüklenmez (restoreDesiredVoice yalnızca sunucu kanallarını bilir)
    const next = voice && String(voice.serverId) !== 'dm' ? '1' : ''
    if (next === last) return
    last = next
    try {
      if (next) sessionStorage.setItem(KEY, next)
      else sessionStorage.removeItem(KEY)
    } catch {}
  })
}

async function recoveredByDesktop() {
  if (!isDesktopRuntime()) return false
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return Boolean(await invoke('take_recovery_flag'))
  } catch { return false }
}

// Sunucu listesi yüklendikten sonra çağrılmalı; kanal bulunamazsa restoreDesiredVoice false döner.
export async function resumeVoiceAfterRecovery() {
  let marked = false
  try { marked = sessionStorage.getItem(KEY) === '1' } catch {}
  const recovered = await recoveredByDesktop()
  trackVoiceForRecovery()
  if (!marked && !recovered) return false
  return useStore.getState().restoreDesiredVoice()
}
