// Geliştirici modu (Ayarlar > Gelişmiş): açıkken sağ tık menülerinde kullanıcı, kanal, sunucu ve mesaj
// kimliklerini kopyalama seçenekleri görünür. Cihaza özeldir (localStorage).
import { useSyncExternalStore } from 'react'

const KEY = 'duckie:developer-mode'
const EVENT = 'duckie:developer-mode'

export function isDeveloperMode() {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setDeveloperMode(enabled) {
  try { enabled ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY) } catch {}
  window.dispatchEvent(new Event(EVENT))
}

const subscribe = callback => {
  window.addEventListener(EVENT, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(EVENT, callback); window.removeEventListener('storage', callback) }
}

export function useDeveloperMode() {
  return useSyncExternalStore(subscribe, isDeveloperMode, () => false)
}

export async function copyId(value) {
  try { await navigator.clipboard.writeText(String(value)) } catch {}
}
